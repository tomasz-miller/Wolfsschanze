# Wolfsschanze

An original first-person shooter for the browser: a CPU raycaster in TypeScript, drawn on Canvas 2D, with sound from
Web Audio and no runtime dependencies. You play Roman Mielnik "Dąb", fighting through a guarded gatehouse to the lift.

![Level 1, the guard room: two guards in warm lamplight, the pistol in hand and the HUD below](docs/screenshot.png)

## Features

- 320×184 software renderer with baked wall-mounted lamps, fog, light scatter, dithering and a noir palette.
- Guards, soldiers, dogs and a boss, Hans Ratzenhuber, with sight, hearing, alarms and searches.
- Doors, keys, secret pushwalls, pickups and four weapons: knife, pistol, light and heavy machine gun.
- Synthesized sound effects, positional by distance and side.
- Deterministic, seeded simulation at a fixed 60 Hz step.
- Optional tactical AI: enemy squads can take orders from a local model server (see below).

## Play locally

Requires Node.js 24.

```bash
npm ci
npm run dev
```

Open `http://localhost:5173` and choose New Game. The mouse locks when play starts; if it does not, click the view.

| Action | Control |
| --- | --- |
| Move, strafe | W A S D |
| Turn | Mouse |
| Fire | Left click |
| Use (doors, switches, lift) | Space |
| Weapon | 1–4 or mouse wheel |
| Pause | Esc |

Dev URLs:

- `?give=all` starts with every weapon and full ammo.
- `?level=boss` plays the boss arena alone.
- `?dev` enables cheats: F1 all weapons, F2 god mode, F3 frame time, F4 tactical AI log.
- `?dev=sprites` shows every sprite frame.

Dev sessions never write the real autosave.

## Tests

```bash
npm test            # unit tests (Vitest, Node)
npm run typecheck   # tsc --noEmit
npm run build       # typecheck and production build
npm run test:e2e    # Playwright smoke test in Chromium
```

## Tactical AI server (optional)

A small local server in `tools/tactics-server` lets an on-device model choose squad orders. It listens on
`127.0.0.1` only and needs Apple Silicon. Setup and model choice are in
[`tools/tactics-server/README.md`](tools/tactics-server/README.md). Turn it on in Options → Tactical AI.

## Content

All art is drawn in code and all sound is synthesized, except the enemy death cries, which are the author's own
recordings. Bosses are satirical parodies of Third Reich figures. There are no swastikas, runes or real insignia. The
game uses no names, assets or maps from Wolfenstein 3D and is not affiliated with it.

## License

MIT, see [`LICENSE`](LICENSE). Third-party agent skill files keep their own licenses, see
[`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
