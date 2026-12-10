import type { WeaponId } from '../sim/types';

/**
 * Small one-colour icons for the HUD, drawn from pixel maps: `#` is the icon's colour, `+` a darker shade of it
 * (grips, stocks, the shadow side), `.` nothing. The HUD picks the colour, so an icon carries only its shape.
 */
export interface Icon {
  w: number;
  h: number;
  /** 0 nothing, 1 colour, 2 shade; w * h. */
  px: Uint8Array;
}

function icon(rows: readonly string[]): Icon {
  const w = rows[0]!.length;
  const px = new Uint8Array(w * rows.length);
  rows.forEach((row, y) => {
    if (row.length !== w) throw new Error(`icon row ${y} is ${row.length} wide, not ${w}`);
    for (let x = 0; x < w; x++) px[y * w + x] = row[x] === '#' ? 1 : row[x] === '+' ? 2 : 0;
  });
  return { w, h: rows.length, px };
}

/**
 * The four weapons as left-to-right side profiles, muzzle to the right, all 9 rows high on one baseline. The knife
 * is a fighting knife with a short guard; the pistol a service semi-automatic; the light MG after the MP 44 (curved
 * magazine, hooded front sight, wooden stock); the heavy MG after the MG 42 (slotted jacket, muzzle cone, folded
 * bipod, fishtail stock), like the first-person art. No markings.
 */
export const WEAPON_ICONS: Readonly<Record<WeaponId, Icon>> = {
  knife: icon([
    '................',
    '................',
    '.....#..........',
    '+++++###########',
    '+++++##########.',
    '+++++########...',
    '.....#..........',
    '................',
    '................',
  ]),
  pistol: icon([
    '..............',
    '.############.',
    '.#############',
    '.#############',
    '.++++###......',
    '.++++.#.#.....',
    '++++..###.....',
    '++++..........',
    '++++..........',
  ]),
  lmg: icon([
    '..............................',
    '...........#..............#...',
    '++++++...######..........###..',
    '+++++++################...#...',
    '++++++++######################',
    '++++++.+#########.............',
    '.......++.###.................',
    '......++...###................',
    '......++....###...............',
  ]),
  hmg: icon([
    '......................................',
    '...........####...................#...',
    '++......############################..',
    '++++++######.##.##.##.##.##.##.##.####',
    '++++++##############################..',
    '++.....++###.......++.................',
    '.......++............++++++++++++.....',
    '......++..............................',
    '......................................',
  ]),
};

/** Health: a drop, long-necked like the medkit's mark (never a cross). */
export const DROP_ICON = icon([
  '..#..',
  '..#..',
  '.###.',
  '.###.',
  '#####',
  '###+#',
  '.###.',
]);

/** Ammo: one cartridge standing up, the bullet in the shade colour. */
export const CARTRIDGE_ICON = icon([
  '.+.',
  '+++',
  '+++',
  '###',
  '###',
  '###',
  '###',
  '###',
]);

/**
 * A key lying on its side, 15 x 5: a small solid bow with a one-pixel hole on the left, a long shaft (two thirds of
 * the icon) and two bits hanging from its far end in the shade colour, the shaft's tip running one pixel past them.
 */
export const KEY_ICON = icon([
  '.###...........',
  '#####..........',
  '##.############',
  '#####.....++.+.',
  '.###......++.+.',
]);

/** The weapon keys 1 to 4 as 3 x 5 digits, in slot order. */
export const SLOT_DIGITS: readonly Icon[] = [
  icon(['.#.', '##.', '.#.', '.#.', '###']),
  icon(['##.', '..#', '.#.', '#..', '###']),
  icon(['##.', '..#', '.#.', '..#', '##.']),
  icon(['#.#', '#.#', '###', '..#', '..#']),
];
