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
  global.__remote.locked = false; global.__remote.overLock = false; global.__remote.lockListeners = [];
});
afterEach(async () => { resetAppearance(); await flushState(); });

it("Night keeps the transport and one short row on screen, the rest behind More", async () => {
  await open("night");
  // The canvas's "Drive · simpler" (2026-12-03): three tall keys, then Again, Next lesson, More.
  for (const id of ["drive-back", "drive-play", "drive-next", "drive-once", "drive-next-lesson", "drive-menu", "drive-progress"]) {
    expect(screen.getByTestId(id)).toBeTruthy();
  }
  for (const id of ["drive-repeat", "drive-sleep", "drive-feedback", "drive-commands", "drive-conjugate", "drive-forms", "drive-more"]) {
    expect(screen.queryByTestId(id)).toBeNull();
  }
  await act(async () => { fireEvent.press(screen.getByTestId("drive-menu")); });
  expect(screen.getByTestId("drive-menu-sheet")).toBeTruthy();
  for (const id of ["drive-repeat", "drive-sleep", "drive-feedback", "drive-commands", "drive-conjugate", "drive-forms", "drive-more"]) {
    expect(screen.getByTestId(id)).toBeTruthy();
  }
  // Feedback still turns on from there. No fourth key stands over the three:
  // the answer key takes Next's place only while a pause waits for an answer.
  expect(screen.queryByTestId("drive-reveal")).toBeNull();
  await act(async () => { fireEvent.press(screen.getByTestId("drive-feedback")); });
  expect(screen.queryByTestId("drive-reveal")).toBeNull();
  expect(screen.getByTestId("drive-next")).toBeTruthy();
  // Commands closes the menu and opens its own sheet, which lists "next lesson".
  await act(async () => { fireEvent.press(screen.getByTestId("drive-commands")); });
  expect(screen.queryByTestId("drive-menu-sheet")).toBeNull();
  expect(screen.getByTestId("drive-commands-sheet")).toBeTruthy();
  expect(screen.getByText("“Next lesson”")).toBeTruthy();
});

/* Over the lock screen (the owner, 2026-12-03: "big buttons over the locked
   screen, the way that google drive works"): a drive under way asks to show
   over the keyguard; locked, the header goes and More with it, the keys grow,
   and leaving lets the lock back in front. */
it("a drive under way shows over the lock screen; locked, it is the keys and nothing else", async () => {
  const setOptions = jest.fn();
  const listeners = {};
  const navigation = { setOptions, navigate: jest.fn(), addListener: (ev, fn) => { listeners[ev] = fn; return () => {}; } };
  await act(async () => { setTheme("night"); });
  await AsyncStorage.setItem("rb.accounts", JSON.stringify({
    list: [{ id: "p1", name: "Jared", avatar: "yuri", placed: null }], active: "p1" }));
  await AsyncStorage.setItem("rb.state.p1", JSON.stringify(base));
  const view = await render(<SessionProvider><DriveEpisode route={{ params: { id: episodes()[0].id } }} navigation={navigation} /></SessionProvider>);
  await screen.findByTestId("drive-play");
  expect(global.__remote.overLock).toBe(false);          // nothing playing yet
  await act(async () => { fireEvent.press(screen.getByTestId("drive-play")); });
  expect(global.__remote.overLock).toBe(true);
  await act(async () => { global.__remote.lock(true); });
  expect(setOptions).toHaveBeenLastCalledWith({ headerShown: false });
  expect(screen.getByTestId("drive-locked")).toBeTruthy();
  expect(screen.queryByTestId("drive-menu")).toBeNull();
  expect(screen.getByTestId("drive-next-lesson")).toBeTruthy();
  // Another screen pushed over it: the lock comes back in front.
  await act(async () => { listeners.blur(); });
  expect(global.__remote.overLock).toBe(false);
  await act(async () => { listeners.focus(); });
  expect(global.__remote.overLock).toBe(true);
  await act(async () => { global.__remote.lock(false); });
  expect(setOptions).toHaveBeenLastCalledWith({ headerShown: true });
  await act(async () => { await view.unmount(); });
  expect(global.__remote.overLock).toBe(false);
});
it("with Feedback on, a pause waiting for an answer turns Next into the answer key", async () => {
  await act(async () => { setTheme("night"); });
  await AsyncStorage.setItem("rb.accounts", JSON.stringify({
    list: [{ id: "p1", name: "Jared", avatar: "yuri", placed: null }], active: "p1" }));
  await AsyncStorage.setItem("rb.state.p1", JSON.stringify({ ...base, drivePrefs: { ...base.drivePrefs, interactive: true } }));
  await render(<SessionProvider><DriveEpisode route={{ params: { id: episodes()[0].id } }} /></SessionProvider>);
  await act(async () => { fireEvent.press(await screen.findByTestId("drive-play")); });
  const reveal = await screen.findByTestId("drive-reveal", {}, { timeout: 4000 });
  expect(screen.queryByTestId("drive-next")).toBeNull();
  await act(async () => { fireEvent.press(reveal); });
  expect(await screen.findByTestId("drive-next")).toBeTruthy();
});
it("another theme keeps every key on the screen", async () => {
  await open("classic");
  for (const id of ["drive-feedback", "drive-commands", "drive-more", "drive-conjugate", "drive-forms"]) {
    expect(screen.getByTestId(id)).toBeTruthy();
  }
  expect(screen.queryByTestId("drive-menu")).toBeNull();
});
