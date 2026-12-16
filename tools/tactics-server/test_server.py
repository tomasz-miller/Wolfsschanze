"""Tests for the tactics decision server. Run from the repo root:

    python3 -m unittest tools/tactics-server/test_server.py

A fake engine stands in for the model, so no mlx is imported and no model is needed.
"""
import http.client
import io
import json
import os
import socket
import sys
import tempfile
import threading
import time
import unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import server  # noqa: E402

ORIGIN = 'http://localhost:5173'
QUESTIONS = {
    'order': {'type': 'choice', 'instructions': 'Pick.', 'criteria': {'hold': 'Hold.', 'push': 'Push.'}},
    'aggression': {'type': 'score', 'instructions': 'Risk.', 'criteria': ['Low.', 'High.']},
}
ANSWER = {
    'answers': {
        'order': {'type': 'choice', 'choice': 'push', 'probabilities': {'hold': 0.25, 'push': 0.75}, 'confidence': 0.5},
        'aggression': {'type': 'score', 'score': 0.4, 'legend': {'0': 'Low.', '1': 'High.'},
                       'probabilities': {'0': 0.6, '1': 0.4}, 'confidence': 0.2},
    },
    'usage': {'input_tokens': 10, 'output_tokens': 0},
    'qev': {'timing': {'total_s': 0.01}},
}


class FakeEngine:
    def __init__(self, result=ANSWER, error=None, delay=0.0):
        self.result = result
        self.error = error
        self.delay = delay
        self.calls = []
        self.threads = []
        self.gate = None  # A threading.Event: decide blocks until it is set.
        self.active = 0
        self.max_active = 0
        self._count = threading.Lock()

    def decide(self, state, questions):
        with self._count:
            self.active += 1
            self.max_active = max(self.max_active, self.active)
        try:
            self.calls.append((state, questions))
            self.threads.append(threading.get_ident())
            if self.gate is not None:
                self.gate.wait(5)
            if self.delay:
                time.sleep(self.delay)
            if self.error is not None:
                raise self.error
            return self.result
        finally:
            with self._count:
                self.active -= 1


class ServerCase(unittest.TestCase):
    engine_factory = FakeEngine
    server_kwargs = {}

    def setUp(self):
        self.engine = self.engine_factory()
        self.logs = []
        self.srv = server.make_server(
            self.engine, port=0, origins=server.DEFAULT_ORIGINS, model_name='bison-1-MLX-4bit', log=self.logs.append,
            **self.server_kwargs
        )
        self.port = self.srv.server_address[1]
        self.thread = threading.Thread(target=self.srv.serve_forever, kwargs={'poll_interval': 0.02}, daemon=True)
        self.thread.start()

    def tearDown(self):
        self.srv.shutdown()
        self.srv.server_close()
        self.thread.join(timeout=5)

    def request(self, method, path, body=None, headers=None):
        conn = http.client.HTTPConnection('127.0.0.1', self.port, timeout=5)
        try:
            data = body if isinstance(body, (bytes, type(None))) else json.dumps(body).encode()
            conn.request(method, path, body=data, headers=headers or {})
            res = conn.getresponse()
            return res.status, dict(res.getheaders()), res.read()
        finally:
            conn.close()

    def post(self, body, headers=None):
        h = {'Content-Type': 'application/json'}
        h.update(headers or {})
        return self.request('POST', '/v1/systemone', body, h)


class HealthTest(ServerCase):
    def test_health_reports_ok_and_model_name(self):
        status, headers, body = self.request('GET', '/health')
        self.assertEqual(status, 200)
        self.assertEqual(headers['Content-Type'], 'application/json')
        self.assertEqual(json.loads(body), {'ok': True, 'model': 'bison-1-MLX-4bit'})

    def test_health_answers_while_a_decision_is_running(self):
        self.engine.delay = 0.5
        t = threading.Thread(target=self.post, args=({'state': {}, 'questions': QUESTIONS},))
        t.start()
        time.sleep(0.1)
        started = time.perf_counter()
        status, _, _ = self.request('GET', '/health')
        self.assertEqual(status, 200)
        self.assertLess(time.perf_counter() - started, 0.3)
        t.join()


class DecideTest(ServerCase):
    def test_decide_passes_state_and_questions_and_returns_the_engine_json(self):
        state = {'situation': 'x', 'squad': [{'id': 3, 'pos': [1.5, 2.0]}]}
        status, headers, body = self.post({'state': state, 'questions': QUESTIONS})
        self.assertEqual(status, 200)
        self.assertEqual(headers['Content-Type'], 'application/json')
        self.assertEqual(json.loads(body), ANSWER)
        self.assertEqual(self.engine.calls, [(state, QUESTIONS)])

    def test_bad_json_gives_400(self):
        status, headers, body = self.post(b'{"state": ')
        self.assertEqual(status, 400)
        self.assertEqual(headers['Content-Type'], 'application/json')
        self.assertIn('error', json.loads(body))
        self.assertEqual(self.engine.calls, [])

    def test_wrong_shapes_give_400(self):
        for bad in (
            [1, 2],
            {'questions': QUESTIONS},
            {'state': {}},
            {'state': {}, 'questions': []},
            {'state': {}, 'questions': {'order': 'pick one'}},
        ):
            with self.subTest(body=bad):
                status, _, body = self.post(bad)
                self.assertEqual(status, 400)
                self.assertIn('error', json.loads(body))
        self.assertEqual(self.engine.calls, [])

    def test_body_over_64_kib_gives_413_without_reading_it(self):
        # Only the headers are sent: a server that tried to read the body would wait until the client times out.
        conn = http.client.HTTPConnection('127.0.0.1', self.port, timeout=5)
        try:
            conn.putrequest('POST', '/v1/systemone')
            conn.putheader('Content-Type', 'application/json')
            conn.putheader('Content-Length', str(64 * 1024 + 1))
            conn.endheaders()
            res = conn.getresponse()
            self.assertEqual(res.status, 413)
            self.assertIn('error', json.loads(res.read()))
        finally:
            conn.close()
        self.assertEqual(self.engine.calls, [])

    def test_body_of_exactly_64_kib_is_accepted(self):
        body = json.dumps({'state': {'pad': ''}, 'questions': QUESTIONS})
        pad = 64 * 1024 - len(body)
        status, _, _ = self.post(json.dumps({'state': {'pad': 'x' * pad}, 'questions': QUESTIONS}).encode())
        self.assertEqual(status, 200)

    def test_missing_content_length_gives_411(self):
        conn = http.client.HTTPConnection('127.0.0.1', self.port, timeout=5)
        try:
            conn.putrequest('POST', '/v1/systemone')
            conn.putheader('Content-Type', 'application/json')
            conn.endheaders()
            res = conn.getresponse()
            self.assertEqual(res.status, 411)
            self.assertIn('error', json.loads(res.read()))
        finally:
            conn.close()

    def test_engine_value_error_gives_400_with_its_message(self):
        self.engine.error = ValueError('unknown question type: maybe')
        status, _, body = self.post({'state': {}, 'questions': QUESTIONS})
        self.assertEqual(status, 400)
        self.assertEqual(json.loads(body), {'error': 'unknown question type: maybe'})

    def test_engine_crash_gives_500_without_a_traceback(self):
        self.engine.error = RuntimeError('secret internals at /Users/x/model')
        status, _, body = self.post({'state': {}, 'questions': QUESTIONS})
        self.assertEqual(status, 500)
        self.assertEqual(json.loads(body), {'error': 'internal error'})
        self.assertNotIn(b'Traceback', body)
        self.assertNotIn(b'secret', body)
        self.assertTrue(any('Traceback' in line for line in self.logs))

    def test_requests_are_serialised(self):
        self.engine.delay = 0.15
        results = []
        threads = [
            threading.Thread(target=lambda: results.append(self.post({'state': {}, 'questions': QUESTIONS})[0]))
            for _ in range(3)
        ]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        self.assertEqual(results, [200, 200, 200])
        self.assertEqual(len(self.engine.calls), 3)
        self.assertEqual(self.engine.max_active, 1)

    def test_log_has_method_path_status_and_never_the_body(self):
        self.post({'state': {'marker': 'do-not-log-me'}, 'questions': QUESTIONS})
        line = [l for l in self.logs if '/v1/systemone' in l][-1]
        self.assertIn('POST', line)
        self.assertIn('200', line)
        self.assertIn('ms', line)
        self.assertFalse(any('do-not-log-me' in l for l in self.logs))


class _GoneWriter:
    """Stands in for a handler's wfile whose client has gone: write number `fail_at` (1-based) raises `error`."""

    def __init__(self, real, error, fail_at):
        self._real = real
        self._error = error
        self._fail_at = fail_at
        self._writes = 0

    def write(self, data):
        self._writes += 1
        if self._writes >= self._fail_at:
            raise self._error('client gone')
        return self._real.write(data)

    def __getattr__(self, name):
        return getattr(self._real, name)


class ClientGoneTest(ServerCase):
    """R18: a client that aborted before the response is written costs one log line, never a traceback."""

    def setUp(self):
        super().setUp()
        self.done = threading.Semaphore(0)
        shutdown_request = self.srv.shutdown_request

        def counted(request):  # Runs after handle_error, at the very end of every connection's thread.
            shutdown_request(request)
            self.done.release()
        self.srv.shutdown_request = counted

    def test_write_to_a_gone_client_logs_one_line_and_the_server_keeps_serving(self):
        cases = [(BrokenPipeError, 1, 'headers'), (ConnectionResetError, 1, 'headers'),
                 (BrokenPipeError, 2, 'body'), (ConnectionResetError, 2, 'body')]
        for error, fail_at, where in cases:
            with self.subTest(error=error.__name__, where=where):
                self.logs.clear()
                setup = server.Handler.setup

                def gone_setup(handler, error=error, fail_at=fail_at):
                    setup(handler)
                    handler.wfile = _GoneWriter(handler.wfile, error, fail_at)
                stderr = io.StringIO()
                with mock.patch.object(server.Handler, 'setup', gone_setup), mock.patch('sys.stderr', stderr):
                    with self.assertRaises((http.client.HTTPException, ConnectionError)):
                        self.post({'state': {}, 'questions': QUESTIONS})
                    self.assertTrue(self.done.acquire(timeout=5))
                self.assertNotIn('Traceback', stderr.getvalue())
                self.assertEqual(stderr.getvalue(), '')
                self.assertEqual([l for l in self.logs if 'client gone' in l], ['POST /v1/systemone client gone'])
                self.assertEqual(len([l for l in self.logs if l.startswith('POST /v1/systemone 200 ')]), 1)

                status, _, body = self.post({'state': {}, 'questions': QUESTIONS})
                self.assertEqual(status, 200)
                self.assertEqual(json.loads(body), ANSWER)
                self.assertTrue(self.done.acquire(timeout=5))


class RoutingTest(ServerCase):
    def test_unknown_path_gives_404_json(self):
        status, headers, body = self.request('GET', '/nope')
        self.assertEqual(status, 404)
        self.assertEqual(headers['Content-Type'], 'application/json')
        self.assertIn('error', json.loads(body))

    def test_wrong_method_gives_405_json(self):
        for method, path in (('GET', '/v1/systemone'), ('POST', '/health'), ('PUT', '/v1/systemone')):
            with self.subTest(method=method, path=path):
                status, headers, body = self.request(method, path, b'{}' if method != 'GET' else None)
                self.assertEqual(status, 405)
                self.assertEqual(headers['Content-Type'], 'application/json')
                self.assertIn('error', json.loads(body))


class CorsTest(ServerCase):
    def preflight(self, origin, extra=None):
        headers = {'Origin': origin, 'Access-Control-Request-Method': 'POST',
                   'Access-Control-Request-Headers': 'content-type'}
        headers.update(extra or {})
        return self.request('OPTIONS', '/v1/systemone', None, headers)

    def test_preflight_from_allowed_origin_gets_cors_headers(self):
        for origin in server.DEFAULT_ORIGINS:
            with self.subTest(origin=origin):
                status, headers, _ = self.preflight(origin)
                self.assertEqual(status, 204)
                self.assertEqual(headers['Access-Control-Allow-Origin'], origin)
                self.assertEqual(headers['Vary'], 'Origin')
                self.assertEqual(headers['Access-Control-Allow-Methods'], 'GET, POST, OPTIONS')
                self.assertEqual(headers['Access-Control-Allow-Headers'], 'Content-Type')
                self.assertEqual(headers['Access-Control-Max-Age'], '600')
                self.assertNotIn('Access-Control-Allow-Private-Network', headers)

    def test_preflight_asking_for_private_network_gets_it(self):
        status, headers, _ = self.preflight(ORIGIN, {'Access-Control-Request-Private-Network': 'true'})
        self.assertEqual(status, 204)
        self.assertEqual(headers['Access-Control-Allow-Private-Network'], 'true')

    def test_preflight_from_unknown_origin_gets_403_and_no_cors_headers(self):
        status, headers, _ = self.preflight('http://evil.example', {'Access-Control-Request-Private-Network': 'true'})
        self.assertEqual(status, 403)
        self.assertFalse([h for h in headers if h.lower().startswith('access-control-')])

    def test_get_and_post_from_allowed_origin_carry_allow_origin(self):
        _, headers, _ = self.request('GET', '/health', None, {'Origin': ORIGIN})
        self.assertEqual(headers['Access-Control-Allow-Origin'], ORIGIN)
        self.assertEqual(headers['Vary'], 'Origin')
        _, headers, _ = self.post({'state': {}, 'questions': QUESTIONS}, {'Origin': ORIGIN})
        self.assertEqual(headers['Access-Control-Allow-Origin'], ORIGIN)

    def test_error_responses_to_allowed_origin_carry_allow_origin(self):
        status, headers, _ = self.post(b'nope', {'Origin': ORIGIN})
        self.assertEqual(status, 400)
        self.assertEqual(headers['Access-Control-Allow-Origin'], ORIGIN)

    def test_requests_from_unknown_origin_get_no_cors_headers(self):
        _, headers, _ = self.request('GET', '/health', None, {'Origin': 'http://evil.example'})
        self.assertFalse([h for h in headers if h.lower().startswith('access-control-')])

    def test_requests_without_origin_are_served_without_cors_headers(self):
        status, headers, _ = self.request('GET', '/health')
        self.assertEqual(status, 200)
        self.assertFalse([h for h in headers if h.lower().startswith('access-control-')])


class BindTest(ServerCase):
    def test_server_does_not_listen_on_all_interfaces(self):
        self.assertEqual(server.HOST, '127.0.0.1')
        self.assertEqual(self.srv.server_address[0], '127.0.0.1')
        ip = non_loopback_address()
        if ip is None:
            self.skipTest('no non-loopback address on this machine')
        with self.assertRaises(OSError):
            socket.create_connection((ip, self.port), timeout=1).close()


def non_loopback_address():
    """The address of the interface with the default route, or None. A UDP connect sends no packet."""
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(('192.0.2.1', 9))
            ip = s.getsockname()[0]
    except OSError:
        return None
    return None if ip.startswith('127.') or ip == '0.0.0.0' else ip


def wait_until(cond, timeout=3.0):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        if cond():
            return True
        time.sleep(0.005)
    return False


class HostOriginTest(ServerCase):
    """R14: a foreign Host (DNS rebinding) or a foreign Origin is refused before routing or reading the body."""

    def raw(self, method, path, host, body=None, headers=None):
        conn = http.client.HTTPConnection('127.0.0.1', self.port, timeout=5)
        try:
            conn.putrequest(method, path, skip_host=True, skip_accept_encoding=True)
            if host is not None:
                conn.putheader('Host', host)
            for k, v in (headers or {}).items():
                conn.putheader(k, v)
            if body is not None:
                conn.putheader('Content-Length', str(len(body)))
            conn.endheaders(body)
            res = conn.getresponse()
            return res.status, dict(res.getheaders()), res.read()
        finally:
            conn.close()

    def assert_forbidden(self, status, headers, body):
        self.assertEqual(status, 403)
        self.assertEqual(json.loads(body), {'error': 'forbidden'})
        self.assertFalse([h for h in headers if h.lower().startswith('access-control-')])

    def test_foreign_host_is_refused(self):
        evil = f'evil.example:{self.port}'
        self.assert_forbidden(*self.raw('GET', '/health', evil))
        payload = json.dumps({'state': {}, 'questions': QUESTIONS}).encode()
        self.assert_forbidden(*self.raw('POST', '/v1/systemone', evil, payload,
                                        {'Content-Type': 'application/json', 'Origin': f'http://evil.example:{self.port}'}))
        self.assertEqual(self.engine.calls, [])

    def test_host_with_another_port_or_without_port_is_refused(self):
        self.assert_forbidden(*self.raw('GET', '/health', f'127.0.0.1:{self.port + 1}'))
        self.assert_forbidden(*self.raw('GET', '/health', '127.0.0.1'))

    def test_missing_host_is_refused(self):
        self.assert_forbidden(*self.raw('GET', '/health', None))

    def test_loopback_hosts_are_accepted_case_insensitively(self):
        for host in (f'127.0.0.1:{self.port}', f'localhost:{self.port}', f'LocalHost:{self.port}'):
            with self.subTest(host=host):
                status, _, _ = self.raw('GET', '/health', host)
                self.assertEqual(status, 200)

    def test_disallowed_origin_on_post_is_refused_without_calling_decide(self):
        for ctype in ('application/json', 'text/plain'):
            with self.subTest(content_type=ctype):
                status, headers, body = self.post({'state': {}, 'questions': QUESTIONS},
                                                  {'Origin': 'https://evil.example', 'Content-Type': ctype})
                self.assert_forbidden(status, headers, body)
        self.assertEqual(self.engine.calls, [])

    def test_disallowed_origin_on_get_is_refused(self):
        self.assert_forbidden(*self.request('GET', '/health', None, {'Origin': 'http://evil.example'}))

    def test_allowed_origin_with_valid_host_is_served(self):
        status, headers, _ = self.post({'state': {}, 'questions': QUESTIONS}, {'Origin': ORIGIN})
        self.assertEqual(status, 200)
        self.assertEqual(headers['Access-Control-Allow-Origin'], ORIGIN)


class InputLimitsTest(ServerCase):
    def test_non_finite_float_gives_400(self):
        status, _, body = self.post(b'{"state": {"x": 1e999}, "questions": {}}')
        self.assertEqual(status, 400)
        self.assertIn('error', json.loads(body))
        self.assertEqual(self.engine.calls, [])

    def test_more_than_8_questions_gives_400(self):
        q = {f'q{i}': {'type': 'choice', 'instructions': 'x', 'criteria': {'a': 'A', 'b': 'B'}} for i in range(9)}
        status, _, body = self.post({'state': {}, 'questions': q})
        self.assertEqual(status, 400)
        self.assertIn('error', json.loads(body))
        self.assertEqual(self.engine.calls, [])
        q.pop('q8')
        status, _, _ = self.post({'state': {}, 'questions': q})
        self.assertEqual(status, 200)


LOG_ENTRY = {'v': 1, 'type': 'decision', 'session': 'run-42-abc', 'squad': 3, 'probs': [0.25, 0.75]}


class LogTest(ServerCase):
    """POST /v1/log appends dev telemetry to <runs>/<server start>.jsonl, one JSON object per line."""

    START = 1797249600.0  # 2026-12-14T12:00:00Z
    NOW = 1797249601.234  # 2026-12-14T12:00:01.234Z

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        # A runs dir that does not exist yet (parents included): the server creates it on the first written line.
        self.runs = os.path.join(tmp.name, 'a', 'runs')
        self.times = [self.START]
        self.run_log = server.RunLog(self.runs, clock=lambda: self.times[-1])
        self.server_kwargs = {'run_log': self.run_log}
        super().setUp()
        self.times.append(self.NOW)

    def log(self, body, headers=None):
        h = {'Content-Type': 'application/json'}
        h.update(headers or {})
        return self.request('POST', '/v1/log', body, h)

    def files(self):
        return sorted(os.listdir(self.runs)) if os.path.isdir(self.runs) else []

    def lines(self):
        files = self.files()
        self.assertEqual(len(files), 1)
        with open(os.path.join(self.runs, files[0]), encoding='ascii') as f:
            return f.read().splitlines()

    def test_valid_entry_gives_204_and_one_json_line_with_received(self):
        status, headers, body = self.log(LOG_ENTRY)
        self.assertEqual(status, 204)
        self.assertEqual(body, b'')
        start = time.strftime('%Y%m%d-%H%M%S', time.localtime(self.START))
        self.assertEqual(self.files(), [f'{start}.jsonl'])
        lines = self.lines()
        self.assertEqual(len(lines), 1)
        self.assertEqual(json.loads(lines[0]), {**LOG_ENTRY, 'received': '2026-12-14T12:00:01.234Z'})
        self.assertEqual(lines[0], json.dumps({**LOG_ENTRY, 'received': '2026-12-14T12:00:01.234Z'},
                                              separators=(',', ':')))

    def test_two_entries_give_two_lines_in_one_file(self):
        self.assertEqual(self.log(LOG_ENTRY)[0], 204)
        self.assertEqual(self.log({**LOG_ENTRY, 'type': 'outcome', 'score': 0.5})[0], 204)
        lines = [json.loads(l) for l in self.lines()]
        self.assertEqual([l['type'] for l in lines], ['decision', 'outcome'])

    def test_line_is_ascii_and_one_line_whatever_the_strings_hold(self):
        entry = {**LOG_ENTRY, 'note': 'Dąb\nsecond line '}
        self.assertEqual(self.log(entry)[0], 204)
        lines = self.lines()
        self.assertEqual(len(lines), 1)
        self.assertEqual(json.loads(lines[0])['note'], 'Dąb\nsecond line ')

    def test_client_received_field_is_replaced(self):
        self.assertEqual(self.log({**LOG_ENTRY, 'received': 'forged'})[0], 204)
        self.assertEqual(json.loads(self.lines()[0])['received'], '2026-12-14T12:00:01.234Z')

    def test_invalid_entries_give_400_and_no_file(self):
        for bad in (
            [LOG_ENTRY],
            'decision',
            {**LOG_ENTRY, 'type': 'nope'},
            {**LOG_ENTRY, 'type': 1},
            {k: v for k, v in LOG_ENTRY.items() if k != 'type'},
            {**LOG_ENTRY, 'v': 2},
            {**LOG_ENTRY, 'v': True},
            {**LOG_ENTRY, 'v': 1.0},
            {**LOG_ENTRY, 'v': '1'},
            {k: v for k, v in LOG_ENTRY.items() if k != 'v'},
            {**LOG_ENTRY, 'session': '../x'},
            {**LOG_ENTRY, 'session': 'a' * 65},
            {**LOG_ENTRY, 'session': ''},
            {**LOG_ENTRY, 'session': 'abc\n'},
            {**LOG_ENTRY, 'session': 'ab/c'},
            {**LOG_ENTRY, 'session': 42},
            {**LOG_ENTRY, 'session': ['abc']},
            {k: v for k, v in LOG_ENTRY.items() if k != 'session'},
        ):
            with self.subTest(body=bad):
                status, headers, body = self.log(bad)
                self.assertEqual(status, 400)
                self.assertEqual(headers['Content-Type'], 'application/json')
                self.assertIn('error', json.loads(body))
        self.assertFalse(os.path.exists(self.runs))

    def test_session_of_64_chars_is_accepted(self):
        self.assertEqual(self.log({**LOG_ENTRY, 'session': 'A-9' * 21 + 'z'})[0], 204)

    def test_bad_json_and_non_finite_numbers_give_400_and_no_file(self):
        for raw in (b'{"v": 1, ', b'{"v": 1, "type": "run", "session": "s", "x": NaN}',
                    b'{"v": 1, "type": "run", "session": "s", "x": 1e999}'):
            with self.subTest(body=raw):
                status, _, body = self.log(raw)
                self.assertEqual(status, 400)
                self.assertIn('error', json.loads(body))
        self.assertFalse(os.path.exists(self.runs))

    def test_foreign_origin_gives_403_and_no_file(self):
        status, headers, body = self.log(LOG_ENTRY, {'Origin': 'http://evil.example'})
        self.assertEqual(status, 403)
        self.assertEqual(json.loads(body), {'error': 'forbidden'})
        self.assertFalse([h for h in headers if h.lower().startswith('access-control-')])
        self.assertFalse(os.path.exists(self.runs))

    def test_allowed_origin_is_served_with_allow_origin(self):
        status, headers, _ = self.log(LOG_ENTRY, {'Origin': ORIGIN})
        self.assertEqual(status, 204)
        self.assertEqual(headers['Access-Control-Allow-Origin'], ORIGIN)

    def test_body_over_64_kib_gives_413_and_no_file(self):
        conn = http.client.HTTPConnection('127.0.0.1', self.port, timeout=5)
        try:
            conn.putrequest('POST', '/v1/log')
            conn.putheader('Content-Type', 'application/json')
            conn.putheader('Content-Length', str(64 * 1024 + 1))
            conn.endheaders()
            res = conn.getresponse()
            self.assertEqual(res.status, 413)
            self.assertIn('error', json.loads(res.read()))
        finally:
            conn.close()
        self.assertFalse(os.path.exists(self.runs))

    def test_missing_content_length_gives_411(self):
        conn = http.client.HTTPConnection('127.0.0.1', self.port, timeout=5)
        try:
            conn.putrequest('POST', '/v1/log')
            conn.putheader('Content-Type', 'application/json')
            conn.endheaders()
            res = conn.getresponse()
            self.assertEqual(res.status, 411)
            self.assertIn('error', json.loads(res.read()))
        finally:
            conn.close()
        self.assertFalse(os.path.exists(self.runs))

    def test_over_max_bytes_gives_507_log_full_and_leaves_the_file_unchanged(self):
        self.assertEqual(self.log(LOG_ENTRY)[0], 204)
        path = os.path.join(self.runs, self.files()[0])
        with open(path, 'rb') as f:
            before = f.read()
        self.run_log.max_bytes = len(before) * 2 - 1  # The same line again would need exactly 2x.
        status, _, body = self.log(LOG_ENTRY)
        self.assertEqual(status, 507)
        self.assertEqual(json.loads(body), {'error': 'log full'})
        with open(path, 'rb') as f:
            self.assertEqual(f.read(), before)
        self.run_log.max_bytes = len(before) * 2
        self.assertEqual(self.log(LOG_ENTRY)[0], 204)
        self.assertEqual(len(self.lines()), 2)

    def test_first_line_over_max_bytes_creates_no_file(self):
        self.run_log.max_bytes = 10
        self.assertEqual(self.log(LOG_ENTRY)[0], 507)
        self.assertFalse(os.path.exists(self.runs))

    def test_status_type_gives_204_and_writes_nothing(self):
        status, _, body = self.log({**LOG_ENTRY, 'type': 'status'})
        self.assertEqual(status, 204)
        self.assertEqual(body, b'')
        self.assertFalse(os.path.exists(self.runs))

    def test_log_answers_while_the_engine_is_blocked_in_a_decide(self):
        self.engine.gate = threading.Event()
        self.addCleanup(self.engine.gate.set)
        t = threading.Thread(target=self.post, args=({'state': {}, 'questions': QUESTIONS},))
        t.start()
        self.assertTrue(wait_until(lambda: self.engine.active == 1))
        started = time.perf_counter()
        self.assertEqual(self.log(LOG_ENTRY)[0], 204)
        self.assertLess(time.perf_counter() - started, 1.0)
        self.assertEqual(self.engine.active, 1)
        self.engine.gate.set()
        t.join()
        self.assertEqual(len(self.lines()), 1)

    def test_concurrent_entries_are_whole_lines(self):
        # 4 at once, each with a 16 KB body; the burst test below covers more connections than that.
        results = []
        threads = [threading.Thread(target=lambda i=i: results.append(self.log({**LOG_ENTRY, 'i': i, 'pad': 'x' * 16000})[0]))
                   for i in range(4)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        self.assertEqual(results, [204] * 4)
        self.assertEqual(sorted(json.loads(l)['i'] for l in self.lines()), list(range(4)))

    def test_preflight_from_allowed_origin_gets_cors_headers(self):
        status, headers, _ = self.request('OPTIONS', '/v1/log', None, {
            'Origin': ORIGIN, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type'})
        self.assertEqual(status, 204)
        self.assertEqual(headers['Access-Control-Allow-Origin'], ORIGIN)
        self.assertIn('POST', headers['Access-Control-Allow-Methods'])
        self.assertEqual(headers['Access-Control-Allow-Headers'], 'Content-Type')
        self.assertFalse(os.path.exists(self.runs))

    def test_get_gives_405(self):
        status, headers, body = self.request('GET', '/v1/log')
        self.assertEqual(status, 405)
        self.assertEqual(headers['Allow'], 'POST, OPTIONS')
        self.assertIn('error', json.loads(body))

    def test_server_log_has_method_path_status_and_never_the_body(self):
        self.log({**LOG_ENTRY, 'marker': 'do-not-log-me'})
        self.log({**LOG_ENTRY, 'type': 'bad', 'marker': 'do-not-log-me'})
        lines = [l for l in self.logs if '/v1/log' in l]
        self.assertTrue(any(l.startswith('POST /v1/log 204 ') for l in lines))
        self.assertTrue(any(l.startswith('POST /v1/log 400 ') for l in lines))
        self.assertFalse(any('do-not-log-me' in l for l in self.logs))

    def test_write_failure_gives_500_and_one_log_line_without_the_body(self):
        blocker = os.path.dirname(self.runs)
        with open(blocker, 'w') as f:  # A file where the runs dir's parent should be: makedirs fails.
            f.write('')
        self.logs.clear()
        status, _, body = self.log({**LOG_ENTRY, 'marker': 'do-not-log-me'})
        self.assertEqual(status, 500)
        self.assertEqual(json.loads(body), {'error': 'internal error'})
        self.assertFalse(any('do-not-log-me' in l for l in self.logs))
        self.assertFalse(any('Traceback' in l for l in self.logs))
        self.assertEqual(len([l for l in self.logs if not l.startswith('POST /v1/log 500 ')]), 1)

    def test_failed_write_leaves_no_partial_line(self):
        # A write that stops half way (disk full): the fragment must go, so the next line is not glued onto it.
        self.assertEqual(self.log({**LOG_ENTRY, 'n': 1})[0], 204)
        real = self.run_log._file

        class HalfWrite:
            def write(self, data):
                real.write(bytes(data)[:len(data) // 2])
                real.flush()
                raise OSError(28, 'No space left on device')

            def __getattr__(self, name):
                return getattr(real, name)

        self.run_log._file = HalfWrite()
        self.assertEqual(self.log({**LOG_ENTRY, 'n': 2})[0], 500)
        self.assertEqual(self.log({**LOG_ENTRY, 'n': 3})[0], 204)
        lines = self.lines()
        self.assertEqual([json.loads(l)['n'] for l in lines], [1, 3])

    def test_a_write_that_makes_no_progress_gives_500_at_once_and_the_log_goes_on(self):
        # A raw write may return 0 or None (nothing written): retrying it forever would hold the lock and hang every
        # later /v1/log. It must count as a disk error. GIVE_UP only bounds the test if the loop does spin.
        GIVE_UP = 10000
        for n, result in ((1, 0), (3, None)):
            with self.subTest(write_returns=result):
                self.assertEqual(self.log({**LOG_ENTRY, 'n': n})[0], 204)  # (Re)opens the file.
                real = self.run_log._file
                calls = []

                class NoProgress:
                    def write(self, data):
                        calls.append(len(data))
                        if len(calls) >= GIVE_UP:
                            raise OSError(5, 'test gave up')
                        return result

                    def __getattr__(self, name):
                        return getattr(real, name)

                self.run_log._file = NoProgress()
                started = time.perf_counter()
                self.assertEqual(self.log({**LOG_ENTRY, 'n': n + 1})[0], 500)
                self.assertLess(time.perf_counter() - started, 1.0)
                self.assertEqual(len(calls), 1)
        self.assertEqual(self.log({**LOG_ENTRY, 'n': 5})[0], 204)
        self.assertEqual([json.loads(l)['n'] for l in self.lines()], [1, 3, 5])

    def test_short_writes_that_succeed_give_one_whole_line(self):
        self.assertEqual(self.log({**LOG_ENTRY, 'n': 1})[0], 204)
        real = self.run_log._file
        calls = []

        class SevenBytes:
            def write(self, data):
                calls.append(len(data))
                return real.write(bytes(data)[:7])

            def __getattr__(self, name):
                return getattr(real, name)

        self.run_log._file = SevenBytes()
        self.assertEqual(self.log({**LOG_ENTRY, 'n': 2, 'pad': 'x' * 40})[0], 204)
        self.assertGreater(len(calls), 5)
        lines = self.lines()
        self.assertEqual(len(lines), 2)
        self.assertEqual(json.loads(lines[1]), {**LOG_ENTRY, 'n': 2, 'pad': 'x' * 40,
                                                'received': '2026-12-14T12:00:01.234Z'})

    def test_a_fragment_left_when_the_cut_fails_is_never_merged_with_the_next_line(self):
        # Disk full half way through a line, then ftruncate fails too: the fragment stays, as one broken line of its
        # own; the next entry starts on a new line and parses.
        self.assertEqual(self.log({**LOG_ENTRY, 'n': 1})[0], 204)
        real = self.run_log._file

        class HalfWrite:
            def write(self, data):
                real.write(bytes(data)[:len(data) // 2])
                raise OSError(28, 'No space left on device')

            def __getattr__(self, name):
                return getattr(real, name)

        self.run_log._file = HalfWrite()
        with mock.patch.object(server.os, 'ftruncate', side_effect=OSError(5, 'I/O error')):
            self.assertEqual(self.log({**LOG_ENTRY, 'n': 2})[0], 500)
        self.assertEqual(self.log({**LOG_ENTRY, 'n': 3})[0], 204)
        lines = self.lines()
        self.assertEqual(len(lines), 3)
        self.assertEqual(json.loads(lines[0])['n'], 1)
        with self.assertRaises(json.JSONDecodeError):
            json.loads(lines[1])
        self.assertEqual(json.loads(lines[2])['n'], 3)

    def test_an_existing_file_ending_in_a_fragment_gets_a_newline_counted_in_the_cap(self):
        os.makedirs(self.runs)
        fragment = b'{"v":1,"type":"deci'
        with open(self.run_log.path, 'wb') as f:
            f.write(fragment)
        line = json.dumps({**LOG_ENTRY, 'received': '2026-12-14T12:00:01.234Z'}, separators=(',', ':')) + '\n'
        self.run_log.max_bytes = len(fragment) + len(line)  # Room for the line, not for the newline before it.
        self.assertEqual(self.log(LOG_ENTRY)[0], 507)
        self.run_log.max_bytes = len(fragment) + 1 + len(line)
        self.assertEqual(self.log(LOG_ENTRY)[0], 204)
        with open(self.run_log.path, 'rb') as f:
            self.assertEqual(f.read(), fragment + b'\n' + line.encode('ascii'))
        self.assertEqual(self.log(LOG_ENTRY)[0], 507)  # Full: the size counted the newline too.

    def test_an_existing_file_ending_in_a_newline_or_empty_gets_no_extra_newline(self):
        os.makedirs(self.runs)
        line = json.dumps({**LOG_ENTRY, 'received': '2026-12-14T12:00:01.234Z'}, separators=(',', ':')) + '\n'
        for before in (b'', b'{"old":1}\n'):
            with self.subTest(before=before):
                self.run_log.close()
                with open(self.run_log.path, 'wb') as f:
                    f.write(before)
                self.assertEqual(self.log(LOG_ENTRY)[0], 204)
                with open(self.run_log.path, 'rb') as f:
                    self.assertEqual(f.read(), before + line.encode('ascii'))

    def test_a_burst_of_16_parallel_entries_all_get_204(self):
        # The game sends bursts (lifetime records at level end): the listen backlog must not reset any of them.
        n = 16
        barrier = threading.Barrier(n)
        results = []

        def send(i):
            conn = http.client.HTTPConnection('127.0.0.1', self.port, timeout=10)
            try:
                barrier.wait()
                conn.request('POST', '/v1/log', json.dumps({**LOG_ENTRY, 'i': i}).encode(),
                             {'Content-Type': 'application/json'})
                results.append(conn.getresponse().status)
            except OSError as e:
                results.append(type(e).__name__)
            finally:
                conn.close()

        threads = [threading.Thread(target=send, args=(i,)) for i in range(n)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        self.assertEqual(results, [204] * n)
        self.assertEqual(sorted(json.loads(l)['i'] for l in self.lines()), list(range(n)))

    def test_decide_still_works_with_a_run_log(self):
        status, _, body = self.post({'state': {}, 'questions': QUESTIONS})
        self.assertEqual((status, json.loads(body)), (200, ANSWER))
        self.assertFalse(os.path.exists(self.runs))


class RunLogTest(unittest.TestCase):
    def test_file_name_is_the_local_start_time_and_never_from_the_entry(self):
        with tempfile.TemporaryDirectory() as tmp:
            log = server.RunLog(tmp, clock=lambda: 1797249600.0)
            self.addCleanup(log.close)
            start = time.strftime('%Y%m%d-%H%M%S', time.localtime(1797249600.0))
            self.assertEqual(log.path, os.path.join(tmp, f'{start}.jsonl'))
            self.assertTrue(log.append({**LOG_ENTRY, 'session': 'other', 'path': '../../x'}))
            self.assertEqual(os.listdir(tmp), [f'{start}.jsonl'])

    def test_default_max_bytes_is_50_mib(self):
        self.assertEqual(server.RunLog('/nonexistent').max_bytes, 50 * 1024 * 1024)

    def test_make_server_defaults_runs_dir_next_to_server_py(self):
        srv = server.make_server(FakeEngine(), port=0, log=lambda _l: None)
        try:
            here = os.path.dirname(os.path.abspath(server.__file__))
            self.assertEqual(srv.run_log.dir, os.path.join(here, 'runs'))
        finally:
            srv.server_close()

    def test_make_server_takes_a_runs_dir(self):
        with tempfile.TemporaryDirectory() as tmp:
            srv = server.make_server(FakeEngine(), port=0, log=lambda _l: None, runs_dir=tmp)
            try:
                self.assertEqual(srv.run_log.dir, tmp)
            finally:
                srv.server_close()

    def test_cli_runs_option(self):
        with mock.patch.dict(os.environ, {'WOLFS_TACTICS_MODEL': '/m'}):
            self.assertIsNone(server.parse_args([]).runs)
            self.assertEqual(server.parse_args(['--runs', '/tmp/r']).runs, '/tmp/r')


class EngineThreadTest(unittest.TestCase):
    """R14: one engine thread loads the model and runs every decide (MLX streams are per thread)."""

    def start(self, **kwargs):
        self.logs = []
        srv = server.make_server(port=0, model_name='m', log=self.logs.append, **kwargs)
        thread = threading.Thread(target=srv.serve_forever, kwargs={'poll_interval': 0.02}, daemon=True)
        thread.start()

        def stop():
            srv.shutdown()
            srv.server_close()
            thread.join(timeout=5)
        self.addCleanup(stop)
        return srv

    def post(self, srv, results=None):
        conn = http.client.HTTPConnection('127.0.0.1', srv.server_address[1], timeout=5)
        try:
            conn.request('POST', '/v1/systemone', json.dumps({'state': {}, 'questions': QUESTIONS}),
                         {'Content-Type': 'application/json'})
            res = conn.getresponse()
            out = (res.status, json.loads(res.read()))
        finally:
            conn.close()
        if results is not None:
            results.append(out)
        return out

    def test_load_and_every_decide_run_on_one_engine_thread(self):
        engine = FakeEngine()
        loaded_on = []

        def factory():
            loaded_on.append(threading.get_ident())
            return engine
        srv = self.start(worker=server.EngineWorker(factory=factory))
        self.assertTrue(srv.worker.ready.wait(3))
        for _ in range(4):
            self.assertEqual(self.post(srv)[0], 200)
        threads = [threading.Thread(target=self.post, args=(srv,)) for _ in range(3)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        self.assertEqual(len(engine.threads), 7)
        self.assertEqual(set(engine.threads), {srv.worker.thread.ident})
        self.assertEqual(loaded_on, [srv.worker.thread.ident])
        self.assertNotEqual(srv.worker.thread.ident, threading.get_ident())

    def test_full_queue_gives_503_busy(self):
        engine = FakeEngine()
        engine.gate = threading.Event()
        srv = self.start(engine=engine, queue_size=1, decide_timeout=3.0)
        results = []
        first = threading.Thread(target=self.post, args=(srv, results))
        first.start()
        self.assertTrue(wait_until(lambda: engine.active == 1))
        second = threading.Thread(target=self.post, args=(srv, results))
        second.start()
        self.assertTrue(wait_until(lambda: srv.worker.jobs.qsize() == 1))
        self.assertEqual(self.post(srv), (503, {'error': 'busy'}))
        engine.gate.set()
        first.join()
        second.join()
        self.assertEqual([r[0] for r in results], [200, 200])

    def test_wait_timeout_gives_503_and_the_expired_job_is_skipped(self):
        engine = FakeEngine()
        engine.gate = threading.Event()
        srv = self.start(engine=engine, decide_timeout=0.2)
        results = []
        first = threading.Thread(target=self.post, args=(srv, results))
        first.start()
        self.assertTrue(wait_until(lambda: engine.active == 1))
        second = threading.Thread(target=self.post, args=(srv, results))
        second.start()
        first.join()
        second.join()
        self.assertEqual(results, [(503, {'error': 'timeout'})] * 2)
        engine.gate.set()
        self.assertTrue(wait_until(lambda: srv.worker.skipped == 1))
        self.assertEqual(len(engine.calls), 1)

    def test_load_failure_prints_one_line_and_exits_1(self):
        def factory():
            raise RuntimeError('weights missing\nsecond line')
        worker = server.EngineWorker(factory=factory)
        worker.start()
        with mock.patch('sys.stderr', new_callable=io.StringIO) as err, self.assertRaises(SystemExit) as cm:
            server.wait_for_engine(worker, '/models/org/bison-1-MLX-4bit')
        self.assertEqual(cm.exception.code, 1)
        self.assertEqual(err.getvalue(), 'error: could not load /models/org/bison-1-MLX-4bit: RuntimeError: weights missing\n')


class CliTest(unittest.TestCase):
    def test_server_module_does_not_import_mlx(self):
        self.assertNotIn('mlx', sys.modules)
        self.assertNotIn('mlx_lm', sys.modules)

    def test_missing_model_exits_with_code_2(self):
        with mock.patch.dict(os.environ, {}, clear=False):
            os.environ.pop('WOLFS_TACTICS_MODEL', None)
            with mock.patch('sys.stderr'), self.assertRaises(SystemExit) as cm:
                server.main([])
        self.assertEqual(cm.exception.code, 2)

    def test_parse_args_defaults(self):
        with mock.patch.dict(os.environ, {'WOLFS_TACTICS_MODEL': '/models/org/bison-1-MLX-4bit'}):
            args = server.parse_args([])
        self.assertEqual(args.model, '/models/org/bison-1-MLX-4bit')
        self.assertEqual(args.port, 8765)
        self.assertEqual(args.origins, list(server.DEFAULT_ORIGINS))
        self.assertEqual(server.DEFAULT_ORIGINS, ('http://localhost:5173', 'http://127.0.0.1:5173'))

    def test_parse_args_explicit_values_win(self):
        with mock.patch.dict(os.environ, {'WOLFS_TACTICS_MODEL': '/env/model'}):
            args = server.parse_args(['--model', '/cli/model', '--port', '9000',
                                      '--origin', 'http://a.test:1', '--origin', 'http://b.test:2'])
        self.assertEqual((args.model, args.port), ('/cli/model', 9000))
        self.assertEqual(args.origins, ['http://a.test:1', 'http://b.test:2'])

    def _main_runs_dir(self, argv):
        stub = mock.Mock(model_name='m', server_address=('127.0.0.1', 8765))
        stub.serve_forever.side_effect = KeyboardInterrupt
        with mock.patch.object(server, 'check_model_dir'), mock.patch.object(server, 'wait_for_engine'), \
                mock.patch.object(server, 'make_server', return_value=stub) as make, mock.patch('sys.stderr'):
            server.main(argv)
        stub.server_close.assert_called_once_with()
        return make.call_args.kwargs['runs_dir']

    def test_main_passes_runs_to_make_server(self):
        self.assertEqual(self._main_runs_dir(['--model', '/m', '--runs', '~/r']),
                         os.path.abspath(os.path.expanduser('~/r')))

    def test_main_without_runs_uses_the_default_runs_dir(self):
        self.assertEqual(self._main_runs_dir(['--model', '/m']), server.DEFAULT_RUNS_DIR)

    def test_load_engine_imports_the_model_repo_engine_lazily(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = os.path.join(tmp, 'groundhog-1-MLX-4bit')
            os.makedirs(os.path.join(repo, 'engine'))
            with open(os.path.join(repo, 'engine', '__init__.py'), 'w') as f:
                f.write('')
            with open(os.path.join(repo, 'engine', 'engine_mlx.py'), 'w') as f:
                f.write('class DecisionEngine:\n    def __init__(self, model_dir):\n        self.model_dir = model_dir\n')
            saved_path = list(sys.path)
            try:
                engine = server.load_engine(repo)
                self.assertEqual(engine.model_dir, os.path.realpath(repo))
                self.assertNotIn(os.path.realpath(repo), sys.path)
            finally:
                sys.path[:] = saved_path
                for name in [m for m in sys.modules if m == 'engine' or m.startswith('engine.')]:
                    del sys.modules[name]

    def test_load_engine_keeps_stray_top_level_modules_from_shadowing_imports(self):
        # A model repo whose engine package imports relatively (as the real one does) and a stray colorsys.py at the
        # top of the repo: neither the engine's own `import colorsys` nor a later one may pick up the stray file.
        with tempfile.TemporaryDirectory() as tmp:
            repo = os.path.join(tmp, 'groundhog-1-MLX-4bit')
            os.makedirs(os.path.join(repo, 'engine'))
            files = {
                os.path.join('engine', '__init__.py'): 'from .engine_mlx import DecisionEngine\n',
                os.path.join('engine', 'helper.py'): 'NAME = "helper"\n',
                os.path.join('engine', 'engine_mlx.py'): (
                    'import colorsys\n'
                    'from .helper import NAME\n'
                    'STDLIB = not hasattr(colorsys, "SHADOWED")\n'
                    'class DecisionEngine:\n'
                    '    def __init__(self, model_dir):\n'
                    '        self.model_dir = model_dir\n'
                ),
                'colorsys.py': 'SHADOWED = True\n',
            }
            for name, text in files.items():
                with open(os.path.join(repo, name), 'w') as f:
                    f.write(text)
            saved_path = list(sys.path)
            saved_colorsys = sys.modules.pop('colorsys', None)
            try:
                engine = server.load_engine(repo)
                self.assertEqual(engine.model_dir, os.path.realpath(repo))
                module = sys.modules['engine.engine_mlx']
                self.assertEqual(module.NAME, 'helper')
                self.assertTrue(module.STDLIB)
                self.assertNotIn(os.path.realpath(repo), sys.path)
                sys.modules.pop('colorsys', None)
                import colorsys
                self.assertFalse(hasattr(colorsys, 'SHADOWED'))
            finally:
                sys.path[:] = saved_path
                for name in [m for m in sys.modules if m == 'engine' or m.startswith('engine.')]:
                    del sys.modules[name]
                sys.modules.pop('colorsys', None)
                if saved_colorsys is not None:
                    sys.modules['colorsys'] = saved_colorsys

    def test_load_engine_rejects_a_dir_without_an_engine_package(self):
        with tempfile.TemporaryDirectory() as tmp:
            with mock.patch('sys.stderr'), self.assertRaises(SystemExit) as cm:
                server.load_engine(tmp)
        self.assertEqual(cm.exception.code, 2)


class RunLogReopenTest(unittest.TestCase):
    """AI-PROMPT final review: a run log removed or replaced while the server runs is written again, not lost."""

    def lines(self, path):
        with open(path, encoding='ascii') as f:
            return [json.loads(line) for line in f]

    def test_append_after_the_file_was_removed_recreates_it(self):
        with tempfile.TemporaryDirectory() as tmp:
            log = server.RunLog(tmp, clock=lambda: 1797249600.0)
            self.addCleanup(log.close)
            self.assertTrue(log.append({**LOG_ENTRY, 'n': 1}))
            os.remove(log.path)
            self.assertTrue(log.append({**LOG_ENTRY, 'n': 2}))
            self.assertTrue(os.path.exists(log.path))
            self.assertEqual([e['n'] for e in self.lines(log.path)], [2])

    def test_append_after_the_file_was_replaced_writes_to_the_new_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            log = server.RunLog(tmp, clock=lambda: 1797249600.0)
            self.addCleanup(log.close)
            self.assertTrue(log.append({**LOG_ENTRY, 'n': 1}))
            moved = os.path.join(tmp, 'old.jsonl')
            os.rename(log.path, moved)
            with open(log.path, 'w', encoding='ascii') as f:
                f.write('{"kept":true}\n')
            self.assertTrue(log.append({**LOG_ENTRY, 'n': 2}))
            self.assertEqual([e.get('n', 'kept') for e in self.lines(log.path)], ['kept', 2])
            self.assertEqual([e['n'] for e in self.lines(moved)], [1])

    def test_the_size_cap_counts_the_reopened_file_only(self):
        with tempfile.TemporaryDirectory() as tmp:
            log = server.RunLog(tmp, clock=lambda: 1797249600.0)
            self.addCleanup(log.close)
            self.assertTrue(log.append({**LOG_ENTRY, 'n': 1}))
            one = os.path.getsize(log.path)
            log.max_bytes = one + 1  # Room for one line only.
            os.remove(log.path)
            self.assertTrue(log.append({**LOG_ENTRY, 'n': 2}))
            self.assertFalse(log.append({**LOG_ENTRY, 'n': 3}))
            self.assertEqual([e['n'] for e in self.lines(log.path)], [2])


if __name__ == '__main__':
    unittest.main()
