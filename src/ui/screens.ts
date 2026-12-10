import { TEXT } from './text';

export type Screen = 'title' | 'intro' | 'playing' | 'paused' | 'dead' | 'summary' | 'options';
export type ScreenEvent =
  | 'newGame'
  | 'continue'
  | 'start'
  | 'esc'
  | 'resume'
  | 'died'
  | 'anyKey'
  | 'levelComplete'
  | 'options'
  | 'back';

/** The screen after `ev`; any pair not listed stays where it is. `optionsFrom` is where the options screen was opened. */
export function nextScreen(s: Screen, ev: ScreenEvent, optionsFrom?: 'title' | 'paused'): Screen {
  switch (s) {
    case 'title':
      return ev === 'newGame' ? 'intro' : ev === 'continue' ? 'playing' : ev === 'options' ? 'options' : s;
    case 'intro':
      return ev === 'start' || ev === 'anyKey' ? 'playing' : s;
    case 'playing':
      return ev === 'esc' ? 'paused' : ev === 'died' ? 'dead' : ev === 'levelComplete' ? 'summary' : s;
    case 'paused':
      return ev === 'resume' || ev === 'esc' ? 'playing' : ev === 'options' ? 'options' : ev === 'back' ? 'title' : s;
    case 'dead':
    case 'summary':
      return ev === 'anyKey' ? 'playing' : s;
    case 'options':
      return ev === 'back' || ev === 'esc' ? (optionsFrom ?? 'title') : s;
  }
}

export interface MenuItem {
  id: 'newGame' | 'continue' | 'options' | 'preview';
  label: string;
  enabled: boolean;
  note?: string;
}

/** Title menu: Continue only with a save; Preview is shown disabled. */
export function menuItems(hasSave: boolean): MenuItem[] {
  const items: MenuItem[] = [{ id: 'newGame', label: TEXT.newGame, enabled: true }];
  if (hasSave) items.push({ id: 'continue', label: TEXT.continue, enabled: true });
  items.push(
    { id: 'options', label: TEXT.options, enabled: true },
    { id: 'preview', label: TEXT.preview, enabled: false, note: TEXT.comingSoon },
  );
  return items;
}
