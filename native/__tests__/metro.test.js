/* The Metro theme (themes.js; the owner, 2026-11-29: "Try Metro. Retain what
 * exists now just in case we want to revert"). The one theme that is more
 * than colours, corners and a face: it carries a `look`, which draws the path
 * as a metro map, flattens the controls and sets labels in capitals. Switching
 * back must leave none of it behind. */
import React from "react";
import { render, screen, fireEvent, act } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { SessionProvider } from "../src/session";
import { flushState } from "../src/store";
import Learn from "../src/screens/Learn";
import { Btn } from "../src/ui";
import { setTheme, resetAppearance } from "../src/appearance";
import { look, faceFor, chromeOf, palette } from "../src/theme";
import { themeById } from "../src/themes";
import { STAGES, lessonCount } from "../src/data";

const nav = { navigate: jest.fn(), goBack: jest.fn() };
const core1 = STAGES[0].core;

async function open(state = {}) {
  await AsyncStorage.setItem("rb.accounts", JSON.stringify({
    list: [{ id: "p1", name: "Jared", avatar: "yuri", placed: null }], active: "p1" }));
  await AsyncStorage.setItem("rb.state.p1", JSON.stringify({
    v: 10, seen: {}, trouble: {}, pinned: [], sets: [], drills: {}, unit: {}, watched: {},
    speech: { attempts: [], tagCounts: {} }, streak: 0, dev: false, flash: ["recognise"], ...state }));
  await render(<SessionProvider><Learn navigation={nav} /></SessionProvider>);
}

beforeEach(async () => { await flushState(); await AsyncStorage.clear(); nav.navigate.mockClear(); });
afterEach(async () => { resetAppearance(); await flushState(); });

it("carries a look, and the classic theme carries none", async () => {
  expect(Object.keys(look)).toEqual([]);
  await act(async () => { setTheme("metro"); });
  expect(look.path).toBe("metro");
  expect(look.lines.length).toBe(10);
  // Running text in Inter, anything with weight in the poster face.
  expect(faceFor("400")).toBe("Inter_400Regular");
  expect(faceFor("700")).toBe("Oswald_700Bold");
  // Its own bars, not the page's surface.
  expect(chromeOf(palette("light")).bg).toBe(themeById("metro").look.chrome.bg);
  await act(async () => { setTheme("classic"); });
  expect(Object.keys(look)).toEqual([]);
  expect(chromeOf(palette("dark")).bg).toBe(palette("dark").surface);
});

it("draws the path as a metro map: a line a chapter, a station a lesson, a transfer a side quest", async () => {
  await act(async () => { setTheme("metro"); });
  await open();
  expect(await screen.findByTestId("metro-map")).toBeTruthy();
  // No discs: the other drawing is not under this one.
  expect(screen.queryByTestId(`face-${core1.id}`)).toBeNull();
  for (const s of STAGES) expect(screen.getByTestId(`line-${s.core.id}`)).toBeTruthy();
  for (let k = 0; k < lessonCount(core1); k++) expect(screen.getByTestId(`station-${core1.id}-${k}`)).toBeTruthy();
  for (const u of STAGES[0].branches) expect(screen.getByTestId(`transfer-${u.id}`)).toBeTruthy();
  // A fresh learner is at the first station of the first line.
  expect(screen.getByTestId(`metro-here-${core1.id}`)).toBeTruthy();
  await act(async () => { fireEvent.press(screen.getByTestId(`station-${core1.id}-1`)); });
  expect(nav.navigate).toHaveBeenLastCalledWith("Lesson", { unitId: core1.id, index: 1 });
  // The poster's button goes where Continue goes.
  await act(async () => { fireEvent.press(screen.getByTestId("next-step")); });
  expect(nav.navigate.mock.calls.at(-1)[1]).toMatchObject({ unitId: core1.id, index: 0 });
});

it("locks what the path locks: a closed line and a closed transfer do nothing", async () => {
  await act(async () => { setTheme("metro"); });
  await open();
  await screen.findByTestId("metro-map");
  const later = STAGES[1].core;
  await act(async () => { fireEvent.press(screen.getByTestId(`station-${later.id}-0`)); });
  const quest = STAGES[0].branches[0];
  await act(async () => { fireEvent.press(screen.getByTestId(`transfer-${quest.id}`)); });
  expect(nav.navigate).not.toHaveBeenCalled();
  expect(screen.getByTestId(`station-${later.id}-0`).props.accessibilityState.disabled).toBe(true);
});

it("the classic path is untouched", async () => {
  await open();
  expect(await screen.findByTestId(`face-${core1.id}`)).toBeTruthy();
  expect(screen.queryByTestId("metro-map")).toBeNull();
  expect(screen.queryByTestId("metro-hero")).toBeNull();
});

it("a button is a flat slab with its label in capitals, and not otherwise", async () => {
  const styleOf = (node) => StyleSheet.flatten(node.props.style);
  await act(async () => { setTheme("metro"); });
  const r = await render(<Btn kind="pri" label="Continue" testID="b" onPress={() => {}} />);
  expect(styleOf(screen.getByText("Continue")).textTransform).toBe("uppercase");
  await act(async () => { setTheme("classic"); });
  await r.rerender(<Btn kind="pri" label="Continue" testID="b" onPress={() => {}} />);
  expect(styleOf(screen.getByText("Continue")).textTransform).toBeUndefined();
});
