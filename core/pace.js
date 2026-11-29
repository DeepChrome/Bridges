/* Pace, and a day's grade against it (the owner, 2026-11-29: "Let's give a
 * letter grade for each day. It's a combination of time, performance, and any
 * other metrics… based on the track or level of ambition (name it better)
 * that the user sets when starting. Casual, normal, aggressive, hyper").
 *
 * **Pace** is how much a learner means to do in a day: minutes studied and
 * answers given. It is chosen when a profile is made and changed in Settings.
 * It sets what a day is measured against and nothing else: the schedule, the
 * daily review and the new-word ration are not moved by it.
 *
 * **A day's grade** is three things, each from 0 to 1:
 *   time      minutes studied against the pace's minutes        (weight 0.4)
 *   answers   answers given against the pace's answers          (weight 0.3)
 *   accuracy  the share answered with anything but Again; half
 *             right is nothing, nine in ten is everything       (weight 0.3)
 * More than the pace asks earns no more than meeting it: the grade is for
 * the day's work, not for a binge (§30t). A, B, C or D — there is no F,
 * because a day studied is never a failure; a day not studied has no grade.
 *
 * Pure: a day's { minutes, n, right } in, the grade and its parts out. */

export const PACES = [
  { id: "casual", name: "Casual", minutes: 5, answers: 20 },
  { id: "steady", name: "Steady", minutes: 15, answers: 50 },
  { id: "serious", name: "Serious", minutes: 30, answers: 100 },
  { id: "intense", name: "Intense", minutes: 60, answers: 200 },
];
export const DEFAULT_PACE = "steady";

export const paceById = (id) => PACES.find((p) => p.id === id) || PACES.find((p) => p.id === DEFAULT_PACE);
export const paceOf = (st) => paceById(st && st.pace);

export const GRADE_WEIGHTS = { time: 0.4, answers: 0.3, accuracy: 0.3 };
// Accuracy from which a day earns anything for it, and at which it earns it all.
export const ACCURACY_FLOOR = 0.5;
export const ACCURACY_FULL = 0.9;
// The score each letter starts at.
export const GRADE_AT = [["A", 0.85], ["B", 0.7], ["C", 0.5], ["D", 0]];

const unit = (x) => Math.max(0, Math.min(1, x));

export function dayGrade(day, pace) {
  if (!day || !day.n) return null;
  const p = pace || paceById(DEFAULT_PACE);
  const acc = day.right === undefined || day.right === null ? null : day.right / day.n;
  const parts = {
    time: unit((day.minutes || 0) / p.minutes),
    answers: unit(day.n / p.answers),
    // A day with no accuracy on record is graded on the other two alone.
    accuracy: acc === null ? null : unit((acc - ACCURACY_FLOOR) / (ACCURACY_FULL - ACCURACY_FLOOR)),
  };
  const w = GRADE_WEIGHTS;
  const score = parts.accuracy === null
    ? (w.time * parts.time + w.answers * parts.answers) / (w.time + w.answers)
    : w.time * parts.time + w.answers * parts.answers + w.accuracy * parts.accuracy;
  const letter = GRADE_AT.find(([, at]) => score >= at)[0];
  return { letter, score, parts, accuracy: acc, pace: p };
}
