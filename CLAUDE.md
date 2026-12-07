# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

**Wolfsschanze** is an original browser FPS raycaster: TypeScript, Canvas 2D, Web Audio, and zero runtime dependencies. It is a private learning project owned by Tomasz.

- **Spec:** `~/.claude/superpowers-plans/Wolfsschanze/2026-12-03-wolfsschanze-design.md`.
- **Plan:** `~/.claude/superpowers-plans/Wolfsschanze/Wolfsschanze-M1-plan.md`.
- Spec and plan live outside the repo; never commit them.
- **Execution ledger:** `.superpowers/sdd/Wolfsschanze-M1-plan/progress.md`, git-ignored. Trust the ledger and `git log` over memory after a context reset.

## Commands

```bash
npm run dev                      # Vite dev server on :5173 (see "Dev server" below)
npm test                         # vitest run, Node environment, no jsdom
npm run typecheck                # tsc --noEmit — this IS the project's lint; no ESLint
npm run build                    # tsc --noEmit && vite build
npx vitest run tests/sim/doors.test.ts             # one file
npx vitest run tests/sim/doors.test.ts -t "door"   # tests whose name matches
BENCH=1 npx vitest run tests/render/perf.test.ts --reporter=verbose   # render benchmark, skipped otherwise
```

A step is done only when `npm test`, `npm run typecheck` and `npm run build` all exit 0. `npm run test:e2e` (Playwright) needs Chromium, about 150 MB, so ask Tomasz before `npx playwright install chromium`.

`?dev=sprites` (`http://localhost:5173/?dev=sprites`) shows every frame of the four enemy sets (guard, soldier, dog, Ratzenhuber) zoomed, on grey and dark backgrounds, and at several light levels, then the pickups, the decor (every view, the side also mirrored), then the first-person weapons.

`?give=all` (`http://localhost:5173/?give=all`) starts the game, every restart and a new episode with all four weapons and `AMMO_MAX` ammo (`src/dev/loadout.ts`, passed to the session as `devLoadout`). Such a session saves to a memory store only, so the dev loadout never reaches the real autosave. Without it a new game uses `DEFAULT_LOADOUT` (knife and pistol).

`?dev` (`http://localhost:5173/?dev`, any value but `sprites`, combinable) plays the game with dev cheats (`src/game/dev.ts`, wired in `game.ts`): F1 every weapon and `AMMO_MAX` ammo (`giveAll`), F2 toggles `player.god` (`toggleGod`), both confirmed through `MessageTracker.show` and only with a session; F3 toggles a smoothed frame-time readout (`drawFrameTime`, top-left of the view, on every screen). `devCheat(code, enabled)` maps F1–F3 to their cheat only under `?dev`, and only then are they `preventDefault`ed. A `?dev` session saves to a memory store only, like `?give=all`.

`?level=boss` (`http://localhost:5173/?level=boss`, combinable: `?level=boss&give=all`) plays the dev arena `BOSS_ARENA_LEVEL` (`src/level/levels/bossArena.ts`, picked by `src/dev/level.ts`) alone: start room with medkit, ammo and an alarm switch in its west wall, a door, Ratzenhuber's 8×7 arena with two pillars and the elevator behind him; a red alarm-only lamp near every area. It ignores the autosave and saves to a memory store only.

## Architecture

**Entry and loop.**
- `src/main.ts` only dispatches (`entryFor` in `game/dev.ts`): it loads `dev/spriteSheet.ts` for `?dev=sprites` and `game.ts` otherwise.
- `game.ts` wires input → `platform/loop.ts` → sim → audio and renderer, and owns the screen state (`ui`, see Screens below), the session and the pointer lock. Every level change (restart, next level, New Game, Continue, Quit to title) resets `FlashTracker`, `HitConfirm`, `MessageTracker`, `WinceTracker`, footsteps and the siren (`resetLevelState`). M1 plays `[TEST_LEVEL]` alone.
- **Screens** (`ui/menu.ts`, `render/screens.ts`, Task 18c). All drawn in the canvas with the 5×7 font, no DOM; `index.html` has only the canvas.
  - `ui/menu.ts` is pure: `UiState` (screen, `sel`, `optionsFrom`, `hasSave`, `options`, `since`), `uiKey(ui, code, repeat, now)` and `uiPointer(ui, x, y, click, now)` (framebuffer pixels) return `{ui, action}`; the screen comes from `nextScreen`. `layoutItems(ui)` places the items; `drawScreen` and the mouse hit test both read it.
  - Title: "WOLFSSCHANZE" at 3×, `menuItems(hasSave)` as a left-aligned column, Preview dim with its "Coming soon" note; `hasSave` is reread whenever the title opens. Pause: Resume, Options, Quit to title. Options: Brightness (`gamma`), Mouse sensitivity, Volume sliders (steps 0.05, 0.1, 0.05, clamped to `OPTION_RANGES`) and Back. Arrows up/down wrap and skip Preview; Enter/Space activate; left/right or a click on the track set a slider; Esc goes back from options and resumes from the pause. Hover selects, click activates.
  - Intro (after New Game, `TEXT.intro` word-wrapped to 280 px), death and summary (Time, Kills, Secrets from `summaryRows`) go on with any key or click, but only a fresh one (no key repeat; modifiers, Caps Lock, Fn and F-keys never count) at least `ANY_KEY_GUARD_SEC` (0.5 s) after the screen appeared; Esc on the pause waits as long, so the Esc that left the lock cannot resume.
  - `game/flow.ts` is pure: `screenChange(prev, next, action)` lists the effects of every input result in order (session new/continue/drop/restart/next, `resetLevel`, `applyOptions`, `refreshSave`, `blur`, `freeze`, `requestLock`, `exitLock`) and `lockGranted(screen)` those of a lock grant; `game.ts` only runs them.
  - The sim steps only while the screen is `playing` and the pointer is locked. Playing without the lock (refused, or resumed by Esc) draws the live frame plus `TEXT.clickToPlay`; a click asks for the lock. Losing the lock or window blur while playing pauses. Death and the summary keep the lock; title, intro, options and the pause release it. Every `requestPointerLock` failure (throw or rejected Promise) is caught. `input.onBlur()` runs whenever play starts or stops (and when the lock is granted), so nothing pressed in a menu reaches the sim; menu arrows are not game keys.
  - Colours are the HUD's (`SCREEN_BG` = the bar, `TEXT_INK` = `VALUE`, items `ICON_SELECTED`/`ICON_OWNED`/`ICON_EMPTY`, a `HUD_WARN` dash marks the selection). Title, intro and options from the title clear the frame; pause, death, summary and options from the pause darken the view rows (`SCREEN_DIM` 0.3, HUD untouched) of the frozen last world frame and draw text with a 1 px shadow. `CanvasRenderer.render` keeps that frame (before its `overlay`), `present(draw, frozen)` draws a screen over it or alone; right after play stops one more world frame is rendered, so the death or the elevator is what freezes.
  - Options load once at boot (`loadOptions(browserStore())`) and every change is applied live (`renderer.gamma`, `consumeCommand(sensitivity)`, `sink.setVolume`) and saved to the real store. Sessions are created only by New Game (`from` null, overwrites the save) and Continue (the loaded save); Quit to title drops the session and keeps the save. `sink.unlock()` runs on every keydown and click.
- **Session and autosave** (`src/game/session.ts`, `src/game/save.ts`, `src/platform/storage.ts`, R14e–g).
  - New Game runs `createSession(LEVELS, sessionStore, null, 1, {devLoadout})`, Continue the same with `loadSave(sessionStore, LEVELS.length)`; `sessionStore` (`sessionStoreFor` in `game/dev.ts`) is `browserStore()` except in a `?give=all`, `?level=boss` or `?dev` session, where it is one `memoryStore()` for the page (save and Continue both). The session owns `world`, `levelIndex` and `startLoadout` (the loadout at level entry) and parses each level once, so the renderer's bake cache survives restarts.
  - `restartLevel()`: the same level with `startLoadout`; keys, pickups, enemies and stats as at level start. `nextLevel()`: saves `{levelIndex + 1, the player's current loadout}` and starts it. Past the last level it clears the save and starts level 0 with `DEFAULT_LOADOUT` (episode done; with one level that is every completion). `levelTimeSec` = `world.tick * DT`.
  - The save (`'wolfsschanze.save.v1'`, `{version: 1, levelIndex, loadout}`) is written whenever a level is entered (boot, `nextLevel`), not on restart. `loadSave` returns null for anything invalid. Keys are per level and never saved.
  - Only `platform/storage.ts` touches `localStorage`: `browserStore()` wraps it in try/catch and falls back to memory for good after the first failure; `memoryStore()` for tests and dev sessions.
- The loop is a fixed 60 Hz step (`core/fixedStep.ts`, `DT = 1/60`, max 5 steps per frame).
- Input is read lazily on the first sim step of a frame, so frames with zero steps drop nothing. Space (`use`) is edge-triggered. Left click sets both `fire` (held, for automatic weapons) and the edge-triggered `firePressed`; single-shot weapons buffer one press that arrives during cooldown (`Player.firePending`).

**Simulation (`src/sim`, `src/level`) is deterministic and pure.**
- No DOM, `Math.random`, `Date.now` or `performance.now`. All randomness comes from the world's seeded `Rng` (mulberry32).
- `step(world, cmd)` runs one command per tick: move → pickups (`updatePickups`) → weapon (`updatePlayerWeapon`) → noise (`hearPlayerShots`, on this tick's player `shot` events) → enemies (`updateEnemies`) → alarm (`updateAlarm`) → use → doors → pushwalls.
- Side effects leave the sim only as `world.events`. Drain them **once per tick** with `takeEvents(world)` and pass the same array to every consumer (audio `routeEvents`, `FlashTracker`, `HitConfirm`).
- `hashWorld` (FNV-1a) supports the determinism tests.
- Enemy AI lives in `sim/ai`: `canSee` (cone ±60°, range 20, grid LOS that closed doors and moving pushwalls block), `findPath` (A*, 8 directions, no corner cutting, capped at 2000 expanded nodes) and `updateEnemies` (stand/patrol → alerted → chase → search → stand; after an alarm switch-off search → return → stand, or → patrol; alert partners paired at load). Enemies open unlocked doors on their path and repath at most every 0.5 s. A goal tile blocked only by solid decor (`isDecorOnlyTile`) is accepted as the last node, never crossed; a follower that the footprint stops short of it ends the walk there (`advance` returns true: a chase without sight searches, an alarm search wanders). A chaser that sees a player standing in a decor tile heads instead for the walkable 4-neighbour whose shared edge is nearest the player (`chaseGoal`, ties E, S, W, N), so a dog gets within bite range. `setState`/`startChase`/`becomeAlerted`/`activateBoss` live in `sim/ai/state.ts` so `fsm.ts`, `combat.ts` and `noise.ts` share them without an import cycle. `setState` also clears `runTo` outside runToAlarm and pain, and `wander`/`pause`/`returnHome` outside search.
- Enemy combat lives in `sim/ai/combat.ts`.
  - A guard or soldier in chase that `canSee` the player within 10 tiles, with its cooldown ready, enters `attack`: it stops, faces the player, and fires after 0.3 s (a soldier fires 3 shots 0.12 s apart). With no line of sight when a shot is due it does not fire; either way it returns to chase. The cooldown is set when the attack starts (guard 1.0–1.6 s from the rng, soldier 1.8 s).
  - Hit chance is `clamp(0.85 - 0.04·d - (player.moved ? 0.15 : 0), 0.15, 0.85)`. `Player.moved` is set by the movement step when the player actually moved this tick.
  - Dogs close to 0.9 instead of `CHASE_HOLD_DIST`, bite every 0.8 s with no miss roll, never shoot, and emit `bark` with `alert`.
  - `damageEnemy` (also used by `weapons.ts`): a kill counts once and a guard or soldier drops an `ammo` pickup; a non-lethal hit gives `pain` (0.25 s, no move or attack) with 50% chance, otherwise an unalerted, searching or alerted enemy chases at once.
  - `damagePlayer`: god mode takes no damage and emits no `hit`; at 0 health `status = 'dead'` and one `playerDied`.
- Boss 1, Hans Ratzenhuber (`sim/ai/bosses/ratzenhuber.ts`, Task 16 rulings R16a–R16h). `updateEnemies` hands every `kind: 'boss'` to `updateRatzenhuber`, outside the general FSM; his extra state is `Enemy.boss` (`BossState`: arena, `active`, `activeTick`, `dogsOwed`, `dogsReleased`).
  - Inactive he stands with his spawn facing. `activateBoss` (`sim/ai/state.ts`, once and for good, emits `alert`) runs when the player's centre tile is in his arena, he `canSee` the player, he hears a player shot (`hearShot`) or takes damage.
  - He stays in his arena (Tomasz's decision): his goal is the player's tile if it is arena floor he can reach, else the reachable arena tile nearest the player; `findPath` gets an arena filter (its optional last argument; every other caller passes none). He holds at `CHASE_HOLD_DIST` with line of sight or on his goal tile, facing the player, and always knows where the player is.
  - He shoots like a guard through `tryStartAttack`/`updateAttack`: `BOSS_PISTOL` (cooldown 0.6 s, damage 6–12), `shot` with weapon `pistol` (audio plays `enemyPistol`).
  - Dogs (`BOSS_DOGS_ALIVE` 2, `BOSS_DOG_INTERVAL` 12 s, `BOSS_DOGS_TOTAL` 6): at activation until 2 of his are alive, then one every 12 s counted in ticks from `activeTick` while fewer than 2 are alive. A dog is a normal chasing dog with `owner` = his id, the next id, on the free arena tile nearest him (walkable floor, not the player's tile, no living actor's circle on it, ties row-major); it barks and counts in `stats.enemies`. With no free tile the release waits. His dogs fight on after his death.
  - No pain; never backstabbed (`isBackstab` excludes him, even inactive). `triggerAlarm` and `switchAlarmOff` skip him. Death goes through `damageEnemy` plus one `bossDown`, no pickup. While he lives `use` on the elevator emits `exitLocked` and changes nothing.
- Noise and alarm (`sim/noise.ts`, `sim/alarm.ts`, `sim/flood.ts`, Task 13 rulings R13a–R13i, Task 13b switch-off).
  - Only player firearm `shot` events make noise (the knife emits none; enemy shots are ignored). `propagateNoise` is a 4-neighbour BFS of at most 20 steps over `isPassable` tiles; closed or closing doors block it, decor does not. It runs once per player shot, about 30 µs on an open 64×64 level.
  - A heard enemy in stand, patrol, return or search becomes alerted in the same tick, facing the shot, with `lastSeen` = shot position, and alarms its partner. Any other living enemy only takes the shot as `lastSeen`, and only while it cannot see the player.
  - When an alerted guard or soldier's reaction ends, the alarm is off and nobody is running, it may enter `runToAlarm` if a tile in front of an `A` is within 12 tiles of path. One runner at a time: shortest route, ties (lengths within `LEN_EPS`) to the lower id. It does not attack and opens doors. With the front tile free it walks past that tile's centre straight to the touch point on the face's centre line, `ALARM_TOUCH_DIST` (0.35) from the face, and arrives as soon as it is within `ALARM_TOUCH_REACH` (0.45) of the midpoint of the switch's front face, turned to face the switch (`alarmTouch`); or within `ENEMY_SWITCH_REACH` (1.2) while another actor (the player or an enemy) has its centre on the front tile, with line of sight to the front tile (`reachesAlarmSwitch`, checked before any give-up), so an enemy parked on that tile does not stop it (held 0.6 off, it stands 1.1 away head-on); it then calls `triggerAlarm` and chases. Pain only holds a runner up: it keeps `runTo` and the slot, and after `PAIN_TIME` runs on with a new path, or chases if the alarm went on meanwhile; a hit without pain does not stop it. Dying, an impossible path, a jam, or the player blocking it bodily ends the run (the slot is derived from states, runToAlarm or pain with `runTo`, so a dead runner frees it).
  - Burst: `world.playerShots` keeps the last 3 s of player shots; the alarm triggers when they add up to `BURST_SHOTS` (6) with at least one heard. A shot counts `6 / BURST_THRESHOLD[weapon]` (owner-tuned: pistol 6, lmg 16, hmg 24; stored as `weight`, omitted when 1), so 6 pistol, 16 lmg, 24 hmg or 3 pistol + 8 lmg shots are a burst (Task 15d).
  - `triggerAlarm` does nothing while the alarm is on; otherwise `alarm.active`, `alarm.tick` (tick of the latest trigger), one `alarm` event; stand, patrol, return, alerted and runToAlarm enemies switch to search and patrols end. Chase, attack and pain keep their state.
  - Switch-off (Task 13b): `use` on an `A` tile (door reach and targeting) calls `switchAlarmOff`. An active alarm that is not `alarm.locked` (unset = false; only the boss task will set it) goes off with one `alarmOff` event; otherwise nothing happens, so the player cannot raise the alarm. `playerShots` is cleared, so only later shots count towards a new burst, and a runner or a burst can raise it again.
  - On switch-off every searcher restarts as a non-alarm search (`wander`, `pause`, path dropped) with `Enemy.returnHome`; chase, attack, pain and alerted keep their state. When that search ends, a patroller gets its original route back (`Enemy.home.patrol`, kept from createWorld because the alarm empties `patrol`) and resumes it at the nearest waypoint (straight line), direction 1; any other enemy enters `return`: it walks to `home.pos` (findPath, doors, `REPATH_INTERVAL`) and stands facing `home.angle`, or stands where it is (spawn facing) if there is no path, it is stuck, or it has given way `RETURN_MAX_GIVE_WAYS` (2) times, so a head-on jam in a 1-wide corridor cannot push it back all the way. `return` counts as on duty like stand and patrol (`isOnDuty` in `sim/ai/state.ts`): sight makes it alerted (partner too), a shot alerts it, a hit makes it chase, the knife backstabs it, the alarm sends it to search. An enemy that loses the player without a switch-off still searches and stands in place.
  - Search with the alarm off: turn in place for `SEARCH_TIME`, then stand. With the alarm on: walk to `lastSeen`, then wander for good around that spot (`Enemy.wander`): random empty tiles within 8 BFS steps of it from the world rng, a 0.5–1.5 s look-around pause after each leg, path requests still rate-limited by `REPATH_INTERVAL`.
- All gameplay numbers live in `sim/tuning.ts`. Distances are in tiles: player radius 0.25, enemy radius 0.3, use range 1.0.
- Against walls the player and enemies are square bodies (half-size = radius) that clamp only against tiles newly entered. Solid decor collides by its footprint, not its tile (`sim/decorCollision.ts`): the same square stops exactly at the rectangle's face and slides along it; a body that starts overlapping may move away but not deeper. Against each other, living actors are circles (`sim/actorCollision.ts`); a move that does not deepen an existing overlap is allowed, and dead bodies never block.
- Pickups (`sim/pickups.ts`, R14b–c): the player takes a pickup within 0.5 of its centre that is of use now; each one sets `taken` and emits one `pickup` event. Medkit +25, ration +10 (cap 100, left lying at full health); ammo +8, an enemy drop its `amount` (cap `AMMO_MAX`, left lying at the cap); a new lmg/hmg is added in slot order with +10 ammo and selected through `selectWeapon` (the `select` rules, drops a buffered press); an owned one gives +10 ammo only and is left lying at the cap; keys set `player.keys`.
- Doors open in 0.5 s, stay open 4 s, and never close on an occupied tile. Pushwalls move 2 tiles at 1 tile/s. The elevator sets `status = 'complete'`, or emits `exitLocked` while a boss is alive.

**Levels.**
- A level is a text grid (legend in `level/parse.ts`: `# W S D B I P E A .`) plus an object list: lights, enemies, pickups, decor. `P` is a secret pushwall (tile `pushwall`, tex `concreteSecret`). TEST_LEVEL has an alarm switch `A` in the left room's west wall, about 4.4 tiles from the left-room guard.
- `BOSS_ARENA_LEVEL` is a dev level (not in `CAMPAIGN`) for boss 1; the real level 1 comes in Task 19.
- `Grid` copies the tiles, so the parsed level is never mutated. A restart can reuse the same `ParsedLevel`, and the renderer's bake cache is keyed by that object.
- `level/validate.ts` enforces: `NO_EXIT`, `EXIT_UNREACHABLE`, `KEY_BEHIND_OWN_DOOR`, `SECRET_UNREACHABLE`, `BOSS_ARENA_INVALID`, `PATROL_UNREACHABLE`, `DOOR_NOT_FRAMED`, `LIGHT_NOT_ON_WALL`, `DECOR_INVALID`. Its reachability floods treat a tile with solid decor as blocked, like A*; since every solid footprint stays inside its tile, that is conservative (movement collides only with the footprint). `DECOR_INVALID`: decor off an empty tile, solid decor on the tile of the player start, an enemy or boss, a pickup, a patrol waypoint or the tile in front of an alarm switch, or a solid footprint reaching out of its own tile (edges on the border allowed within `FOOTPRINT_EPS`).
- Every lamp is wall-mounted: a light sits in an empty tile `LIGHT_MOUNT_MIN` = 0.05 to `LIGHT_MOUNT_MAX` = 0.2 tiles from the face of a fixed solid tile (wall, elevator, alarmSwitch; never a door or a pushwall, which would leave the lamp hanging). `level/lightMount.ts` finds that face; TEST_LEVEL lamps hang 0.12 off their wall.

**Renderer (`src/render`).** A CPU raycaster into a 320×184 float framebuffer: 160 view rows plus 24 HUD rows (`HUD_H`). `renderView` runs in this fixed order:

1. `drawWorldGeometry`: walls, floor and ceiling, shaded by `makeShade`.
2. `drawSprites`.
3. `drawLampFixtures`: the hardware of every wall-mounted lamp.
4. `applyFogPass`: fog plus light scatter.
5. `drawLampGlows`.
6. `postProcess`: tonemap → gamma LUT → Bayer 4×4 → quantise to 20 levels → pack ABGR. There is **no sRGB encode**, by decision R8f.
7. `drawCrosshair` (only when `renderView` gets a `crosshair` input; `CanvasRenderer.crosshair` toggles it): blended straight into the packed `fb.out`, so it is never fogged, tonemapped or dithered and sits over the weapon.

Things that are easy to break:

- **Camera.** `dir = (cos a, sin a)` with **y pointing south**. `plane = (-dirY, dirX) * 0.66` is screen-right.
- **Fog depth.** Every pass that writes pixels must also write `fb.pixDist` (camera distance), or fog skips those pixels. `fb.depth` holds the per-column perpendicular wall distance and is used for the sprite depth test.
- **Wall texture flip.** Side 0 flips when `dx < 0`, side 1 flips when `dy > 0`, so textures read left to right.
- **Door plane.** The plane goes through the tile centre: `x = tx + 0.5` if both the N and S neighbours are solid, otherwise `y = ty + 0.5`. The door texture is anchored to the slab (`u - open`). Side walls of a door cell use the `doorFrame` texture.
- **Lighting** (`bake.ts`, `lighting.ts`).
  - Per-lamp visibility is baked at load: floor at SUB = 4, walls at 8 samples per face, indexed by `lightsByTile`.
  - Door jambs see only lamps on their own side of the door plane. A solid face with no bake entry gets ambient only.
  - Wall Lambert uses the full 3D direction to the lamp, so a lamp 0.12 off its own wall makes a pool of light around itself, not a floor-to-ceiling stripe.
  - At runtime only multipliers change: flicker, broken lamps, and alarm. In alarm mode the warm lamps go off and the red alarm-only lamps pulse at 0.5 Hz between 50% and 100% of their peak (`ALARM_PULSE_FLOOR`), so the alarm is dark and red but never pitch black.
  - `NOIR` holds the look constants.
- **Lamp fixtures** (`render/fixtures.ts`).
  - Warm lamp (z 0.9): wall plate, arm, bare bulb under a stepped shade. Red lamp (z 0.6): small back plate and collar that catch the lamp's own light, glass dome with guard bars (bars only within about 2.5 tiles).
  - Built from flat quads with vertical edges: world-space ones for the plate and arm, so the arm visibly leaves the wall from the side, and camera-facing boards for bulb, shade and guard, sized in wall heights on screen (a tile is 1.5 times wider than high in the framebuffer).
  - The bulb glass sits exactly at the light position, where `drawLampGlows` draws the core and halo. Glass is emissive when on and dim when off or broken; metal takes the floor light at the lamp, capped so it stays a dark shape.
  - Depth-tested per column against `fb.depth` and per pixel against `fb.spriteDepth`; writes `fb.pixDist` and `fb.spriteDepth`. Shade and guard report a depth `FIXTURE_COVER` nearer than the bulb, which hides the glow behind them; glass reports a depth just behind it.
  - A lamp with no mount (possible only in an unvalidated level) gets no fixture, only the glow.
- **Alarm switch** (`render/textures.ts`, `render/raycast.ts`). `alarmSwitch` shows the lever up; once `world.alarm.active`, `drawWorldGeometry` draws `alarmSwitchOn` (lever down) for the same tile and keeps the `SWITCH_LAMP` texels emissive, with a faint red on the one-texel ring of box around them. A lamp on the switch's own wall only grazes it, so TEST_LEVEL lights it in alarm from a red lamp on the south wall in the same corner. Both share one concrete background. The switch background draws one rng value per texel, so floor and ceiling grain for a given seed differ from builds before this change (accepted).
- **Secret wall tell** (`render/textures.ts`, `render/scrapes.ts`, `render/raycast.ts`). `P` parses to tex `concreteSecret`: a copy of `concrete` (built last, from no rng value, so no other texture changes; a test pins the hashes of the older ones) that is only darkened in a few texels: a hairline gap down both edges and a thin crack. Rows 0 and 31 are untouched and it is lit like concrete. `castRay` returns `concreteSecret` for every `pushwall` tile, so a block keeps it while moving and where it stops. `scrapeTiles(level)` (cached per `ParsedLevel`) marks the empty 4-neighbours of each pushwall with the side the wall is on; the floor loop multiplies those tiles' texels by `SCRAPE_MASKS` (thin drag lines within `SCRAPE_REACH` = 10 texels of the wall line). The marks stay after the wall has moved. Keep both delicate: wear only, no symbols.
- **Sprites** (`render/sprites.ts`).
  - Projection uses exactly the wall maths, so feet sit on the floor line (there is a test for this).
  - Lit by the floor light at the feet, clamped per colour channel to at least `SpriteDraw.minLight`, which defaults to `NOIR.minSprite` (enemies, decor); pickups pass `PICKUP_MIN_LIGHT`.
  - Drawn far to near, depth-tested per column.
  - `pickView` picks the front, side or back view from the enemy angle versus the camera.
  - `enemySpriteDraws` draws each enemy from the set of its kind (`SpriteArt`: `guard`, `soldier`, `dog`, `boss`; a kind without a set falls back to the guard set at guard height). Frame sizes differ per kind, so the world height comes from `ENEMY_SCALE` (guard 0.9, soldier 0.9, dog 0.45, boss 0.98 wall heights), chosen so a sprite pixel is about the same size for every kind; `drawSprites` anchors every sprite's bottom row on the floor line.
  - Frame priority (R12j): dead → death stage every `DEATH_FRAME_TICKS` = 8 ticks from `Enemy.deathTick` (last held), shot or bite within `ENEMY_FIRE_FRAME_TICKS` = 6 ticks of `Enemy.lastShotTick` → fire, `attack` → aim, `pain` → pain, else walk/stand; shoot, pain and death frames are front-drawn and never mirrored.
- **Pickups** (`art/items.ts`, `render/sprites.ts`, Task 15b1).
  - `buildItems()` returns one sprite per `PickupKind` (`ITEM_SIZE` holds the frame sizes); `SpriteArt.items` carries them. `PICKUP_SCALE` is the frame height at the enemies' pixel size (48 px per 0.9 wall heights).
  - `worldSpriteDraws` puts enemy draws, `pickupSpriteDraws` (every pickup with `taken === false`; an enemy ammo drop uses the `ammo` sprite) and `decorSpriteDraws` into one list for `drawSprites`, so they sort and depth-test together.
  - Readability: a pickup is lit like any sprite but with `SpriteDraw.minLight` = `PICKUP_MIN_LIGHT` (0.3) instead of `NOIR.minSprite`. No fullbright texels and no glow, so it is findable in the dark without reading as a lamp.
  - The medkit's mark is a crimson drop, never a cross. Keys use the door accent colours (`C.brass`, `C.iron`). No item uses `FLASH_INDICES`.
  - TEST_LEVEL has one pickup of each kind: medkit, ration and ammo on the left room's south wall, the brass key in its north-east corner, the lmg and the iron key in the right room, the hmg in the dark secret room.
- **Decor** (`art/decor.ts`, `render/sprites.ts`, Tasks 15b2 and 15b2b).
  - `buildDecor()` returns `front`, `side` and `back` views (`DecorViews`) for table, locker and bunk and a single sprite for the round barrel; `DECOR_SIZE` holds the frame size of each view and `decorFrames` lists them. A side frame is as wide as the face it shows (locker 14 px against 26). `SpriteArt.decor` carries the art. `DECOR_SCALE` is the frame height at the enemies' pixel size, the same for all views of a kind, so the locker is 0.956 wall heights, just over a guard and under the ceiling.
  - A decor object has an optional `facing` (N/E/S/W, where its front faces; default S, `DEFAULT_DECOR_FACING`), which picks the view and turns the footprint. `decorSpriteDraws(world, cam, decor)` picks the view with `pickView` from that facing and the angle to the camera, like an enemy: the side view is drawn with the front towards screen-right and mirrored from the other side, and views snap at 45°. The barrel is never mirrored. `FACING_ANGLE` lives in `level/facing.ts`, shared with the sim.
  - `decorSpriteDraws` reads the decor objects from `world.level.source.objects` (decor never moves) and draws solid and non-solid ones alike, as billboards with the default `NOIR.minSprite` floor: furniture sits in the room's light and does not stand out like pickups. In a dim corner it is darker than the wall behind it, because a sprite takes the floor light at its feet.
  - Only `solid` decor blocks. Movement (player and enemies) collides with its footprint: a rectangle centred on (x, y), `DECOR_FOOTPRINT` in `level/decorFootprint.ts` (front frame width × side frame width × `GUARD_SCALE / 48`, a test keeps it equal to the art), width along x for facing N/S and along y for E/W; it must stay inside its own tile (`DECOR_INVALID`). A* (`walkableTile`) and the validator treat the whole tile as blocked, except that a decor tile can be a path goal (the player may stand in it beside the footprint). Sight, sound and shots ignore decor.
  - TEST_LEVEL: barrel, table and locker (both facing S) along the left room's north wall, the locker's back 0.01 off the wall, the table free of it; a bunk facing N in its south-east corner, its back 0.01 off the south wall; a second barrel in the right room's dim north-east corner. All solid, all off the routes the tests use.
- **Crosshair and weapon aim** (`render/crosshair.ts`, `render/weaponView.ts`, `art/fpWeapons.ts`).
  - Shots are hitscans along the centre column, so the crosshair sits at (`SCREEN_W / 2`, `VIEW_H / 2`). Its gap is the weapon's projected half-spread (`crosshairGap`: pistol 3 px, lmg 6, hmg 10); the knife gets a dot.
  - `HitConfirm` is fed the tick's drained events like `FlashTracker` and shows four diagonal ticks for 0.15 s of render time after a hit on an enemy, 0.3 s and longer, thicker, brighter ticks for a kill. A hit that lands on a fading kill mark re-flashes it at full strength and keeps it a kill.
  - Firearms are held from the hip, right of and below the crosshair, and drawn by `aimedRig` with the vanishing point on the crosshair (`AIM_X`, `AIM_Y` in sprite space), so the barrel points at where the shot lands. Each exports its barrel axis (`FpWeaponFrames.axis`), the columns of its clear barrel top (`topEdge`) and its muzzle centre (`muzzle`); tests fit a line to the drawn top-edge metal pixels and check that it passes within 2 px of (160.5, 80.5), that the gun never covers the crosshair or its gap, and that no hand is near the muzzle flash. Keep sights, ribs and hands off the `topEdge` span. `drawWeaponView` centres the sprite on the bottom edge, and `AIM_X`/`AIM_Y` are derived from `FP_W`, `FP_H`, a 2x scale and 160 view rows; change `FP_SCALE` or the view height and they must follow.
  - First-person art (Task 15c): the sprite is 160x48, as wide as the view at `FP_SCALE` 2 (the tests need sprite pixel (0, 0) on screen and the sprite's side columns empty, so it cannot be wider and nothing may run off the right edge). Bare hands in four skin tones, brown leather sleeve with a knitted cuff. Knife and pistol are as approved; a test pins their screen pixels. The pistol is a service semi-automatic in the one-point `Rig`.
  - The long guns are left side profiles (`Profile`): `s` runs forward along a line through the crosshair of slope 1/3 (the top of receiver and jacket), `v` down from it, heights shrinking 20% towards the muzzle (`TAPER`); recoil slides the gun back along the line. Each is whole, butt included, about 65 to 70 sprite pixels long. The lmg is drawn after the MP 44 (rear sight block, handguard with vent holes, gas tube over the barrel, hooded front sight, long curved magazine below the receiver, raked grip, wooden stock); the hmg after the MG 42 by Tomasz's decision (jacket with six oval slots and a round hole, ringed booster and cone, sight post, raised feed cover, brass belt of separate rounds hanging on the near side, folded bipod, black stock, no wood, the only brass on the guns). The left hand holds the forend from below with its back to the eye (`SUPPORT_HAND`: knuckles, thumb, wrist, cuff, sleeve); the right hand is on the grip (`TRIGGER_HAND`) with its forearm under the stock. The material test pins metal, wood and brass ratios; the lmg magazine must stay below the barrel line.
  - Aim fit: the pistol's `Rig` is a drawing convention, not a camera (depth `d` scales by `1 - d` towards the crosshair). The top edge of every firearm has slope 1/3 and `topEdge` spans whole 3-column cycles, so the pixel fit in the aim test stays within about 1 px; change the slope, the pistol's `off`/`oy` or a top height only with that in mind.
  - Firearms have a third frame, `recover` (half recoil, no flash): `fireWindowFrame` shows `fire` for the first half of `FIRE_FRAME_TICKS` and `recover` for the second; only the flash frame gets the fire light boost. The knife has no `recover`.
- **HUD and messages** (`render/font.ts`, `render/hud.ts`, `render/messages.ts`, Task 18b). `CanvasRenderer.render` runs `renderView`, then `drawHud` and `MessageTracker.draw`; both write fixed ABGR colours straight into the packed `fb.out` after `postProcess`, so no light, fog, gamma or dither reaches them.
  - Font: 5×7 glyphs for ASCII 33–126 as hex row masks, 6 px advance, `g j p q y ,` hang one row below; "ą" (for Dąb in the intro) is the one extra glyph, an "a" with an ogonek in the descender row; other unknown characters draw a blank advance. `drawText` takes an optional scale and alpha and clips to the framebuffer; `textWidth` = 6n − 1.
  - `drawHud(fb, player, wince)` fills rows 160–183 only: a dark warm-steel bar (Tomasz's choice) under a thin line, no panels and no word labels. From the left: Dąb's portrait, health beside a crimson drop (2× number, `HUD_WARN` red below `HEALTH_WARN` = 25), ammo beside a cartridge (the shared pool, dimmed while the knife is out), the four weapon icons, the two keys (`C.brass`/`C.iron` when owned, a dim shape when not). The level name is not on the HUD.
  - Portrait (`art/portrait.ts`, 20×22, palette-indexed): bare-headed, chestnut hair with a side part, stubble, sweater under the brown leather jacket of the first-person sleeve, no insignia. One pixel map plus patches: 5 damage stages by health (`portraitStage`: 100–80, 79–60, 59–40, 39–20, 19–1; wounds add up), a wince frame per stage and a dead frame (health 0). `WinceTracker` (in `hud.ts`) is fed the drained events with the render time like `MessageTracker`; a `hit` on the player gives `WINCE_SEC` = 0.3 s of wince; `game.ts` resets it on every level change.
  - Weapon icons (`art/hudIcons.ts`, one-colour masks with a shade level; slots in `HUD_WEAPON_SLOTS`, slot order, key digit 1–4 under each): in hand `ICON_SELECTED` plus an underline, owned `ICON_OWNED`, not owned a flat `ICON_MISSING` silhouette, an owned firearm with `ammo` 0 flat `ICON_EMPTY` under an `ICON_SLASH` (never the knife). Keep `HUD_WARN`, `ICON_SLASH` and the icon colours distinct: the tests count them.
  - `MessageTracker`: `track(events, renderTime)` turns `locked` into `lockedText(key)` and `exitLocked` into `TEXT.liftLocked`; the newest message wins and the same one restarts its timer. Shown `MESSAGE_SEC` (2.5 s), fading over the last `MESSAGE_FADE_SEC` (0.5 s), centred at `MESSAGE_Y` = 24 with a 1 px shadow. `game.ts` feeds it with the last frame's render time and resets it on every level change.
- **Texture colours.** Textures and palette colours are stored 0..1, straight from 0..255, with no sRGB decode.

**Art (`src/art`).**
- Sprites are drawn in code from primitives and pixel maps onto a shared palette (`palette.ts`): at most 48 colours, index 0 transparent; the four enemy sets use 35, the items add 3 (brass, brass shadow, iron), the decor adds none, the first-person weapons add 1 (`leatherDark`, sleeve folds), the HUD portrait adds 3 (`hairLight`, `stubble`, `bruise`).
- `buildEnemyArt()` (`enemies.ts`) returns one `SpriteSet` per kind. Every set has the same shape: `views` front/side/back (frame 0 stands, the rest walk), `shoot` [aim, fire], `pain`, `death` (last = lying).
  - Guard (`guard.ts`, 32×48) and soldier (`soldier.ts`, 36×48) come from the "paper doll" (`paperdoll.ts`), which is designed in a 32×48 box and centred in a wider frame; `DollSpec.kit` picks the kit and its poses. The guard holds a pistol at the low ready (forearm forward at the belt, pistol angled down, a light row on the slide so it reads in the dark) and wears a holster. The soldier is broader, in a tan smock and banded helmet cover, with a long machine gun across the body, ammunition belts and a pack.
  - Dog (`dog.ts`, 32×24) is drawn from pixel maps plus coded legs. Its `shoot` is [snarl, bite] and no dog frame uses `FLASH_INDICES`.
  - Ratzenhuber (`ratzenhuber.ts`, 40×56) is drawn from pixel maps and primitives: greatcoat, crimson lapels, oversized cap, monocle. His cap badge is fictional: one upright key in a ring, all brass. An X or cross in a ring, or pale quarters round a dark cross, reads as real insignia at this size, so keep it a single key in one colour.
- Only the fire frames of guard, soldier and boss carry `FLASH_INDICES` pixels, painted after the outline.
- No image files and no generative-model images.

**Audio (`src/audio`).**
- SFX are synthesized: `synth.ts` holds the primitives and `sfx.ts` holds one recipe per `SfxId`.
- The one exception is enemy death. It plays Tomasz's own recordings, `dying-1.mp3` and `dying-2.mp3` (MP3, mono 44.1 kHz, VBR q2, converted from his WAVs on Tomasz's decision; the WAVs are gone). A dying dog plays his dog recordings `dog-dying-1.mp3` and `dog-dying-2.mp3` instead (kind looked up by enemy id in `routeEvents`; a missing enemy keeps the human set); its synthesized fallback is `bark`, the human cries' is `death`.
  - `samples.ts` fetches and decodes them only after `unlock()`.
  - At decode time it trims silence and normalizes the level in memory.
  - Never edit or re-encode the recordings.
  - The synthesized cry plays until the samples are decoded. Player death uses a separate synthesized grunt.
  - Add no other recorded or downloaded audio without asking.
- `routeEvents` is a pure mapping from sim event to SFX, with `gain = 1/(1+0.15·d)` and pan taken from the camera plane. `alarm` starts the siren loop; `alarmOff` stops it and plays the `switch` clunk (snap plus clunk, fixed pitches, sine/triangle only) at the player.
- Footsteps are computed in the audio layer from the distance travelled (`STEP_DISTANCE = 0.55`), not in the sim.
- `createWebAudioSink` creates no `AudioContext` until `unlock()`, which every keydown and click calls (the first is in the title menu).
- `src/audio` may use `Math.random`, but must never touch `AudioContext` or `window` at module top level, because tests import it in Node.

## Rules agreed with Tomasz

**Process.**
- Work one plan step at a time, and stop after every step for Tomasz's approval. Show: what changed and why, how it works, which acceptance criterion it covers, what to check manually, diff size, and test results.
- Execution order: 7 → 7b → 8 → 17 → 9 → 10 … 16 → 18 → 19.
- If the plan must change, stop and say so first.

**Models.**
- Implementer subagents run on **Opus 5.5 at high effort** (`model: "opus"`, `effort: "high"`).
- Hard work, such as art and look-gate reworks, tricky algorithms, or anything Opus got wrong, goes to **Fable 5.2 at medium effort** (`model: "fable"`, `effort: "medium"`).
- Use Sonnet only for genuinely simple, mechanical steps.
- Reviewers: Sonnet, or Opus for high-risk areas (marked ⚠ in the plan) and for the final whole-branch review.

**Git.**
- Commits stay local and use Conventional Commits, with **no AI attribution** (no Co-Authored-By, no "Generated with").
- No push, PR or comment without explicit approval.

**Code and tests.**
- Dev deps are pinned exactly (`typescript 7.0.2`, `vite 8.4.1`, `vitest 5.1.2`, `@playwright/test 1.65.2`). Add no dependency without asking.
- Never edit or delete an existing test to make it pass, and never disable type checking.
- Problems found outside the current step get reported (and get a Todoist task), not fixed in passing.

**Content.**
- UI and in-game text are English only.
- The hero is Roman Mielnik "Dąb". Bosses are satirical parodies of Third Reich figures.
- No swastikas, runes or real insignia, even on helmets. No names, assets or maps from Wolfenstein 3D.

**Look and sound gates.** Tomasz judges visuals and audio himself; tests cannot.
- **Look:** he rejected a guard that was too friendly, childish or corpse-like, so aim for menacing and alive, readable in noir light.
- **Sound:** he rejected an elevator sound that was a low pitch glide, so avoid low saw or square glides.
- Before showing Tomasz anything, render previews in Node into the scratchpad (never into the repo) and look at them yourself.

**Dev server.**
- Tomasz usually has `npm run dev` running on :5173. Reuse it for browser checks; do not start a second server or kill his.
- A hidden browser pane throttles `requestAnimationFrame` to about 5 fps, so timing numbers from it are meaningless.

Project skills in `.claude/skills/` (`audio-design`, `fps-shooter`, `game-ai`, `game-feel`, `level-design`, `performance-optimization`) hold domain guidance referenced by the spec.
