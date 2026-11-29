/* The shared question runner: its verdict holds one position.
 *
 * Own file, for the reason screens.test.js documents — matchers start timing out past
 * roughly the sixth test in a file under React 19 / RNTL 14.
 */

import React from "react";
import { Alert } from "react-native";
import { render, screen, fireEvent, act, waitFor } from "@testing-library/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { SessionProvider } from "../src/session";
import { flushState } from "../src/store";
import { Runner } from "../src/screens/Run";
import { AUDIO } from "../src/data";
import { wordClip } from "../src/wordaudio";

/* The autoplay-wait tests count the autoplay's own readings. Every clip is a
   bundled asset now (nothing streams, 2026-10-02) and the mock cannot tell
   one asset from another, so they spy on say() for this one sentence. */
const streamed = Object.keys(AUDIO).find((k) => k.includes(" ") && wordClip(k));
const audio = require("../src/audio");
const readings = (spy) => spy.mock.calls.filter((c) => c[0] === streamed).length;

/* Every question present() emits carries a kind; the registry draws nothing for one
   that does not, which is what registry.test.js guards. */
const question = {
  kind: "choose-en",
  ask: "Pick the word",
  prompt: "книга",
  cyr: true,
  options: [{ label: "book", right: true }, { label: "table" }],
};

async function withRunner(props) {
  await AsyncStorage.setItem("rb.accounts", JSON.stringify({
    list: [{ id: "p1", name: "Jared", avatar: "monkeynaut", placed: null }],
    active: "p1",
  }));
  return await render(
    <SessionProvider>
      <Runner steps={[question]} onFinish={jest.fn()} gradeWords={false} {...props} />
    </SessionProvider>
  );
}

beforeEach(async () => {
  await flushState();
  await AsyncStorage.clear();
  jest.clearAllMocks();
});

afterEach(async () => {
  await flushState();
});

describe("runner verdict", () => {
  it("is anchored to the foot of a screen that fills", async () => {
    await withRunner();
    fireEvent.press(await screen.findByText("book"));
    const verdict = await screen.findByTestId("verdict");
    /* What holds the verdict down changed on 2026-09-12 and the contract did
       not: the question block above now carries `flexGrow: 1`, so it takes the
       slack and everything below it sits at the foot. The verdict used to do it
       with `marginTop: "auto"`, which would now have nothing to push against.
       Both halves still matter — a grower and a filling container — which is
       how the web port went wrong the first time. */
    expect(verdict.props.style.marginTop).toBeUndefined();
    const question = screen.getByTestId("question-block");
    const flat = (s) => (Array.isArray(s) ? Object.assign({}, ...s.filter(Boolean)) : (s || {}));
    expect(flat(question.props.style).flexGrow).toBe(1);
    // No UNSAFE_getByType in this RNTL; Screen's body carries a testID instead.
    const scroll = screen.getByTestId("screen-body");
    expect(scroll.props.contentContainerStyle.flexGrow).toBe(1);
    expect(screen.getByText("Correct")).toBeTruthy();
  });

  it("does not draw a verdict before an answer", async () => {
    await withRunner();
    await screen.findByText("book");
    expect(screen.queryByTestId("verdict")).toBeNull();
  });

  it("lets a button take the first press while the keyboard is up", async () => {
    // Found on the emulator: Check, Continue and a search result all needed two
    // presses after typing, because the ScrollView spent the first on the keyboard.
    await withRunner();
    await screen.findByText("book");
    expect(screen.getByTestId("screen-body").props.keyboardShouldPersistTaps).toBe("handled");
  });

  it("gives each typed question a fresh field, and takes Russian letters only", async () => {
    const typed = (word, en) => ({ kind: "type", ask: "Write it in Russian", prompt: en,
                                   cyr: false, typed: true, answer: word, target: word });
    await withRunner({ steps: [typed("что", "what"), typed("он", "he")] });
    const input = await screen.findByTestId("type-input");
    /* "chto" used to be transliterated and marked right, with a "Latin
       spelling" hint under the verdict. The owner ruled both out (2026-09-19):
       the wrong alphabet is not the word. */
    fireEvent.changeText(input, "chto");
    await waitFor(() => expect(screen.getByTestId("type-input").props.value).toBe("chto"));
    await act(async () => { fireEvent.press(screen.getByText("Check")); });
    expect(await screen.findByTestId("verdict-answer")).toHaveTextContent(/что/);
    expect(screen.queryByText(/Latin/)).toBeNull();
    await act(async () => { fireEvent.press(screen.getByText("Continue")); });
    // Question 8 on the emulator opened with question 7's answer still in it.
    expect((await screen.findByTestId("type-input")).props.value).toBe("");
  });

  it("shows the enclosing flow's progress when told to", async () => {
    await withRunner({ progress: { at: 4, total: 16 } });
    expect(await screen.findByText("5/16")).toBeTruthy();
  });

  it("recycles a wrong answer to the back of the deck and scores first attempts only", async () => {
    const onFinish = jest.fn();
    const second = { ...question, prompt: "стол", options: [{ label: "table", right: true }, { label: "book" }] };
    await withRunner({ steps: [question, second], onFinish });
    expect(await screen.findByText("1/2")).toBeTruthy();
    await act(async () => { fireEvent.press(screen.getByText("table")); });   // wrong for книга
    expect(await screen.findByTestId("verdict-answer")).toHaveTextContent(/book/);
    /* The deck growing from 2 to 3 below is what recycling *is*; the line
       reading "Comes round again" that used to be asserted here was the app
       narrating it, and the owner had it cut (2026-09-10). */
    await act(async () => { fireEvent.press(screen.getByText("Continue")); });
    expect(await screen.findByText("2/3")).toBeTruthy();                       // the deck grew
    await act(async () => { fireEvent.press(screen.getByText("table")); });    // right for стол
    await act(async () => { fireEvent.press(screen.getByText("Continue")); });
    expect(await screen.findByText("3/3")).toBeTruthy();
    expect(screen.getByText("книга")).toBeTruthy();                            // книга is back
    await act(async () => { fireEvent.press(screen.getByText("book")); });
    expect(await screen.findByText("Correct")).toBeTruthy();
    await act(async () => { fireEvent.press(screen.getByText("Continue")); });
    expect(onFinish).toHaveBeenCalledWith(expect.objectContaining({ right: 1, wrong: 1, credit: 1, total: 2 }));
  });

  it("does not recycle when told not to, and reports partial credit as Almost", async () => {
    const onFinish = jest.fn();
    const typed = { kind: "type", ask: "Write it in Russian", prompt: "book", cyr: false,
                    typed: true, answer: "книга", target: "книга" };
    await withRunner({ steps: [typed], onFinish, recycle: false });
    const input = await screen.findByTestId("type-input");
    fireEvent.changeText(input, "книгу");                                      // one letter off
    await waitFor(() => expect(screen.getByTestId("type-input").props.value).toBe("книгу"));
    await act(async () => { fireEvent.press(screen.getByText("Check")); });
    expect(await screen.findByText("Almost")).toBeTruthy();
    expect(screen.getByText("One letter off")).toBeTruthy();
    expect(screen.getByTestId("verdict-answer")).toHaveTextContent(/книга/);
    await act(async () => { fireEvent.press(screen.getByText("Continue")); });
    // Not recycled: the deck never grew, which the finish tally shows.
    expect(onFinish).toHaveBeenCalledWith(expect.objectContaining({ credit: 0.5, total: 1 }));
  });

  /* The owner, 2026-11-27, of «сыну» for «сы́на»: "one letter off should never
     matter for any exercise that is testing the end of the word". */
  it("a wrong ending in a case drill is wrong, not a letter off; a slip in the stem still is", async () => {
    const onFinish = jest.fn();
    const q = { kind: "cases", ask: "Write accusative singular", prompt: "сын", cyr: true,
                typed: true, answer: "сы́на", target: "сы́на" };
    await withRunner({ steps: [q, { ...q, answer: "телеви́зору", target: "телеви́зору" }], onFinish, recycle: false });
    fireEvent.changeText(await screen.findByTestId("type-input"), "сыну");
    await waitFor(() => expect(screen.getByTestId("type-input").props.value).toBe("сыну"));
    await act(async () => { fireEvent.press(screen.getByText("Check")); });
    expect(screen.queryByText("One letter off")).toBeNull();
    expect(screen.queryByText("Almost")).toBeNull();
    await act(async () => { fireEvent.press(screen.getByText("Continue")); });
    fireEvent.changeText(await screen.findByTestId("type-input"), "тилевизору");
    await waitFor(() => expect(screen.getByTestId("type-input").props.value).toBe("тилевизору"));
    await act(async () => { fireEvent.press(screen.getByText("Check")); });
    expect(await screen.findByText("One letter off")).toBeTruthy();
  });

  it("offers a hint that costs the grade, and waits for playing audio before autoplay", async () => {
    const heard = { kind: "listen", i: 0, ask: "What did you hear?", prompt: "", cyr: true,
                    autoplay: streamed, say: streamed, hint: "book",
                    options: [{ label: "книга", right: true, cyr: true }, { label: "стол", cyr: true }] };
    global.__audioHold = true;
    const spy = jest.spyOn(audio, "say");
    try {
      await withRunner({ steps: [heard, heard], recycle: false });
      await screen.findByText(/^Hint/);
      expect(readings(spy)).toBe(1);
      expect(screen.queryByTestId("hint-text")).toBeNull();
      await act(async () => { fireEvent.press(screen.getByText(/^Hint/)); });
      expect(screen.getByTestId("hint-text").props.children).toBe("book");
      await act(async () => { fireEvent.press(screen.getAllByText("книга")[0]); });
      expect(await screen.findByText("Correct")).toBeTruthy();
      await act(async () => { fireEvent.press(screen.getByText("Continue")); });
      // The first recording is still "playing": the second question has not autoplayed.
      await act(async () => {});
      expect(readings(spy)).toBe(1);
      await act(async () => { global.__audioFinish(); });
      await act(async () => {});
      expect(readings(spy)).toBeGreaterThanOrEqual(2);
    } finally {
      spy.mockRestore();
      global.__audioHold = false;
      global.__audioFinish();
    }
  });

  /* The back arrow mid-run asks first; before the first answer, and after the
     last, it does not. */
  it("asks before the back arrow discards a run that has started", async () => {
    const listeners = {};
    const navigation = {
      addListener: (name, fn) => { listeners[name] = fn; return () => delete listeners[name]; },
      dispatch: jest.fn(),
    };
    const second = { ...question, prompt: "стол", options: [{ label: "table", right: true }, { label: "book" }] };
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    try {
      await withRunner({ steps: [question, second], navigation, recycle: false });
      await screen.findByText("book");
      const leave = () => {
        const e = { preventDefault: jest.fn(), data: { action: { type: "GO_BACK" } } };
        listeners.beforeRemove(e);
        return e;
      };
      expect(leave().preventDefault).not.toHaveBeenCalled();         // nothing answered yet
      await act(async () => { fireEvent.press(screen.getByText("book")); });
      await act(async () => { fireEvent.press(screen.getByText("Continue")); });
      const e = leave();
      expect(e.preventDefault).toHaveBeenCalled();                    // mid-run: asks
      expect(alert).toHaveBeenCalledTimes(1);
      alert.mock.calls[0][2].find((b) => b.text === "Leave").onPress();
      expect(navigation.dispatch).toHaveBeenCalledWith(e.data.action);
    } finally {
      alert.mockRestore();
    }
  });

  /* In a lesson's quiz Back is the question before (the owner, 2026-10-02),
     and a question gone back to is practice: answered again, never marked or
     graded a second time. */
  it("steps Back to the previous question without marking it twice", async () => {
    const listeners = {};
    const navigation = {
      addListener: (name, fn) => { listeners[name] = fn; return () => delete listeners[name]; },
      dispatch: jest.fn(),
    };
    const second = { ...question, prompt: "стол", options: [{ label: "table", right: true }, { label: "book" }] };
    const onFinish = jest.fn();
    await withRunner({ steps: [question, second], navigation, recycle: false, stepBack: true, onFinish });
    await act(async () => { fireEvent.press(await screen.findByText("table")); });   // wrong
    await act(async () => { fireEvent.press(screen.getByText("Continue")); });
    expect(await screen.findByText("стол")).toBeTruthy();
    const e = { preventDefault: jest.fn(), data: { action: { type: "GO_BACK" } } };
    await act(async () => { listeners.beforeRemove(e); });
    expect(e.preventDefault).toHaveBeenCalled();
    expect(await screen.findByText("книга")).toBeTruthy();
    // Right this time: practice, the mark still holds the first answer.
    await act(async () => { fireEvent.press(screen.getByText("book")); });
    await act(async () => { fireEvent.press(screen.getByText("Continue")); });
    await act(async () => { fireEvent.press(await screen.findByText("table")); });
    await act(async () => { fireEvent.press(screen.getByText("Continue")); });
    expect(onFinish).toHaveBeenCalledWith(expect.objectContaining({ right: 1, wrong: 1, total: 2 }));
  });

  /* A Back that belonged to the screen over the quiz — the word's entry, whose
     arrow sits where the quiz's does — must not step the quiz backwards (the
     owner, 2026-11-28: "it returns me like 3 questions prior"). Not while
     something is over it, and not in the moment it comes back. */
  it("ignores a Back that arrives while covered, or just as it returns", async () => {
    const listeners = {};
    const navigation = {
      addListener: (name, fn) => {
        (listeners[name] = listeners[name] || []).push(fn);
        return () => { listeners[name] = listeners[name].filter((f) => f !== fn); };
      },
      dispatch: jest.fn(),
    };
    const emit = (name, e) => (listeners[name] || []).forEach((f) => f(e));
    const back = async () => {
      const e = { preventDefault: jest.fn(), data: { action: { type: "POP" } } };
      await act(async () => { emit("beforeRemove", e); });
      return e;
    };
    const second = { ...question, prompt: "стол", options: [{ label: "table", right: true }, { label: "book" }] };
    await withRunner({ steps: [question, second], navigation, recycle: false, stepBack: true });
    await act(async () => { fireEvent.press(await screen.findByText("book")); });
    await act(async () => { fireEvent.press(screen.getByText("Continue")); });
    expect(await screen.findByText("стол")).toBeTruthy();
    const now = jest.spyOn(Date, "now");
    try {
      now.mockReturnValue(1000000);
      await act(async () => { emit("blur"); });                 // the entry opens over the quiz
      expect((await back()).preventDefault).toHaveBeenCalled();
      expect(screen.getByText("стол")).toBeTruthy();            // swallowed: no step
      await act(async () => { emit("focus"); });                // and closes
      now.mockReturnValue(1000300);
      expect((await back()).preventDefault).toHaveBeenCalled();
      expect(screen.getByText("стол")).toBeTruthy();            // still the second press of one Back
      now.mockReturnValue(1002000);
      await back();                                             // a Back of its own
      expect(await screen.findByText("книга")).toBeTruthy();
    } finally {
      now.mockRestore();
    }
  });

  /* Leaving stops the audio, and stopping is what released the queued autoplay:
     the next question used to play over the path (the engineering review). */
  it("never autoplays after the runner has gone", async () => {
    const heard = { kind: "listen", i: 0, ask: "What did you hear?", prompt: "", cyr: true,
                    autoplay: streamed, say: streamed,
                    options: [{ label: "книга", right: true, cyr: true }, { label: "стол", cyr: true }] };
    global.__audioHold = true;
    const spy = jest.spyOn(audio, "say");
    try {
      const r = await withRunner({ steps: [heard, heard], recycle: false });
      await screen.findByText("стол");
      const played = () => readings(spy);
      expect(played()).toBe(1);
      // A wrong answer: a right one schedules its own reading, which is not
      // what this test is about.
      await act(async () => { fireEvent.press(screen.getByText("стол")); });
      await act(async () => { fireEvent.press(screen.getByText("Continue")); });
      // The second question is queued behind the first recording; the learner leaves.
      // (RNTL 14's unmount is asynchronous, like its render.)
      await act(async () => { await r.unmount(); });
      const before = played();
      await act(async () => { global.__audioFinish(); });
      await act(async () => {});
      expect(played()).toBe(before);
    } finally {
      spy.mockRestore();
      global.__audioHold = false;
      global.__audioFinish();
    }
  });
});
