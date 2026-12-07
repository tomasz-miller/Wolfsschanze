/** Dev query flags: `?dev` (any value) enables dev codes, `?dev=sprites` also the sprite sheet. Pure: takes the search string. */
export function devFlags(search: string): { enabled: boolean; sprites: boolean } {
  const p = new URLSearchParams(search);
  return { enabled: p.has('dev'), sprites: p.get('dev') === 'sprites' };
}
