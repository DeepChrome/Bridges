/* The two palettes, shared by the phone (native/src/theme.js) and the desktop
 * (desktop/src/renderer/theme.js), so one colour cannot drift between them.
 * tools/contrast.js reads this file: every foreground clears its minimum
 * against the surface it sits on, and the frozen web app's CSS carries the
 * same values. Change a value here, run the audit, and solve for the value
 * rather than nudging it (§31).
 *
 * The exercise book (2026-10-01): ink on plain paper in the light, and at
 * night an ink-dark blue with chalk-white text and a lamp-gold accent. */

export const light = {
  bg: "#F5F5F2", surface: "#FFFFFF", surface2: "#ECECE8", surface3: "#DCDCD6",
  /* On the paper's own hue (60°): the inks the skin had were faintly blue,
     and a page whose text and ground sit on different undertones looks
     slightly off without anyone saying why (tools/contrast.js, §31). */
  ink: "#1D1D1A", ink2: "#45453F", ink3: "#60605A",
  line: "#CFCFC9", lineSoft: "#E6E6E1",
  brand: "#233A8B", brandInk: "#1E327B", brandBg: "#E6EAF5", brandDim: "#18296A",
  good: "#2B7A4C", goodBg: "#E2F1E7", goodDim: "#21623C",
  bad: "#C42B3B", badBg: "#FAE5E7", badDim: "#A11F2E",
  info: "#2F5F9A", infoBg: "#E4ECF6",
  /* The middle of the familiarity ring's red → amber → green (2026-09-23).
     A stroke, never text; audited at the accent minimum against the page. */
  warn: "#986809",
  brandOn: "#FFFFFF", goodOn: "#FFFFFF", badOn: "#FFFFFF",
  pen: "#C42B3B",        // the teacher's red pen: the mark out of five
  /* Two more hues for the home's four tiles (2026-12-03): a lesson brand, a
     review info, the grammar violet, the listening coral. Icon on its disc. */
  violet: "#5B3FA8", violetBg: "#ECE6F7", coral: "#A84A2C", coralBg: "#F8E6DF",
};

export const dark = {
  bg: "#12151D", surface: "#1A1E28", surface2: "#232835", surface3: "#2E3443",
  ink: "#F0F1F4", ink2: "#C8CBD4", ink3: "#A2A7B5",
  line: "#363C4C", lineSoft: "#262B37",
  brand: "#F2C14E", brandInk: "#F5CD6B", brandBg: "#2D291D", brandDim: "#C89A2E",
  good: "#7FD3A0", goodBg: "#17302A", goodDim: "#5FB585",
  bad: "#F28B96", badBg: "#3A1F25", badDim: "#D46E79",
  info: "#8DB8EE", infoBg: "#1C2A40",
  warn: "#E8B44A",
  brandOn: "#12151D", goodOn: "#12151D", badOn: "#12151D",
  pen: "#F28B96",
  violet: "#B9A2F0", violetBg: "#272236", coral: "#F0907A", coralBg: "#33221E",
};

/* The theme packages' palettes (2026-11-28, native/src/themes.js): each a
   whole look of its own rather than a light or dark half of the classic one.
   Audited by tools/contrast.js on the same pairs; the frozen web app carries
   none of them.

   Paper: the exercise book again — cream paper, navy ink, the red pen. */
export const paper = {
  bg: "#F4EEDF", surface: "#FBF7EC", surface2: "#EAE2CE", surface3: "#D8CEB5",
  ink: "#2A2418", ink2: "#4A4232", ink3: "#5F5642",
  line: "#CFC4A8", lineSoft: "#E3DAC4",
  brand: "#1F3A7A", brandInk: "#1B3268", brandBg: "#DFE3EE", brandDim: "#142757",
  good: "#2A6639", goodBg: "#DFEBD9", goodDim: "#1F5230",
  bad: "#B3261E", badBg: "#F6DFD9", badDim: "#8F1C16",
  info: "#2F5D8C", infoBg: "#DCE6EE",
  warn: "#8F6200",
  brandOn: "#FFFFFF", goodOn: "#FFFFFF", badOn: "#FFFFFF",
  pen: "#B3261E",
  violet: "#5B3FA8", violetBg: "#ECE6F7", coral: "#A84A2C", coralBg: "#F8E6DF",
};

/* Aurora: a violet night with a lavender accent, everything rounded. */
export const aurora = {
  bg: "#14101F", surface: "#1D1830", surface2: "#29223F", surface3: "#382F54",
  ink: "#F2EFFA", ink2: "#CEC8E0", ink3: "#A9A1C2",
  line: "#40375E", lineSoft: "#2B2443",
  brand: "#B9A3FF", brandInk: "#CBBAFF", brandBg: "#2C2450", brandDim: "#8F78DB",
  good: "#7FDCA4", goodBg: "#17332A", goodDim: "#5DB884",
  bad: "#FF8FA0", badBg: "#3D1E2A", badDim: "#D96F80",
  info: "#84C6F5", infoBg: "#1B2E45",
  warn: "#EDBB55",
  brandOn: "#14101F", goodOn: "#14101F", badOn: "#14101F",
  pen: "#FF8FA0",
  violet: "#D0BCFF", violetBg: "#2E2647", coral: "#F7A08A", coralBg: "#3A2526",
};

/* Mono: black and white, square, nothing coloured but right and wrong. */
export const mono = {
  bg: "#000000", surface: "#0E0E0E", surface2: "#1A1A1A", surface3: "#2A2A2A",
  ink: "#FFFFFF", ink2: "#D0D0D0", ink3: "#A0A0A0",
  line: "#333333", lineSoft: "#1F1F1F",
  brand: "#FFFFFF", brandInk: "#FFFFFF", brandBg: "#242424", brandDim: "#BDBDBD",
  good: "#6EE7A0", goodBg: "#0F2A1B", goodDim: "#4CC27F",
  bad: "#FF7A85", badBg: "#33141A", badDim: "#D95C68",
  info: "#7DB8FF", infoBg: "#12233A",
  warn: "#F0B840",
  brandOn: "#000000", goodOn: "#000000", badOn: "#000000",
  pen: "#FF7A85",
  violet: "#C4B0FF", violetBg: "#221D33", coral: "#FF9C85", coralBg: "#331D18",
};

/* **Night** (the owner, 2026-12-01, choosing from three flashcard designs on a
   canvas: "I like the simplicity of A… but the color scheme of C"): a blue-
   black page, cards a step lighter, one mint accent that is also "right",
   blue for links and what is new, amber and coral for the other two grades.
   The colours are design C's; themes.js gives it A's shapes.

   The mint lasted a day (2026-12-02: "I really like the old color scheme with
   the dark/yellowish that we used compare to this green"). Night keeps its
   shapes and layouts and wears the classic dark's colours: the ink-dark blue
   and the lamp-gold accent, green only for "right". */
export const night = { ...dark, line: "#2B3140" };   // a quieter hairline: Night draws places by their fill

export const palette = (scheme) => (scheme === "dark" ? dark : light);

/* Metro: the Moscow metro's poster — cream paper, black ink, the red line.
   The brand is the ink itself (a primary button is a black slab); red is the
   pen, the links and what the Metro theme draws for itself (themes.js look). */
export const metro = {
  bg: "#F1E7D3", surface: "#FAF3E3", surface2: "#E7DBC2", surface3: "#D3C5A6",
  ink: "#171512", ink2: "#3D372C", ink3: "#5A513E",
  line: "#C9BC9E", lineSoft: "#DFD3B8",
  brand: "#2B2620", brandInk: "#B3221A", brandBg: "#F5D9CE", brandDim: "#171512",
  good: "#1F6A38", goodBg: "#DCEAD3", goodDim: "#174F2A",
  bad: "#B3261E", badBg: "#F6DCD4", badDim: "#8F1C16",
  info: "#1F4FA8", infoBg: "#DAE2F2",
  warn: "#8F6200",
  brandOn: "#F1E7D3", goodOn: "#FFFFFF", badOn: "#FFFFFF",
  pen: "#D62B1F",
  violet: "#563A9E", violetBg: "#E9DFF2", coral: "#9E3F22", coralBg: "#F5DCCF",
};
