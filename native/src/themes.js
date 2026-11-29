/* The theme packages (the owner, 2026-11-28: "take a stab at creating a few
 * totally different theme packages/templates for the app").
 *
 * A theme is a whole look, not a recolour: its palette, how round its corners
 * are, and its typeface. Everything else — spacing, the type scale, motion —
 * is the app's and stays put, which is what lets one switch change the look
 * without any screen knowing a theme exists (theme.js applies it).
 *
 *   classic  the app as it was: Inter, rounded, gold on ink-blue at night and
 *            navy on paper by day. The only one with a light and a dark.
 *   paper    the exercise book: PT Serif on cream, corners cut, navy ink.
 *   aurora   a violet night, lavender accent, everything round.
 *   mono     black and white, square; colour only for right and wrong.
 *
 * A theme with a `scheme` is that scheme whatever Dark mode says; classic has
 * none and follows the switch. Palettes live in core/palette.js, where
 * tools/contrast.js audits every one on the same pairs.
 *
 * To add one: a palette there (and its name in contrast.js's list), an entry
 * here. A radius scale needs md ≥ 4 (a segment is drawn at md − 3). A face
 * must be a key of FACES in theme.js, with its files bundled. */

import { light, dark, paper, aurora, mono } from "@core/palette";

export const DEFAULT_THEME = "classic";

export const THEMES = [
  { id: "classic", name: "Classic", palettes: { light, dark }, swatch: [dark.bg, dark.brand, light.bg] },
  { id: "paper", name: "Paper", scheme: "light", palettes: { light: paper, dark: paper },
    radius: { sm: 4, md: 6, lg: 8, xl: 10 }, face: "serif", swatch: [paper.bg, paper.brand, paper.pen] },
  { id: "aurora", name: "Aurora", scheme: "dark", palettes: { light: aurora, dark: aurora },
    radius: { sm: 12, md: 18, lg: 24, xl: 30 }, swatch: [aurora.bg, aurora.brand, aurora.good] },
  { id: "mono", name: "Mono", scheme: "dark", palettes: { light: mono, dark: mono },
    radius: { sm: 2, md: 4, lg: 6, xl: 8 }, swatch: [mono.bg, mono.brand, mono.surface3] },
];

export const themeById = (id) => THEMES.find((t) => t.id === id) || THEMES[0];
