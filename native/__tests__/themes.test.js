/* The theme packages (themes.js; the owner, 2026-11-28). A theme is a whole
 * look — palette, corners, typeface — applied through the places every screen
 * already reads, so switching one and switching back leaves nothing behind. */
import React from "react";
import { render, screen, act } from "@testing-library/react-native";
import { View } from "react-native";

import { THEMES, themeById, DEFAULT_THEME } from "../src/themes";
import { setTheme, setAppearance, resetAppearance, useScheme, loadAppearance } from "../src/appearance";
import { useTheme, radius, font, fontFiles, faceFor, palette } from "../src/theme";
import { light, dark } from "@core/palette";
import AsyncStorage from "@react-native-async-storage/async-storage";

afterEach(() => { resetAppearance(); });

function Probe() {
  const t = useTheme();
  const scheme = useScheme();
  return <View testID="probe" accessibilityLabel={`${scheme}|${t.bg}|${t.brand}`} />;
}
const probe = () => screen.getByTestId("probe").props.accessibilityLabel;

it("every theme is a whole palette, a usable radius scale and a bundled face", async () => {
  expect(THEMES.map((t) => t.id)).toEqual(expect.arrayContaining(["classic", "paper", "aurora", "mono", "metro"]));
  const keys = Object.keys(dark).sort();
  for (const th of THEMES) {
    for (const s of ["light", "dark"]) expect(Object.keys(th.palettes[s]).sort()).toEqual(keys);
    if (th.radius) {
      const r = [th.radius.sm, th.radius.md, th.radius.lg, th.radius.xl];
      expect(r.slice().sort((a, b) => a - b)).toEqual(r);       // never a card squarer than its button
      expect(th.radius.md).toBeGreaterThanOrEqual(4);            // a segment is md − 3
    }
    await act(async () => { setTheme(th.id); });
    for (const face of Object.values(font)) expect(fontFiles[face]).toBeTruthy();
  }
  expect(themeById("no such theme").id).toBe(DEFAULT_THEME);
});

it("switching a theme changes the colours, the corners and the face — and back", async () => {
  const base = { ...radius }, baseFont = { ...font };
  await render(<Probe />);
  await act(async () => { setAppearance("light"); });
  expect(probe()).toBe(`light|${light.bg}|${light.brand}`);

  for (const th of THEMES.filter((x) => x.id !== "classic")) {
    await act(async () => { setTheme(th.id); });
    const p = th.palettes.dark;
    // A one-scheme theme is its scheme whatever Dark mode says.
    expect(probe()).toBe(`${th.scheme}|${p.bg}|${p.brand}`);
    expect(palette("light")).toBe(p);
    expect({ ...radius }).toEqual(th.radius);
  }
  await act(async () => { setTheme("paper"); });
  expect(faceFor("400")).toBe("PTSerif_400Regular");
  expect(faceFor("600")).toBe("PTSerif_700Bold");

  await act(async () => { setTheme("classic"); });
  expect(probe()).toBe(`light|${light.bg}|${light.brand}`);
  expect({ ...radius }).toEqual(base);
  expect({ ...font }).toEqual(baseFont);
  await act(async () => { setAppearance("dark"); });
  expect(probe()).toBe(`dark|${dark.bg}|${dark.brand}`);
});

it("the choice is kept on the phone and read back at launch", async () => {
  await act(async () => { setTheme("aurora"); });
  expect(await AsyncStorage.getItem("rb.theme")).toBe("aurora");
  resetAppearance();
  expect({ ...radius }.md).toBe(themeById(DEFAULT_THEME).radius.md);
  await act(async () => { await loadAppearance(); });
  expect({ ...radius }).toEqual(themeById("aurora").radius);
  // The default theme is the absence of a choice.
  await act(async () => { setTheme(DEFAULT_THEME); });
  expect(await AsyncStorage.getItem("rb.theme")).toBeNull();
});
