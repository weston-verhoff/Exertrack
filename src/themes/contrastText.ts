import { contrastRatio } from '../utils/themeContrast';

/** Pick the WCAG AA text color with the higher contrast on an opaque chart fill. */
export function contrastTextOn(background: string): { color: 'black' | 'white'; ratio: number } | null {
  const black = contrastRatio('#000000', background);
  const white = contrastRatio('#FFFFFF', background);
  if (black === null || white === null) return null;
  const choice = black >= white ? { color: 'black' as const, ratio: black } : { color: 'white' as const, ratio: white };
  return choice.ratio >= 4.5 ? choice : null;
}
