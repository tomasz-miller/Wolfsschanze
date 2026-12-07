// Entry point: `?dev=sprites` opens the sprite sheet dev page, anything else starts the game (`?dev` with dev cheats).
import { entryFor } from './game/dev';

if (entryFor(window.location.search) === 'sprites') {
  const { showSpriteSheet } = await import('./dev/spriteSheet');
  showSpriteSheet();
} else {
  await import('./game');
}
