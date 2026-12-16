"""Local decision server for Wolfsschanze's tactical AI.

Serves an MLX build of bison-1 or groundhog-1 to the game on 127.0.0.1 only:

    GET  /health        -> {"ok": true, "model": "<model dir name>"}
    POST /v1/systemone  -> DecisionEngine.decide(state, questions), as the model card describes it
    POST /v1/log        -> 204; dev telemetry appended as one JSON line to <runs>/<server start>.jsonl

Python standard library only; mlx is imported lazily by the model repo's own engine package (load_engine).
One engine thread loads the model and runs every decide (MLX streams are per thread); handlers queue jobs for it.
/v1/log is written on the handler thread under RunLog's lock, so it never waits behind a decide.
"""
from __future__ import annotations

import argparse
import errno
import importlib
import importlib.machinery
import importlib.util
import json
import math
import os
import queue
import re
import sys
import threading
import time
import traceback
from datetime import datetime, timezone
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Callable, Iterable, Optional
from urllib.parse import urlsplit

HOST = '127.0.0.1'  # Loopback only, by design: there is no option to change it.
DEFAULT_PORT = 8765
DEFAULT_ORIGINS = ('http://localhost:5173', 'http://127.0.0.1:5173')
MODEL_ENV = 'WOLFS_TACTICS_MODEL'
MAX_BODY = 64 * 1024
MAX_ERROR_LEN = 200
SOCKET_TIMEOUT_S = 15
QUEUE_SIZE = 4
# Job deadline and handler wait: keep equal to REQUEST_TIMEOUT_MS in src/tactics/advisor.ts, so the engine never
# runs a decide for a client that has already aborted.
DECIDE_TIMEOUT_S = 3.0
MAX_QUESTIONS = 8

HEALTH = '/health'
DECIDE = '/v1/systemone'
LOG = '/v1/log'
ALLOWED = {HEALTH: ('GET', 'OPTIONS'), DECIDE: ('POST', 'OPTIONS'), LOG: ('POST', 'OPTIONS')}

DEFAULT_RUNS_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'runs')
MAX_LOG_BYTES = 50 * 1024 * 1024
LOG_VERSION = 1
LOG_TYPES = frozenset({'decision', 'outcome', 'lifetime', 'run', 'status'})
LOG_UNWRITTEN = frozenset({'status'})  # Accepted (204) but never written.
SESSION_RE = re.compile(r'[A-Za-z0-9-]{1,64}')  # Used with fullmatch.


def _stderr_log(line: str) -> None:
    print(line, file=sys.stderr, flush=True)


def _printable(text: str, limit: int = 200) -> str:
    return ''.join(c if c.isprintable() else '?' for c in text[:limit])


def _short(message: str) -> str:
    first = message.strip().splitlines()[0] if message.strip() else 'invalid request'
    return first[:MAX_ERROR_LEN]


def _reject_constant(name: str) -> Any:
    raise ValueError(f'{name} is not valid JSON')


def _finite_float(text: str) -> float:
    value = float(text)
    if not math.isfinite(value):
        raise ValueError(f'{text} is out of range')
    return value


def _first_line(message: str) -> str:
    stripped = message.strip()
    return stripped.splitlines()[0][:MAX_ERROR_LEN] if stripped else ''


class Job:
    """One decide request for the engine thread. The handler stops waiting at `deadline` (time.monotonic)."""

    def __init__(self, state: Any, questions: dict[str, Any], deadline: float):
        self.state = state
        self.questions = questions
        self.deadline = deadline
        self.done = threading.Event()
        self.result: Any = None
        self.error: Optional[BaseException] = None
        self.skipped = False


class EngineWorker:
    """The one thread that owns the engine: it builds it (`factory`, or takes a built `engine`) and runs every decide.

    `submit` raises queue.Full when `queue_size` jobs are waiting. A job whose deadline has passed when the thread
    reaches it is skipped without calling decide.
    """

    def __init__(self, engine: Any = None, factory: Optional[Callable[[], Any]] = None,
                 queue_size: int = QUEUE_SIZE, timeout: float = DECIDE_TIMEOUT_S,
                 log: Optional[Callable[[str], None]] = None):
        if (engine is None) == (factory is None):
            raise ValueError('pass exactly one of engine or factory')
        self.engine = engine
        self._factory = factory
        self.jobs: queue.Queue[Optional[Job]] = queue.Queue(maxsize=queue_size)
        self.timeout = timeout
        self.log = log
        self.ready = threading.Event()
        self.load_error: Optional[BaseException] = None
        self.skipped = 0
        self._stop = threading.Event()
        self.thread = threading.Thread(target=self._run, name='engine', daemon=True)

    def start(self) -> None:
        if self.thread.ident is None:
            self.thread.start()

    def stop(self) -> None:
        self._stop.set()
        try:
            self.jobs.put_nowait(None)  # Wakes the thread; a full queue wakes it anyway.
        except queue.Full:
            pass
        if self.thread.ident is not None:
            self.thread.join(timeout=1)

    def submit(self, state: Any, questions: dict[str, Any]) -> Job:
        job = Job(state, questions, time.monotonic() + self.timeout)
        self.jobs.put_nowait(job)
        return job

    def _log(self, line: str) -> None:
        (self.log or _stderr_log)(line)

    def _run(self) -> None:
        if self.engine is None:
            try:
                self.engine = self._factory()  # type: ignore[misc]
            except BaseException as e:  # Reported by wait_for_engine; SystemExit included.
                self.load_error = e
                self.ready.set()
                return
        self.ready.set()
        while not self._stop.is_set():
            try:
                job = self.jobs.get(timeout=0.5)
            except queue.Empty:
                continue
            if job is None:
                continue
            if time.monotonic() > job.deadline:
                job.skipped = True
                self.skipped += 1
                job.done.set()
                continue
            try:
                job.result = self.engine.decide(job.state, job.questions)
            except ValueError as e:  # The engine's verdict on bad input: a 400, no traceback.
                job.error = e
            except Exception as e:
                job.error = e
                self._log(traceback.format_exc().rstrip())
            job.done.set()


def _iso_utc(t: float) -> str:
    """UTC ISO 8601 with milliseconds, e.g. 2026-12-14T12:00:01.234Z."""
    return datetime.fromtimestamp(t, timezone.utc).isoformat(timespec='milliseconds').replace('+00:00', 'Z')


class RunLog:
    """Appends dev telemetry to `<dir>/<YYYYMMDD-HHMMSS>.jsonl`, named from the time it was made (local time).

    The file name never depends on anything a client sent. The directory (parents too) and the file are created on the
    first line actually written. Every line is one JSON object, ASCII only, with the server's `received` time; it is
    flushed at once. `append` returns False, writing nothing, when the line would take the file over `max_bytes`, and
    raises OSError when the disk refuses (a write that makes no progress counts as a refusal), after cutting off any
    part of the line it wrote. If that cut fails too, the fragment stays as one broken line, but no later entry is merged
    into it: when the file is (re)opened and does not end in a newline, the next line is written after one, which counts
    towards `max_bytes`. If the file was removed or replaced (another inode at `path`) since it was opened, the next
    append closes it and opens `path` again, so lines are never written into an unlinked file. One lock serialises
    appends across handler threads.
    """

    def __init__(self, dir: str, max_bytes: int = MAX_LOG_BYTES, clock: Callable[[], float] = time.time):
        self.dir = dir
        self.max_bytes = max_bytes
        self.clock = clock
        self.path = os.path.join(dir, time.strftime('%Y%m%d-%H%M%S', time.localtime(clock())) + '.jsonl')
        self._lock = threading.Lock()
        self._file: Optional[Any] = None
        self._size = 0

    def append(self, entry: dict[str, Any]) -> bool:
        with self._lock:
            line = json.dumps({**entry, 'received': _iso_utc(self.clock())}, ensure_ascii=True, allow_nan=False,
                              separators=(',', ':')) + '\n'
            data = line.encode('ascii')
            if self._file is not None and not self._still_at_path():
                self._close()  # Removed or replaced under us: reopen at the path through the lazy open below.
            if self._file is not None:
                size = self._size  # An open file always ends in a newline: the last append wrote a whole line.
            else:
                size, torn = self._existing_tail()
                if torn:
                    data = b'\n' + data  # End the fragment a failed write left, so this line parses on its own.
            if size + len(data) > self.max_bytes:
                return False
            try:
                if self._file is None:
                    os.makedirs(self.dir, exist_ok=True)
                    self._file = open(self.path, 'ab', buffering=0)  # Unbuffered: close never writes leftovers.
                    self._size = os.fstat(self._file.fileno()).st_size
            except OSError:
                self._close()
                raise
            try:
                view = memoryview(data)
                while view:  # A raw write may be short.
                    n = self._file.write(view)
                    if not n:  # 0 or None: nothing written; retrying would spin forever holding the lock.
                        raise OSError(errno.EIO, 'short write')
                    view = view[n:]
            except OSError:
                self._truncate(self._size)  # Drop the half-written line, so the next one starts on a clean line.
                self._close()  # The next append reopens the file and reads its real size.
                raise
            self._size += len(data)
            return True

    def close(self) -> None:
        with self._lock:
            self._close()

    def _still_at_path(self) -> bool:
        """Whether the open file is still the one at `path` (same st_dev and st_ino); False when the path is gone."""
        try:
            on_disk = os.stat(self.path)
            mine = os.fstat(self._file.fileno())
        except OSError:
            return False
        return (on_disk.st_dev, on_disk.st_ino) == (mine.st_dev, mine.st_ino)

    def _existing_tail(self) -> tuple[int, bool]:
        """Size of the file on disk (0 if there is none) and whether it ends in a fragment (no final newline)."""
        try:
            with open(self.path, 'rb') as f:
                size = os.fstat(f.fileno()).st_size
                if size == 0:
                    return 0, False
                f.seek(size - 1)
                return size, f.read(1) != b'\n'
        except FileNotFoundError:
            return 0, False

    def _truncate(self, size: int) -> None:
        try:
            os.ftruncate(self._file.fileno(), size)
        except OSError:
            pass

    def _close(self) -> None:
        f, self._file = self._file, None
        if f is not None:
            try:
                f.close()
            except OSError:
                pass


def _log_entry_error(payload: dict[str, Any]) -> Optional[str]:
    """Why a telemetry entry is refused, or None when it is valid."""
    v = payload.get('v')
    if type(v) is not int or v != LOG_VERSION:  # A bool is an int in Python: excluded by the exact type check.
        return f'"v" must be {LOG_VERSION}'
    kind = payload.get('type')
    if not isinstance(kind, str) or kind not in LOG_TYPES:
        return '"type" must be one of ' + ', '.join(sorted(LOG_TYPES))
    session = payload.get('session')
    if not isinstance(session, str) or SESSION_RE.fullmatch(session) is None:
        return '"session" must be 1-64 letters, digits or dashes'
    return None


class RequestError(Exception):
    def __init__(self, status: HTTPStatus, message: str):
        super().__init__(message)
        self.status = status
        self.message = message


class Handler(BaseHTTPRequestHandler):
    server: 'TacticsServer'
    server_version = 'wolfs-tactics'
    timeout = SOCKET_TIMEOUT_S

    def version_string(self) -> str:
        return self.server_version  # No Python version in the Server header.

    # Request lifecycle and logging ------------------------------------------------------------

    def handle_one_request(self) -> None:
        self._t0 = time.perf_counter()
        self._status: Optional[int] = None
        try:
            super().handle_one_request()
        finally:
            if self._status is not None:
                ms = (time.perf_counter() - self._t0) * 1000
                self.server.log(f'{self._label()} {self._status} {ms:.0f}ms')

    def _label(self) -> str:
        """Method and path of the current request, printable, for the log."""
        method = _printable(getattr(self, 'command', '') or '-', 16)
        path = _printable(urlsplit(getattr(self, 'path', '') or '-').path or '-')
        return f'{method} {path}'

    def send_response(self, code: int, message: Optional[str] = None) -> None:
        self._status = int(code)
        super().send_response(code, message)

    def log_request(self, code: Any = '-', size: Any = '-') -> None:
        pass  # One line per request is written by handle_one_request.

    def log_message(self, format: str, *args: Any) -> None:
        self.server.log(_printable(format % args, 500))

    def send_error(self, code: int, message: Optional[str] = None, explain: Optional[str] = None) -> None:
        """http.server's own errors (bad request line, unsupported method, ...) as JSON, never HTML."""
        self.close_connection = True
        status = HTTPStatus(code)
        self._send_json(status, {'error': _short(message or status.phrase)})

    # Responses --------------------------------------------------------------------------------

    def _origin(self) -> Optional[str]:
        return self.headers.get('Origin') if hasattr(self, 'headers') and self.headers else None

    def _allowed_origin(self) -> Optional[str]:
        origin = self._origin()
        return origin if origin is not None and origin in self.server.origins else None

    def _send_json(self, status: HTTPStatus, obj: Any = None, headers: Iterable[tuple[str, str]] = (),
                   raw: Optional[bytes] = None, cors: bool = True) -> None:
        no_body = status == HTTPStatus.NO_CONTENT or getattr(self, 'command', None) == 'HEAD'
        if no_body:
            body = b''
        elif raw is not None:
            body = raw
        else:
            body = b'' if obj is None else json.dumps(obj).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        origin = self._allowed_origin() if cors else None
        if origin is not None:
            self.send_header('Access-Control-Allow-Origin', origin)
            self.send_header('Vary', 'Origin')
        for name, value in headers:
            self.send_header(name, value)
        try:
            self.end_headers()
            if body:
                self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            # The client has gone, e.g. the game aborted at its own timeout (R18): one line, no traceback. The request
            # line is still written by handle_one_request.
            self.close_connection = True
            self.server.log(f'{self._label()} client gone')

    def _route(self) -> Optional[str]:
        path = urlsplit(self.path).path
        return path if path in ALLOWED else None

    def _forbidden(self) -> bool:
        """A foreign Host (DNS rebinding) or a foreign Origin: refused before routing or reading the body."""
        hosts = self.headers.get_all('Host') or []
        port = self.server.server_address[1]
        if len(hosts) != 1 or hosts[0].strip().lower() not in (f'127.0.0.1:{port}', f'localhost:{port}'):
            return True
        origins = self.headers.get_all('Origin') or []
        return len(origins) > 1 or (len(origins) == 1 and origins[0] not in self.server.origins)

    def _dispatch(self) -> None:
        if self._forbidden():
            self.close_connection = True  # Any body stays unread.
            self._send_json(HTTPStatus.FORBIDDEN, {'error': 'forbidden'}, cors=False)
            return
        path = self._route()
        if path is None:
            self._discard_body()
            self._send_json(HTTPStatus.NOT_FOUND, {'error': 'not found'})
            return
        if self.command not in ALLOWED[path]:
            self._discard_body()
            self._send_json(HTTPStatus.METHOD_NOT_ALLOWED, {'error': 'method not allowed'},
                            [('Allow', ', '.join(ALLOWED[path]))])
            return
        if self.command == 'OPTIONS':
            self._preflight(path)
        elif path == HEALTH:
            self._send_json(HTTPStatus.OK, {'ok': True, 'model': self.server.model_name})
        elif path == LOG:
            self._log_entry()
        else:
            self._decide()

    def _discard_body(self) -> None:
        """Read a small body we will not use, so closing the socket does not reset the client before it reads."""
        try:
            n = int(self.headers.get('Content-Length', '0'))
        except ValueError:
            return
        if 0 < n <= MAX_BODY:
            self.rfile.read(n)

    # CORS ------------------------------------------------------------------------------------

    def _preflight(self, path: str) -> None:
        origin = self._origin()
        if origin is None:
            self._send_json(HTTPStatus.NO_CONTENT, headers=[('Allow', ', '.join(ALLOWED[path]))])
            return
        # A foreign Origin never gets here: _dispatch has refused it.
        headers = [
            ('Access-Control-Allow-Methods', 'GET, POST, OPTIONS'),
            ('Access-Control-Allow-Headers', 'Content-Type'),
            ('Access-Control-Max-Age', '600'),
        ]
        if self.headers.get('Access-Control-Request-Private-Network', '').strip().lower() == 'true':
            headers.append(('Access-Control-Allow-Private-Network', 'true'))
        self._send_json(HTTPStatus.NO_CONTENT, headers=headers)

    # Decisions -------------------------------------------------------------------------------

    def _read_json_object(self) -> dict[str, Any]:
        """The request body as a JSON object: Content-Length required, at most MAX_BODY, read whole, strict JSON."""
        length = self.headers.get('Content-Length')
        if length is None:
            raise RequestError(HTTPStatus.LENGTH_REQUIRED, 'Content-Length required')
        try:
            n = int(length)
            if n < 0:
                raise ValueError
        except ValueError:
            raise RequestError(HTTPStatus.BAD_REQUEST, 'invalid Content-Length') from None
        if n > MAX_BODY:
            self.close_connection = True  # The body stays unread.
            raise RequestError(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, f'body over {MAX_BODY} bytes')
        raw = self.rfile.read(n)
        if len(raw) != n:
            raise RequestError(HTTPStatus.BAD_REQUEST, 'incomplete body')
        try:
            payload = json.loads(raw, parse_constant=_reject_constant, parse_float=_finite_float)
        except (ValueError, RecursionError):
            raise RequestError(HTTPStatus.BAD_REQUEST, 'body is not valid JSON') from None
        if not isinstance(payload, dict):
            raise RequestError(HTTPStatus.BAD_REQUEST, 'body must be a JSON object')
        return payload

    def _read_payload(self) -> tuple[Any, dict[str, Any]]:
        payload = self._read_json_object()
        if 'state' not in payload:
            raise RequestError(HTTPStatus.BAD_REQUEST, 'missing "state"')
        questions = payload.get('questions')
        if not isinstance(questions, dict) or not all(isinstance(q, dict) for q in questions.values()):
            raise RequestError(HTTPStatus.BAD_REQUEST, '"questions" must be an object of objects')
        if len(questions) > MAX_QUESTIONS:
            raise RequestError(HTTPStatus.BAD_REQUEST, f'at most {MAX_QUESTIONS} questions')
        return payload['state'], questions

    def _decide(self) -> None:
        try:
            state, questions = self._read_payload()
        except RequestError as e:
            self._send_json(e.status, {'error': e.message})
            return
        try:
            job = self.server.worker.submit(state, questions)
        except queue.Full:
            self._send_json(HTTPStatus.SERVICE_UNAVAILABLE, {'error': 'busy'})
            return
        if not job.done.wait(max(0.0, job.deadline - time.monotonic())) or job.skipped:
            self._send_json(HTTPStatus.SERVICE_UNAVAILABLE, {'error': 'timeout'})
            return
        if isinstance(job.error, ValueError):
            self._send_json(HTTPStatus.BAD_REQUEST, {'error': _short(str(job.error))})
            return
        if job.error is not None:  # The engine thread has logged the traceback.
            self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {'error': 'internal error'})
            return
        try:
            body = json.dumps(job.result, allow_nan=False).encode('utf-8')
        except (TypeError, ValueError):
            self.server.log(traceback.format_exc().rstrip())
            self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {'error': 'internal error'})
            return
        self._send_json(HTTPStatus.OK, raw=body)

    # Telemetry -------------------------------------------------------------------------------

    def _log_entry(self) -> None:
        """Validate one telemetry entry and append it to the run log, on this handler thread (never the engine's)."""
        try:
            payload = self._read_json_object()
        except RequestError as e:
            self._send_json(e.status, {'error': e.message})
            return
        error = _log_entry_error(payload)
        if error is not None:
            self._send_json(HTTPStatus.BAD_REQUEST, {'error': error})
            return
        if payload['type'] in LOG_UNWRITTEN:
            self._send_json(HTTPStatus.NO_CONTENT)
            return
        try:
            written = self.server.run_log.append(payload)
        except OSError as e:  # One line, never the body: the path and the OS's reason only.
            self.server.log(f'{self._label()} run log write failed: {type(e).__name__}: {_printable(str(e))}')
            self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {'error': 'internal error'})
            return
        except (TypeError, ValueError, RecursionError):  # Not expected after strict parsing; refuse, do not crash.
            self._send_json(HTTPStatus.BAD_REQUEST, {'error': 'body cannot be logged'})
            return
        if not written:
            self._send_json(HTTPStatus.INSUFFICIENT_STORAGE, {'error': 'log full'})
            return
        self._send_json(HTTPStatus.NO_CONTENT)

    do_GET = do_POST = do_OPTIONS = do_HEAD = do_PUT = do_DELETE = do_PATCH = _dispatch


class TacticsServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_port = False
    request_queue_size = 64  # The default 5 makes macOS reset connections in a burst of logs (level end).

    def __init__(self, port: int, worker: EngineWorker, origins: Iterable[str], model_name: str,
                 log: Callable[[str], None], run_log: RunLog):
        self.worker = worker
        self.run_log = run_log
        self.origins = frozenset(origins)
        self.model_name = model_name
        self.log = log
        super().__init__((HOST, port), Handler)

    def server_close(self) -> None:
        super().server_close()
        self.worker.stop()
        self.run_log.close()


def make_server(engine: Any = None, port: int = DEFAULT_PORT, origins: Iterable[str] = DEFAULT_ORIGINS,
                model_name: str = '', log: Optional[Callable[[str], None]] = None, *,
                worker: Optional[EngineWorker] = None, queue_size: int = QUEUE_SIZE,
                decide_timeout: float = DECIDE_TIMEOUT_S, runs_dir: Optional[str] = DEFAULT_RUNS_DIR,
                run_log: Optional[RunLog] = None) -> TacticsServer:
    """A bound, not yet serving server on 127.0.0.1, its engine thread started after the bind.

    Give a built `engine` (any object with `decide(state, questions) -> dict`) or a `worker` with a factory.
    Telemetry goes to a RunLog in `runs_dir` (None: DEFAULT_RUNS_DIR), named from now, or to the given `run_log`.
    """
    log = log or _stderr_log
    if worker is None:
        worker = EngineWorker(engine=engine, queue_size=queue_size, timeout=decide_timeout)
    if worker.log is None:
        worker.log = log
    if run_log is None:
        run_log = RunLog(runs_dir if runs_dir is not None else DEFAULT_RUNS_DIR)
    srv = TacticsServer(port, worker, origins, model_name, log, run_log)
    worker.start()
    return srv


def check_model_dir(root: str) -> None:
    if not os.path.isfile(os.path.join(root, 'engine', 'engine_mlx.py')):
        print(f'error: {root} has no engine/engine_mlx.py; pass the MLX repo of bison-1 or groundhog-1',
              file=sys.stderr)
        raise SystemExit(2)


def import_engine(root: str) -> Any:
    """Import the model repo's engine/ package by path, as `engine`, and return its engine_mlx module.

    The repo never goes on sys.path: only `engine` and its submodules (found through the package's own __path__) come
    from it, so a stray top-level module there (a json.py, say) cannot shadow any later import.
    """
    pkg = os.path.join(root, 'engine')
    init = os.path.join(pkg, '__init__.py')
    if os.path.isfile(init):
        spec = importlib.util.spec_from_file_location('engine', init, submodule_search_locations=[pkg])
    else:  # No __init__.py: a namespace package, as Python would import it from sys.path.
        spec = importlib.machinery.ModuleSpec('engine', None, is_package=True)
        spec.submodule_search_locations = [pkg]
    if spec is None:
        raise ImportError(f'cannot import the engine package from {pkg}')
    for name in [m for m in sys.modules if m == 'engine' or m.startswith('engine.')]:
        del sys.modules[name]
    module = importlib.util.module_from_spec(spec)
    sys.modules['engine'] = module
    try:
        if spec.loader is not None:
            spec.loader.exec_module(module)
        return importlib.import_module('engine.engine_mlx')
    except BaseException:
        for name in [m for m in sys.modules if m == 'engine' or m.startswith('engine.')]:
            del sys.modules[name]
        raise


def load_engine(model_dir: str) -> Any:
    """Import DecisionEngine from the model repo's own engine/ package and load the model (slow, once)."""
    root = os.path.realpath(os.path.expanduser(model_dir))
    check_model_dir(root)
    return import_engine(root).DecisionEngine(root)


def parse_args(argv: Optional[list[str]] = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description='Local decision server for the Wolfsschanze tactical AI.')
    parser.add_argument('--model', default=os.environ.get(MODEL_ENV) or None,
                        help=f'path to the MLX model repo (default: ${MODEL_ENV})')
    parser.add_argument('--port', type=int, default=DEFAULT_PORT, help=f'port on {HOST} (default {DEFAULT_PORT})')
    parser.add_argument('--origin', dest='origins', action='append', metavar='URL',
                        help='allowed CORS origin, repeatable (default: ' + ', '.join(DEFAULT_ORIGINS) + ')')
    parser.add_argument('--runs', metavar='DIR', default=None,
                        help=f'directory for the dev telemetry run logs (default: {DEFAULT_RUNS_DIR})')
    args = parser.parse_args(argv)
    if not args.model:
        parser.error(f'no model: pass --model <path to the MLX repo> or set {MODEL_ENV}')
    if not 1 <= args.port <= 65535:
        parser.error('--port must be 1..65535')
    origins = [o.rstrip('/') for o in args.origins] if args.origins else list(DEFAULT_ORIGINS)
    for o in origins:
        if urlsplit(o).scheme not in ('http', 'https') or not urlsplit(o).netloc:
            parser.error(f'--origin must look like http://host:port, got {o!r}')
    args.origins = origins
    return args


def wait_for_engine(worker: EngineWorker, model_dir: str) -> None:
    """Wait for the engine thread's load; on failure print one line and exit 1."""
    while not worker.ready.wait(0.5):
        pass
    if worker.load_error is not None:
        e = worker.load_error
        print(f'error: could not load {model_dir}: {type(e).__name__}: {_first_line(str(e))}', file=sys.stderr)
        raise SystemExit(1)


def main(argv: Optional[list[str]] = None) -> None:
    args = parse_args(argv)
    model_dir = os.path.realpath(os.path.expanduser(args.model))
    check_model_dir(model_dir)
    worker = EngineWorker(factory=lambda: load_engine(model_dir))
    # make_server binds before it starts the engine thread, so a busy port fails before the slow model load.
    runs_dir = os.path.abspath(os.path.expanduser(args.runs)) if args.runs else DEFAULT_RUNS_DIR
    srv = make_server(port=args.port, origins=args.origins, model_name=os.path.basename(model_dir), worker=worker,
                      runs_dir=runs_dir)
    try:
        _stderr_log(f'loading {model_dir} ...')
        wait_for_engine(worker, model_dir)
        _stderr_log(f'serving {srv.model_name} on http://{HOST}:{srv.server_address[1]} '
                    f'for {", ".join(args.origins)}')
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        srv.server_close()


if __name__ == '__main__':
    main()
