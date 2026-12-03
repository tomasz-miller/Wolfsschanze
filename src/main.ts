// Entry point: `?dev=sprites` opens the sprite sheet dev page, anything else starts the game.
export {};

const dev = new URLSearchParams(window.location.search).get('dev');

if (dev === 'sprites') {
  const { showSpriteSheet } = await import('./dev/spriteSheet');
  showSpriteSheet();
} else {
  await import('./game');
}
