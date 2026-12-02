/* Night's Drive player (drawn in Paper, 2026-12-02): eleven keys were a wall.
 * The transport and the three keys used at the wheel stay on the screen; the
 * rest are one press away behind More, and still do what they did. */
import React from "react";
import { render, screen, fireEvent, act } from "@testing-library/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { SessionProvider } from "../src/session";
import { flushState } from "../src/store";
import { DriveEpisode, episodes } from "../src/screens/Drive";
import { setTheme, resetAppearance } from "../src/appearance";

const base = { v: 9, seen: {}, trouble: {}, pinned: [], sets: [], drills: {}, unit: {},
  speech: { attempts: [], tagCounts: {} }, streak: 0, dev: false, flash: ["recognise"], drivePrefs: { direction: "say" } };

async function open(theme) {
  await act(async () => { setTheme(theme); });
  await AsyncStorage.setItem("rb.accounts", JSON.stringify({
    list: [{ id: "p1", name: "Jared", avatar: "yuri", placed: null }], active: "p1" }));
  await AsyncStorage.setItem("rb.state.p1", JSON.stringify(base));
  await render(<SessionProvider><DriveEpisode route={{ params: { id: episodes()[0].id } }} /></SessionProvider>);
  await screen.findByTestId("drive-play");
}

beforeEach(async () => {
  await flushState(); await AsyncStorage.clear();
  global.__spoke = []; global.__players = []; global.__played = [];
});
afterEach(async () => { resetAppearance(); await flushState(); });

it("Night keeps the transport and three keys on screen, the rest behind More", async () => {
  await open("night");
  for (const id of ["drive-back", "drive-play", "drive-next", "drive-repeat", "drive-once", "drive-sleep", "drive-menu"]) {
    expect(screen.getByTestId(id)).toBeTruthy();
  }
  for (const id of ["drive-feedback", "drive-commands", "drive-conjugate", "drive-forms", "drive-more"]) {
    expect(screen.queryByTestId(id)).toBeNull();
  }
  await act(async () => { fireEvent.press(screen.getByTestId("drive-menu")); });
  expect(screen.getByTestId("drive-menu-sheet")).toBeTruthy();
  for (const id of ["drive-feedback", "drive-commands", "drive-conjugate", "drive-forms", "drive-more"]) {
    expect(screen.getByTestId(id)).toBeTruthy();
  }
  // Feedback still turns on from there, and brings its Reveal key to the screen.
  expect(screen.queryByTestId("drive-reveal")).toBeNull();
  await act(async () => { fireEvent.press(screen.getByTestId("drive-feedback")); });
  expect(screen.getByTestId("drive-reveal")).toBeTruthy();
  // Commands closes the menu and opens its own sheet.
  await act(async () => { fireEvent.press(screen.getByTestId("drive-commands")); });
  expect(screen.queryByTestId("drive-menu-sheet")).toBeNull();
  expect(screen.getByTestId("drive-commands-sheet")).toBeTruthy();
});

it("another theme keeps every key on the screen", async () => {
  await open("classic");
  for (const id of ["drive-feedback", "drive-commands", "drive-more", "drive-conjugate", "drive-forms"]) {
    expect(screen.getByTestId(id)).toBeTruthy();
  }
  expect(screen.queryByTestId("drive-menu")).toBeNull();
});
