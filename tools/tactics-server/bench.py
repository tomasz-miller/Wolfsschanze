"""Times real decisions of a tactics model on saved game requests (Task 9).

    python3 bench.py --model <MLX model repo> [--n 20] [--fixtures <dir>] [--json]

Loads the engine the way server.py does (server.load_engine), runs 1 warmup decision and then `n` timed decisions,
cycling through the fixture files (*.json, sorted by name; each a `{state, questions}` request that the game built with
buildRequest, see tests/tactics/benchFixtures.test.ts), and prints median, p95 (nearest rank), min, max, the mean
input tokens and the answer to the first fixture.

The model is loaded and every decide runs on the main thread: MLX streams are per thread, so the thread that loads the
model must run its decisions (server.py keeps both on its one engine thread for the same reason).
"""
from __future__ import annotations

import argparse
import json
import os
import statistics
import sys
import time
from typing import Any, Callable, Optional

import server

FIXTURES_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fixtures')
DEFAULT_N = 20
WARMUP = 1

Fixture = tuple[str, dict[str, Any]]


class FixturesError(Exception):
    pass


def p95(values: list[float]) -> float:
    """The 95th percentile by nearest rank: the value at rank ceil(0.95 n) of the sorted values (1-based)."""
    if not values:
        raise ValueError('p95 of no values')
    rank = (95 * len(values) + 99) // 100  # ceil(0.95 n) in integers
    return sorted(values)[rank - 1]


def summarize(times: list[float], tokens: list[int]) -> dict[str, Any]:
    """Statistics of the timed decisions (seconds) and their input token counts (None without any count)."""
    return {
        'n': len(times),
        'median_s': statistics.median(times),
        'p95_s': p95(times),
        'min_s': min(times),
        'max_s': max(times),
        'mean_input_tokens': statistics.fmean(tokens) if tokens else None,
    }


def top_answers(out: dict[str, Any]) -> dict[str, tuple[Optional[str], Optional[float]]]:
    """Per question: the answer's `choice` (for a score, the most probable level) and the top probability."""
    result: dict[str, tuple[Optional[str], Optional[float]]] = {}
    for name, answer in (out.get('answers') or {}).items():
        probs = answer.get('probabilities') or {}
        top = max(probs, key=probs.get) if probs else None
        result[name] = (answer.get('choice', top), max(probs.values()) if probs else None)
    return result


def load_fixtures(directory: str) -> list[Fixture]:
    """Every *.json request in `directory`, sorted by file name. FixturesError if there is none or one is invalid."""
    if not os.path.isdir(directory):
        raise FixturesError(f'no fixtures: {directory} is not a directory')
    names = sorted(n for n in os.listdir(directory) if n.endswith('.json'))
    if not names:
        raise FixturesError(f'no fixtures: {directory} has no *.json files')
    fixtures: list[Fixture] = []
    for name in names:
        try:
            with open(os.path.join(directory, name), encoding='utf-8') as f:
                req = json.load(f)
        except (OSError, ValueError) as e:
            raise FixturesError(f'{name}: {e}') from None
        if not isinstance(req, dict) or 'state' not in req or not isinstance(req.get('questions'), dict):
            raise FixturesError(f'{name}: not a {{state, questions}} request')
        fixtures.append((name, req))
    return fixtures


def run(engine: Any, fixtures: list[Fixture], n: int,
        clock: Callable[[], float] = time.perf_counter) -> dict[str, Any]:
    """WARMUP untimed decisions on the first fixture, then `n` timed ones cycling through `fixtures` in order."""
    for i in range(WARMUP):
        _, req = fixtures[i % len(fixtures)]
        engine.decide(req['state'], req['questions'])
    times: list[float] = []
    tokens: list[int] = []
    first: Optional[tuple[str, dict[str, Any]]] = None
    for i in range(n):
        name, req = fixtures[i % len(fixtures)]
        t0 = clock()
        out = engine.decide(req['state'], req['questions'])
        times.append(clock() - t0)
        count = (out.get('usage') or {}).get('input_tokens')
        if isinstance(count, (int, float)):
            tokens.append(count)
        if first is None:
            first = (name, out)
    return {'times': times, 'tokens': tokens, 'first': first}


def _fmt_p(p: Optional[float]) -> str:
    return 'n/a' if p is None else f'{p:.2f}'


def report(model: str, fixtures: list[Fixture], result: dict[str, Any]) -> dict[str, Any]:
    s = summarize(result['times'], result['tokens'])
    name, out = result['first']
    answers = top_answers(out)
    return {
        'model': model,
        'n': s['n'],
        'warmup': WARMUP,
        'fixtures': [f for f, _ in fixtures],
        'median_s': round(s['median_s'], 4),
        'p95_s': round(s['p95_s'], 4),
        'min_s': round(s['min_s'], 4),
        'max_s': round(s['max_s'], 4),
        'mean_input_tokens': None if s['mean_input_tokens'] is None else round(s['mean_input_tokens'], 1),
        'first': {'fixture': name, **{q: {'choice': c, 'p': p} for q, (c, p) in answers.items()}},
    }


def format_text(r: dict[str, Any]) -> str:
    tokens = 'n/a' if r['mean_input_tokens'] is None else f"{r['mean_input_tokens']:.1f} (mean)"
    first = r['first']
    answers = ', '.join(f"{q} {a['choice']} ({_fmt_p(a['p'])})" for q, a in first.items() if q != 'fixture')
    lines = [
        f"model         {r['model']}",
        f"decisions     {r['n']} timed after {r['warmup']} warmup, {len(r['fixtures'])} fixtures",
        f"median        {r['median_s']:.3f} s",
        f"p95           {r['p95_s']:.3f} s",
        f"min           {r['min_s']:.3f} s",
        f"max           {r['max_s']:.3f} s",
        f'input tokens  {tokens}',
        f"first answer  {first['fixture']}: {answers}",
    ]
    return '\n'.join(lines)


def parse_args(argv: Optional[list[str]] = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description='Time decisions of a tactics model on saved game requests.')
    parser.add_argument('--model', default=os.environ.get(server.MODEL_ENV) or None,
                        help=f'path to the MLX model repo (default: ${server.MODEL_ENV})')
    parser.add_argument('--n', type=int, default=DEFAULT_N, help=f'timed decisions (default {DEFAULT_N})')
    parser.add_argument('--fixtures', default=FIXTURES_DIR, help='directory of *.json requests (default: fixtures/)')
    parser.add_argument('--json', action='store_true', help='print the report as one JSON object')
    args = parser.parse_args(argv)
    if not args.model:
        parser.error(f'no model: pass --model <path to the MLX repo> or set {server.MODEL_ENV}')
    if args.n < 1:
        parser.error('--n must be at least 1')
    return args


def main(argv: Optional[list[str]] = None) -> None:
    args = parse_args(argv)
    try:
        fixtures = load_fixtures(args.fixtures)
    except FixturesError as e:
        print(f'error: {e}', file=sys.stderr)
        raise SystemExit(2)
    model_dir = os.path.realpath(os.path.expanduser(args.model))
    server.check_model_dir(model_dir)  # Exits 2 with a message.
    try:
        engine = server.load_engine(model_dir)
    except Exception as e:  # The same one line as server.wait_for_engine.
        print(f'error: could not load {model_dir}: {type(e).__name__}: {server._first_line(str(e))}', file=sys.stderr)
        raise SystemExit(1)
    r = report(os.path.basename(model_dir), fixtures, run(engine, fixtures, args.n))
    print(json.dumps(r) if args.json else format_text(r))


if __name__ == '__main__':
    main()
