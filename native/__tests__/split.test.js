/* Split screen (the owner, 2026-12-10): two modules at once, each half a
   navigator of its own. The rules that keep it honest: every module is a
   screen its half holds, a module is never open twice, a stored pair that no
   longer names two modules is not used, and what a half cannot do itself is
   handed on rather than dropped. */

import React from "react";
import { StyleSheet } from "react-native";
import { render, screen, fireEvent, act, waitFor, within } from "@testing-library/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { NavigationContainer } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";

import { SessionProvider } from "../src/session";
import { flushState } from "../src/store";
import { navRef } from "../src/words";
import { SplitSetup, SplitRun, MODULES, PANE_ROUTES, SPLIT_DEFAULT, moduleById, splitPair, placed,
         forwarded } from "../src/screens/Split";
import { iconFor, ICONS } from "@core/icons";
import { SCHEMA_VERSION } from "@core/state";

const all = MODULES.flatMap((g) => g.items);
const base = { v: SCHEMA_VERSION, seen: {}, trouble: {}, pinned: [], sets: [], drills: {}, unit: {}, streak: 0 };

async function seed(extra) {
  await AsyncStorage.setItem("rb.accounts", JSON.stringify({
    list: [{ id: "p1", name: "Jared", avatar: "yuri", placed: null }], active: "p1" }));
  await AsyncStorage.setItem("rb.state.p1", JSON.stringify({ ...base, ...extra }));
}

beforeEach(async () => { await flushState(); await AsyncStorage.clear(); });
afterEach(async () => { await flushState(); });

describe("the catalogue", () => {
  it("names each module once, on a screen a half holds, with a mark of its own", () => {
    expect(new Set(all.map((m) => m.id)).size).toBe(all.length);
    for (const m of all) {
      expect(PANE_ROUTES).toContain(m.route);
      // Not the fallback mark every unknown id gets.
      expect(iconFor(m.icon)).not.toBe(ICONS.speech);
    }
    expect(all.length).toBeGreaterThan(12);
  });

  it("uses a stored pair only while it names two different modules", () => {
    expect(splitPair(["rules", "dictionary"])).toEqual(["rules", "dictionary"]);
    expect(splitPair(["rules", "rules"])).toEqual(SPLIT_DEFAULT);
    expect(splitPair(["rules", "gone"])).toEqual(SPLIT_DEFAULT);
    expect(splitPair(undefined)).toEqual(SPLIT_DEFAULT);
    expect(SPLIT_DEFAULT.every((id) => moduleById(id))).toBe(true);
  });

  it("never opens one module twice: picking the other half's swaps them", () => {
    expect(placed(["cards", "translate"], 0, "rules")).toEqual(["rules", "translate"]);
    expect(placed(["cards", "translate"], 0, "translate")).toEqual(["translate", "cards"]);
    expect(placed(["cards", "translate"], 1, "cards")).toEqual(["translate", "cards"]);
  });
});

describe("what a half hands on", () => {
  it("offers the list on a Back with nothing behind it", () => {
    expect(forwarded({ type: "GO_BACK" })).toBe("pick");
    expect(forwarded({ type: "POP", payload: { count: 1 } })).toBe("pick");
  });
  it("sends a screen it does not hold to the app, and never as a replace", () => {
    expect(forwarded({ type: "NAVIGATE", payload: { name: "Video", params: { videoId: "x" } } }))
      .toMatchObject({ type: "NAVIGATE", payload: { name: "Video", params: { videoId: "x" } } });
    expect(forwarded({ type: "REPLACE", payload: { name: "Lesson" } })).toMatchObject({ type: "NAVIGATE" });
    expect(forwarded({ type: "PUSH", payload: { name: "Word", params: { word: "дом" } } })).toMatchObject({ type: "PUSH" });
    expect(forwarded({ type: "SET_PARAMS", payload: { params: {} } })).toBeNull();
  });
});

describe("the chooser", () => {
  const nav = { navigate: jest.fn(), goBack: jest.fn(), addListener: () => () => {} };
  beforeEach(() => nav.navigate.mockClear());

  it("fills the top, then the bottom, and starts with the pair, remembered", async () => {
    await seed();
    await render(<SessionProvider><SplitSetup navigation={nav} /></SessionProvider>);
    await screen.findByTestId("split-start");
    await act(async () => { fireEvent.press(screen.getByTestId("split-mod-drill-conjugation")); });
    await act(async () => { fireEvent.press(screen.getByTestId("split-mod-dictionary")); });
    await act(async () => { fireEvent.press(screen.getByTestId("split-start")); });
    expect(nav.navigate).toHaveBeenCalledWith("SplitRun", { top: "drill-conjugation", bottom: "dictionary", flip: false });
    await waitFor(async () => {
      await flushState();
      expect((await global.__db.saved("p1")).split).toEqual(["drill-conjugation", "dictionary"]);
    });
  });

  it("opens on the pair used last", async () => {
    await seed({ split: ["rules", "tutor"] });
    await render(<SessionProvider><SplitSetup navigation={nav} /></SessionProvider>);
    await screen.findByTestId("split-start");
    await waitFor(() => expect(screen.getByTestId("split-slot-top").props.accessibilityLabel).toBe("Top: Rules"));
    expect(screen.getByTestId("split-slot-bottom").props.accessibilityLabel).toBe("Bottom: Tutor");
  });
});

/* The real thing: a navigator, the split on it, and two halves each mounting
   a navigator of its own (§30ab: a screen no test mounts has no coverage). */
describe("the two halves", () => {
  const Stack = createNativeStackNavigator();
  const Blank = () => null;
  async function open(params) {
    await seed();
    await render(
      <SessionProvider>
        <NavigationContainer ref={navRef}>
          <Stack.Navigator initialRouteName="SplitRun">
            <Stack.Screen name="Drills" component={Blank} />
            <Stack.Screen name="SplitRun" component={SplitRun} initialParams={params} options={{ headerShown: false }} />
            <Stack.Screen name="Video" component={Blank} />
          </Stack.Navigator>
        </NavigationContainer>
      </SessionProvider>);
    await screen.findByTestId("split-run");
  }

  it("draws both modules, each under its own bar", async () => {
    await open({ top: "rules", bottom: "endings" });
    expect(screen.getByTestId("split-name-0").props.accessibilityLabel).toBe("Rules, change");
    expect(screen.getByTestId("split-name-1").props.accessibilityLabel).toBe("Word endings, change");
    // The way out and the report on the upper bar, the grip and swap on the lower.
    expect(screen.getByTestId("split-leave")).toBeTruthy();
    expect(screen.getByTestId("split-grip")).toBeTruthy();
    await waitFor(() => expect(screen.getAllByTestId("screen-root").length).toBeGreaterThanOrEqual(2));
  });

  it("changes one half from the list and leaves the other", async () => {
    await open({ top: "rules", bottom: "endings" });
    await act(async () => { fireEvent.press(screen.getByTestId("split-name-1")); });
    await act(async () => { fireEvent.press(screen.getByTestId("split-pick-letters")); });
    await waitFor(() => expect(screen.getByTestId("split-name-1").props.accessibilityLabel).toBe("Alphabet, change"));
    expect(screen.getByTestId("split-name-0").props.accessibilityLabel).toBe("Rules, change");
  });

  it("swaps the halves without a second copy of either", async () => {
    await open({ top: "rules", bottom: "endings" });
    await act(async () => { fireEvent.press(screen.getByTestId("split-swap")); });
    // The upper bar's keys moved to the other half's bar.
    expect(within(screen.getByTestId("split-bar-1")).getByTestId("split-leave")).toBeTruthy();
    expect(screen.getAllByTestId("split-leave").length).toBe(1);
  });

  /* Flip (the owner, 2026-12-10: "a persistent button that allows them to
     return quickly to the other page"): one module on screen, the other kept
     mounted behind a key that names it. */
  it("flips between the two, one on screen at a time, neither restarted", async () => {
    await open({ top: "rules", bottom: "endings", flip: true });
    const shown = (k) => StyleSheet.flatten(
      screen.getByTestId(`split-pane-${k}`, { includeHiddenElements: true }).props.style).display;
    expect(shown(0)).toBe("flex");
    expect(shown(1)).toBe("none");
    expect(screen.getByTestId("split-flip").props.accessibilityLabel).toBe("Flip to Word endings");
    await act(async () => { fireEvent.press(screen.getByTestId("split-flip")); });
    expect(shown(0)).toBe("none");
    expect(shown(1)).toBe("flex");
    expect(screen.getByTestId("split-flip").props.accessibilityLabel).toBe("Flip to Rules");
    // Both at once from here, with the layout key.
    await act(async () => { fireEvent.press(screen.getByTestId("split-layout-key")); });
    expect(shown(0)).toBe("flex");
    expect(shown(1)).toBe("flex");
    expect(screen.queryByTestId("split-flip")).toBeNull();
    expect(screen.getByTestId("split-grip")).toBeTruthy();
  });

  it("the chooser starts either layout and remembers which", async () => {
    const nav = { navigate: jest.fn(), goBack: jest.fn(), addListener: () => () => {} };
    await seed();
    await render(<SessionProvider><SplitSetup navigation={nav} /></SessionProvider>);
    await screen.findByTestId("split-start");
    await act(async () => { fireEvent.press(screen.getByText("Flip")); });
    expect(screen.getByTestId("split-slot-top").props.accessibilityLabel).toMatch(/^First: /);
    await act(async () => { fireEvent.press(screen.getByTestId("split-start")); });
    expect(nav.navigate).toHaveBeenCalledWith("SplitRun", expect.objectContaining({ flip: true }));
    await waitFor(async () => { await flushState(); expect((await global.__db.saved("p1")).splitFlip).toBe(true); });
  });
});
