/* How far a video skips (the owner, 2026-11-18): a setting of 5 / 10 / 20 / 30
   seconds, read by a double tap on either side of the picture and the headset
   keys (remote.test.js). Since 2026-11-29 nothing is drawn on the picture: no
   buttons, no flash. */
import React from "react";
import { render, screen, fireEvent, act } from "@testing-library/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { SessionProvider, useSession } from "../src/session";
import { flushState } from "../src/store";
import { VideoOverlay, DOUBLE_TAP_MS } from "../src/screens/Video";
import { Settings } from "../src/screens/Settings";
import { skipSeconds, skipMsOf, SKIP_SECONDS, DEFAULT_SKIP } from "../src/video";

function WhenReady({ children }) { return useSession().ready ? children : null; }
async function withProfile(ui, state = {}) {
  await AsyncStorage.setItem("rb.accounts", JSON.stringify({
    list: [{ id: "p1", name: "Jared", avatar: "yuri", placed: null }], active: "p1" }));
  await AsyncStorage.setItem("rb.state.p1", JSON.stringify({
    v: 10, seen: {}, trouble: {}, pinned: [], sets: [], drills: {}, unit: {}, watched: {},
    speech: { attempts: [], tagCounts: {} }, streak: 0, dev: false, flash: ["recognise"], ...state }));
  return render(<SessionProvider><WhenReady>{ui}</WhenReady></SessionProvider>);
}

beforeEach(async () => { await flushState(); await AsyncStorage.clear(); });
afterEach(async () => { await flushState(); });

describe("the skip setting", () => {
  it("is one of four values, and the default otherwise", () => {
    expect(SKIP_SECONDS).toEqual([5, 10, 20, 30]);
    expect(skipSeconds({})).toBe(DEFAULT_SKIP);
    expect(skipSeconds({ skip: 20 })).toBe(20);
    expect(skipSeconds({ skip: 7 })).toBe(DEFAULT_SKIP);
    expect(skipMsOf({ skip: 30 })).toBe(30000);
  });

  it("is set in Settings and saved with the profile", async () => {
    await withProfile(<Settings visible onClose={() => {}} onLab={() => {}} onTour={() => {}}
                                onCredits={() => {}} onFeedback={() => {}} />);
    // A row opening its choices (ui.js OptionRow, 2026-11-19).
    await act(async () => { fireEvent.press(await screen.findByTestId("skip-choice")); });
    await act(async () => { fireEvent.press(await screen.findByTestId("skip-choice-opt-20")); });
    await flushState();
    expect((await global.__db.saved("p1")).skip).toBe(20);
  });
});

describe("the picture's taps", () => {
  const mount = async (skipMs) => {
    const skip = jest.fn(), toggle = jest.fn();
    const player = { current: { skip, toggle, rate: jest.fn(), seekTo: jest.fn() } };
    const r = await render(<VideoOverlay player={player} skipMs={skipMs} />);
    await act(async () => {
      fireEvent(r.getByTestId("video-touch"), "layout", { nativeEvent: { layout: { width: 300 } } });
    });
    return { r, skip, toggle };
  };
  const tap = (r, x) => act(async () => { fireEvent.press(r.getByTestId("video-touch"), { nativeEvent: { locationX: x } }); });

  it("a tap in the middle pauses or plays at once, and draws nothing", async () => {
    const { r, skip, toggle } = await mount(10000);
    await tap(r, 150);
    expect(toggle).toHaveBeenCalledTimes(1);
    expect(skip).not.toHaveBeenCalled();
    expect(r.getByTestId("video-touch").children.length).toBe(0);
  });

  it("a double tap on the left goes back, on the right forward, by the set skip, and never pauses", async () => {
    jest.useFakeTimers();
    try {
      const { r, skip, toggle } = await mount(20000);
      await tap(r, 40);
      expect(skip).not.toHaveBeenCalled();
      await tap(r, 40);
      expect(skip).toHaveBeenLastCalledWith(-20000, 0, 0);
      await tap(r, 260);
      await tap(r, 260);
      expect(skip).toHaveBeenLastCalledWith(20000, 0, 0);
      expect(skip).toHaveBeenCalledTimes(2);
      await act(async () => { jest.advanceTimersByTime(1000); });
      expect(toggle).not.toHaveBeenCalled();
      // Nothing flashed, nothing appeared.
      expect(r.getByTestId("video-touch").children.length).toBe(0);
    } finally { jest.useRealTimers(); }
  });

  it("a single tap on a side pauses or plays once the double-tap window has passed", async () => {
    jest.useFakeTimers();
    try {
      const { r, skip, toggle } = await mount(10000);
      await tap(r, 40);
      expect(toggle).not.toHaveBeenCalled();
      await act(async () => { jest.advanceTimersByTime(DOUBLE_TAP_MS + 10); });
      expect(toggle).toHaveBeenCalledTimes(1);
      expect(skip).not.toHaveBeenCalled();
    } finally { jest.useRealTimers(); }
  });

  it("a tap on each side is no skip", async () => {
    const { r, skip } = await mount(10000);
    await tap(r, 40);
    await tap(r, 260);
    expect(skip).not.toHaveBeenCalled();
  });
});
