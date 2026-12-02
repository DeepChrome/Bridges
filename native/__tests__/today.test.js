/* The Night theme's home (screens/Today.js; the owner picked "Today first" off
 * the design canvas, 2026-12-01): the next lesson as the one loud card, the
 * day's two figures, the course as a list — and the path as a Map one press
 * away. It reads what the path reads, so the two cannot disagree. */
import React from "react";
import { render, screen, fireEvent, act } from "@testing-library/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { SessionProvider } from "../src/session";
import { flushState } from "../src/store";
import Learn from "../src/screens/Learn";
import { setTheme, resetAppearance } from "../src/appearance";
import { STAGES } from "../src/data";

const nav = { navigate: jest.fn(), goBack: jest.fn() };
const core1 = STAGES[0].core;

async function open(state = {}, props = {}) {
  await AsyncStorage.setItem("rb.accounts", JSON.stringify({
    list: [{ id: "p1", name: "Jared", avatar: "yuri", placed: null }], active: "p1" }));
  await AsyncStorage.setItem("rb.state.p1", JSON.stringify({
    v: 10, seen: {}, trouble: {}, pinned: [], sets: [], drills: {}, unit: {}, watched: {},
    speech: { attempts: [], tagCounts: {} }, streak: 0, dev: false, flash: ["recognise"], ...state }));
  await render(<SessionProvider><Learn navigation={nav} {...props} /></SessionProvider>);
}

beforeEach(async () => { await flushState(); await AsyncStorage.clear(); nav.navigate.mockClear(); });
afterEach(async () => { resetAppearance(); await flushState(); });

it("opens on today: the next lesson, the day's figures, the chapters, and no path", async () => {
  await act(async () => { setTheme("night"); });
  await open({ streak: 4 });
  expect(await screen.findByTestId("today-home")).toBeTruthy();
  // The path's discs are not under it.
  expect(screen.queryByTestId(`face-${core1.id}`)).toBeNull();
  expect(screen.getByTestId("today-chapter")).toHaveTextContent(/Chapter 1/);
  // A fresh learner: the first lesson of the first unit, nothing done.
  expect(screen.getAllByTestId("today-step-todo").length).toBeGreaterThan(0);
  expect(screen.queryByTestId("today-step-done")).toBeNull();
  await act(async () => { fireEvent.press(screen.getByTestId("next-step")); });
  expect(nav.navigate).toHaveBeenCalledWith("Vocab", expect.objectContaining({ unitId: core1.id, index: 0 }));
  // Every chapter is a row; the first is open, the rest are locked.
  for (let k = 1; k <= STAGES.length; k++) expect(screen.getByTestId(`today-chapter-${k}`)).toBeTruthy();
  expect(screen.getAllByTestId("today-chapter-locked").length).toBe(STAGES.length - 1);
  await act(async () => { fireEvent.press(screen.getByTestId("today-chapter-1")); });
  expect(nav.navigate).toHaveBeenCalledWith("Unit", { unitId: core1.id });
  nav.navigate.mockClear();
  // A locked chapter goes nowhere.
  await act(async () => { fireEvent.press(screen.getByTestId("today-chapter-2")); });
  expect(nav.navigate).not.toHaveBeenCalled();
  await act(async () => { fireEvent.press(screen.getByTestId("today-cards")); });
  expect(nav.navigate).toHaveBeenCalledWith("Study");
  await act(async () => { fireEvent.press(screen.getByTestId("today-map")); });
  expect(nav.navigate).toHaveBeenCalledWith("Map");
  await act(async () => { fireEvent.press(screen.getByTestId("today-streak")); });
  expect(nav.navigate).toHaveBeenCalledWith("Stats");
});

it("the Map is the path itself, under the same theme", async () => {
  await act(async () => { setTheme("night"); });
  await open({}, { route: { params: { map: true } } });
  expect(await screen.findByTestId(`face-${core1.id}`)).toBeTruthy();
  expect(screen.queryByTestId("today-home")).toBeNull();
});

it("another theme keeps the path as its home", async () => {
  await act(async () => { setTheme("classic"); });
  await open();
  expect(await screen.findByTestId(`face-${core1.id}`)).toBeTruthy();
  expect(screen.queryByTestId("today-home")).toBeNull();
});
