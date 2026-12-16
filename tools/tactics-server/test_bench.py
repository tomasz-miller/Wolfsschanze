"""Tests for the decision benchmark. Run from the repo root:

    python3 -m unittest tools/tactics-server/test_bench.py

A fake engine and a fake clock stand in for the model, so no mlx is imported and no model is needed.
"""
import io
import json
import os
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bench  # noqa: E402

ANSWER = {
    'answers': {
        'order': {'type': 'choice', 'choice': 'push', 'probabilities': {'hold': 0.25, 'push': 0.75}, 'confidence': 0.5},
        'aggression': {'type': 'score', 'score': 0.8, 'legend': {'0': 'Low.', '1': 'Mid.', '2': 'High.'},
                       'probabilities': {'0': 0.3, '1': 0.6, '2': 0.1}, 'confidence': 0.2},
    },
    'usage': {'input_tokens': 10, 'output_tokens': 0},
}


class FakeClock:
    def __init__(self):
        self.now = 100.0

    def __call__(self):
        return self.now


class FakeEngine:
    """Answers ANSWER with `input_tokens` from the state's `tokens`; each decide takes `state['secs']` on the clock."""

    def __init__(self, clock=None):
        self.clock = clock
        self.calls = []

    def decide(self, state, questions):
        self.calls.append(state['name'])
        if self.clock is not None:
            self.clock.now += state.get('secs', 1.0)
        return {**ANSWER, 'usage': {'input_tokens': state.get('tokens', 10), 'output_tokens': 0}}


def fixture(name, **state):
    return (f'{name}.json', {'state': {'name': name, **state}, 'questions': {}})


def write_fixtures(directory, names):
    for name in names:
        with open(os.path.join(directory, f'{name}.json'), 'w') as f:
            json.dump({'state': {'name': name}, 'questions': {}}, f)


def model_repo(tmp, name='bison-1-MLX-4bit'):
    repo = os.path.join(tmp, name)
    os.makedirs(os.path.join(repo, 'engine'))
    with open(os.path.join(repo, 'engine', 'engine_mlx.py'), 'w') as f:
        f.write('')
    return repo


class StatsTest(unittest.TestCase):
    def test_p95_is_nearest_rank(self):
        self.assertEqual(bench.p95([3.0]), 3.0)
        self.assertEqual(bench.p95([float(i) for i in range(1, 21)]), 19.0)  # rank ceil(0.95 * 20) = 19
        self.assertEqual(bench.p95([float(i) for i in range(1, 11)]), 10.0)  # rank ceil(9.5) = 10
        self.assertEqual(bench.p95([float(i) for i in range(100, 0, -1)]), 95.0)  # unsorted input
        with self.assertRaises(ValueError):
            bench.p95([])

    def test_summarize_a_known_list(self):
        times = [i / 10 for i in (7, 1, 20, 3, 12, 5, 19, 2, 15, 4, 11, 6, 18, 8, 14, 9, 17, 10, 16, 13)]
        s = bench.summarize(times, [100, 200, 300])
        self.assertEqual(s['n'], 20)
        self.assertAlmostEqual(s['median_s'], 1.05)
        self.assertAlmostEqual(s['p95_s'], 1.9)
        self.assertAlmostEqual(s['min_s'], 0.1)
        self.assertAlmostEqual(s['max_s'], 2.0)
        self.assertAlmostEqual(s['mean_input_tokens'], 200.0)

    def test_summarize_without_token_counts(self):
        self.assertIsNone(bench.summarize([1.0, 2.0], [])['mean_input_tokens'])

    def test_top_answers_take_the_most_probable_option(self):
        self.assertEqual(bench.top_answers(ANSWER), {'order': ('push', 0.75), 'aggression': ('1', 0.6)})


class RunTest(unittest.TestCase):
    def test_cycles_through_the_fixtures_in_order_after_one_warmup(self):
        engine = FakeEngine()
        fixtures = [fixture('a'), fixture('b'), fixture('c')]
        result = bench.run(engine, fixtures, 7, clock=FakeClock())
        self.assertEqual(engine.calls, ['a', 'a', 'b', 'c', 'a', 'b', 'c', 'a'])
        self.assertEqual(len(result['times']), 7)

    def test_warmup_is_not_timed_or_counted(self):
        clock = FakeClock()
        engine = FakeEngine(clock)
        # The warmup runs fixture a, which takes 30 s; every timed decision takes its own fixture's time.
        fixtures = [fixture('a', secs=30.0, tokens=500), fixture('b', secs=2.0, tokens=700)]
        result = bench.run(engine, fixtures, 4, clock=clock)
        self.assertEqual(len(engine.calls), 5)
        self.assertEqual(result['times'], [30.0, 2.0, 30.0, 2.0])
        self.assertEqual(result['tokens'], [500, 700, 500, 700])
        clock2 = FakeClock()
        fast_first = [fixture('a', secs=1.0), fixture('b', secs=1.0)]
        self.assertEqual(bench.run(FakeEngine(clock2), fast_first, 3, clock=clock2)['times'], [1.0, 1.0, 1.0])

    def test_first_answer_is_the_first_fixture_timed(self):
        result = bench.run(FakeEngine(), [fixture('a'), fixture('b')], 2, clock=FakeClock())
        self.assertEqual(result['first'][0], 'a.json')
        self.assertEqual(result['first'][1]['answers']['order']['choice'], 'push')


class FixturesTest(unittest.TestCase):
    def test_loads_json_files_in_sorted_order(self):
        with tempfile.TemporaryDirectory() as tmp:
            write_fixtures(tmp, ['pair-heard', 'lone-chase', 'pair-alarm'])
            with open(os.path.join(tmp, 'notes.txt'), 'w') as f:
                f.write('not a fixture')
            names = [name for name, _ in bench.load_fixtures(tmp)]
        self.assertEqual(names, ['lone-chase.json', 'pair-alarm.json', 'pair-heard.json'])

    def test_the_committed_fixtures_are_game_requests(self):
        fixtures = bench.load_fixtures(bench.FIXTURES_DIR)
        self.assertEqual([n for n, _ in fixtures], ['lone-chase.json', 'pair-alarm.json', 'pair-heard.json'])
        for _, req in fixtures:
            self.assertEqual(set(req), {'state', 'questions'})
            self.assertEqual(set(req['questions']), {'order', 'aggression'})


class CliTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.repo = model_repo(self.tmp.name)
        self.fixtures = os.path.join(self.tmp.name, 'fixtures')
        os.makedirs(self.fixtures)
        write_fixtures(self.fixtures, ['a', 'b'])

    def main(self, argv, engine=None, load_error=None):
        def load(model_dir):
            if load_error is not None:
                raise load_error
            return engine or FakeEngine()
        with mock.patch.object(bench.server, 'load_engine', side_effect=load) as loader, \
                mock.patch('sys.stdout', new_callable=io.StringIO) as out, \
                mock.patch('sys.stderr', new_callable=io.StringIO) as err:
            try:
                bench.main(argv)
                code = 0
            except SystemExit as e:
                code = e.code
        return code, out.getvalue(), err.getvalue(), loader

    def test_bench_module_does_not_import_mlx(self):
        self.assertNotIn('mlx', sys.modules)
        self.assertNotIn('mlx_lm', sys.modules)

    def test_missing_fixtures_exit_2_before_loading(self):
        missing = os.path.join(self.tmp.name, 'nowhere')
        code, _, err, loader = self.main(['--model', self.repo, '--fixtures', missing])
        self.assertEqual(code, 2)
        self.assertIn('no fixtures', err)
        loader.assert_not_called()

        empty = os.path.join(self.tmp.name, 'empty')
        os.makedirs(empty)
        code, _, err, loader = self.main(['--model', self.repo, '--fixtures', empty])
        self.assertEqual(code, 2)
        self.assertIn('no fixtures', err)
        loader.assert_not_called()

    def test_missing_model_exits_2(self):
        with mock.patch.dict(os.environ, {}, clear=False):
            os.environ.pop('WOLFS_TACTICS_MODEL', None)
            code, _, err, loader = self.main(['--fixtures', self.fixtures])
        self.assertEqual(code, 2)
        self.assertIn('WOLFS_TACTICS_MODEL', err)
        loader.assert_not_called()

        code, _, err, loader = self.main(['--model', self.tmp.name, '--fixtures', self.fixtures])
        self.assertEqual(code, 2)
        self.assertIn('engine/engine_mlx.py', err)
        loader.assert_not_called()

    def test_model_defaults_to_the_env_variable(self):
        with mock.patch.dict(os.environ, {'WOLFS_TACTICS_MODEL': self.repo}):
            code, out, _, loader = self.main(['--fixtures', self.fixtures, '--n', '2'])
        self.assertEqual(code, 0)
        loader.assert_called_once_with(os.path.realpath(self.repo))
        self.assertIn('bison-1-MLX-4bit', out)

    def test_load_failure_prints_one_line_and_exits_1(self):
        code, out, err, _ = self.main(['--model', self.repo, '--fixtures', self.fixtures],
                                      load_error=RuntimeError('weights missing\nsecond line'))
        self.assertEqual(code, 1)
        self.assertEqual(out, '')
        self.assertEqual(err, f'error: could not load {os.path.realpath(self.repo)}: RuntimeError: weights missing\n')

    def test_rejects_n_below_1(self):
        code, _, _, loader = self.main(['--model', self.repo, '--fixtures', self.fixtures, '--n', '0'])
        self.assertEqual(code, 2)
        loader.assert_not_called()

    def test_text_report(self):
        code, out, _, _ = self.main(['--model', self.repo, '--fixtures', self.fixtures, '--n', '3'])
        self.assertEqual(code, 0)
        for label in ('model', 'decisions', 'median', 'p95', 'min', 'max', 'input tokens'):
            self.assertIn(label, out)
        self.assertIn('a.json: order push (0.75), aggression 1 (0.60)', out)

    def test_json_report(self):
        engine = FakeEngine()
        code, out, _, _ = self.main(['--model', self.repo, '--fixtures', self.fixtures, '--n', '5', '--json'], engine)
        self.assertEqual(code, 0)
        report = json.loads(out)
        self.assertEqual(report['model'], 'bison-1-MLX-4bit')
        self.assertEqual(report['n'], 5)
        self.assertEqual(report['warmup'], 1)
        self.assertEqual(report['fixtures'], ['a.json', 'b.json'])
        for key in ('median_s', 'p95_s', 'min_s', 'max_s'):
            self.assertIsInstance(report[key], float)
        self.assertEqual(report['mean_input_tokens'], 10.0)
        self.assertEqual(report['first'], {'fixture': 'a.json', 'order': {'choice': 'push', 'p': 0.75},
                                           'aggression': {'choice': '1', 'p': 0.6}})
        self.assertEqual(len(engine.calls), 6)


class FixtureDirsTest(unittest.TestCase):
    """AI-PROMPT final review: bench.py times both committed fixture sets, v1 (fixtures/) and v2 (fixtures-v2/)."""

    V2_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fixtures-v2')

    class AnyStateEngine:
        def __init__(self):
            self.situations = []

        def decide(self, state, questions):
            self.situations.append(state['situation'])
            return ANSWER

    def test_the_committed_v2_fixtures_are_game_requests_for_the_same_situations(self):
        v1 = bench.load_fixtures(bench.FIXTURES_DIR)
        v2 = bench.load_fixtures(self.V2_DIR)
        self.assertEqual([n for n, _ in v2], [n for n, _ in v1])
        for (_, a), (_, b) in zip(v1, v2):
            self.assertEqual(set(b), {'state', 'questions'})
            self.assertEqual(set(b['questions']), {'order', 'aggression'})
            self.assertEqual({k: v for k, v in a['state'].items() if k != 'situation'},
                             {k: v for k, v in b['state'].items() if k != 'situation'})
            self.assertNotEqual(a['state']['situation'], b['state']['situation'])

    def test_cli_runs_on_either_dir(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = model_repo(tmp)
            for directory in (bench.FIXTURES_DIR, self.V2_DIR):
                engine = self.AnyStateEngine()
                with mock.patch.object(bench.server, 'load_engine', return_value=engine), \
                        mock.patch('sys.stdout', new_callable=io.StringIO) as out:
                    bench.main(['--model', repo, '--fixtures', directory, '--n', '3', '--json'])
                result = json.loads(out.getvalue())
                self.assertEqual(result['fixtures'], ['lone-chase.json', 'pair-alarm.json', 'pair-heard.json'])
                expected = [req['state']['situation'] for _, req in bench.load_fixtures(directory)]
                self.assertEqual(engine.situations, [expected[0], *expected])


if __name__ == '__main__':
    unittest.main()
