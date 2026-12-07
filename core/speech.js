/* The rules the speaking and listening activities share, apart from any screen.
 *
 * Three things, all pure: which lemmas a sentence exercises, which sentence from a
 * unit's pool to ask next, and what grade each word earns from an alignment. The
 * alignment itself comes from compare.js; the activities only add a transcript —
 * typed for Hear, recognised for Say — and hand the result here.
 */

import { fold, TOKEN } from "./util.js";
import { charDistance, compare, words } from "./compare.js";

/* The curriculum lemmas a sentence contains, each once, in order of appearance.
   Reads the same index the word links use, so a word is "in" the sentence exactly
   when tapping it would open an entry. */
export function sentenceLemmas(ru, IX) {
  const out = [];
  const re = new RegExp(TOKEN.source, "g");
  let m;
  while ((m = re.exec(ru || "")) !== null) {
    const hit = IX[fold(m[0])];
    if (hit && hit.length && !out.includes(hit[0])) out.push(hit[0]);
  }
  return out;
}

/* One row from a pool, preferring sentences that contain a lemma the lesson is
   teaching so the activity reinforces what was just met rather than the unit at
   large. `want` is a Set of lemma indices; with none matching, any row will do —
   unless `onlyWanted`, in which case null, so a caller can fall through to a wider
   pool rather than take an unrelated sentence from a narrow one. */
export function pickPrompt(rows, idxs, want, IX, random, onlyWanted) {
  if (!idxs || !idxs.length) return null;
  const rnd = random || Math.random;
  const preferred = want && want.size
    ? idxs.filter((i) => sentenceLemmas(rows[i][0], IX).some((l) => want.has(l)))
    : [];
  if (!preferred.length && onlyWanted) return null;
  // Easiest first: the shorter half of what qualifies, at random within it. A
  // uniform draw handed a fourteen-word sentence as readily as a four-word one.
  const from = (preferred.length ? preferred : idxs).slice()
    .sort((a, b) => (rows[a][2] || 0) - (rows[b][2] || 0));
  const easy = from.slice(0, Math.max(3, Math.ceil(from.length / 2)));
  return rows[easy[Math.floor(rnd() * easy.length)]] || null;
}

/* Per-lemma grades from an alignment (ROADMAP P5.4 / P5.9).
 *
 *   ok        -> Good, or Easy when the whole sentence was right first time,
 *                or Hard when a hint was used — recognised, not recalled
 *   sub, del  -> Again
 *   ins       -> nothing: an extra word has no expected lemma to grade
 *
 * A lemma met twice in one sentence takes its worst grade — getting «не» right
 * once and wrong once is not a Good. Only expected words are graded, and only those
 * the index knows; a word outside the curriculum has no card to grade. */
/* The tags the feedback service put on one attempt, each once. A word tagged
   CASE under a grammar note that also says CASE is one slip, not two; the count
   the trouble bank keeps is of slips, so both runners take their tags from here. */
export function feedbackTags(fb) {
  const out = [];
  const seen = new Set();
  const add = (t) => { if (t && !seen.has(t)) { seen.add(t); out.push(t); } };
  for (const g of (fb && fb.grammar) || []) add(g.tag);
  for (const w of (fb && fb.words) || []) for (const t of w.tags || []) add(t);
  return out;
}

/* Below this index a lemma is a function word — «не», «и», «в» — met on every
   screen and not what a sentence activity is evidence about. */
export const SPEECH_SKIP_TOP = 100;

/* How much of a written scenario has to be followed before its words count as
 * met (§30l). A question missed is not evidence about any one word, so the
 * conversation is judged whole: above this share the content words are Good,
 * below it they are graded not at all.
 *
 * Here rather than in the activity because the simulator grades the same way,
 * and it had its own `0.8` written into it — two copies of a learning rule, so
 * a sweep of one would have measured the other unchanged (§22).
 *
 * **Three of five, swept** (2026-09-11, `--scene-followed`, two bars × three
 * seeds × 168 lessons). At four of five the scenario was withholding most of
 * its reinforcement: a word came back 22–39 % less often than under the
 * per-sentence passages it replaced, which was most of why the review load fell
 * and is not something to be pleased about.
 *
 *   bar   struggling passed   asked again   leeches   backlog days
 *   0.6         116.3            10,968       8.3         0.3
 *   0.8         111.3             7,893      11.3         1.7
 *
 * **It is a trade and not a free win.** The learner who needs it gains five
 * lessons, three fewer leeches and its backlog; the steady learner loses about
 * two lessons (164.3 → 162.0), because words that now enter the scheduler are
 * words that can be asked and missed. Taken because the struggling learner is
 * the standing open problem and the steady one is not.
 *
 * The honest cost in meaning: three of five is a weaker claim to have followed
 * a conversation than four of five. It is above chance on four options, and it
 * is not comprehension. */
export const SCENE_FOLLOWED = 0.6;

/* A substituted word that is the same lemma a letter or two off — «книга» for
   «книгу» — is the word known and the ending not: half credit and Hard, with
   the expected form named, rather than a whole-word lapse (the pedagogy
   review, 2026-09-08). */
export function nearMiss(a, IX) {
  if (!a || a.status !== "sub" || !a.said || !a.expected) return false;
  const s = fold(a.said), e = fold(a.expected);
  const hs = IX[s], he = IX[e];
  if (!hs || !he || !hs.length || !he.length || hs[0] !== he[0]) return false;
  return charDistance(s, e) <= 2;
}

/* How a word sounds, near enough for a recogniser's spelling of it: the
   letters an ear cannot tell apart in speech are folded together — voiced and
   voiceless pairs (ж/ш, з/с, д/т, б/п, в/ф, г/к), ы after ж ш ц, unstressed
   о as а, е and я as и, the signs dropped, a doubled letter single. */
const VOICELESS = { б: "п", в: "ф", г: "к", д: "т", ж: "ш", з: "с" };
export function soundKey(w) {
  return fold(w).replace(/[ьъ]/g, "")
    .replace(/[бвгджз]/g, (c) => VOICELESS[c])
    .replace(/щ/g, "ш").replace(/ы/g, "и").replace(/о/g, "а").replace(/[ея]/g, "и").replace(/ю/g, "у")
    .replace(/(.)\1+/g, "$1");
}
/* A recogniser's spelling of the word that sounds like it: the same key, or
   one letter off it on a word of five letters or more. Never a different
   lemma by meaning alone — «шили» for «жили» passes because it is what a
   phone writes for «жили» said a little soft, not because they are related. */
export function soundsLike(said, expected) {
  if (!said || !expected) return false;
  const a = soundKey(said), b = soundKey(expected);
  if (a === b) return true;
  return b.length >= 5 && charDistance(a, b) <= 1;
}

/* Drive mode's verdict (the owner, 2026-12-07: "Really doesn't accept how I
   pronounce zhili"). In a car, over road noise, the recogniser's spelling of a
   short word is often another word that sounds like it; a drive asks whether
   the learner can say it, and only a first-try right is graded at all. So a
   word passes when it was said, was a near miss of itself, or sounds like it. */
export function drivePassed(alignment, IX) {
  const expected = (alignment || []).filter((a) => a.expected);
  if (!expected.length) return false;
  return expected.every((a) => a.status === "ok" || nearMiss(a, IX)
    || (a.status === "sub" && soundsLike(a.said, a.expected)));
}

/* Whether a spoken sentence passes (the owner, 2026-09-19: "it almost always
   marks me wrong"). The recogniser was measured on correct speech at a median
   WER of 17 % (§30c) — it hears «сделала» for «сделал» and «твоя» for «твой»
   — so a verdict that wants every letter is grading the recogniser as much as
   the learner. A sentence passes when every expected word was said or was a
   near miss of itself (same lemma, two letters off); the near-missed word
   still grades Hard, so the ending is not forgotten, and the Worker's
   feedback still names a case error when the transcript really has one. */
export function sayPassed(alignment, IX) {
  const expected = (alignment || []).filter((a) => a.expected);
  if (!expected.length) return false;
  return expected.every((a) => a.status === "ok" || nearMiss(a, IX));
}

/* **Each word marked as it is said** (the owner, 2026-12-03: "highlight what
   was said well and what wasn't (like Duolingo) when it's a sentence… Do it
   live though (each word gets a color immediately after its said) but make
   sure it's accurate"). → one mark per word of the target, in order: "ok"
   (said), "near" (a near miss of itself, which still passes), "miss", or null
   (not reached yet).

   Accuracy is the whole difficulty, because a partial hearing is a *prefix*
   of the sentence and the recogniser revises its last word as more arrives:
   - The hearing is aligned against the best-fitting **prefix** of the
     target, not the whole: aligned whole, «Где мая» against «Где моя книга»
     ties a substitution of «книга» with a deletion of it, and the tie went to
     the substitution, marking a word nobody had reached yet.
   - Until the hearing is final, the **last word reached is never red**: it
     may still be the recogniser half-way through it. It turns red once
     something after it is heard, or at the end.
   - Final, every word not said is a miss. The same `nearMiss` that lets a
     sentence pass decides amber, so the colours cannot disagree with the
     verdict. */
export function liveMarks(heard, target, IX, final = false, lenient = false) {
  const said = words(heard || "");
  const expected = words(target || "");
  const n = said.length, m = expected.length;
  const marks = new Array(m).fill(null);
  if (!m) return marks;
  const d = [];
  for (let i = 0; i <= n; i++) { d.push(new Array(m + 1)); d[i][0] = i; }
  for (let j = 0; j <= m; j++) d[0][j] = j;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const same = said[i - 1] === expected[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j - 1] + same, d[i - 1][j] + 1, d[i][j - 1] + 1);
    }
  }
  // How far into the sentence the hearing reaches: the prefix it fits best,
  // and of equals the longest — «Где книга» has skipped «моя» and said
  // «книга», which is two facts to show now, not after the end. A word still
  // arriving lands on the last reached word, which is held back below.
  // Final, it is all of it.
  let end = m;
  if (!final) {
    end = 0;
    for (let j = 0; j <= m; j++) if (d[n][j] <= d[n][end]) end = j;
  }
  let i = n, j = end, last = -1;
  const status = new Array(m).fill(null);
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0) {
      const same = said[i - 1] === expected[j - 1] ? 0 : 1;
      if (d[i][j] === d[i - 1][j - 1] + same) {
        const a = { said: said[i - 1], expected: expected[j - 1], status: same ? "sub" : "ok" };
        // `lenient`: drive mode's verdict (drivePassed), so its colours agree with it.
        status[j - 1] = a.status === "ok" ? "ok"
          : nearMiss(a, IX) || (lenient && soundsLike(a.said, a.expected)) ? "near" : "miss";
        if (last < 0) last = j - 1;
        i--; j--; continue;
      }
    }
    if (j > 0 && (i === 0 || d[i][j] === d[i][j - 1] + 1)) { status[j - 1] = "miss"; j--; }
    else i--;
  }
  for (let k = 0; k < end; k++) marks[k] = status[k];
  // The word the hearing is on may still change: never red before it is final.
  if (!final && last >= 0 && marks[last] === "miss") marks[last] = null;
  if (!final && last >= 0) for (let k = last + 1; k < end; k++) marks[k] = null;
  return marks;
}

/* Of the recogniser's alternatives, the one closest to what was asked for.
   The learner was trying to say the target, so when the engine is unsure
   between two hearings the one that matches is the fairer reading; a wrong
   sentence is still wrong against every alternative. */
export function closestTranscript(alternatives, target) {
  let best = null, bestWer = Infinity, bestChars = Infinity;
  for (const t of alternatives || []) {
    if (typeof t !== "string") continue;
    const w = compare(t, target).wer;
    // Same number of words off: the one closer letter for letter — «чая» for
    // «чай» over «кофе» — since that is the one a near miss can pass.
    const ch = charDistance(t, target);
    if (w < bestWer || (w === bestWer && ch < bestChars)) { best = t; bestWer = w; bestChars = ch; }
  }
  return best;
}

export function gradeAlignment(alignment, IX, opts) {
  const firstTry = !opts || opts.firstTry !== false;
  const hinted = !!(opts && opts.hinted);
  const grade = {};
  for (const a of alignment || []) {
    if (!a.expected) continue;
    const hit = IX[fold(a.expected)];
    if (!hit || !hit.length) continue;
    const i = hit[0];
    // Content words only: a sentence right or wrong says nothing about «не».
    if (i < SPEECH_SKIP_TOP) continue;
    // Capped at Good: one sentence said right is not "Easy" for every word in it.
    const g = a.status === "ok" ? (hinted ? 2 : 3) : nearMiss(a, IX) ? 2 : 1;
    grade[i] = i in grade ? Math.min(grade[i], g) : g;
  }
  void firstTry;
  return Object.keys(grade).map((k) => ({ i: Number(k), grade: grade[k] }));
}

/* The share of a sentence that was right, a near miss counting half. */
export function alignmentCredit(alignment, IX) {
  const expected = (alignment || []).filter((a) => a.expected);
  if (!expected.length) return { credit: 0, ok: 0, near: 0, n: 0 };
  let ok = 0, near = 0;
  for (const a of expected) {
    if (a.status === "ok") ok++;
    else if (nearMiss(a, IX)) near++;
  }
  return { credit: (ok + near / 2) / expected.length, ok, near, n: expected.length };
}
