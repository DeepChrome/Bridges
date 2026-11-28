/* A report that does not go says why, and a recording does not outlive its
 * report (src/screens/Feedback.js, src/recorder.js). Every failure used to
 * read "No connection", the day's cap included; and every recorded clip
 * stayed in the cache for good.
 */
import React from "react";
import { render, screen, fireEvent, act, waitFor } from "@testing-library/react-native";
import { Alert } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { SessionProvider } from "../src/session";
import { flushState } from "../src/store";

jest.mock("../src/lib/feedback", () => ({
  ...jest.requireActual("../src/lib/feedback"),
  report: jest.fn(async () => ({ ok: true })),
  plan: jest.fn(async () => ({ ok: true, used: {} })),
}));
const fb = require("../src/lib/feedback");
const Feedback = require("../src/screens/Feedback").default;
const { whyNotSent } = require("../src/screens/Feedback");

const nav = { goBack: jest.fn(), navigate: jest.fn() };
async function open() {
  await AsyncStorage.setItem("rb.accounts", JSON.stringify({
    list: [{ id: "p1", name: "Jared", avatar: "yuri", placed: null }], active: "p1" }));
  await AsyncStorage.setItem("rb.state.p1", JSON.stringify({ v: 6, seen: {}, trouble: {}, pinned: [], sets: [],
    drills: {}, unit: {}, speech: { attempts: [], tagCounts: {} } }));
  return render(<SessionProvider><Feedback route={{ params: { from: "Cards" } }} navigation={nav} /></SessionProvider>);
}
const press = (id) => act(async () => { fireEvent.press(screen.getByTestId(id)); });
/* One recording: start, long enough to count as a clip, stop. */
async function record() {
  await press("feedback-record");
  await act(async () => { await new Promise((r) => setTimeout(r, 450)); });
  await press("feedback-record");
}
const clipFiles = () => [...global.__fs.files.keys()].filter((u) => /\.m4a$/.test(u));

beforeEach(async () => {
  await flushState(); await AsyncStorage.clear(); jest.clearAllMocks();
  global.__fs.files.clear();
});

it("says which failure it was: no connection, the day's cap, or anything else", () => {
  expect(whyNotSent({ ok: false, reason: "offline" })).toBe("No connection.");
  expect(whyNotSent({ ok: false, reason: "timeout" })).toBe("No connection.");
  expect(whyNotSent({ ok: false, reason: "http", status: 429 })).toBe("Today's reports are used up.");
  expect(whyNotSent({ ok: false, reason: "http", status: 500 })).toBe("The report could not be sent.");
  expect(whyNotSent({ ok: false })).toBe("The report could not be sent.");
  for (const r of [{ reason: "offline" }, { status: 429 }, {}]) {
    expect(`${whyNotSent(r)} Share it instead?`.split(/\s+/).length).toBeLessThanOrEqual(10);
  }
});

it("tells a tester over the cap so, not to check a connection", async () => {
  fb.report.mockResolvedValueOnce({ ok: false, reason: "http", status: 429, detail: "cap" });
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  try {
    await open();
    const box = await screen.findByTestId("feedback-text");
    fireEvent.changeText(box, "Hello");
    await waitFor(() => expect(box.props.value).toBe("Hello"));
    await press("feedback-send");
    expect(alert).toHaveBeenCalledWith("Not sent", "Today's reports are used up. Share it instead?", expect.any(Array));
  } finally { alert.mockRestore(); }
});

/* Two clips on screen. The mock recorder names a clip and makes no file, so
   each test's `base64` stand-in puts the file where the name says as the
   report reads it: what is under test is that the app deletes it. */
async function twoClipsOnDisk() {
  await open();
  await screen.findByTestId("feedback-record");
  for (let k = 0; k < 2; k++) { await record(); await act(async () => { await new Promise((r) => setTimeout(r, 5)); }); }
  expect(screen.getByTestId("feedback-clip-1")).toBeTruthy();
}

it("deletes the recordings once the report has gone", async () => {
  const { File } = require("expo-file-system");
  const read = [];
  const b64 = jest.spyOn(File.prototype, "base64").mockImplementation(async function () {
    read.push(this.uri); global.__fs.files.set(this.uri, 1000); return "AAAA";
  });
  try {
    await twoClipsOnDisk();
    await press("feedback-send");
    expect(await screen.findByTestId("feedback-sent")).toBeTruthy();
    expect(read).toHaveLength(2);
    expect(fb.report.mock.calls[0][0].clips).toHaveLength(2);
    expect(clipFiles()).toEqual([]);
  } finally { b64.mockRestore(); }
});

it("keeps them when the report did not go, and deletes one on Remove", async () => {
  const { File } = require("expo-file-system");
  const b64 = jest.spyOn(File.prototype, "base64").mockImplementation(async function () {
    global.__fs.files.set(this.uri, 1000); return "AAAA";
  });
  fb.report.mockResolvedValueOnce({ ok: false, reason: "offline" });
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  try {
    await twoClipsOnDisk();
    await press("feedback-send");
    expect(alert).toHaveBeenCalled();
    expect(clipFiles()).toHaveLength(2);               // still there to send again
    await press("feedback-clip-remove-0");
    expect(clipFiles()).toHaveLength(1);
    expect(screen.queryByTestId("feedback-clip-1")).toBeNull();
  } finally { b64.mockRestore(); alert.mockRestore(); }
});
