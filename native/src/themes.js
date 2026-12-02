/* The theme packages (the owner, 2026-11-28: "take a stab at creating a few
 * totally different theme packages/templates for the app").
 *
 * A theme is a whole look, not a recolour: its palette, how round its corners
 * are, and its typeface. Everything else — spacing, the type scale, motion —
 * is the app's and stays put, which is what lets one switch change the look
 * without any screen knowing a theme exists (theme.js applies it).
 *
 *   night    the default since 2026-12-01: a blue-black page, mint accent,
 *            big soft corners, flat controls (the flashcard design the owner
 *            picked off a canvas, applied to the whole app).
 *   classic  the app as it was: Inter, rounded, gold on ink-blue at night and
 *            navy on paper by day. The only one with a light and a dark.
 *   paper    the exercise book: PT Serif on cream, corners cut, navy ink.
 *   aurora   a violet night, lavender accent, everything round.
 *   mono     black and white, square; colour only for right and wrong.
 *   metro    the Moscow metro's poster (the owner, 2026-11-29: "Try Metro…
 *            I want to see what it looks like in a full app setup"). The one
 *            theme that is more than palette, corners and face: it carries a
 *            `look` (theme.js), which the primitives and three screens read —
 *            flat outlined slabs, labels in capitals, a black header and tab
 *            bar, and the path drawn as a metro map (screens/MetroMap.js),
 *            a line a chapter, a station a lesson, a transfer a side quest.
 *
 * A theme with a `scheme` is that scheme whatever Dark mode says; classic has
 * none and follows the switch. Palettes live in core/palette.js, where
 * tools/contrast.js audits every one on the same pairs.
 *
 * To add one: a palette there (and its name in contrast.js's list), an entry
 * here. A radius scale needs md ≥ 4 (a segment is drawn at md − 3). A face
 * must be a key of FACES in theme.js, with its files bundled. */

import { light, dark, paper, aurora, mono, metro, night } from "@core/palette";

/* Night since 2026-12-01: the look the owner chose off the design canvas. A
   phone that never chose a theme (the key is only kept for a non-default one,
   appearance.js) takes it; one that chose another keeps its choice. */
export const DEFAULT_THEME = "night";

export const THEMES = [
  /* Design A's shapes in design C's colours: big soft corners, flat controls
     with no lip under them, one accent. */
  { id: "night", name: "Night", scheme: "dark", palettes: { light: night, dark: night },
    radius: { sm: 10, md: 16, lg: 22, xl: 28 }, swatch: [night.bg, night.brand, night.info],
    // The home screen is "today first" (screens/Today.js); the path is its Map.
    // `bare`: no outlines on cards or controls. `pill`: capsule buttons.
    // `tabs: "icons"`: the tab bar is icons, the current one in a tinted pill.
    look: { flat: true, path: "today", bare: true, pill: true, tabs: "icons" } },
  { id: "classic", name: "Classic", palettes: { light, dark }, swatch: [dark.bg, dark.brand, light.bg] },
  { id: "paper", name: "Paper", scheme: "light", palettes: { light: paper, dark: paper },
    radius: { sm: 4, md: 6, lg: 8, xl: 10 }, face: "serif", swatch: [paper.bg, paper.brand, paper.pen] },
  { id: "aurora", name: "Aurora", scheme: "dark", palettes: { light: aurora, dark: aurora },
    radius: { sm: 12, md: 18, lg: 24, xl: 30 }, swatch: [aurora.bg, aurora.brand, aurora.good] },
  { id: "mono", name: "Mono", scheme: "dark", palettes: { light: mono, dark: mono },
    radius: { sm: 2, md: 4, lg: 6, xl: 8 }, swatch: [mono.bg, mono.brand, mono.surface3] },
  { id: "metro", name: "Metro", scheme: "light", palettes: { light: metro, dark: metro },
    // Rounded since the owner's first look ("round out metro a little bit
    // more to make it look a little less harsh… Cleaner buttons").
    radius: { sm: 8, md: 14, lg: 18, xl: 22 }, swatch: [metro.bg, metro.pen, metro.ink],
    look: {
      flat: true,                 // no lip under a control: a soft slab, a hairline round a pale one
      path: "metro",              // the path is the metro map
      tabs: "text",               // the tab bar is words, the current one underlined
      // The header and tab bar, which are not the page's colours.
      chrome: { bg: "#26221C", ink: "#F1E7D3", ink2: "#D9CFBA", ink3: "#A69C88", line: "#26221C", accent: metro.pen },
      // A line a chapter, in the Moscow metro's own order of colours.
      lines: ["#D62B1F", "#2C8F3C", "#1F4FA8", "#2E9BD6", "#7A4A2B", "#E27A19", "#8E3A8E", "#D6A300", "#7D7D7D", "#6FA22E"],
    } },
];

export const themeById = (id) => THEMES.find((t) => t.id === id) || THEMES[0];
