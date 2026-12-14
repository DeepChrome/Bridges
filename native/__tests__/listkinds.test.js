/* "It's giving me sentences when I only have vocabulary selected" (a tester,
   2026-12-13). A list handed to Cards — Smart study's review, a lesson's or a
   video's flashcards — keeps to the kinds chosen, like the day's review. */

import { sessionFor } from "../src/studycards";
import { nextLeg } from "../src/smart";
import { SCHEMA_VERSION } from "@core/state";
import { REVIEW, DAY } from "@core/scheduler";
import { SPEECH } from "../src/data";

const sentence = SPEECH.rows.find((r) => r && r[1] && /\s/.test(r[0]))[0];
const due = () => ({ recognise: { state: REVIEW, s: 3, d: 5, reps: 4, lapses: 0, steps: 0,
                                  lastAt: Date.now() - 5 * DAY, dueAt: Date.now() - DAY } });
const base = (kinds) => ({
  v: SCHEMA_VERSION, seen: { [sentence]: due(), "город": due() }, trouble: {}, pinned: [],
  sets: [], drills: {}, unit: {}, flash: ["recognise"], cardKinds: kinds, goal: { day: 0, owed: 20, done: 0 },
});
const dealt = (st) => sessionFor(st, { round: "list", words: [sentence, "город"], title: "Lesson" }).items.map((x) => x.word);

describe("a list round keeps to the chosen kinds", () => {
  it("deals both when both are chosen", () => {
    expect(dealt(base(["words", "sentences"]))).toEqual(expect.arrayContaining([sentence, "город"]));
  });
  it("deals no sentence when only words are chosen", () => {
    const words = dealt(base(["words"]));
    expect(words).toContain("город");
    expect(words).not.toContain(sentence);
  });
  it("and Smart study's review hands in none", () => {
    const leg = nextLeg(base(["words"]), "drill");
    expect(leg.params.words).toEqual(["город"]);
  });
});
