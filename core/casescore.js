/* A score for each case, 0–100, for the cases menu.
 *
 * The owner, 2026-11-27, of the green ticks there: *"Green doesn't mean
 * anything and is just confusing… let's have a score… you don't get 100 by
 * just doing it a few times and being right. It should value consistency,
 * accuracy and broad knowledge (a lot of words consistently). The idea is the
 * reader can see where they are weakest."*
 *
 * Not a tally (§30ar): the case cards already keep an FSRS memory for every
 * thing a case is made of — each word that takes it, each ending rule, its
 * counting rules, its question words (st.caseCards) — and a memory's
 * familiarity is exactly "held, over time, without being forgotten". The
 * case's score is the mean of those over **everything the case has**, an
 * item never met counting as nothing. So:
 *
 *  - consistency: familiarity grows with stability, which only days of right
 *    answers build; three right answers in one evening are a few points;
 *  - accuracy: a miss knocks the memory back, and a card being relearned is
 *    capped (scheduler.js RELEARNING_CAP);
 *  - breadth: «в» and «на» held perfectly are two of the prepositional's
 *    dozen items; the rest pull the mean down until they are held too.
 *
 * `known` and `of` ride along so the menu can say how much of the case has
 * been met at all. Pure. */
import { familiarity } from "./scheduler.js";
import { TRIGGERS } from "./triggers.js";
import { ENDING_RULES, COUNT_RULES, CASE_QUESTIONS } from "./caserules.js";

const COUNT_CASE = { "nom-sg": "nominative", "gen-sg": "genitive", "gen-pl": "genitive" };

/* The keys of everything one case is made of. `offeredIds` (a Set, optional)
   keeps only the triggers the cards can actually deal. */
export function caseItems(caseId, offeredIds) {
  const out = [];
  for (const x of TRIGGERS) if (x.case === caseId && (!offeredIds || offeredIds.has(x.id))) out.push(x.id);
  for (const r of ENDING_RULES) if (r.case === caseId) out.push(`end:${r.id}`);
  for (const r of COUNT_RULES) if (COUNT_CASE[r.wants] === caseId) out.push(`count:${r.id}`);
  if (CASE_QUESTIONS[caseId]) out.push(`q:${caseId}`);
  return out;
}

export function caseScore(cards, caseId, offeredIds) {
  const items = caseItems(caseId, offeredIds);
  let sum = 0, known = 0;
  for (const key of items) {
    const f = familiarity((cards || {})[key] || null);
    if (f !== null) { sum += f; known++; }
  }
  return { score: items.length ? Math.round(sum / items.length) : 0, known, of: items.length };
}
