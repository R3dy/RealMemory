import { hash } from './hash';

/** Colours of a planet: dark, middle, light. The same project gets the same planet everywhere. */
const PALETTES: readonly (readonly [number, number, number])[] = [
  [0x3a0712, 0xc81f38, 0xffb08a],
  [0x4a1a06, 0xd9601f, 0xffd68a],
  [0x10222e, 0x3f86ab, 0xdff1f7],
  [0x261c1a, 0x9a8f86, 0xf4ead9],
  [0x3b1c08, 0xc98a2b, 0xfff0c2],
  [0x120d12, 0x5a2430, 0xe0574a],
];

export const planetColors = (name: string) => PALETTES[hash(name) % PALETTES.length];

/** The planet as a CSS background, for lists. */
export function planetFill(name: string): string {
  const [dark, mid, light] = planetColors(name).map((c) => `#${c.toString(16).padStart(6, '0')}`);
  return `radial-gradient(circle at 32% 28%, ${light}, ${mid} 34%, ${dark} 78%)`;
}
