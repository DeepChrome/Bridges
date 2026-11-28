/* What a screen registered belongs to that screen (src/about.js). There was
 * one global for the whole app, and a tab's screen stays mounted: the report
 * flag or the sparkle pressed on another screen attached the flashcard still
 * sitting on Study. Pinned here:
 *
 *   - the screen in front answers with what it registered, and only that;
 *   - a screen that registered nothing has nothing attached, whatever is
 *     mounted behind it;
 *   - coming back to a screen finds its registration still there;
 *   - with no navigator at all (a screen rendered alone) the registration is
 *     still read.
 */
import React from "react";
import { render, act } from "@testing-library/react-native";
import { NavigationRouteContext } from "@react-navigation/native";
import { useAbout, screenAbout, currentAbout } from "../src/about";
import { navRef } from "../src/words";

function Shows({ about }) { useAbout(about); return null; }
const On = ({ route, about }) => (
  <NavigationRouteContext.Provider value={route}><Shows about={about} /></NavigationRouteContext.Provider>
);
const study = { key: "Study-1", name: "Study" };
const settings = { key: "Settings-1", name: "Settings" };
const word = { key: "Word-1", name: "Word", params: { word: "дом" } };

let front;
let spies;
beforeEach(() => {
  front = study;
  spies = [
    jest.spyOn(navRef, "isReady").mockReturnValue(true),
    jest.spyOn(navRef, "getCurrentRoute").mockImplementation(() => front),
    jest.spyOn(navRef, "getCurrentOptions").mockReturnValue({}),
  ];
});
afterEach(() => { spies.forEach((s) => s.mockRestore()); });

it("answers for the screen in front, and with nothing for one that registered nothing", async () => {
  await render(<><On route={study} about={{ kind: "word card", word: "город" }} /><On route={settings} about={null} /></>);
  expect(screenAbout().question).toMatchObject({ kind: "word card", word: "город" });
  expect(currentAbout()).toMatchObject({ word: "город" });
  // Study is still mounted behind Settings; its card is not Settings' to attach.
  front = settings;
  expect(screenAbout().screen).toBe("Settings");
  expect(screenAbout().question).toBeUndefined();
  expect(currentAbout()).toBeNull();
});

it("keeps a mounted screen's registration while another screen comes and goes", async () => {
  const view = await render(<><On route={study} about={{ kind: "word card", word: "город" }} /><On route={word} about={{ kind: "entry", word: "дом" }} /></>);
  front = word;
  expect(screenAbout().question).toMatchObject({ kind: "entry", word: "дом" });
  await act(async () => { view.rerender(<On route={study} about={{ kind: "word card", word: "город" }} />); });
  front = study;
  expect(screenAbout().question).toMatchObject({ kind: "word card", word: "город" });
});

it("on one route the newest registration wins, and the older returns when it goes", async () => {
  const both = (cases) => (<>
    <On route={study} about={{ kind: "word card", word: "город" }} />
    <On route={study} about={cases ? { kind: "casecard", prompt: "в го́роде" } : null} />
  </>);
  const view = await render(both(true));
  expect(screenAbout().question.kind).toBe("casecard");
  await act(async () => { view.rerender(both(false)); });
  expect(screenAbout().question.kind).toBe("word card");
});

it("reads a screen rendered with no navigator at all", async () => {
  spies[0].mockReturnValue(false);
  await render(<Shows about={{ kind: "entry", word: "дом" }} />);
  expect(screenAbout().question).toMatchObject({ kind: "entry", word: "дом" });
  // And once there is a route in front, a registration made outside any route is not its.
  spies[0].mockReturnValue(true);
  front = settings;
  expect(screenAbout().question).toBeUndefined();
});
