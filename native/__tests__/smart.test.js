/* Smart study (smart.js): which piece comes next. The three kinds in turn —
   cards that are due, the next step of the lesson, a drill — starting after
   the last one and skipping a kind with nothing to offer. */
import { nextLeg, SMART_ORDER, SMART_CARDS, smartActive } from "../src/smart";
import { STAGES } from "../src/data";

const base = { seen: {}, unit: {}, drills: {}, lowPriority: {} };
const now = Date.UTC(2026, 10, 29, 20);
const DAY = 86400000;
const due = (k) => ({ recognise: { state: 2, s: 3, d: 5, reps: 3, lapses: 0, steps: 0, lastAt: now - 5 * DAY, dueAt: now - k * DAY } });

it("with nothing due, starts on the lesson Continue would open, then a drill, then the lesson again", () => {
  const a = nextLeg(base, null, now);
  expect(a.kind).toBe("lesson");
  expect(a.tab).toBe("Learn");
  expect(a.params).toMatchObject({ unitId: STAGES[0].core.id, index: 0 });
  const b = nextLeg(base, "lesson", now);
  expect(b).toMatchObject({ kind: "drill", tab: "Practice", route: "Drill", params: { type: "mixed", all: true } });
  expect(nextLeg(base, "drill", now).kind).toBe("lesson");
});

it("deals the cards that are due first, most overdue first, a handful at a time, never one set aside", () => {
  const seen = {};
  for (let k = 0; k < 14; k++) seen[`слово${k}`] = due(k + 1);
  const st = { ...base, seen, lowPriority: { "слово13": now } };
  const leg = nextLeg(st, null, now);
  expect(leg).toMatchObject({ kind: "review", tab: "Study", route: "Cards" });
  expect(leg.params.round).toBe("list");
  expect(leg.params.words.length).toBe(SMART_CARDS);
  expect(leg.params.words[0]).toBe("слово12");
  expect(leg.params.words).not.toContain("слово13");
  // After the cards, the lesson; after the drill, cards again.
  expect(nextLeg(st, "review", now).kind).toBe("lesson");
  expect(nextLeg(st, "drill", now).kind).toBe("review");
  expect(SMART_ORDER).toEqual(["review", "lesson", "drill"]);
});

it("is off until started", () => { expect(smartActive()).toBe(false); });