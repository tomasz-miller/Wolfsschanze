"""A/B report over the tactics server's run logs (AI-PROMPT). Python standard library only.

    python3 tools/tactics-server/report.py FILE... [--json]

Reads the JSONL files `POST /v1/log` writes (tools/tactics-server/runs/*.jsonl) and prints:

- a table of decision outcomes by prompt version x drawn order x what the squad knew of the player when it asked
  (`inSight`: `playerSeenAt` in the request state; `outOfSight`: no sight but a member has a `lastSeen`; `never`:
  neither; `unknown`: no matching decision record): n, mean score, player kills;
- an A/B section per version: n, mean score +/- 1.96 * sd / sqrt(n), mean enemy lifetime in seconds, share of enemies
  that died, player deaths the version's squads caused; the difference of means when there are exactly two versions;
  a warning for every version with fewer than MIN_N decisions;
- counts of skipped malformed lines, decisions without an outcome and outcomes without a decision.

An outcome is joined to its decision by (session, decision id). A decision record without a decision id is joined on
(session, squad, tick) = (session, outcome.squad, outcome.startTick) instead. Lines of other types (`status`, unknown)
are ignored; a line that is not JSON, not an object, or a known type in the wrong shape is skipped and counted.
"""
from __future__ import annotations

import argparse
import json
import math
import re
import statistics
import sys
from typing import Any, Iterable, NamedTuple, Optional

#: Sim ticks per second (DT = 1/60 in src/core/fixedStep.ts).
TICKS_PER_SEC = 60
#: Fewer decisions than this per version get a warning.
MIN_N = 10
#: 95% normal interval.
Z95 = 1.96
#: OrderId in the order the sim's draw walks (ORDER_IDS, src/sim/types.ts); others sort after, by name.
ORDER_IDS = ('hold', 'push', 'flank', 'ambush', 'fallBack', 'raiseAlarm')
VISIBILITIES = ('inSight', 'outOfSight', 'never', 'unknown')
KNOWN_TYPES = ('decision', 'outcome', 'lifetime', 'run')


class Records(list):
    """The records `load` kept, in file and line order; `skipped` counts the malformed lines it dropped."""

    skipped: int = 0


class Row(NamedTuple):
    version: str
    order: str
    visibility: str
    n: int
    mean_score: float
    player_kills: int


# Loading -----------------------------------------------------------------------------------------------------------

def _is_int(v: Any) -> bool:
    return type(v) is int  # A bool is an int in Python: excluded.


def _is_num(v: Any) -> bool:
    return (type(v) is int or type(v) is float) and math.isfinite(v)


def _well_formed(r: Any) -> bool:
    """Whether a record of a known type has the fields this report reads, with the right types."""
    if not isinstance(r.get('session'), str):
        return False
    kind = r['type']
    if kind == 'decision':
        e = r.get('entry')
        return isinstance(e, dict) and _is_int(e.get('squad')) and _is_int(e.get('tick'))
    if kind == 'outcome':
        o = r.get('outcome')
        return (isinstance(o, dict) and _is_int(o.get('squad')) and _is_int(o.get('startTick'))
                and isinstance(o.get('prompt'), str) and isinstance(o.get('order'), str)
                and _is_num(o.get('score')) and type(o.get('killedPlayer')) is bool)
    if kind == 'lifetime':
        lt = r.get('lifetime')
        return (isinstance(lt, dict) and _is_int(lt.get('firstContactTick')) and _is_int(lt.get('endTick'))
                and type(lt.get('died')) is bool and (lt.get('prompt') is None or isinstance(lt.get('prompt'), str)))
    o = r.get('run')
    return isinstance(o, dict) and isinstance(o.get('result'), str)


def _reject_constant(name: str) -> Any:
    raise ValueError(f'{name} is not JSON')


def load(paths: Iterable[str]) -> Records:
    """Every decision, outcome, lifetime and run record of the files, in order. Raises OSError for a file it cannot
    read. Blank lines are not counted; status and unknown types are ignored; anything else unusable counts in
    `skipped`."""
    out = Records()
    for path in paths:
        with open(path, 'rb') as f:
            for raw in f:
                if not raw.strip():
                    continue
                try:
                    r = json.loads(raw.decode('utf-8'), parse_constant=_reject_constant)
                except (UnicodeDecodeError, ValueError, RecursionError):
                    out.skipped += 1
                    continue
                if not isinstance(r, dict):
                    out.skipped += 1
                    continue
                if r.get('type') not in KNOWN_TYPES:
                    continue
                if not _well_formed(r):
                    out.skipped += 1
                    continue
                out.append(r)
    return out


# Joining -----------------------------------------------------------------------------------------------------------

def visibility(decision: Optional[dict]) -> str:
    """What the squad knew of the player when it asked, from the decision's request state."""
    if decision is None:
        return 'unknown'
    request = decision['entry'].get('request')
    state = request.get('state') if isinstance(request, dict) else None
    if not isinstance(state, dict):
        return 'unknown'
    if state.get('playerSeenAt') is not None:
        return 'inSight'
    members = state.get('members')
    if isinstance(members, list) and any(isinstance(m, dict) and m.get('lastSeen') is not None for m in members):
        return 'outOfSight'
    return 'never'


class Joined(NamedTuple):
    #: (outcome payload, its decision record or None), in record order.
    pairs: list[tuple[dict, Optional[dict]]]
    decisions_without_outcome: int
    joined_by_tick: int


def join(records: Iterable[dict]) -> Joined:
    """Pairs every outcome with its decision: by (session, decision id), else, for decision records without an id,
    by (session, squad, tick). Each decision is used at most once."""
    records = list(records)
    by_id: dict[tuple[str, str], int] = {}
    by_tick: dict[tuple[str, int, int], int] = {}
    decisions = [r for r in records if r['type'] == 'decision']
    for i, d in enumerate(decisions):
        e = d['entry']
        if isinstance(e.get('decision'), str):
            by_id.setdefault((d['session'], e['decision']), i)
        else:
            by_tick.setdefault((d['session'], e['squad'], e['tick']), i)
    used: set[int] = set()
    pairs: list[tuple[dict, Optional[dict]]] = []
    joined_by_tick = 0
    for r in records:
        if r['type'] != 'outcome':
            continue
        o = r['outcome']
        i = by_id.get((r['session'], o.get('decision'))) if isinstance(o.get('decision'), str) else None
        if i is None or i in used:
            i = by_tick.get((r['session'], o['squad'], o['startTick']))
            if i is not None and i not in used:
                joined_by_tick += 1
            else:
                i = None
        if i is not None:
            used.add(i)
        pairs.append((o, decisions[i] if i is not None else None))
    return Joined(pairs, len(decisions) - len(used), joined_by_tick)


# Statistics --------------------------------------------------------------------------------------------------------

def _version_key(v: str) -> list[Any]:
    """Natural order: v2 before v10."""
    return [(0, int(p)) if p.isdigit() else (1, p) for p in re.split(r'(\d+)', v)]


def _order_key(o: str) -> tuple[int, str]:
    return (ORDER_IDS.index(o), '') if o in ORDER_IDS else (len(ORDER_IDS), o)


def _mean(xs: list[float]) -> Optional[float]:
    return sum(xs) / len(xs) if xs else None


def _ci95(xs: list[float]) -> Optional[float]:
    return Z95 * statistics.stdev(xs) / math.sqrt(len(xs)) if len(xs) >= 2 else None


def _lifetimes(lts: list[dict]) -> dict[str, Any]:
    return {
        'enemies': len(lts),
        'meanLifetimeSec': _mean([(lt['endTick'] - lt['firstContactTick']) / TICKS_PER_SEC for lt in lts]),
        'enemyDeathShare': _mean([1.0 if lt['died'] else 0.0 for lt in lts]),
    }


def table(records: Iterable[dict]) -> list[Row]:
    """Outcomes by version x order x visibility: n, mean score and player kills, in version, order, visibility order."""
    groups: dict[tuple[str, str, str], list[dict]] = {}
    for o, d in join(records).pairs:
        groups.setdefault((o['prompt'], o['order'], visibility(d)), []).append(o)
    keys = sorted(groups, key=lambda k: (_version_key(k[0]), _order_key(k[1]), VISIBILITIES.index(k[2])))
    return [Row(v, o, vis, len(groups[(v, o, vis)]), _mean([x['score'] for x in groups[(v, o, vis)]]),
                sum(1 for x in groups[(v, o, vis)] if x['killedPlayer'])) for v, o, vis in keys]


def ab(records: Iterable[dict]) -> dict[str, dict[str, Any]]:
    """Per prompt version, in natural order: n decisions with an outcome, mean score, its 95% interval half-width
    (None below 2), the enemies whose lifetime carries the version, their mean lifetime in seconds and share that died
    (None without any), and the player deaths the version's squads caused."""
    records = list(records)
    scores: dict[str, list[float]] = {}
    kills: dict[str, int] = {}
    for r in records:
        if r['type'] == 'outcome':
            o = r['outcome']
            scores.setdefault(o['prompt'], []).append(o['score'])
            kills[o['prompt']] = kills.get(o['prompt'], 0) + (1 if o['killedPlayer'] else 0)
    lts: dict[str, list[dict]] = {}
    for r in records:
        if r['type'] == 'lifetime' and r['lifetime']['prompt'] is not None:
            lts.setdefault(r['lifetime']['prompt'], []).append(r['lifetime'])
    out: dict[str, dict[str, Any]] = {}
    for v in sorted(set(scores) | set(lts), key=_version_key):
        xs = scores.get(v, [])
        out[v] = {'n': len(xs), 'meanScore': _mean(xs), 'ci95': _ci95(xs), **_lifetimes(lts.get(v, [])),
                  'playerDeaths': kills.get(v, 0)}
    return out


def difference(ab_: dict[str, dict[str, Any]]) -> Optional[dict[str, Any]]:
    """With exactly two versions of n >= 2 each: mean score of the second minus the first, with a 95% interval
    half-width (Welch: 1.96 * sqrt(sd_a^2 / n_a + sd_b^2 / n_b)). None otherwise."""
    if len(ab_) != 2:
        return None
    (a, sa), (b, sb) = ab_.items()
    if sa['ci95'] is None or sb['ci95'] is None:
        return None
    # ci95 = Z95 * sd / sqrt(n), so sd^2 / n = (ci95 / Z95)^2.
    half = Z95 * math.sqrt((sa['ci95'] / Z95) ** 2 + (sb['ci95'] / Z95) ** 2)
    return {'a': a, 'b': b, 'meanDiff': sb['meanScore'] - sa['meanScore'], 'ci95': half}


def warnings(ab_: dict[str, dict[str, Any]]) -> list[str]:
    return [f'{v} has n={s["n"]} < {MIN_N}' for v, s in ab_.items() if s['n'] < MIN_N]


def summary(records: Iterable[dict]) -> dict[str, Any]:
    """Counts: decisions and outcomes, the join's leftovers, runs by result, and enemies whose squad never decided."""
    records = list(records)
    joined = join(records)
    runs: dict[str, int] = {'total': 0, 'died': 0, 'complete': 0, 'abandoned': 0}
    for r in records:
        if r['type'] == 'run':
            runs['total'] += 1
            runs[r['run']['result']] = runs.get(r['run']['result'], 0) + 1
    return {
        'decisions': sum(1 for r in records if r['type'] == 'decision'),
        'outcomes': len(joined.pairs),
        'decisionsWithoutOutcome': joined.decisions_without_outcome,
        'outcomesWithoutDecision': sum(1 for _, d in joined.pairs if d is None),
        'joinedByTick': joined.joined_by_tick,
        'runs': runs,
        'noPromptEnemies': _lifetimes([r['lifetime'] for r in records
                                       if r['type'] == 'lifetime' and r['lifetime']['prompt'] is None]),
    }


# Output ------------------------------------------------------------------------------------------------------------

def _f(x: Optional[float], fmt: str = '.1f', none: str = '-') -> str:
    return none if x is None else format(x, fmt)


def _pct(x: Optional[float]) -> str:
    return '-' if x is None else f'{x * 100:.0f}%'


def report_json(records: Records) -> dict[str, Any]:
    a = ab(records)
    return {
        'skipped': records.skipped,
        **summary(records),
        'table': [{'version': r.version, 'order': r.order, 'visibility': r.visibility, 'n': r.n,
                   'meanScore': r.mean_score, 'playerKills': r.player_kills} for r in table(records)],
        'ab': a,
        'difference': difference(a),
        'warnings': warnings(a),
    }


def report_text(records: Records) -> str:
    s = summary(records)
    a = ab(records)
    runs = s['runs']
    lines = [
        f'Decision outcomes: {s["outcomes"]}; runs: {runs["total"]} ('
        + ', '.join(f'{k} {v}' for k, v in runs.items() if k != 'total') + ')',
        '',
        f'{"version":<10}{"order":<12}{"visibility":<12}{"n":>5}{"mean score":>12}{"player kills":>14}',
    ]
    for r in table(records):
        lines.append(f'{r.version:<10}{r.order:<12}{r.visibility:<12}{r.n:>5}{r.mean_score:>12.1f}{r.player_kills:>14}')
    lines += ['', f'A/B by prompt version (score per decision +/- {Z95}*sd/sqrt(n); enemy lifetime from first contact):']
    for v, x in a.items():
        lines.append(f'{v:<10}n={x["n"]:<5} mean score {_f(x["meanScore"])} +/- {_f(x["ci95"], none="n/a")}'
                     f'   enemies {x["enemies"]}, mean lifetime {_f(x["meanLifetimeSec"])} s,'
                     f' died {_pct(x["enemyDeathShare"])}   player deaths {x["playerDeaths"]}')
    d = difference(a)
    if d is not None:
        lines.append(f'difference {d["b"]} - {d["a"]}: {d["meanDiff"]:.1f} +/- {d["ci95"]:.1f}')
    for w in warnings(a):
        lines.append(f'WARNING: {w} decisions, too few for a reliable comparison')
    np_ = s['noPromptEnemies']
    if np_['enemies']:
        lines.append(f'enemies whose squad never decided: {np_["enemies"]}, mean lifetime'
                     f' {_f(np_["meanLifetimeSec"])} s, died {_pct(np_["enemyDeathShare"])}')
    lines += [
        '',
        f'skipped malformed lines: {records.skipped}',
        f'decisions without outcome: {s["decisionsWithoutOutcome"]}',
        f'outcomes without decision: {s["outcomesWithoutDecision"]}',
    ]
    if s['joinedByTick']:
        lines.append(f'outcomes joined on (session, squad, tick) for want of a decision id: {s["joinedByTick"]}')
    return '\n'.join(lines) + '\n'


def parse_args(argv: Optional[list[str]] = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description='A/B report over tactics server run logs (JSONL).')
    parser.add_argument('files', nargs='+', metavar='FILE', help='run log, e.g. tools/tactics-server/runs/*.jsonl')
    parser.add_argument('--json', action='store_true', help='print the report as one JSON object')
    return parser.parse_args(argv)


def main(argv: Optional[list[str]] = None) -> None:
    args = parse_args(argv)
    try:
        records = load(args.files)
    except OSError as e:
        print(f'report: cannot read {e.filename}: {e.strerror}', file=sys.stderr)
        sys.exit(2)
    if args.json:
        print(json.dumps(report_json(records), indent=2, allow_nan=False))
    else:
        sys.stdout.write(report_text(records))


if __name__ == '__main__':
    main()
