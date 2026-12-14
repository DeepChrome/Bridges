/* Tests for core/ — the logic both platforms share.
 *
 * The web suites drive the DOM and the browser suite drives layout; neither reaches
 * the rules underneath. Since core/ is now the single implementation of folding,
 * scheduling and question generation, a bug here is a bug in both apps at once.
 *
 *   node tools/core.test.mjs
 */

import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import { fold, bare, translit, translitBack, firstSense, askSense, onSense, shuffle, sample, TOKEN,
         cardGloss, cardSenses, CARD_GLOSS }
  from "../core/util.js";
import { fsrsReview, fsrsPreview, isTrouble, retrievability, gradeFor, applyGrade }
  from "../core/fsrs.js";
import { split, merge, diff, isEmpty, memoryRepo, validLog, cardRow, rowCard, SETTING_KEYS }
  from "../core/repo.js";
import * as S from "../core/scheduler.js";
import * as SK from "../core/skills.js";
import { buildSession, requeue, interleave, dailyFor, QUEUE_DEFAULTS, frontFor, stepToday,
         cardKind, kindsOf, mixNew, practiceSession, rollGoal, spendGoal, goalBadge, goalSession, goalPerDay,
         weekdayOf, isStudyDay, GOAL_REVIEWS, GOAL_CAP_DAYS, GOAL_MAX,fillPriority, meaningHole, cooledDown,
         FILL_COOLDOWN_DAYS, RARE_CHANCE, RARE_HOLD_DAYS, fillHoldDays, fillReady, FILL_HOLD_MAX_DAYS,
         STUCK_AT, REST_DAYS, noteAnswer, isResting, againGap } from "../core/queue.js";
import { SCENARIOS } from "../core/scenarios.js";
import { quizPassed, PASS_MARK, RELIEF_MARK, RELIEF_AFTER } from "../core/state.js";
import { SCHEMA_VERSION, MIGRATIONS, migrate, recordAttempt, tagAttempt, speechDefault, ATTEMPT_CAP,
         talkAllowance, startTalkSession, TALK_SESSIONS_PER_DAY, TALK_TURNS }
  from "../core/state.js";
import { compare, words, charDistance } from "../core/compare.js";
import { ERROR_TAGS, TAG_IDS, isTag, tagInfo } from "../core/errortags.js";
import { makeQuestions, SAY_MAX_WORDS, QUIZ_N, QUIZ_MIN, QUIZ_WORDS, DRILL_TYPES, SPEECH_MIX, FORM_MIX, DRILL_MIX, REVIEW_MIX, GRAMMAR_IN_LESSON, QUIZ_KINDS, PRODUCE_AT,
         lessonSize, lessonWordsOf, lessonCountOf, LESSON_RAMP, LESSON_SIZE, FINAL_N, SHADOW_POOL_MIN, CASE_ROWS, ADJ_STEMS, adjStem,
         LESSON_FREE_RANK, WORD_DRILLS, WORD_DRILL_N, WORD_SENTENCE_MIX }
  from "../core/questions.js";
import { LETTERS, VOWEL_PAIRS, VOWEL_CHART, TRAPS,
         soundPairs, pairDiff, pairLemma } from "../core/alphabet.js";
import { TOPICS, checkGrammar, russianIn, topicFor } from "../core/grammar.js";
import { wordFacts, conjugation, stemChange, nounStem, genderWhy, stressAt, irregularities, FACT_REFS } from "../core/facts.js";
import { ENDINGS, checkEndings, rankEndings } from "../core/endings.js";
import { quirks, quirkOfForm, QUIRK_GROUPS } from "../core/quirks.js";
import { ambiguousSpellings, spokenKey } from "./build_form_audio.mjs";
import { sentenceLemmas, gradeAlignment, feedbackTags, nearMiss, alignmentCredit, SPEECH_SKIP_TOP,
         sayPassed, closestTranscript, liveMarks, drivePassed, soundsLike, soundKey }
  from "../core/speech.js";
import { describeForm, summarise, formFlags, grammarTags, tableLabel } from "../core/forms.js";
import { parseDeep, makeSearch, makeResolve, MATCH } from "../core/search.js";
import { decodeShapes, slotsOf, buildTables } from "../core/paradigm.js";
import { makeHydrator, makeDeepIndex } from "../core/entry.js";
import { ICONS, ACTIVITY_ICONS, iconFor } from "../core/icons.js";
import { AV, AV_IDS, avatarOf, AV_CREDIT } from "../core/avatars.js";
import { POSES, LINES, MAX_WORDS, guideLine, poseFor, reactionFor, GUIDE } from "../core/guide.js";
import { leanOf, leanNudge, LEAN_MIN_WORDS, LEAN_GAP, LEAN_SHARE, LEAN_EVERY_DAYS } from "../core/lean.js";
import { hintSteps, hintMask, hintMode, partialFor } from "../core/hint.js";
import { opsOf, opsOfState, applyOps, newer, opKv, opCard, opLog, opLogDel, parseId, logOf, validOp,
         parseToken, makeToken, isPairCode } from "../core/sync.js";
import { typeRu, hasLatin, LEGEND } from "../core/typing.js";

import { loadPayload, PARTS } from "./payload.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = loadPayload(ROOT);

/* The payload stores paradigms and sentences once, shared; entries are filled out
   on the way in. Set up here because more than one group needs it. */
const DEEP = parseDeep(DATA.deep || "");
const DEEP_BY_BARE = makeDeepIndex(DEEP);
const hydrate = makeHydrator({
  deepIndex: () => DEEP_BY_BARE, shapes: DATA.shapes, slots: DATA.slots,
  sent: DATA.sent,
});
// Both apps do exactly this at load, and the drill generators read `w.t` and `w.x`
// straight off the lemma — so the suite has to stand in the same place they do.
DATA.lemmas.forEach(hydrate);

let failures = 0, checks = 0;
const ok = (cond, label, extra) => {
  checks++;
  console.log((cond ? "  pass  " : "  FAIL  ") + label +
              (cond || extra === undefined ? "" : "  → " + extra));
  if (!cond) failures++;
};
const group = (n) => console.log("\n" + n);

/* ------------------------------------------------------------------ util */

group("folding");
ok(fold("Кни́гу") === "книгу", "strips stress and lowercases", fold("Кни́гу"));
ok(fold("ёлка") === "елка", "folds ё to е", fold("ёлка"));
ok(fold("  СЕБЕ ") === "себе", "trims");
ok(fold("во́ду") === fold("воду"), "stressed and plain forms fold together");
ok(bare("кни́га") === "книга", "bare keeps case, drops the accent");

group("each word of a spoken sentence marked as it is said (2026-12-03)");
{
  const T = "Где моя книга?";
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const live = (h) => liveMarks(h, T, {}, false), fin = (h) => liveMarks(h, T, {}, true);
  ok(same(live(""), [null, null, null]), "nothing heard, nothing marked");
  ok(same(live("Где"), ["ok", null, null]), "a word said is green at once; the rest wait");
  // A partial hearing is a prefix: aligned whole, «мая» was taken for «книга».
  ok(same(live("Где мая"), ["ok", null, null]), "the word being said is never red before it is final");
  ok(same(live("Тут моя"), ["miss", "ok", null]), "a wrong word turns red once the next is heard");
  ok(same(live("Где книга"), ["ok", "miss", "ok"]), "a skipped word is red as soon as the next is said");
  ok(same(fin("Где моя"), ["ok", "ok", "miss"]), "final, what was not said is a miss");
  ok(same(fin("Тут моя книга"), ["miss", "ok", "ok"]), "final, the one wrong word alone is red");
  // The colours cannot disagree with the verdict: amber is exactly a passing near miss.
  const IX = DATA.index || {};
  const near = liveMarks("Где мой книга", T, IX, true);
  const passes = sayPassed(compare("Где мой книга", T).alignment, IX);
  ok((near[1] === "near") === passes && near[1] !== "ok", "amber where the verdict lets a near miss pass", JSON.stringify(near));
}

group("drive mode hears a word by its sound (2026-12-07)");
{
  /* "Really doesn't accept how I pronounce zhili": a recogniser writes a
     word it half-heard as another word that sounds like it. */
  const IX = DATA.index || {};
  const pass = (said, want) => drivePassed(compare(said, want).alignment, IX);
  ok(soundKey("жили") === soundKey("шили"), "ж and ш sound alike", soundKey("шили"));
  ok(soundKey("жили") === soundKey("жыли"), "ы after ж is и");
  ok(pass("шили", "жили") && pass("жилы", "жили"), "a sound-alike passes in a drive");
  ok(!sayPassed(compare("шили", "жили").alignment, IX), "…and not in Say, which stays strict");
  ok(!pass("были", "жили") && !pass("мили", "жили"), "another consonant does not");
  ok(pass("Мы шили в Москве", "Мы жили в Москве"), "inside a sentence too");
  ok(!pass("Мы были в Москве", "Мы жили в Москве"), "but a different word in a sentence is still wrong");
  ok(pass("унивирситет", "университет"), "a long word one sound off passes");
  ok(soundsLike("шили", "жили") && !soundsLike("", "жили"), "soundsLike needs a hearing");
  const marks = liveMarks("Мы шили в Москве", "Мы жили в Москве", IX, true, true);
  ok(marks[1] === "near", "the drive's colours agree: a sound-alike is amber", JSON.stringify(marks));
}

group("hands-free flashcards: what a spoken grade means (2026-12-08)");
{
  const { parseHandsFree: P, HANDS_WORDS } = await import("../core/handsfree.js");
  const g = (s) => (P(s) || {}).grade, c = (s) => (P(s) || {}).command;
  ok(g("again") === 1 && g("Hard.") === 2 && g("good") === 3 && g("Easy!") === 4, "the four buttons by name");
  ok(g("ok") === 3 && g("okay") === 3 && g("I forgot") === 1 && g("too easy") === 4, "the ways people say them");
  ok(g("хорошо") === 3 && g("легко") === 4 && g("трудно") === 2, "and in Russian");
  ok(g("good, no wait, easy") === 4, "the last word said wins");
  ok(c("say it again") === "repeat" && c("repeat") === "repeat", "\"say it again\" repeats, not Again");
  ok(c("undo") === "undo" && c("go back") === "undo" && c("skip") === "skip" && c("stop") === "stop", "the commands");
  ok(g("good, next") === 3, "a grade beside \"next\" is the grade");
  ok(P("banana") === null && P("") === null && P("goodbye") === null, "nothing else is an answer, not inside another word");
  ok(HANDS_WORDS.includes("easy") && HANDS_WORDS.includes("repeat"), "the engine is told the words");
  ok(P("not good") === null && P("not easy") === null && P("не легко") === null, "a grade denied is no grade");
  ok(g("not good, hard") === 2 && g("no idea") === 1 && g("I don't know") === 1, "and what follows it still counts");
  ok(P("назад", "назад back") === null && P("stop", "стоп stop") === null, "the card's own word is not a command");
  ok(c("stop", "город city") === "stop" && g("good", "хорошо good") === 3, "other cards' commands work, and a grade is always a grade");
  const { isSpeech, gradeCue, HANDS_TIMEOUT_MS, HANDS_TICKS } = await import("../core/handsfree.js");
  ok(isSpeech("next") && isSpeech("город") && isSpeech("um"), "anything written out was said (2026-12-09)");
  ok(!isSpeech("") && !isSpeech("   ") && !isSpeech(null) && !isSpeech("…"), "an empty hearing is not speech");
  const { isEcho } = await import("../core/handsfree.js");
  ok(isEcho("город", "го́род") && isEcho("To go", "to go (on foot)"), "the card's own reading heard back is an echo");
  ok(!isEcho("city", "го́род") && !isEcho("to go home", "to go") && !isEcho("", "город") && !isEcho("next", ""),
     "anything else said is the learner");
  ok(gradeCue(1) === "wrong" && gradeCue(2) === "wrong" && gradeCue(3) === "right" && gradeCue(4) === "right",
     "again and hard sound wrong, good and easy right");
  ok(HANDS_TIMEOUT_MS === 30000 && HANDS_TICKS > 0 && HANDS_TICKS * 1000 < HANDS_TIMEOUT_MS,
     "thirty seconds of nothing, the last few ticking");
}

group("re-buying a flagged recording");
{
  /* A flag moves a recording on to a rendering not yet tried — never back to
     one a reviewer already flagged (the second flag on «мужчина» bought back
     the first clip it had replaced, 2026-10-07). */
  const { rebuyLadder, clipId } = await import("../tools/build_word_audio.mjs");
  const it = { verdicts: [{ verdict: "flag", id: "first" }, { verdict: "flag", id: "second" }], rebought: ["second"] };
  const ids = rebuyLadder("мужчина", null, it, "second").map((h) => (h ? h : "bare"));
  ok(ids.length > 0, "something is left to try", ids.join(","));
  const firstAgain = rebuyLadder("мужчина", null,
    { verdicts: [{ verdict: "flag", id: clipId("мужчина") }], rebought: [] }, "other");
  ok(!firstAgain.includes(""), "a rendering flagged before is not offered again", firstAgain.join(","));
}

group("tokenising");
{
  // The accent must stay inside the token, or a stressed word splits in two.
  const toks = "Я пью во́ду.".match(TOKEN);
  ok(toks.length === 3, "a stressed sentence yields three tokens", JSON.stringify(toks));
  ok(toks[2] === "во́ду", "the accent stays attached", toks[2]);
}

group("transliteration");
ok(translit("sebe") === "себе", "sebe", translit("sebe"));
ok(translit("kniga") === "книга", "kniga", translit("kniga"));
ok(translit("shchi") === "щи", "multi-letter clusters win", translit("shchi"));
ok(translitBack("щи") === "shchi", "and round-trip back", translitBack("щи"));
ok(firstSense({ e: "tea, tea-party, methinks", b: "чай" }) === "tea",
   "firstSense takes the first gloss only");
// «к» asked as "to" read as a question with nothing in it (2026-10-04).
ok(askSense({ e: "to, towards; by (a time)", b: "к", p: "other" }) === "to, towards",
   "a one- or two-letter sense brings the rest of its group");
ok(askSense({ e: "I, me", b: "я", p: "pronoun" }) === "I, me", "«я» is asked as \"I, me\"");
ok(askSense({ e: "tea, tea-party", b: "чай" }) === "tea", "a real word stays alone");
ok(askSense({ e: "to try, to attempt", b: "пробовать", p: "verb" }) === "to try",
   "a verb keeps its first sense");

group("a card's meaning is a translation (§30db)");
{
  // Wiktionary's own first senses for the words the owner reported, 2026-11-11/12.
  const cases = [
    ["выстрел", "shot, gunshot (launching or firing of a projectile; the sound of the firing)", "shot, gunshot"],
    ["нет", "there is not, there are no [with genitive ‘something’ and у (u, + genitive) ‘possessed by someone’] (often idiomatically)", "there is not, there are no"],
    ["же", "Marks an objection by pointing to the rationale behind said objection: after all, but", "after all, but"],
    ["такой", "such (a), such, that/this kind/sort/type of, those/these kinds/sorts/types of, like that/this/those/these; in the negative also: no such", "such"],
    ["итак", "so, now, right, okay (used at or near the beginning of a sentence, which is a logical conclusion)", "so, now, right, okay"],
    ["себя", "myself, yourself, himself, herself, itself, ourselves, yourselves, themselves (no nominative case)", "myself, yourself, himself, herself, itself, ourselves"],
    ["являться", "to be [with instrumental ‘something’] (often used in literary contexts)", "to be"],
    ["книга", "book", "book"],
  ];
  for (const [b, g, want] of cases) ok(cardGloss(g) === want, `«${b}» on a card reads "${want}"`, cardGloss(g));
  // An explanation with no translation in it is refused, not cut.
  const refused = [
    ["по", "used broadly to indicate action, typically involving movement, across a surface or across several things in a generally flat plane; across, on, along, down, up, all over, (all)…"],
    ["то", 'Optional part of "е́сли (jésli, “if”) …, то (to, “then”) …"–type constructions, sometimes translated to "then"'],
    ["это", 'Generic demonstrative pronoun. Translated as "this" or "that" (or their plural forms, "these" or "those"), depending'],
    ["вот", "Used in place of a pronoun to direct attention towards something; this (is), here (is), that (is), there (is)"],
    // «такой»'s later senses: a short head that is still a definition.
    ["такой 3", "used with a pronoun, name or noun to specify the meaning of кто (kto) as \"what's the nature/essence (of)\""],
    ["такой 4", "used with (usually after) a noun when speaking of the existence of something resembling what has just been observed"],
  ];
  ok(cardGloss("used, second-hand") === "used, second-hand", "a translation that starts with \"used\" survives");
  {
    const takoi = cardSenses([{ g: "such (a), such, that/this kind/sort/type of, those/these kinds/sorts/types of, like that/this/those/these; in the negative also: no such" },
                              { g: "such (a), such (used to indicate a sufficient degree of something, such that the following clause is true)" },
                              { g: refused[4][1] }, { g: refused[5][1] }]);
    ok(takoi.length === 1 && takoi[0].g === "such", "«такой» on a card is one line, \"such\"", JSON.stringify(takoi));
  }
  for (const [b, g] of refused) ok(cardGloss(g) === null, `«${b}»'s explanation is refused`, cardGloss(g));
  ok(cardSenses([{ g: refused[0][1] }, { g: "for, on, about" }]) === null,
     "a first sense with no translation sends the card back to the gloss");
  const list = cardSenses([{ g: cases[0][1], x: [1] }, { g: refused[3][1] }, { g: "report (of a gun)", t: ["dated"] }]);
  // A short sense keeps its bracket: "report (of a gun)" is the disambiguation
  // a card wants, as "you (singular, informal)" is; only a sense that runs long
  // is cut back to the text before it.
  ok(list.length === 2 && list[0].g === "shot, gunshot" && list[0].x && list[1].g === "report (of a gun)" && list[1].t,
     "later senses are cut the same way or left off, keeping their examples and labels", JSON.stringify(list));
  ok(list.every((s) => s.g.length <= CARD_GLOSS), "nothing on a card runs past the cap");
}
{
  // «вилка» is taught as "fork"; the plug sentence is another word (2026-10-05).
  const fork = { e: "fork; plug", b: "вилка", p: "noun" };
  const xs = [{ ru: "Если вилка запачкается…", en: "If the plug gets dirty…" },
              { ru: "Где вилки?", en: "Where are the forks?" }];
  ok(onSense(fork, xs).length === 1 && /forks/.test(onSense(fork, xs)[0].en),
     "examples keep to the meaning the word is taught in");
  ok(onSense(fork, [xs[0]]).length === 1, "…and keep all when none match");
}
ok(askSense({ e: "go, walk", b: "идти", p: "verb" }) === "to go",
   "a short verb keeps its \"to\" and is not widened");

group("table names");
// A verb's personal forms are its present or its future, by aspect (2026-10-05).
ok(tableLabel("Present / Future", "imperfective") === "Present", "an imperfective's personal forms are its present");
ok(tableLabel("Present / Future", "perfective") === "Future", "a perfective's are its future");
ok(tableLabel("Present / Future", "both") === "Present / Future", "a verb of both aspects keeps both");
ok(tableLabel("Past", "perfective") === "Past" && tableLabel("Declension") === "Declension", "other tables keep their names");

group("shuffle and sample");
{
  const src = [1, 2, 3, 4, 5];
  const copy = src.slice();
  const out = sample(src, 3);
  ok(out.length === 3, "sample returns the requested count");
  ok(JSON.stringify(src) === JSON.stringify(copy), "sample does not mutate its input");
  ok(new Set(out).size === 3, "sample does not repeat");
  const big = Array.from({ length: 200 }, (_, i) => i);
  ok(JSON.stringify(shuffle(big.slice())) !== JSON.stringify(big), "shuffle reorders");
}

/* ------------------------------------------------------------------ fsrs */

group("FSRS");
{
  let card, day = 0;
  const ivs = [];
  for (let i = 0; i < 5; i++) {
    card = fsrsReview(card, 3, day);
    ivs.push(card.due - day);
    day = card.due;
  }
  ok(ivs.every((v, i) => i === 0 || v > ivs[i - 1]),
     "repeated Good lengthens the interval each time", ivs.join(", "));
  ok(ivs[0] >= 3 && ivs[0] <= 5, "the first Good lands around 4 days", String(ivs[0]));
  ok(card.d >= 1 && card.d <= 10, "difficulty stays in range", String(card.d));

  const lapsed = fsrsReview(card, 1, day);
  ok(lapsed.s < card.s, "Again reduces stability", `${card.s.toFixed(1)} → ${lapsed.s.toFixed(1)}`);
  ok(lapsed.due === day, "Again schedules the card for the same day");
  ok(lapsed.lapses === 1, "Again records a lapse");

  const hard = fsrsReview(card, 2, day);
  const easy = fsrsReview(card, 4, day);
  ok(hard.due < easy.due, "Hard schedules sooner than Easy",
     `${hard.due - day}d vs ${easy.due - day}d`);

  const fresh = fsrsPreview(undefined, 0);
  ok(fresh[1] === "now" && /d$/.test(fresh[3]),
     "a new card previews Again as now and Good in days", JSON.stringify(fresh));

  let t = undefined;
  for (let i = 0; i < 5; i++) t = fsrsReview(t, 1, i);
  ok(isTrouble(t), "four lapses on kept cards bank a word as trouble");
  ok(!isTrouble(fsrsReview(undefined, 3, 0)), "one good answer does not");
  // A lapse is an Again on a card the learner had kept: same-day repeats are
  // learning steps and count for nothing, and a first Again is not a lapse.
  let n = fsrsReview(undefined, 1, 10);
  n = fsrsReview(n, 1, 10);
  n = fsrsReview(n, 3, 10);
  ok(n.lapses === 0 && !isTrouble(n), "Again, Again, Good on one day is learning, not lapsing",
     JSON.stringify(n));
  ok(n.d === fsrsReview(undefined, 1, 10).d, "and leaves difficulty where the first answer set it");
  const kept = fsrsReview(fsrsReview(undefined, 3, 10), 1, 14);
  ok(kept.lapses === 1, "an Again days later on a kept card is a lapse");

  ok(retrievability(0, 10) === 1, "recall is certain on the day of review");
  ok(retrievability(100, 10) < retrievability(10, 10), "and decays with time");
}

/* --------------------------------------------------------------- grading */
/* gradeFor and applyGrade are the runners' rule, shared by web and native since
   P0.6 — each used to carry its own copy. The flashcard screens (web rateCard, native
   Study) still carry a third rule that clears trouble only on Good or better; that
   divergence is recorded here rather than silently unified. */

group("grading");
{
  ok(gradeFor(true, false) === 3, "a plain right answer is Good");
  ok(gradeFor(true, true) === 2, "right with the table open is Hard — recognised, not recalled");
  ok(gradeFor(false, false) === 1 && gradeFor(false, true) === 1, "wrong is Again either way");

  // Repeated Again makes a leech. isTrouble has two branches — four lapses, or high
  // difficulty after three reviews — and the difficulty branch trips first here, so
  // the bank counts every Again from that point on, not only the fourth.
  let seen = {}, trouble = {};
  for (let i = 0; i < 4; i++) ({ seen, trouble } = applyGrade(seen, trouble, "слово", 1, i));
  ok(isTrouble(seen["слово"]), "four lapses through applyGrade bank the word");
  ok(trouble["слово"] >= 1, "and the bank counts the lapses since it became one",
     String(trouble["слово"]));
  const banked = trouble["слово"];

  // Trouble clears exactly when a recall lifts the card out of leech territory. A
  // word four lapses deep never leaves it — lapses do not decay — so this recall
  // must not clear it.
  const r = applyGrade(seen, trouble, "слово", 3, 5);
  ok(r.card.reps === seen["слово"].reps + 1, "the card advanced");
  ok((r.trouble["слово"] === undefined) === !isTrouble(r.card),
     "trouble clears only when the scheduler no longer calls it a leech");
  ok(r.trouble["слово"] === banked, "and a permanent leech stays banked at its count");

  // Inputs are never mutated: both platforms hand in their live state.
  const s0 = { книга: fsrsReview(undefined, 3, 0) }, t0 = {};
  const out = applyGrade(s0, t0, "книга", 4, 1);
  ok(out.seen !== s0 && out.trouble !== t0, "returns new objects");
  ok(s0["книга"].reps === 1 && out.seen["книга"].reps === 2, "and leaves the originals alone");

  // A grade handed in directly is honoured — including Easy, which the right/wrong
  // mapping can never produce. This is the path a self-scoring activity uses.
  const easy = applyGrade({}, {}, "да", 4, 0).card;
  const good = applyGrade({}, {}, "да", 3, 0).card;
  ok(easy.due > good.due, "grade 4 handed in directly schedules further out than 3");
  ok(applyGrade({}, {}, "да", 9, 0).card.due === easy.due, "grades clamp to 4");
  ok(applyGrade({}, {}, "да", 0, 0).card.due === 0, "and to 1 (Again: due again today)");
}

/* ------------------------------------------------------------ state */
/* The schema lives in core since v5 so the two apps run one set of migrations. */

group("state schema");
{
  ok(SCHEMA_VERSION === 11, "schema is at 11", String(SCHEMA_VERSION));
  // v11: sentences studied beside words by default (2026-10-09); a profile
  // that chose sentences alone keeps its choice.
  const v11 = MIGRATIONS[10]({ v: 10, cardKinds: ["words"] });
  ok(v11.v === 11 && v11.cardKinds.join() === "words,sentences", "v10 → v11 adds sentences to words-only study");
  ok(MIGRATIONS[10]({ v: 10, cardKinds: ["sentences"] }).cardKinds.join() === "sentences",
     "and leaves a sentences-only choice alone");
  /* v8 turns developer mode off for everyone (2026-09-23): it had shipped on
     and no profile can say whether it chose that, so nobody keeps it. */
  const v8 = MIGRATIONS[7]({ v: 7, dev: true, watched: {} });
  ok(v8.v === 8 && v8.dev === false && v8.faves && v8.notices,
     "v7 → v8 turns developer mode off and adds the favourites and notices slots");
  /* v9: a word is one card and the flashcards default to the Russian front
     (the owner, 2026-09-23); the three-front default nobody chose is reset. */
  const v9 = MIGRATIONS[8]({ v: 8, flash: ["recognise", "produce", "listen"] });
  ok(v9.v === 9 && v9.flash.length === 1 && v9.flash[0] === "recognise",
     "v8 → v9 sets the flashcards to the Russian front");
  /* v10: "Due today" and "Trouble words" stop being sets (2026-09-28) — what
     is due is every session, and trouble is a round offered after it. A
     profile left with no source of new cards draws them from its path; one
     with chapters ticked keeps them; a sentence tick becomes the kind. */
  const trouble = MIGRATIONS[9]({ v: 9, sets: ["__trouble__"] });
  ok(trouble.v === 10 && trouble.sets.join() === "__path__" && trouble.cardKinds.join() === "words",
     "v9 → v10 gives a trouble-only profile its path", JSON.stringify(trouble));
  const mixed = MIGRATIONS[9]({ v: 9, sets: ["__due__", "core1", "__sentences__", "deck:k1"] });
  ok(mixed.sets.join() === "core1,deck:k1" && mixed.cardKinds.join() === "words,sentences",
     "v9 → v10 keeps chosen chapters and decks, and a sentences tick becomes the kind",
     JSON.stringify(mixed));
  ok([1, 2, 3, 4, 5, 6].every((k) => typeof MIGRATIONS[k] === "function"),
     "a migration step exists from every earlier version");

  // A real v4 save: FSRS cards, component lessons, no speech slot.
  const v4 = {
    v: 4, seen: { книга: { s: 3, d: 5, due: 10, last: 6, reps: 3, lapses: 0 } },
    trouble: { стол: 2 }, pinned: ["дом"], xp: 42, streak: 5,
    unit: { core1: { lessons: { 0: { v: true, q: 90 } }, video: true } },
  };
  const v5 = MIGRATIONS[4](v4);
  ok(v5.v === 5, "v4 migrates to v5");
  const latest = migrate(v4, 4);
  ok(latest.v === SCHEMA_VERSION && latest.watched
     && Object.keys(latest.watched).length === 0 && Array.isArray(latest.decks),
     "v4 comes forward with empty watched and decks slots");
  // v7 (ROADMAP P10.4): a word taken from a video keeps where it was heard.
  ok(latest.mined && Object.keys(latest.mined).length === 0,
     "…and an empty mined map");
  ok(migrate({ v: 5, watched: { abc: 3 } }, 5).watched.abc === 3, "an existing watched slot is kept");
  ok(migrate({ v: 6, mined: { дом: { v: "abc", t: 12 } } }, 6).mined["дом"].t === 12,
     "an existing mined map is kept, not reset");
  /* Written against the constants, not against 80 and 79: the mark is a number
     chosen by sweeping (it moved to 75 on 2026-09-11) and a test that pins it
     fails on the change instead of on the rule. What must hold is the rule. */
  ok(quizPassed({ q: PASS_MARK })
     && !quizPassed({ q: PASS_MARK - 1, tries: 2 })
     && quizPassed({ q: RELIEF_MARK, tries: RELIEF_AFTER })
     && !quizPassed({ q: RELIEF_MARK - 1, tries: RELIEF_AFTER + 2 })
     && !quizPassed(undefined),
     "a quiz passes at the mark, or at the relief mark from the third try");
  ok(PASS_MARK > RELIEF_MARK,
     "and relief is relief: the later bar is the lower one",
     `${PASS_MARK} vs ${RELIEF_MARK}`);
  ok(Array.isArray(v5.speech.attempts) && v5.speech.attempts.length === 0 &&
     Object.keys(v5.speech.tagCounts).length === 0, "with an empty speech slot");
  ok(v5.seen["книга"].reps === 3 && v5.trouble["стол"] === 2 && v5.pinned[0] === "дом" &&
     v5.xp === 42, "and everything else untouched");
  ok(v5.unit.core1.lessons[0].q === 90, "lesson components survive");
  ok(v4.speech === undefined, "the input was not mutated");

  // A save that somehow already carries a speech slot keeps it.
  const kept = migrate({ v: 4, speech: { attempts: [{ ts: 1 }], tagCounts: { CASE: 2 } } }, 4);
  ok(kept.speech.attempts.length === 1 && kept.speech.tagCounts.CASE === 2,
     "an existing speech slot is kept, not reset");

  // The oldest shape still comes all the way forward.
  const v1 = migrate({ seen: { да: { n: 4, due: 3 } }, unit: { core1: { lessons: { 0: 80 } } } }, 1);
  ok(v1.v === SCHEMA_VERSION && v1.seen["да"].reps === 4
     && v1.unit.core1.lessons[0].q === 80 && v1.speech && v1.mined,
     `v1 → v${SCHEMA_VERSION} in one pass keeps history and gains the slots`);

  // recordAttempt: newest ATTEMPT_CAP kept, tags counted, nothing mutated.
  let sp = speechDefault();
  for (let i = 0; i < ATTEMPT_CAP + 25; i++) {
    sp = recordAttempt(sp, { ts: i, key: "k", kind: "say", tags: i % 2 ? ["CASE"] : [] });
  }
  ok(sp.attempts.length === ATTEMPT_CAP, "attempts are capped", String(sp.attempts.length));
  ok(sp.attempts[0].ts === 25 && sp.attempts[ATTEMPT_CAP - 1].ts === ATTEMPT_CAP + 24,
     "and it is the oldest that go");
  ok(sp.tagCounts.CASE === Math.floor((ATTEMPT_CAP + 25) / 2),
     "every tag was counted, including from dropped attempts", String(sp.tagCounts.CASE));
  const base = speechDefault();
  const one = recordAttempt(base, { tags: ["ASPECT", "ASPECT"] });
  ok(base.attempts.length === 0 && one.attempts.length === 1 && one.tagCounts.ASPECT === 2,
     "recordAttempt returns a new object and counts repeated tags");
  const budgeted = Object.assign({}, base, { talk: { day: 7, sessions: 2 } });
  ok(recordAttempt(budgeted, { ts: 1, tags: [] }).talk.sessions === 2
     && tagAttempt(recordAttempt(budgeted, { ts: 1, tags: [] }), 1, ["CASE"]).talk.day === 7,
     "an attempt recorded mid-conversation keeps the day's talk budget");
}

/* --------------------------------------------------------------- rows */
/* The state as the database holds it (core/repo.js): the split into tables,
   what one save writes, the row a review leaves, and the in-memory store that
   every native suite runs on. The real SQL is native/__tests__/sqlite.test.js. */

group("the state as rows");
{
  const canon = (x) => (Array.isArray(x) ? x.map(canon)
    : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, canon(x[k])])) : x);
  const same = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));

  const DAY = S.DAY, T0 = 20700 * DAY + 12 * 3600000;    // a noon, in ms
  const st = {
    v: 7, dev: true, theme: "auto", talkLevel: null, xp: 42, streak: 3, sets: [], pinned: ["дом"],
    trouble: { стол: 2 }, unit: { core1: { lessons: { 0: { v: true, q: 90 } } } }, speech: speechDefault(),
    watched: {}, mined: {},
    seen: { книга: { recognise: { dueAt: T0 + 10 * DAY, lastAt: T0, s: 5, d: 4.2, state: S.REVIEW, steps: 0, reps: 2, lapses: 0, elapsed: 0, scheduled: 10 },
                     produce: { dueAt: T0 + 2 * DAY, lastAt: T0 - DAY, s: 2, d: 6, state: S.REVIEW, steps: 0, reps: 3, lapses: 1, elapsed: 1, scheduled: 3 } },
            нет: { listen: { dueAt: T0 + 3 * DAY, s: 1, d: 5, state: S.REVIEW, steps: 0, reps: 1, lapses: 0, elapsed: 0, scheduled: 0 } } },
    decks: [{ id: "k1", name: "D", cards: [{ ru: "да", en: "yes" }] }],
    later: { unknown: true },      // a key this build has never heard of
    gone: undefined,
  };
  const { gone, ...expected } = st;

  ok(!SETTING_KEYS.includes("decks") && !SETTING_KEYS.includes("seen") && SETTING_KEYS.includes("retention"),
     "the settings are the keys a reset keeps; decks and cards are tables");
  const rows = split(st);
  ok(rows.cards.length === 3 && rows.decks.length === 1
     && Object.keys(rows.settings).sort().join() === "dev,talkLevel,theme"
     && rows.progress.later.unknown === true && !("gone" in rows.progress) && !("seen" in rows.progress),
     "split: a card row per (word, direction), decks, settings and progress; an unknown key kept, undefined dropped");
  ok(same(merge(Object.assign({}, rows, { cards: st.seen })), expected), "merge is split's inverse");
  const нет = cardRow("нет", "listen", st.seen["нет"].listen);
  ok(нет.last === null && нет.due === T0 + 3 * DAY && !("lastAt" in rowCard(нет)) && rowCard(нет).dueAt === T0 + 3 * DAY,
     "a card without `lastAt` is a null column and comes back without the field");

  ok(isEmpty(diff(st, st)), "an unchanged state writes nothing");
  const full = diff(null, st);
  ok(full.cards.put.length === 3 && full.decks.put.length === 1
     && Object.keys(full.progress.put).length === Object.keys(rows.progress).length
     && Object.keys(full.settings.put).length === 3, "from nothing, all of it");
  const now = T0 + 5 * DAY, at = now;
  const r = S.applyGrade(st.seen, st.trouble, "книга", "recognise", 3, now, { fuzz: false });
  const next = Object.assign({}, st, { seen: r.seen, trouble: r.trouble, xp: 43 });
  const d = diff(st, next);
  /* One card row put and one skill row (the front's skill, core/skills.js),
     the xp key — and, since a word is one card (2026-09-23), the second card
     this fixture still carried for «книга» is deleted by the grade that
     merged it. */
  ok(d.cards.put.length === 2 && d.cards.put.every((c) => c.word === "книга")
     && d.cards.put.map((c) => c.direction).sort().join() === "recognise,ru2en"
     && d.cards.del.map((k) => k.word + "/" + k.direction).join() === "книга/produce"
     && d.decks === null && Object.keys(d.progress.put).join() === "xp"
     && Object.keys(d.settings.put).length === 0,
     "one grade: one card row and one skill row, the stale second card gone, and the xp key, nothing else", JSON.stringify(d));
  const rebuilt = Object.assign({}, st, { seen: Object.assign({}, st.seen), unit: JSON.parse(JSON.stringify(st.unit)) });
  ok(isEmpty(diff(st, rebuilt)), "new objects with the same content write nothing");
  const fewer = Object.assign({}, next, { seen: { книга: { recognise: next.seen["книга"].recognise } }, decks: [] });
  const d2 = diff(next, fewer);
  ok(d2.cards.del.map((k) => k.word + "/" + k.direction).sort().join() === "книга/ru2en,нет/listen"
     && d2.decks && d2.decks.del.join() === "k1" && d2.decks.put.length === 0,
     "what went is deleted: a card, a skill slot, a deck", JSON.stringify(d2.cards.del));
  const d3 = diff(st, Object.assign({}, st, { decks: st.decks.concat([{ id: "k2", name: "E", cards: [] }]) }));
  ok(d3.decks.put.length === 1 && d3.decks.put[0].id === "k2" && d3.decks.put[0].ord === 1 && d3.decks.del.length === 0,
     "a deck added is the only deck written");
  ok(diff(st, expected).progress.del.length === 0 && diff(st, Object.assign({}, expected, { later: undefined })).progress.del.join() === "later",
     "a key removed is deleted; one that was never there is not");

  const one = S.reviewRow(st.seen["книга"].recognise, "книга", "recognise", 3, now, at, "study");
  ok(one.s === 5 && one.d === 4.2 && one.due === T0 + 10 * DAY && one.last === T0 && one.reps === 2 && one.lapses === 0
     && one.elapsed === 5 && one.grade === 3 && one.day === S.dayOf(now) && one.at === at && one.source === "study"
     && one.state === S.REVIEW && one.steps === 0 && one.scheduled === 10 && one.direction === "recognise",
     "a review row is the card before the grade, the grade, and when", JSON.stringify(one));
  const first = S.reviewRow(undefined, "новый", "produce", 1, now, at, null);
  ok(first.s === null && first.elapsed === null && first.reps === 0 && first.source === null && first.state === S.NEW,
     "a first review has no memory to record");
  const two = S.reviewRows(st.seen, [{ word: "книга", direction: "recognise", grade: 1 },
                                     { word: "книга", direction: "recognise", grade: 3 }], now, "run", { fuzz: false });
  ok(two.length === 2 && two[0].at === at && two[1].at === at + 1 && two[1].reps === 3 && two[1].lapses === 1 && two[1].s < 5
     && two[1].state === S.RELEARNING,
     "a card graded twice in one batch: the second row stands on the first's card, one millisecond on", JSON.stringify(two[1]));
  ok(S.reviewRows(st.seen, [{ word: "книга", direction: "sideways", grade: 3 }], now, "run").length === 0,
     "a row with no direction is not a row");
  ok(validLog([{ word: "да", grade: 3, day: 1, at: 5 }, { word: "", grade: 3, day: 1, at: 6 },
               { word: "x", grade: 2.5, day: 1, at: 7 }, { word: "y", grade: 5, day: 1, at: 8 },
               null, "no", { word: "z", grade: 4, day: 1 }]).length === 1
     && validLog(null).length === 0 && validLog("x").length === 0,
     "validLog keeps only rows with the fields a review cannot lack");

  const repo = memoryRepo();
  ok((await repo.load()) === null, "an empty store loads null");
  await repo.replace(st, [one]);
  ok(same(merge(await repo.load()), expected), "replace then load is the state");
  const c = await repo.counts();
  ok(c.cards === 3 && c.decks === 1 && c.deckCards === 1 && c.log === 1 && c.settings === 3, "and the counts say so", JSON.stringify(c));
  await repo.apply(d, [one, Object.assign({}, one, { at: at + 1 })]);
  const after = merge(await repo.load());
  ok((await repo.counts()).log === 2 && after.seen["книга"].recognise.reps === 3 && after.xp === 43,
     "apply writes the diff and ignores a log row it already has");
  ok((await repo.readLog({ since: at + 1 })).length === 1 && (await repo.readLog({ limit: 1 }))[0].at === at
     && (await repo.readLog({ word: "нет" })).length === 0 && (await repo.readLog({ word: "книга" })).length === 2,
     "readLog from a moment on, capped, or for one word");
  await repo.apply(diff(next, next), [], [{ word: "книга", direction: "recognise", at: at + 1 }]);
  ok((await repo.counts()).log === 1, "a dropped row is gone — an undone review");
  ok((await repo.getMeta("x")) === null, "a note never made is null");
  await repo.setMeta("x", 1);
  ok((await repo.getMeta("x")) === "1", "a note is text");
  const loaded = await repo.load();
  loaded.progress.unit.core1 = "changed";
  ok((await repo.load()).progress.unit.core1 !== "changed", "what load returns is the caller's to change");
}

/* ---------------------------------------------------------- scheduler */
/* ts-fsrs behind the app's card (core/scheduler.js): the library's formulas
   are not re-tested here — what is, is the card round trip, the conversion of
   the old shape, what "due" means for each state, and the trouble rule. */

/* Where the day starts (ROADMAP 13.24). It was UTC midnight, which for the
   owner in Los Angeles is 5 pm: the streak ticked over mid-afternoon, the
   new-card ration reset while he was at work, and an evening session landed on
   the next day's square in the calendar. */
group("sync: a profile on more than one device");
{
  const T = 1762545600000;
  const card = (over) => Object.assign({ dueAt: T + 86400000, lastAt: T, s: 5, d: 4.2, state: 2, steps: 0,
                                         reps: 2, lapses: 0, elapsed: 0, scheduled: 1 }, over);
  const prev = { v: 11, streak: 3, unit: { core1: { done: true } }, flash: ["recognise"],
                 seen: { книга: { recognise: card() }, да: { recognise: card({ s: 1 }) } },
                 decks: [{ id: "k1", name: "Mine", cards: [{ ru: "да", en: "yes" }] }] };
  // One save: a grade, a progress key, a deck removed, a review row.
  const next = { ...prev, streak: 4, seen: { ...prev.seen, книга: { recognise: card({ s: 9, reps: 3 }), ru2en: card({ s: 2 }) } },
                 decks: [] };
  const row = { word: "книга", direction: "recognise", grade: 3, day: 20400, at: T + 500, source: "study" };
  const ops = opsOf(diff(prev, next), [row], [], T + 1000);
  const kinds = ops.map((o) => o.k + ":" + o.id.replace(/\u0001/g, "/")).sort();
  ok(kinds.join(" ") === "card:книга/recognise card:книга/ru2en deck:k1 kv:progress/streak log:книга/recognise/" + (T + 500),
     "one save becomes one op per row changed", kinds.join(" "));
  ok(ops.find((o) => o.k === "deck").v === null, "a removed deck is a deletion");
  ok(ops.find((o) => o.k === "log").at === T + 500, "a review row carries the moment it was reviewed, not the save's");
  ok(ops.filter((o) => o.k !== "log").every((o) => o.at === T + 1000), "everything else carries the save's clock");

  // Folded into a state, the other device sees the same thing.
  const theirs = applyOps(prev, ops);
  ok(theirs.streak === 4 && theirs.decks.length === 0, "kv and decks applied", JSON.stringify([theirs.streak, theirs.decks]));
  ok(theirs.seen["книга"].recognise.s === 9 && theirs.seen["книга"].ru2en.s === 2, "cards applied into seen");
  ok(theirs.seen["да"].recognise.s === 1 && prev.streak === 3, "untouched rows stay, and the given state is not mutated");
  ok(applyOps(prev, []) === prev, "no ops, the same object back");
  const gone = applyOps(theirs, [opCard("да", "recognise", null, T + 2000)]);
  ok(!("да" in gone.seen), "a deleted card leaves its word");
  ok(!("lastAt" in applyOps({}, [opCard("x", "recognise", { dueAt: 1, s: 0, d: 0, state: 0, reps: 0, lapses: 0, steps: 0 }, 1)]).seen.x.recognise),
     "a card with no last review does not grow one on the way through");

  // The whole state as ops, and back.
  const all = opsOfState(split(prev), [row], T);
  ok(all.filter((o) => o.k === "card").length === 2 && all.filter((o) => o.k === "deck").length === 1
     && all.some((o) => o.k === "log"), "a whole state is every row plus the log", all.length);
  const rebuilt = applyOps({ seen: {}, decks: [] }, all);
  // Key order differs (a row's columns against the card as written), so compare sorted.
  const canon = (o) => JSON.stringify(o, (k, v) => (v && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map((x) => [x, v[x]])) : v));
  ok(canon(rebuilt.seen) === canon(prev.seen) && rebuilt.decks[0].id === "k1" && rebuilt.unit.core1.done,
     "a state rebuilt from its ops is the state", canon(rebuilt.seen));
  const { rows, drops } = logOf(all.concat([opLogDel({ word: "книга", direction: "recognise", at: T + 500 }, T + 9)]));
  ok(rows.length === 1 && rows[0].grade === 3 && drops.length === 1 && drops[0].at === T + 500, "log ops split into rows and drops");

  // Last write wins, and two stores given the same ops in any order agree.
  const a = opKv("progress", "streak", "4", T + 1), b = opKv("progress", "streak", "5", T + 2);
  ok(newer(b, a) && !newer(a, b), "later wins");
  ok(newer(a, null), "anything beats nothing");
  const tie1 = opKv("progress", "x", "1", T), tie2 = opKv("progress", "x", "2", T), del = opKv("progress", "x", undefined, T);
  ok(newer(tie2, tie1) && !newer(tie1, tie2), "the same moment is settled by the text, one way only");
  ok(!newer(del, tie1) && newer(tie1, del), "a value beats a deletion at the same instant");
  ok(!newer(tie1, tie1), "the same op is not newer than itself");
  const settle = (list) => list.reduce((have, op) => (newer(op, have) ? op : have), null);
  ok(settle([a, b, del, tie1]).v === "5" && settle([tie1, del, b, a]).v === "5", "order of arrival does not matter");

  // The wire shape is checked on the way in.
  ok(validOp(a) && validOp(opLog(row)), "a good op passes");
  ok(!validOp({ k: "card", id: "a\u0001b", v: 5, at: T }), "a non-string value fails");
  ok(!validOp({ k: "photo", id: "x", v: null, at: T }), "an unknown kind fails");
  ok(!validOp({ k: "log", id: "x", v: JSON.stringify({ word: "x", grade: 9, day: 1, at: 1 }), at: 1 }), "a log row the store would refuse fails");
  ok(parseId("kv", "progress\u0001a\u0001b").key === "a\u0001b", "a kv key keeps any separator inside it");

  // Tokens and codes.
  const tok = makeToken("a-abc123XYZ", "s".repeat(32));
  ok(parseToken(tok).account === "a-abc123XYZ", "a device token names its account");
  ok(parseToken("s1.a.short") === null && parseToken("garbage") === null, "a malformed token is nothing");
  ok(isPairCode("482913") && !isPairCode("48291") && !isPairCode("48291a"), "a pairing code is six digits");

  // The in-memory store: a save fills the outbox, a pull does not, and a
  // pulled op older than what is held is not taken.
  const repo = memoryRepo();
  await repo.replace(prev, [], T);
  let c = await repo.counts();
  ok(c.outbox === 2 + 1 + Object.keys(split(prev).progress).length + 1, "a restore puts every row in the outbox", c.outbox);
  await repo.apply(diff(prev, next), [row], [], T + 1000);
  const out = await repo.readOutbox();
  ok(out.some((o) => o.k === "log") && out.find((o) => o.id === "progress\u0001streak").v === "4", "a save's ops join the outbox");
  await repo.clearOutbox(out);
  ok((await repo.counts()).outbox === 0, "pushed ops leave the outbox");
  const taken = await repo.applyOps([opKv("progress", "streak", "2", T + 500), opKv("progress", "streak", "7", T + 5000),
                                     opLog({ ...row, at: T + 600, grade: 4 })]);
  ok(taken.length === 2 && taken[0].v === "7", "a pulled op older than what is held is not taken; a newer one is, and a log row too");
  const back = merge(await repo.load());
  ok(back.streak === 7 && (await repo.readLog()).length === 2, "pulled ops are in the rows and the log");
  ok((await repo.counts()).outbox === 0, "pulled ops never enter the outbox");
  const everything = await repo.allOps(T + 9999);
  ok(everything.find((o) => o.id === "progress\u0001streak").at === T + 5000, "allOps stamps a row with the clock it was last changed at");
  ok(everything.find((o) => o.id === "progress\u0001v").at === T, "…and a row from the restore with the restore's");
}

group("typing Russian on a Latin keyboard");
{
  ok(typeRu("privet") === "привет", "privet → привет", typeRu("privet"));
  ok(typeRu("Zdravstvujte") === "Здравствуйте", "a capital leads to a capital, j is й", typeRu("Zdravstvujte"));
  ok(typeRu("shchi") === "щи" && typeRu("wi") === "щи", "shch and w are both щ", typeRu("shchi"));
  ok(typeRu("yolka") === "ёлка" && typeRu("jolka") === "ёлка", "yo and jo are ё");
  ok(typeRu("mat'") === "мать" && typeRu("ob''ekt") === "объект", "' is ь, '' is ъ", typeRu("ob''ekt"));
  ok(typeRu("e'to") === "это" && typeRu("eto") === "ето", "e' is э, e alone is е");
  ok(typeRu("cel'") === "цель" && typeRu("xleb") === "хлеб" && typeRu("hleb") === "хлеб", "c is ц, x and h are х");
  ok(typeRu("byt'") === "быть", "y is ы");
  ok(typeRu("книга 5, da!") === "книга 5, да!", "Cyrillic, digits and punctuation pass through");
  ok(hasLatin("priv") && !hasLatin("привет 5"), "hasLatin says whether the layout has anything to do");
  // Every letter of the alphabet is reachable.
  const reach = new Set();
  for (const [k] of LEGEND) typeRu(k.split(" / ")[0]).split("").forEach((c) => reach.add(c));
  for (const c of "abvgdezijklmnoprstufhcy") reach.add(typeRu(c));
  const missing = [..."абвгдеёжзийклмнопрстуфхцчшщъыьэюя"].filter((c) => !reach.has(c));
  ok(missing.length === 0, "every Russian letter can be typed", missing.join(""));
}

group("where the day starts");
{
  const { setDayStart, dayOf: dayOfUtil, today } = await import("../core/util.js");
  const { dayOf } = await import("../core/scheduler.js");
  const at = (iso) => Date.parse(iso);

  /* One function for the whole app. The streak counted UTC days in util.js
     while the scheduler counted them separately in scheduler.js — two sources
     of truth for one fact, waiting to disagree. */
  ok(dayOf === dayOfUtil, "the scheduler and the streak count the same days");

  // Unconfigured is exactly what it always was, which is what keeps the frozen
  // web app and every existing test unchanged.
  ok(dayOf(at("2026-09-16T00:00:00Z")) - dayOf(at("2026-09-15T23:00:00Z")) === 1,
     "unconfigured, the day still rolls at UTC midnight");

  setDayStart({ offsetMinutes: 420 });          // UTC−7, Los Angeles in September
  const before = dayOf(at("2026-09-16T10:59:00Z"));   // 03:59 local
  const after = dayOf(at("2026-09-16T11:01:00Z"));    // 04:01 local
  ok(after - before === 1, "configured, it rolls at 4 am local", `${before} -> ${after}`);
  /* The hour that was the bug: 5 pm local used to start a new day. */
  ok(dayOf(at("2026-09-16T23:59:00Z")) === dayOf(at("2026-09-17T06:59:00Z")),
     "…so 5 pm and 11 pm on the same evening are the same day");
  /* And a session at one in the morning belongs to the day it felt like, which
     is Anki's convention and the reason for the 4 am rollover. */
  ok(dayOf(at("2026-09-17T08:30:00Z")) === dayOf(at("2026-09-16T23:59:00Z")),
     "…and 1:30 am is still the night before");

  ok(typeof today() === "number" && today() === dayOf(Date.now()),
     "today() is the same function");

  setDayStart({ offsetMinutes: 0, rolloverHour: 0 });
  ok(dayOf(at("2026-09-16T00:00:00Z")) * 86400000 === at("2026-09-16T00:00:00Z"),
     "and it can be put back");
  // Every later group assumes the default. Leave it as found.
  setDayStart({ offsetMinutes: 0, rolloverHour: 0 });
}

/* Familiarity (the owner, 2026-09-23): a 0–100 read off the card's own
   stability, never a second tally. What matters is the shape he asked for —
   nothing on a new card, up with every Easy, down with an Again, 100 at the
   scheduler's ceiling and not before. */
group("familiarity");
{
  const DAY = S.DAY, T0 = 20700 * DAY + 12 * 3600000;
  const opts = { fuzz: false };
  ok(S.familiarity(undefined) === null && S.familiarity(S.newCard(T0)) === null,
     "a card that does not exist, or is new, has no score");
  let card = S.review(undefined, 4, T0, opts);
  const first = S.familiarity(card);
  ok(first > 0 && first < 50, "one Easy is a low score, not a high one", String(first));
  /* Easy after Easy, each at its due date: the score climbs and never falls. */
  const climb = [first];
  for (let i = 0; i < 12; i++) {
    card = S.review(card, 4, card.dueAt, opts);
    climb.push(S.familiarity(card));
  }
  ok(climb.every((v, i) => i === 0 || v >= climb[i - 1]), "Easy after Easy climbs", climb.join(" "));
  ok(climb[climb.length - 1] === 100, "…to 100 once it holds past the horizon", String(climb[climb.length - 1]));
  ok(S.familiarity({ ...card, s: S.FAMILIAR_AT / 4 }) < 100, "and not before it");
  /* An Again knocks it back — and a card relearning is capped, however
     stable it was, because it was just forgotten. */
  const before = S.familiarity(card);
  const lapsed = S.review(card, 1, card.dueAt, opts);
  ok(S.familiarity(lapsed) < before, "Again lowers it", `${before} -> ${S.familiarity(lapsed)}`);
  ok(S.familiarity({ state: S.RELEARNING, s: 400 }) <= S.RELEARNING_CAP, "relearning is capped",
     String(S.familiarity({ state: S.RELEARNING, s: 400 })));
  /* An asymptote (2026-11-17): a day held on a rare word is next to nothing,
     the horizon is three quarters, and 100 comes only once the memory holds
     several horizons — incrementally harder, never a wall. */
  const day = S.familiarity({ state: S.REVIEW, s: 1 }), month = S.familiarity({ state: S.REVIEW, s: 30 });
  ok(day >= 1 && day < 10 && month >= 40 && month <= 60,
     "with no rank: a day is a few points, a month about half", `${day} ${month}`);
  const at = (s, rank) => S.familiarity({ state: S.REVIEW, s }, rank);
  ok(at(S.FAMILIAR_AT) === 75 && at(2 * S.FAMILIAR_AT) === 94 && at(3 * S.FAMILIAR_AT) === 98,
     "the horizon is 75, twice it 94, three times 98", `${at(S.FAMILIAR_AT)} ${at(2 * S.FAMILIAR_AT)} ${at(3 * S.FAMILIAR_AT)}`);
  ok(at(3.5 * S.FAMILIAR_AT) < 100 && at(4 * S.FAMILIAR_AT) === 100 && at(365, 3000) === 100,
     "100 only past about four horizons, and inside the scheduler's year for a rare word",
     `${at(3.5 * S.FAMILIAR_AT)} ${at(4 * S.FAMILIAR_AT)} ${at(365, 3000)}`);
  /* Past the horizon each doubling of stability adds less than the one
     before — the top of the curve is where it gets incrementally harder. */
  const steps = [1, 2, 4, 8].map((k) => at(k * S.FAMILIAR_AT));
  const gains = steps.slice(1).map((v, i) => v - steps[i]);
  ok(gains.every((g, i) => g > 0 || steps[i] === 100) && gains.every((g, i) => !i || g < gains[i - 1]),
     "the gains shrink as the score climbs", `${steps.join(" ")} → ${gains.join(" ")}`);
  ok(Math.abs(S.stabilityFor(75) - S.FAMILIAR_AT) < 0.01 && Math.abs(S.stabilityFor(50, 3) - S.COMMON_AT / 2) < 0.01,
     "stabilityFor reads the curve back", `${S.stabilityFor(75)} ${S.stabilityFor(50, 3)}`);
  /* How common a word is sets how long it must hold: «это» is at three
     quarters after three weeks, a rare word well under half. */
  ok(S.masteryHorizon(5) === S.COMMON_AT && S.masteryHorizon(5000) === S.FAMILIAR_AT
     && S.masteryHorizon(300) > S.COMMON_AT && S.masteryHorizon(300) < S.FAMILIAR_AT,
     "the horizon runs from common to rare", `${S.masteryHorizon(300)}`);
  const common = { state: S.REVIEW, s: S.COMMON_AT };
  ok(S.familiarity(common, 3) === 75 && S.familiarity(common, 3000) < 50,
     "three weeks takes a common word to 75 and a rare one under half",
     `${S.familiarity(common, 3)} ${S.familiarity(common, 3000)}`);
  ok(S.familiarityLabel(null) === "New" && S.familiarityLabel(100) === "Mastered"
     && S.familiarityLabel(10) === "Just met", "the words for the score");
}

group("the scheduler");
{
  const DAY = S.DAY, MIN = S.MINUTE, T0 = 20700 * DAY + 12 * 3600000;
  const opts = { fuzz: false };
  const fresh = S.newCard(T0);
  ok(fresh.state === S.NEW && fresh.dueAt === T0 && fresh.reps === 0 && fresh.lastAt === undefined,
     "a new card is new, due now, never reviewed");
  ok(S.kindOf(undefined) === "new" && S.kindOf(fresh) === "new" && !S.isDue(fresh, T0),
     "a card that does not exist is new, and new is not due — it is rationed");

  const good = S.review(undefined, 3, T0, opts);
  ok(good.state === S.LEARNING && good.dueAt - T0 === 10 * MIN && good.reps === 1 && good.lastAt === T0 && good.s > 0,
     "Good on a new card is a learning step ten minutes on", JSON.stringify(good));
  ok(S.isDue(good, T0 + 10 * MIN) && !S.isDue(good, T0 + 5 * MIN, 0) && S.isDue(good, T0 + 5 * MIN, 20),
     "a learning card is due at its minute, or inside the learn-ahead window");
  const easy = S.review(undefined, 4, T0, opts);
  ok(easy.state === S.REVIEW && S.dayOf(easy.dueAt) > S.dayOf(T0) + 1, "Easy on a new card graduates it to review, days out");
  ok(!S.isDue(easy, easy.dueAt - 26 * 3600000) && S.isDue(easy, S.dayOf(easy.dueAt) * DAY + 1),
     "a review card is due on its day, from its first minute");

  const pv = S.preview(easy, easy.dueAt, opts);
  ok(pv[2].card.dueAt < pv[3].card.dueAt && pv[3].card.dueAt < pv[4].card.dueAt && pv[1].card.dueAt < pv[2].card.dueAt,
     "intervals are monotonic: Again < Hard < Good < Easy", [1, 2, 3, 4].map((g) => pv[g].label).join(" · "));
  ok(/^\d+m$/.test(pv[1].label) && /^\d+(d|mo)$/.test(pv[4].label), "labels read as minutes, days or months", pv[1].label + " " + pv[4].label);
  ok(S.intervalLabel(30 * 1000) === "now" && S.intervalLabel(10 * MIN) === "10m" && S.intervalLabel(3 * 3600000) === "3h"
     && S.intervalLabel(4 * DAY) === "4d" && S.intervalLabel(60 * DAY) === "2mo" && S.intervalLabel(400 * DAY) === "1.1y",
     "interval labels", [30 * 1000, 10 * MIN, 3 * 3600000, 4 * DAY, 60 * DAY, 400 * DAY].map(S.intervalLabel).join(" "));

  const lapsed = S.review(easy, 1, easy.dueAt, opts);
  ok(lapsed.state === S.RELEARNING && lapsed.lapses === 1 && lapsed.s < easy.s, "Again on a kept card is a lapse and a relearning step");
  const stepAgain = S.review(good, 1, T0 + 10 * MIN, opts);
  ok(stepAgain.lapses === 0 && stepAgain.state === S.LEARNING, "Again inside a learning step is not a lapse");
  ok(S.retrievability(easy, easy.dueAt) < S.retrievability(easy, T0 + DAY) && S.retrievability(undefined, T0) === 0,
     "recall decays with time and a card with no memory has none");

  // The old shape, as every backup and the web app still write it.
  const old = { s: 5, d: 4.2, due: 20710, last: 20700, reps: 2, lapses: 0 };
  const conv = S.fromLegacy(old);
  ok(S.isLegacyCard(old) && !S.isLegacyCard(conv) && conv.dueAt === 20710 * DAY && conv.lastAt === 20700 * DAY
     && conv.state === S.REVIEW && conv.scheduled === 10 && conv.s === 5 && conv.d === 4.2 && conv.reps === 2,
     "a day-numbered card becomes a review card timed in ms", JSON.stringify(conv));
  const v1 = S.fromLegacy({ s: 0, d: 0, due: 0, last: 0, reps: 4, lapses: 0 });
  ok(v1.state === S.NEW && v1.lastAt === undefined && v1.reps === 4, "a card with no memory (the v1 migration's) is new, history kept");
  ok(S.isLegacyCard({ dueAt: 20710, lastAt: 20700, s: 5 }) && S.fromLegacy({ dueAt: 20710, lastAt: 20700, s: 5 }).dueAt === 20710 * DAY,
     "a Phase 1 row read back with day numbers under the new names is the same case");
  const seen = { книга: old, дом: { recognise: conv }, нет: { produce: { s: 1, due: 3, last: 2, reps: 1 } } };
  const ns = S.normaliseSeen(seen);
  ok(ns !== seen && ns["книга"].recognise.dueAt === conv.dueAt && ns["дом"] === seen["дом"]
     && ns["нет"].recognise.dueAt === 3 * DAY && !("produce" in ns["нет"]),
     "normaliseSeen: one old card becomes the card, a card under another slot moves to the one slot, a converted entry is left as it is");
  ok(S.normaliseSeen(ns) === ns && S.normaliseSeen({}) !== null, "and it returns the same object when nothing needed converting");

  /* **A word is one card** (the owner, 2026-09-23). A Phase 2 entry with three
     cards merges to its strongest memory; the log keeps every grade of the
     others. */
  const split = { recognise: { ...conv, s: 2 }, produce: { ...conv, s: 9 }, listen: { ...conv, s: 4 } };
  const one = S.mergeEntry(split);
  ok(Object.keys(one).length === 1 && one.recognise.s === 9, "three cards merge to the strongest, in the one slot",
     JSON.stringify(Object.keys(one)));
  ok(S.mergeEntry(seen["дом"]) === seen["дом"], "an entry already one card is returned as it is");
  ok(S.normaliseSeen({ дом: split })["дом"].recognise.s === 9, "…and normaliseSeen does it on the way in");
  ok(S.cardFor(split) === split.produce && S.cardFor({ recognise: conv }) === conv && S.cardFor(undefined) === null,
     "cardFor reads the one card, the strongest of a still-split entry");

  /* The trouble rule (the owner, 2026-09-24, 2026-10-06): Again is normal
     early, so a card is judged only after TROUBLE_MIN_REPS answers, and then
     by its score — still under TROUBLE_SCORE. Five Agains in a row on a new
     card are learning steps, not trouble. */
  let e = {}, tr = {};
  let t = T0;
  for (let i = 0; i < 5; i++) { ({ seen: e, trouble: tr } = S.applyGrade(e, tr, "слово", "produce", 1, t, opts)); t += 2 * DAY; }
  ok(!S.wordTrouble(e["слово"]), "five early Agains do not bank a word as trouble");
  ok(S.cardsOf(e["слово"]).length === 1 && e["слово"].recognise.reps === 5,
     "a grade asked through the meaning lands on the one card", JSON.stringify(e["слово"]));
  ok(Object.keys(e["слово"]).every((k) => k === S.CARD || S.isSkill(k)) && e["слово"].en2ru && e["слово"].en2ru.reps === 5
     && !e["слово"].ru2en,
     "…and on the slot of the skill the front exercises — produce is English → Russian — and no other", JSON.stringify(Object.keys(e["слово"])));
  /* A word seen plenty whose score is still low is; the same history with a
     score that has since recovered is not — lapses alone no longer hold a
     word in the bank. */
  const card = (s, reps, lapses = 0) => ({ state: S.REVIEW, s, d: 6, reps, lapses, steps: 0,
                                           lastAt: T0, dueAt: T0 + DAY });
  ok(S.familiarity(card(0.4, 12, 4)) < S.TROUBLE_SCORE, "…the fixture scores under the bar",
     String(S.familiarity(card(0.4, 12, 4))));
  ok(S.wordTrouble({ recognise: card(0.4, 12, 4) }), "seen a dozen times and still under 20: trouble");
  ok(!S.wordTrouble({ recognise: card(40, 12, 4) }), "four lapses, but held for forty days now: not trouble");
  ok(!S.wordTrouble({ recognise: card(0.4, S.TROUBLE_MIN_REPS - 1, 4) }), "too few answers to judge: not trouble");
  ok(!S.wordTrouble({ recognise: good }), "a word answered once is not");
  /* The score reads against the word's own horizon (familiarity): a common
     word's day of stability is worth more of its score than a rare one's. */
  ok(S.isTrouble(card(2, 12)) && !S.isTrouble(card(2, 12), 50),
     "the same stability is trouble for a rare word and not for a common one",
     `${S.familiarity(card(2, 12))} ${S.familiarity(card(2, 12), 50)}`);
  /* The bank is capped and ordered by how badly a word is going. */
  const many = {};
  for (let i = 0; i < 30; i++) many["t" + i] = { recognise: card(0.1 + (i % 6) * 0.08, 12, i % 4) };
  const bank = S.troubleWords(many);
  ok(bank.length === S.TROUBLE_CAP, `the bank holds at most ${S.TROUBLE_CAP}`, String(bank.length));
  ok(S.troubleRank(many[bank[0]].recognise) >= S.troubleRank(many[bank[bank.length - 1]].recognise),
     "worst first");
  ok(S.familiarity(many[bank[0]].recognise) <= S.familiarity(many[bank[bank.length - 1]].recognise),
     "…the lowest score at the top");
  ok(S.troubleWords({ дом: { recognise: good } }).length === 0, "and nothing in it before a word has earned it");
  const g2 = S.applyGrade(e, tr, "слово", "recognise", 3, t, opts);
  ok(g2.seen["слово"].recognise.reps === e["слово"].recognise.reps + 1 && g2.prev === e["слово"].recognise,
     "a grade through another front continues the same card and reports it as the previous card");
  const g3 = S.applyGrade({ дом: split }, {}, "дом", "listen", 3, T0, opts);
  ok(S.cardsOf(g3.seen["дом"]).length === 1 && !g3.seen["дом"].produce && !g3.seen["дом"].listen && g3.prev === split.produce,
     "a grade on a still-split entry merges it first and continues the strongest card");
  let threw = false;
  try { S.applyGrade({}, {}, "x", "sideways", 3, T0); } catch (err) { threw = true; }
  ok(threw, "a direction the scheduler does not know is refused");

  // Enough for one day (§30t), on the new clock.
  const day = S.dayOf(T0);
  const worked = { seen: { дом: { recognise: S.review(undefined, 3, T0, opts) } } };
  ok(S.dayDone(worked, 0, day) && !S.dayDone(worked, 7, day) && !S.dayDone({ seen: {} }, 0, day)
     && !S.dayDone({ day: day, seen: { дом: { recognise: S.review(undefined, 3, T0 - DAY, opts) } } }, 0, day),
     "a day is done when something was answered today and nothing is waiting — not when the app was opened");
  ok(S.dueCards(worked.seen, T0 + 10 * MIN, 0).length === 1 && S.dueCards(worked.seen, T0, 0).length === 0
     && S.dueCards(worked.seen, T0).length === 1,
     "dueCards counts the learning step when its minute comes, or inside the learn-ahead window");
  ok(S.strength({ recognise: good, produce: easy }) === Math.max(good.s, easy.s) && S.maxLapses({ produce: lapsed }) === 1,
     "strength and lapses read an unmerged entry as its strongest card");
  ok(S.readyFor === undefined && S.LADDER_AT === undefined,
     "the ladder is gone with the three cards it was spreading");

  ok(Object.values(S.DIRECTION_OF_KIND).every(S.isDirection) && S.directionOfKind("choose-en") === "recognise"
     && S.directionOfKind("type") === "produce" && S.directionOfKind("hear") === "listen"
     && S.directionOfKind("nothing") === "recognise",
     "every question kind names a direction");
  // A form drill grades no card; a meaning question and a review do (2026-10-08).
  ok(["cases", "agreement", "conjugation", "aspect", "stress", "form"].every((k) => !S.gradesCard(k))
     && ["choose-en", "choose-ru", "type", "cloze", "listen", "hear", "say", "match", "study"].every(S.gradesCard),
     "familiarity grows from meaning, never from a form drill");

  /* **Four scores beside the card** (the owner, 2026-10-29; core/skills.js). */
  ok(Object.keys(S.DIRECTION_OF_KIND).every((k) => Object.prototype.hasOwnProperty.call(SK.SKILL_OF_KIND, k))
     && Object.keys(SK.SKILL_OF_KIND).every((k) => k in S.DIRECTION_OF_KIND),
     "every question kind names the skill it exercises, or null, and no skill names a kind that is not one");
  ok(Object.values(SK.SKILL_OF_KIND).every((v) => v === null || SK.isSkill(v))
     && Object.values(SK.SKILL_OF_FRONT).every(SK.isSkill) && SK.SKILL_IDS.length === 4,
     "the tables name only the four skills");
  ok(SK.skillOfKind("cloze") === "usage" && SK.skillOfKind("cases") === "forms" && SK.skillOfKind("type") === "en2ru"
     && SK.skillOfKind("listen") === "ru2en" && SK.skillOfKind("buildup") === null
     && SK.skillOfKind("study", "produce") === "en2ru" && SK.skillOfKind("talk", "produce") === "en2ru"
     && SK.skillOfKind(undefined, "listen") === "ru2en" && SK.skillOfKind("video", "listen") === null,
     "a kind's skill where the kind is known; a flashcard's or a Talk turn's is the front's; a kind that grades nothing is null");
  // A grade names its skill: the card and that slot move, no other slot does.
  const k1 = S.applyGrade({}, {}, "кни́га", "produce", 3, T0, opts, "usage");
  ok(S.cardFor(k1.seen["кни́га"]).reps === 1 && k1.seen["кни́га"].usage && k1.seen["кни́га"].usage.reps === 1
     && !k1.seen["кни́га"].en2ru && k1.skill === "usage" && k1.skillPrev === undefined,
     "a gap-fill grades the card and In a sentence, not English → Russian");
  const k2 = S.applyGrade(k1.seen, {}, "кни́га", "produce", 4, T0 + DAY, opts, null);
  ok(S.cardFor(k2.seen["кни́га"]).reps === 2 && k2.seen["кни́га"].usage === k1.seen["кни́га"].usage && k2.skill === null,
     "a null skill grades the card alone and keeps the slots");
  threw = false;
  try { S.applyGrade({}, {}, "x", "produce", 3, T0, opts, "spelling"); } catch (err) { threw = true; }
  ok(threw, "a skill the table does not know is refused");
  // A form drill: the slot moves, the card does not exist.
  const f1 = S.gradeSkill(k2.seen, "сло́во", "forms", 1, T0, opts);
  ok(S.cardFor(f1.seen["сло́во"]) === null && f1.seen["сло́во"].forms.reps === 1 && f1.prev === undefined
     && f1.seen["кни́га"] === k2.seen["кни́га"],
     "gradeSkill writes the skill slot and no card, and touches no other word");
  ok(S.dueCards(f1.seen, T0 + 365 * DAY).length === 1 && !S.wanted(f1.seen["сло́во"], T0 + 365 * DAY),
     "a word with only a skill slot is not in the schedule");
  ok(S.normaliseSeen(f1.seen) === f1.seen, "normaliseSeen leaves an entry with skill slots as it is");
  const f2 = S.gradeSkill(f1.seen, "сло́во", "forms", 4, T0 + DAY, opts);
  ok(f2.prev === f1.seen["сло́во"].forms && f2.seen["сло́во"].forms.s > f1.seen["сло́во"].forms.s,
     "and the next grade continues the slot and reports the previous one");
  // The scores read each slot through familiarity; the weakest is the one never asked, then the least held.
  const sc = S.skillScores(f2.seen["кни́га"], 5);
  ok(sc.usage > 0 && sc.ru2en === null && sc.en2ru === null && sc.forms === null && Object.keys(sc).length === 4,
     "skillScores: a score per skill, null where never asked", JSON.stringify(sc));
  ok(S.weakestSkill(f2.seen["кни́га"]) === "ru2en" && S.weakestSkill(f2.seen["кни́га"], ["usage", "en2ru"]) === "en2ru"
     && S.weakestSkill(f2.seen["кни́га"], ["usage"]) === "usage" && S.weakestSkill(null) === "ru2en",
     "weakestSkill: never asked before least held, in table order on a tie");
  const strongUsage = S.gradeSkill(S.gradeSkill({ w: { ru2en: good, usage: good } }, "w", "usage", 4, T0 + 3 * DAY, opts).seen,
                                   "w", "usage", 4, T0 + 20 * DAY, opts).seen.w;
  ok(S.weakestSkill(strongUsage, ["ru2en", "usage"]) === "ru2en", "…and the least stability where both are held");
  // A still-split entry keeps its skill slots through the merge.
  const splitSk = { ...split, forms: good };
  ok(S.mergeEntry(splitSk).forms === good && S.cardsOf(splitSk).length === 1 && S.hasSkillSlots({ a: splitSk }) && !S.hasSkillSlots({ a: split }),
     "mergeEntry carries the skill slots across; hasSkillSlots sees them");
  // Rebuilt from the log: each row's kind or front names the slot graded, at its time.
  const rows = [
    { word: "а", direction: "recognise", grade: 3, at: T0, source: "choose-en" },
    { word: "а", direction: "produce", grade: 3, at: T0 + DAY, source: "cloze" },
    { word: "а", direction: "produce", grade: 4, at: T0 + 2 * DAY, source: "study" },
    { word: "б", direction: "listen", grade: 1, at: T0 + 3 * DAY, source: "video" },
  ];
  const rebuilt = S.replayLog({ а: { recognise: good } }, rows.slice().reverse(), opts);
  ok(rebuilt["а"].recognise === good && rebuilt["а"].ru2en.reps === 1 && rebuilt["а"].usage.reps === 1 && rebuilt["а"].en2ru.reps === 1
     && !rebuilt["б"] && S.replayLog({}, [], opts) !== null,
     "replayLog grades the slots from the log, oldest first, and leaves the card and the kinds that grade nothing alone",
     JSON.stringify(rebuilt));
}

/* ------------------------------------------------------------ session */
/* core/queue.js: the rules the owner's "131 cards, sequential" needed. */

group("the session");
{
  const DAY = S.DAY, T0 = 20700 * DAY + 12 * 3600000;
  const rng = (() => { let a = 7; return () => { a = (a + 0x6D2B79F5) >>> 0; let x = a; x = Math.imul(x ^ (x >>> 15), x | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; })();
  // 131 review cards, all due today, stored in alphabetical order, with
  // memories of every strength.
  const words = Array.from({ length: 131 }, (_, i) => "w" + String(i).padStart(3, "0"));
  const seen = {};
  words.forEach((w, i) => {
    const s = 1 + ((i * 37) % 60);                       // stability 1–60 days
    seen[w] = { recognise: { dueAt: T0 - DAY, lastAt: T0 - (s + 5) * DAY, s: s, d: 5, state: S.REVIEW, steps: 0, reps: 3, lapses: 0, elapsed: 0, scheduled: s } };
  });
  const fresh = Array.from({ length: 40 }, (_, i) => "n" + i);
  const all = words.concat(fresh);
  const opts = { newPerDay: 15, sessionSize: 20, reviewsPerDay: 200, learnAhead: 20, scheduler: { fuzz: false } };
  const ses = buildSession({ seen, words: all, dirs: ["recognise"], now: T0, daily: null, opts, rng });
  ok(ses.items.length === 20 && ses.due === 131, "a session is twenty of the 131 due", `${ses.items.length} of ${ses.due}`);
  const order = ses.items.map((x) => x.word);
  ok(order.join() !== words.slice(0, 20).join(), "and not in storage order", order.slice(0, 5).join(" "));
  const rOf = (w) => S.retrievability(seen[w].recognise, T0);
  const reviewsIn = ses.items.filter((x) => x.kind === "review");
  const lowest = Math.min(...words.map(rOf));
  ok(rOf(reviewsIn[0].word) === lowest,
     "the first review is a most-forgotten card of the whole pile", `${reviewsIn[0].word} r=${rOf(reviewsIn[0].word).toFixed(3)} vs ${lowest.toFixed(3)}`);
  ok(reviewsIn.every((x, i) => i === 0 || rOf(x.word) >= rOf(reviewsIn[i - 1].word)), "and reviews rise in retrievability");
  const newIn = ses.items.filter((x) => x.kind === "new");
  ok(newIn.length === Math.round(20 * 15 / 146) && newIn.length === 2, "new cards take the day's share of the session", String(newIn.length));
  const newAt = ses.items.map((x, i) => (x.kind === "new" ? i : -1)).filter((i) => i >= 0);
  ok(newAt[0] >= 3 && newAt[1] - newAt[0] >= 8 && newAt[1] - newAt[0] <= 11, "and are spread through it", newAt.join(","));
  ok(ses.remaining === 113 && reviewsIn.length === 18, "eighteen reviews dealt, 113 left for the next chunk", `${reviewsIn.length} / ${ses.remaining}`);

  /* **A word is one card, met through the fronts the learner ticked** (the
     owner, 2026-09-23: "one way, both ways, or audio only"). There are no
     siblings, so nothing to bury and no ladder to climb. */
  {
    const answered = { dueAt: T0 + 9 * DAY, lastAt: T0 - 3600000, s: 9, d: 5, state: S.REVIEW,
                       steps: 0, reps: 3, lapses: 0, elapsed: 0, scheduled: 9 };
    const due = { dueAt: T0 - DAY, lastAt: T0 - 9 * DAY, s: 4, d: 5, state: S.REVIEW,
                  steps: 0, reps: 2, lapses: 0, elapsed: 0, scheduled: 4 };
    const one = { dom: { recognise: answered } };
    const ses = buildSession({ seen: one, words: ["dom"], dirs: S.DIRECTIONS, now: T0,
                               daily: null, opts, rng });
    ok(ses.items.length === 0, "a word answered an hour ago is one card, and it is not due",
       ses.items.map((x) => `${x.direction}:${x.kind}`).join(" ") || "nothing dealt");
    /* Both ways: the same card, asked through the fronts in turn by how many
       times it has been answered — never twice in one session. */
    const both = buildSession({ seen: { dom: { recognise: due } }, words: ["dom"],
                                dirs: ["recognise", "produce"], now: T0, daily: null, opts, rng });
    ok(both.items.length === 1 && both.items[0].direction === "recognise",
       "two fronts ticked deal the card once, through the front its turn falls on",
       both.items.map((x) => `${x.direction}:${x.kind}`).join(" "));
    const odd = buildSession({ seen: { dom: { recognise: { ...due, reps: 3 } } }, words: ["dom"],
                               dirs: ["recognise", "produce"], now: T0, daily: null, opts, rng });
    ok(odd.items[0].direction === "produce", "…and the other front the next time round");
    /* With the word's entry handed in, the front whose skill is weakest wins
       (2026-10-29): a card recalled into Russian easily and out of it poorly
       is asked from the English. Russian shown and heard share one skill, so
       the turn decides between them; a word with no scores takes its turn. */
    const held = (s) => ({ ...due, s });
    ok(frontFor(due, ["recognise", "produce"], { recognise: due, ru2en: held(30), en2ru: held(2) }) === "produce"
       && frontFor({ ...due, reps: 3 }, ["recognise", "produce"], { recognise: due, ru2en: held(2), en2ru: held(30) }) === "recognise"
       && frontFor(due, ["recognise", "produce"], { recognise: due, ru2en: held(30) }) === "produce"
       && frontFor({ ...due, reps: 1 }, ["recognise", "listen", "produce"], { recognise: due, ru2en: held(2), en2ru: held(30) }) === "listen"
       && frontFor({ ...due, reps: 1 }, ["recognise", "produce"], { recognise: due }) === "produce",
       "frontFor asks through the weakest skill's front — a skill never asked first — and takes turns on a tie");
    ok(frontFor({ reps: 0 }, ["recognise"]) === "recognise" && frontFor(null, ["listen"]) === "listen"
       && frontFor({ reps: 5 }, ["recognise", "produce", "listen"]) === "listen",
       "frontFor rotates the ticked fronts by the card's answers; a new card starts on the first");
    const audio = buildSession({ seen: {}, words: ["dom"], dirs: ["listen"], now: T0, daily: null, opts, rng });
    ok(audio.items.length === 1 && audio.items[0].direction === "listen" && audio.items[0].kind === "new",
       "audio only: a new word arrives as a listening card");
    const none = buildSession({ seen: {}, words: ["dom"], dirs: [], now: T0, daily: null, opts, rng });
    ok(none.items[0].direction === "recognise", "no fronts at all means the default, the Russian");
    /* The card on its learning step still comes back — the same card, which
       is the scheduler deciding it needs to. */
    const step = { dueAt: T0, lastAt: T0 - 600000, s: 0.2, d: 5, state: S.LEARNING,
                   steps: 1, reps: 1, lapses: 0, elapsed: 0, scheduled: 0 };
    const mid = buildSession({ seen: { dom: { recognise: step } },
                               words: ["dom"], dirs: S.DIRECTIONS, now: T0, daily: null, opts, rng });
    ok(mid.items.length === 1 && mid.items[0].kind === "learning",
       "the card on its learning step comes back",
       mid.items.map((x) => x.direction).join(",") || "nothing");
    /* An entry a Phase 2 build left split is read as its strongest card. */
    const split = buildSession({ seen: { dom: { recognise: due, produce: answered } },
                                 words: ["dom"], dirs: S.DIRECTIONS, now: T0, daily: null, opts, rng });
    ok(split.items.length === 0, "a still-split entry is one card, its strongest — here not due",
       split.items.map((x) => `${x.direction}:${x.kind}`).join(" ") || "nothing dealt");
  }

  const only = buildSession({ seen: {}, words: fresh, dirs: ["recognise"], now: T0, daily: null, opts, rng });
  ok(only.items.length === 15 && only.items.every((x) => x.kind === "new") && only.remaining === 0,
     "with nothing due a session is the day's new cards and no more", String(only.items.length));
  const spent = buildSession({ seen: {}, words: fresh, dirs: ["recognise"], now: T0, daily: { day: S.dayOf(T0), new: 15, reviews: 0 }, opts, rng });
  ok(spent.items.length === 0 && spent.newLeft === 0, "…and none once today's have been introduced");
  const aheadS = buildSession({ seen: {}, words: fresh, dirs: ["recognise"], now: T0, daily: { day: S.dayOf(T0), new: 15, reviews: 0 }, opts, rng, ahead: true });
  ok(aheadS.items.length === 20, "unless the learner chose to study ahead");
  const capped = buildSession({ seen, words: all, dirs: ["recognise"], now: T0, daily: { day: S.dayOf(T0), new: 0, reviews: 200 }, opts, rng });
  ok(capped.done && capped.items.filter((x) => x.kind === "review").length === 0,
     "past the day's review cap the day is done");

  /* After days away (the owner, 2026-10-02: "218 due… 223 left"): a card
     left mid-step on an earlier day is under the cap like any review; only a
     step taken today walks past it. And of the many due, the common word
     forgotten comes before the rare one. */
  {
    const stale = {};
    for (let i = 0; i < 80; i++) {
      stale["s" + i] = { recognise: { dueAt: T0 - 3 * DAY, lastAt: T0 - 4 * DAY, s: 0.2, d: 5,
                                      state: S.RELEARNING, steps: 0, reps: 4, lapses: 1, elapsed: 0, scheduled: 0 } };
    }
    stale.now = { recognise: { dueAt: T0, lastAt: T0 - 600000, s: 0.2, d: 5, state: S.LEARNING,
                               steps: 1, reps: 1, lapses: 0, elapsed: 0, scheduled: 0 } };
    const o2 = { ...opts, reviewsPerDay: 50 };
    const s = buildSession({ seen: stale, words: Object.keys(stale), dirs: ["recognise"], now: T0, daily: null, opts: o2, rng });
    ok(s.today === 51 && s.due === 81, "stale learning cards count toward the fifty; today's step does not",
       `${s.today} of ${s.due}`);
    ok(stepToday(stale.now.recognise, T0) && !stepToday(stale.s0.recognise, T0), "stepToday tells them apart");
    const ranked = buildSession({ seen: { rare: { recognise: { ...seen.w000.recognise } },
                                          common: { recognise: { ...seen.w000.recognise } } },
                                  words: ["rare", "common"], dirs: ["recognise"], now: T0, daily: null,
                                  opts: { ...opts, rank: (w) => (w === "common" ? 5 : 4000) }, rng });
    ok(ranked.items[0].word === "common", "equally forgotten, the commoner word comes first",
       ranked.items.map((x) => x.word).join(","));
  }
  ok(dailyFor({ day: S.dayOf(T0) - 1, new: 9, reviews: 50 }, T0).new === 0 && dailyFor({ day: S.dayOf(T0), new: 9 }, T0).new === 9,
     "a new day starts the counts over");

  /* **The budget** (docs/PLAYBOOK.md Phase 6: session build under 50 ms).
   *
   * Measured rather than assumed, and on a pile far past anything real:
   * 12,000 words all due at once is three times the curriculum. The phone is
   * slower than this machine, so the headroom is the point — a budget met by
   * 2× here would not be a budget. If this ever fails, the fix is the ordering
   * (it sorts the whole due pile) and not the number. */
  const many = {};
  for (let i = 0; i < 12000; i++) {
    const w = "b" + i;
    const s = 1 + ((i * 17) % 60);
    many[w] = { recognise: { dueAt: T0 - DAY, lastAt: T0 - (s + 5) * DAY, s, d: 5,
                             state: S.REVIEW, steps: 0, reps: 3, lapses: 0, elapsed: 0, scheduled: s } };
  }
  const bigWords = Object.keys(many);
  const t0 = performance.now();
  const RUNS = 5;
  for (let k = 0; k < RUNS; k++) {
    buildSession({ seen: many, words: bigWords, dirs: S.DIRECTIONS, now: T0, daily: null, opts, rng });
  }
  const ms = (performance.now() - t0) / RUNS;
  ok(ms < 50, `a session off 12,000 due cards is built in ${ms.toFixed(1)} ms (budget 50)`, ms.toFixed(1));

  // Interleave: R reviews, N new, spread evenly.
  const mixed = interleave([], [1, 2, 3, 4, 5, 6, 7, 8].map((i) => ({ i })), ["a", "b"].map((i) => ({ i })));
  const at = mixed.map((x, i) => (typeof x.i === "string" ? i : -1)).filter((i) => i >= 0);
  ok(mixed.length === 10 && at.length === 2 && at[1] - at[0] === 5, "two new among eight reviews sit five apart", at.join(","));
  ok(interleave([{ i: "L" }], [{ i: 1 }], [])[0].i === "L", "learning steps come first");

  /* Words or sentences, read off the key (2026-09-28), and the trouble round. */
  ok(cardKind("книга") === "words" && cardKind("Где книга?") === "sentences" && cardKind(" дом ") === "words",
     "a sentence is a card with a space in it");
  ok(kindsOf([]).join() === "words,sentences" && kindsOf(["sentences", "x"]).join() === "sentences",
     "no kind chosen is both; an unknown kind is dropped");
  // A third of a session's new cards are sentences when both are studied,
  // interleaved, and a session of one kind is as it was (2026-10-09).
  const mix = mixNew(["a", "b", "c", "d", "e", "f"].map((w) => ({ word: w }))
    .concat(["x y", "z w", "p q"].map((w) => ({ word: w }))));
  ok(mix.slice(0, 6).filter((x) => cardKind(x.word) === "sentences").length === 2
     && cardKind(mix[0].word) === "words",
     "new cards are a third sentences, interleaved", mix.map((x) => x.word).join("|"));
  ok(mixNew([{ word: "a" }, { word: "b" }]).length === 2, "and one kind alone is left as it was");
  const later = { dueAt: Date.now() + 9 * S.DAY, lastAt: Date.now() - S.DAY, s: 3, d: 9, state: S.REVIEW,
                  steps: 0, reps: 12, lapses: 5 };
  const round = practiceSession({ seen: { дом: { recognise: later } }, words: ["дом", "стол"], dirs: ["recognise"] });
  ok(round.practice && round.items.map((x) => x.word).join() === "дом,стол" && round.items[1].kind === "new",
     "a practice round deals what it is given, due or not, in its order");

  // Again.
  const pair = buildSession({ seen: { дом: seen.w000, стол: seen.w001 },
                              words: ["дом", "стол"], dirs: ["recognise"], now: T0, daily: null, opts, rng });
  ok(pair.items.length === 2, "two due words are two cards");
  const again = requeue(pair.items, 0, pair.items[0], 3);
  ok(again.length === 3 && again[2].word === pair.items[0].word && again[2].again === true,
     "Again comes back at the end of a short session");
  const long = requeue(ses.items, 0, ses.items[0], 3);
  ok(long[4] !== ses.items[0] && long[4].word === ses.items[0].word && long[4].again && long.length === 21,
     "and after three other cards in a long one");
  ok(QUEUE_DEFAULTS.sessionSize === 20 && QUEUE_DEFAULTS.newPerDay === 5 && QUEUE_DEFAULTS.reviewsPerDay === 50,
     "the defaults: twenty a session, five new a day, fifty reviews a day");
  // A card in a learning step is dealt whatever the day's count (the review,
  // 2026-10-02): the cap bounds reviews, not a card being learnt right now.
  {
    const nowMs = Date.now();
    const learning = { recognise: { state: 1, s: 0.1, d: 5, steps: 1, reps: 1, lapses: 0, dueAt: nowMs - 1000, lastAt: nowMs - 60000 } };
    const review = { recognise: { state: 2, s: 20, d: 5, steps: 0, reps: 4, lapses: 0, dueAt: nowMs - 86400000, lastAt: nowMs - 10 * 86400000 } };
    const s = buildSession({ seen: { "да": learning, "нет": review }, words: ["да", "нет"], dirs: ["recognise"], now: nowMs,
                             daily: { day: S.dayOf(nowMs), new: 0, reviews: 50 }, opts: { reviewsPerDay: 50 } });
    ok(s.items.length === 1 && s.items[0].word === "да" && !s.done, "past the day's reviews a learning step is still dealt and the day is not done",
       JSON.stringify({ n: s.items.length, done: s.done }));
  }
  const unset = buildSession({ seen: {}, words: fresh, dirs: ["recognise"], now: T0, daily: null,
                               opts: { newPerDay: undefined, sessionSize: undefined }, rng });
  // Against the default itself, not a literal: this check is about NaN (§30w's
  // trap), and a number written here went stale the day the default moved.
  ok(unset.items.length === QUEUE_DEFAULTS.newPerDay, "an option left unset is the default, not NaN",
     String(unset.items.length));
}

/* ----------------------------------------------------- backward build-up */
/* Pimsleur's technique (core/buildup.js): a long word learned from its end.
   The splitting is the whole feature — a fragment nobody can say is worse
   than no drill. */

group("backward build-up");
{
  const { syllables, buildup, worthBuilding, buildupDrill, MIN_SYLLABLES }
    = await import("../core/buildup.js");
  const s = (w) => syllables(w).join("-");

  ok(s("понима́ю") === "по-ни-ма́-ю", "по-ни-ма-ю: a consonant between vowels opens the next syllable", s("понима́ю"));
  ok(s("спаси́бо") === "спа-си́-бо", "спа-си-бо", s("спаси́бо"));
  ok(s("хорошо́") === "хо-ро-шо́", "хо-ро-шо", s("хорошо́"));
  ok(s("ру́сский") === "ру́с-ский", "a doubled consonant splits between the two", s("ру́сский"));
  ok(s("карти́на") === "кар-ти́-на", "a sonorant closes the syllable before it", s("карти́на"));
  ok(s("здра́вствуйте") === "здра́в-ствуй-те", "a cluster of three or more leaves its first behind", s("здра́вствуйте"));
  ok(s("чу́вствовать") === "чу́в-ство-вать", "…which is what makes «чувствовать» sayable", s("чу́вствовать"));
  ok(s("учи́тель") === "у-чи́-тель", "a trailing soft sign stays where it is", s("учи́тель"));
  ok(syllables("дом").length === 1 && syllables("я").length === 1, "one vowel is one syllable");
  ok(syllables("").length === 0, "and nothing is nothing");

  /* …and a soft sign the *cluster* rules land on, which is the same rule and
     was broken for as long as the file has existed. The cut is walked past a
     sign before the doubled/sonorant/three-cluster bump and had to be walked
     again after it: «бол-ьша-я», and «ься» first out of every reflexive verb.
     A TTS engine handed a bare sign reads its name, which is what the owner
     heard (2026-09-22).

     **Aimed, not sampled** (§23): every curriculum lemma worth drilling, every
     fragment. Spot-checking «учи́тель» is exactly what missed it — the sign is
     word-final there, which was never the broken case. */
  const NO_START = "йьъ";
  const unsayable = [];
  for (const w of DATA.lemmas) {
    if (!w.w || !worthBuilding(w.w)) continue;
    for (const f of buildup(w.w)) if (NO_START.includes(f[0].toLowerCase())) unsayable.push(w.w + ": " + f);
  }
  ok(unsayable.length === 0, "no fragment of any curriculum word begins with й, ь or ъ",
     `${unsayable.length}, e.g. ${unsayable.slice(0, 4).join(", ")}`);
  ok(s("больша́я") === "боль-ша́-я", "боль-ша-я, not бол-ьша-я", s("больша́я"));
  ok(s("учи́ться") === "у-чи́ть-ся", "у-чить-ся: -ться does not begin a fragment", s("учи́ться"));

  // The stress mark belongs to its vowel; a fragment must never open with one.
  ok(buildup("понима́ю").every((f) => !/^[̀́]/.test(f.normalize("NFD"))),
     "no fragment begins with a floating stress mark");
  ok(s("понима́ю").includes("ма́"), "and the mark stays on the vowel it belongs to");

  /* Backwards, which is Pimsleur's own direction and where the owner settled
     once the rest of the drill was right (2026-09-16). It has been changed
     twice; the reasoning for the direction lives in core/buildup.js. */
  const b = buildup("понима́ю");
  ok(b.length === 4 && b[0] === "ю" && b[b.length - 1] === "понима́ю",
     "the build runs ю → ма́ю → нима́ю → понима́ю", b.join(" | "));
  ok(b.every((f, i) => i === 0 || f.endsWith(b[i - 1])),
     "every step ends with the step before it — that is what backwards means");
  ok(b.every((f, i) => i === 0 || f.length > b[i - 1].length), "and each is longer than the last");

  ok(!worthBuilding("дом") && !worthBuilding("до́ма") && worthBuilding("понима́ю"),
     `a word is worth building at ${MIN_SYLLABLES} syllables, not before`);

  const drill = buildupDrill([{ ru: "понима́ю", en: "I understand" }, { ru: "дом", en: "house" },
                              { ru: "спаси́бо", en: "thank you" }], 5);
  ok(drill.length === 2, "the drill takes only the words long enough", String(drill.length));
  ok(drill.every((q) => q.kind === "buildup" && q.steps.length >= MIN_SYLLABLES),
     "each question carries its own fragments");
  ok(drill.every((q) => q.i === undefined),
     "and none carries a lemma index — saying a word is not knowing it (core/alphabet.js says the same)");
  ok(buildupDrill([], 5).length === 0 && buildupDrill(null, 5).length === 0, "nothing in, nothing out");
}

/* ------------------------------------------------- the review round trip */
/* PLAYBOOK 3.1–3.3: every authored string goes out as a CSV, a person
   corrects it, and it comes back by id. The parsing and the planning are
   what stand between a reviewer's spreadsheet and the curated data, so they
   are tested rather than trusted (rule 20.3: those files are hand-authored
   and a rebuild must never clobber them). */

group("a unit opens on the words its rule card speaks with");
{
  /* The rule card is the first thing a unit shows, so its first lesson teaches
     the words the card's examples use (build_topics card_words). Chapter 1
     opened on «Я — Тедди», «Это он» and then taught в, на, с, и, а, with я in
     lesson 3 (the walkthrough, 2026-09-30). */
  const words = (s) => (s.match(/[А-Яа-яЁё́]+/g) || []).map(fold);
  const bad = [];
  for (const u of DATA.units.filter((x) => /^core\d+$/.test(x.id) && x.g && x.g.examples)) {
    const own = new Set(u.w.map((i) => fold(DATA.lemmas[i].b)));
    const card = new Set(u.g.examples.flatMap(([ru]) => words(ru)).filter((k) => own.has(k)));
    if (!card.size) continue;
    const first = lessonWordsOf(u, 0, lessonSize(Number(u.id.slice(4)) - 1)).map((i) => fold(DATA.lemmas[i].b));
    if (!first.some((k) => card.has(k))) bad.push(`${u.id}: lesson 1 is ${first.join(", ")}; the card uses ${[...card].join(", ")}`);
  }
  ok(!bad.length, "every spine unit's first lesson teaches a word its card uses", bad.join("; "));
}

group("the review round trip");
{
  const { parseCsv, locate, plan } = await import("./import_review.mjs");
  const { YO_ONLY, cognate } = await import("./check_scripts.mjs");

  // A reviewer's file is full of commas, quotes and newlines. split(",")
  // would shred it silently, which in a tool that edits curated data is the
  // worst kind of bug.
  const csv = 'id,ru,fix,note\r\n'
    + 'a,"Да, конечно.","Да, конечно!","a comma, and ""quotes"""\r\n'
    + 'b,нет,,"two\nlines"\r\n';
  const rows = parseCsv(csv);
  ok(rows.length === 2, "two rows out of a file with a newline inside a cell", String(rows.length));
  ok(rows[0].ru === "Да, конечно." && rows[0].fix === "Да, конечно!", "a quoted comma survives");
  ok(rows[0].note === 'a comma, and "quotes"', "and a doubled quote is one quote", rows[0].note);
  ok(rows[1].note === "two\nlines", "and a newline inside quotes is not a new row");
  ok(parseCsv("﻿id,ru\r\nx,да\r\n")[0].id === "x", "the BOM Excel needs is not part of the first id");

  ok(locate("script:core1:0:line:3").path.join(".") === "lines.3.ru", "an id names a place in the file");
  ok(locate("script:core1:0:q:2:opt:1").path.join(".") === "questions.2.options.1", "…including an option");
  ok(locate("name:Аня") === null && locate("nonsense") === null,
     "and an id it cannot place is not guessed at");

  const docs = { core1: { lessons: { "core1:0": {
    title: "A title", lines: [{ s: "a", ru: "Это дом.", en: "This is a house." }],
    questions: [{ ask: "Whose?", options: ["His", "Hers"], answer: 0 }],
  } } } };
  const row = (o) => Object.assign({ id: "", ru: "", en: "", fix: "", note: "" }, o);

  const good = plan([row({ id: "script:core1:0:line:0", ru: "Это дом.", fix: "Это мой дом." })], docs);
  ok(good.changes.length === 1 && good.changes[0].before === "Это дом." && good.changes[0].after === "Это мой дом."
     && !good.refused.length, "a correction is planned against what the file holds");
  ok(docs.core1.lessons["core1:0"].lines[0].ru === "Это дом.", "and planning writes nothing");

  const stale = plan([row({ id: "script:core1:0:line:0", ru: "Это была другая строка.", fix: "Это мой дом." })], docs);
  ok(!stale.changes.length && /older export/.test(stale.refused[0]),
     "a row reviewed against an older export is refused, not applied", stale.refused[0]);
  const latin = plan([row({ id: "script:core1:0:line:0", ru: "Это дом.", fix: "Eto moy dom." })], docs);
  ok(!latin.changes.length && /Latin/.test(latin.refused[0]), "and so is a correction typed in Latin letters");
  const gone = plan([row({ id: "script:core1:0:line:9", fix: "Привет." })], docs);
  ok(!gone.changes.length && gone.refused.length, "and a line that is no longer there");
  const same = plan([row({ id: "script:core1:0:line:0", ru: "Это дом.", fix: "Это дом." })], docs);
  ok(!same.changes.length && !same.refused.length, "a row the reviewer left alone is not a change");
  // A fix to something that lives in code is listed to make by hand, not
  // refused: a correct reviewer's sheet must not read as a failed import.
  const hand = plan([row({ id: "ref:cases:2:ex:0", ru: "Я вижу кота.", fix: "Я вижу кошку." }),
                     row({ id: "nonsense:1", fix: "x" })], docs);
  ok(hand.byHand.length === 1 && hand.byHand[0].after === "Я вижу кошку." && hand.refused.length === 1,
     "a correction to code is listed by hand; only an id nothing exports is refused");
  const { indentOfText } = await import("./import_review.mjs");
  ok(indentOfText('{\n "chapter": 3\n}') === 1 && indentOfText('{\n  "a": 1\n}') === 2,
     "a chapter file is written back with its own indentation");

  // The two rules added for PLAYBOOK 3.2, each proved to fire.
  ok(YO_ONLY.get("еще") === "ещё" && YO_ONLY.get("ребенок") === "ребёнок",
     "ё is required where the lexicon spells a word only that way");
  ok(!YO_ONLY.has("все"), "…and never where both spellings are real words — «все» is not «всё»");
  ok(cognate("parliament", "parlament") && !cognate("house", "dom") && !cognate("who", "kto"),
     "the cognate test detects the case it is named after, and not everything else");
}

/* ------------------------------------------------------------ compare */
/* A recogniser's transcript against the target sentence, word by word. */

group("transcript compare");
{
  const st = (r) => r.alignment.map((a) => a.status).join(" ");

  let r = compare("Я пью чай без сахара.", "Я пью чай без сахара.");
  ok(r.wer === 0 && st(r) === "ok ok ok ok ok", "identical sentences: no errors", st(r));

  r = compare("я пью чай без сахара", "Я пью́ ча́й без са́хара.");
  ok(r.wer === 0, "stress marks, case and punctuation never count", st(r));

  r = compare("ёлка", "елка");
  ok(r.wer === 0 && r.alignment[0].status === "ok", "ё and е are the same word");

  r = compare("Я пью кофе без сахара", "Я пью чай без сахара");
  ok(r.wer === 0.2 && st(r) === "ok ok sub ok ok", "one wrong word is one substitution", st(r));
  ok(r.alignment[2].said === "кофе" && r.alignment[2].expected === "чай",
     "and the alignment says which word for which");

  r = compare("Я пью без сахара", "Я пью чай без сахара");
  ok(r.wer === 0.2 && st(r) === "ok ok del ok ok", "a dropped word is a deletion", st(r));
  ok(r.alignment[2].said === null && r.alignment[2].expected === "чай", "naming the missing word");

  r = compare("Я пью чай очень без сахара", "Я пью чай без сахара");
  ok(r.wer === 0.2 && st(r) === "ok ok ok ins ok ok", "an added word is an insertion", st(r));
  ok(r.alignment[3].said === "очень" && r.alignment[3].expected === null, "naming the extra word");

  r = compare("", "Я пью чай");
  ok(r.wer === 1 && st(r) === "del del del", "nothing said: everything missing, WER 1", st(r));

  r = compare("что-то", "Я пью чай");
  ok(r.wer === 1, "WER never exceeds 1", String(r.wer));

  ok(words("кто-то, OK 1 hello, кто").join("|") === "кто-то|кто",
     "hyphenated words stay whole; Latin, digits and punctuation are not words",
     words("кто-то, OK 1 hello, кто").join("|"));

  r = compare("Чай пью я", "Я пью чай");
  ok(Math.abs(r.wer - 2 / 3) < 1e-9 && st(r) === "sub ok sub",
     "reordered words: the middle holds, the ends substitute — 2 of 3", st(r) + " " + r.wer);

  r = compare("", "");
  ok(r.wer === 0 && r.alignment.length === 0, "nothing expected, nothing said: no error");

  r = compare("да", "");
  ok(r.wer === 1 && st(r) === "ins", "nothing expected but something said is an insertion");
}

/* --------------------------------------------------------- error tags */
/* The closed vocabulary a feedback model may use. The backend rejects any other
   tag, so the list, the learner-facing text and the grammar links must all hold. */

group("error tags");
{
  const WANT = ["CASE", "NUMBER", "GENDER_AGREE", "ASPECT", "TENSE", "PERSON",
                "WORD_ORDER", "PREPOSITION", "WRONG_WORD", "MISSING_WORD",
                "EXTRA_WORD", "STRESS", "UNCLEAR"];
  ok(TAG_IDS.length === WANT.length && WANT.every((t) => TAG_IDS.includes(t)),
     "exactly the thirteen tags the roadmap names", TAG_IDS.join(","));
  ok(new Set(TAG_IDS).size === TAG_IDS.length, "no tag twice");
  ok(ERROR_TAGS.every((t) => typeof t.en === "string" && t.en.length >= 20),
     "every tag has a description a learner can read");
  ok(ERROR_TAGS.every((t) => t.id === t.id.toUpperCase() && /^[A-Z_]+$/.test(t.id)),
     "ids are upper-case identifiers");

  // A grammar link must point at a unit that exists and has a note to show.
  const unitsWithNotes = new Set(DATA.units.filter((u) => u.g).map((u) => u.id));
  const linked = ERROR_TAGS.filter((t) => t.unit);
  ok(linked.length >= 8, "most tags link to a grammar step", String(linked.length));
  ok(linked.every((t) => unitsWithNotes.has(t.unit)),
     "and every link is to a unit that carries a grammar note",
     linked.filter((t) => !unitsWithNotes.has(t.unit)).map((t) => t.id).join(","));

  ok(isTag("CASE") && !isTag("case") && !isTag("SPELLING") && !isTag(null),
     "isTag is exact and rejects anything outside the list");
  ok(tagInfo("ASPECT").unit === "core8" && tagInfo("NOPE") === null,
     "tagInfo returns the entry, or null");
}

/* ------------------------------------------------------------- artwork */

group("shared artwork");
ok(Object.keys(ICONS).length >= 18, "an icon per subject", String(Object.keys(ICONS).length));
ok(iconFor("core3") === ICONS.core, "core stages fall back to the core mark");
ok(iconFor("nonsense") === ICONS.speech, "an unknown id still yields a path");
/* The drills used to borrow the subjects' icons — `city` for Cases, `art` for
   Stress, `family` for Agreement — so Practice carried pictures about nothing,
   and Stress shared its drawing with Shadowing. An icon that says the wrong
   thing is worse than no icon (§25): each drill draws its own, and no two the
   same. */
{
  const marks = DRILL_TYPES.map((d) => iconFor(d.icon));
  ok(DRILL_TYPES.every((d) => ACTIVITY_ICONS[d.icon]),
     "every drill's icon is one of the activity marks");
  ok(new Set(marks).size === DRILL_TYPES.length,
     "and no two drills are drawn the same", String(new Set(marks).size));
  ok(new Set(Object.values(ACTIVITY_ICONS)).size === Object.keys(ACTIVITY_ICONS).length,
     "no activity mark is a copy of another");
}
ok(AV_IDS.length >= 10, "at least ten avatars", String(AV_IDS.length));
ok(AV_IDS.every((id) => AV[id].svg && AV[id].bg && AV[id].name && /^[\d.\s-]+$/.test(AV[id].vb)),
   "each avatar has art, a viewBox, a background and a name");
ok(new Set(AV_IDS.map((id) => AV[id].svg)).size === AV_IDS.length,
   "and no two share the same drawing");
/* Each is a character (2026-09-29): a name and a persona, the persona a line,
   not a paragraph, and no two alike. No ids in the markup, since several faces
   share one page and two alike would draw each other's shapes. */
ok(AV_IDS.every((id) => AV[id].role && AV[id].role.split(/\s+/).length <= 8),
   "each character has a persona of a few words");
ok(new Set(AV_IDS.map((id) => AV[id].name)).size === AV_IDS.length, "and a name of its own");
ok(AV_IDS.every((id) => !/\bid="/.test(AV[id].svg)), "no ids inside the art");
/* A profile made before the animals keeps a character, and not everybody the
   same one: the hand-drawn ids and the DiceBear ids both resolve. */
ok(avatarOf("monkeynaut") === AV.yuri && avatarOf("monkeynaut") !== avatarOf("gymbun")
   && avatarOf("curls") && avatarOf("sunny") !== avatarOf("curls")
   && avatarOf("nonsense") === AV[AV_IDS[0]], "old ids resolve, unknown ids fall back");
ok(AV_CREDIT.creator && AV_CREDIT.license, "the style's licence is carried",
   `${AV_CREDIT.creator} ${AV_CREDIT.license}`);

/* ---------------------------------------------------------- questions */

const L = DATA.lemmas, IX = DATA.index, UN = DATA.units, PATH = DATA.path;
const STAGES = (() => {
  const out = [];
  PATH.forEach((p) => {
    if (p.c === 0 || !out.length) out.push({ core: UN[p.u], branches: [] });
    else out[out.length - 1].branches.push(UN[p.u]);
  });
  return out;
})();
// Mirrors native/src/data.js: the build's cut, the chapter's ramp as the fallback.
const stageIndexOf = (u) => STAGES.findIndex((s) => s.core === u || s.branches.includes(u));
const sizeOf = (u) => lessonSize(stageIndexOf(u));
const lessonCount = (u) => lessonCountOf(u, sizeOf(u));
const lessonWords = (u, i) => lessonWordsOf(u, i, sizeOf(u));
const SPEECH = DATA.speech;
const SCRIPTS = DATA.scripts || {};
const Q = makeQuestions({ L, IX, UN, STAGES, lessonWords, lessonCount, SPEECH, SCRIPTS,
                          PAIRS: DATA.pairs || {}, hasVoice: () => true });
const answerable = (q) =>
  q.options || q.typed || q.pairs || q.kind === "hear" || q.kind === "say"
  || (q.kind === "scene" && q.questions && q.questions.every((x) => x.options));
const SPEECH_KINDS = ["hear", "say", "scene"];

group("lesson ramp");
{
  ok(lessonSize(0) === LESSON_RAMP[0] && lessonSize(1) === LESSON_RAMP[1]
     && lessonSize(2) === LESSON_SIZE && lessonSize(7) === LESSON_SIZE && lessonSize(-1) === LESSON_SIZE,
     "five, six, then seven words a lesson, and seven for anything unplaced");
  ok(LESSON_RAMP.every((n, k) => k === 0 || n >= LESSON_RAMP[k - 1]) && LESSON_RAMP[LESSON_RAMP.length - 1] <= LESSON_SIZE,
     "the ramp only ever rises");
  /* Lessons end where a group ends (the owner, 2026-10-02: "I still see
     тарелка by itself… It's totally okay to make the lessons longer"): a lesson
     may run up to three over its chapter's size, and a short one is a whole
     group of three or more. */
  const offSize = [], split = [], short = [];
  for (const u of UN) {
    const n = sizeOf(u);
    if (!u.ls || u.ls.reduce((a, b) => a + b, 0) !== u.w.length) { offSize.push(`${u.id}: no cut`); continue; }
    u.ls.forEach((m, k) => { if (m < 3 || m > n + 3) offSize.push(`${u.id} lesson ${k + 1}: ${m} words (target ${n})`); });
    const lessonOf = new Map();
    for (let k = 0; k < lessonCount(u); k++) for (const i of lessonWords(u, k)) lessonOf.set(i, k);
    for (const [name, , ws] of u.gr || []) {
      const ks = new Set(ws.map((i) => lessonOf.get(i)));
      if (ks.size > 1 && ws.length <= n + 3) split.push(`${u.id}: ${name}`);
    }
    if (u.ls.some((m) => m <= 2)) short.push(u.id);
  }
  ok(!offSize.length, "every lesson is three words or more, and at most three over its chapter's size", offSize.slice(0, 6).join("; "));
  ok(!split.length, "no group that fits a lesson is cut between two", split.slice(0, 8).join("; "));
  // A word set took its members out of the file's group of the same name and
  // left two "Pets" groups in one unit, which a lesson could cut apart.
  const twice = UN.flatMap((u) => (u.gr || []).map((g) => g[0])
    .filter((n, k, a) => a.indexOf(n) !== k).map((n) => `${u.id}: ${n}`));
  ok(!twice.length, "no unit has two groups of one name", twice.join("; "));
  // The owner, 2026-10-02: "I don't want any straggler words that have their
  // own section… think like how a textbook would do it." A word set pulling
  // its members out of a file group is the way a straggler could come back.
  const alone = UN.flatMap((u) => (u.gr || []).filter((g) => g[2].length < 2)
    .map((g) => `${u.id}: ${g[0]} (${DATA.lemmas[g[2][0]].b})`));
  ok(!alone.length, "no word stands alone in a group", alone.join("; "));
  ok(!short.length, "no lesson of one or two words", short.join(", "));
  const food = UN.find((u) => u.id === "food");
  const plates = food && food.w.filter((i) => ["тарелка", "чашка", "ложка"].includes(DATA.lemmas[i].b));
  ok(!plates || new Set(plates.map((i) => [...Array(lessonCount(food)).keys()].find((k) => lessonWords(food, k).includes(i)))).size === 1,
     "the plate, the cup and the spoon are taught together");
  // The web bundle repeats the numbers (core/questions.js is not inlined there),
  // and a profile moved between the apps keys on lesson indices: the two must agree.
  const web = readFileSync(join(ROOT, "tools/app/app.js"), "utf8").match(/const LESSON_RAMP = (\[[^\]]*\])/);
  ok(web && JSON.stringify(JSON.parse(web[1])) === JSON.stringify(LESSON_RAMP),
     "the web app's LESSON_RAMP matches core's", web && web[1]);
  // …and the build packs word groups into lessons of the same sizes, so a
  // group it keeps whole stays whole only if the app cuts where it planned.
  const topics = readFileSync(join(ROOT, "tools/build_topics.py"), "utf8")
    .match(/^LESSON_RAMP, LESSON_SIZE = (\[[^\]]*\]), (\d+)/m);
  ok(topics && JSON.stringify(JSON.parse(topics[1])) === JSON.stringify(LESSON_RAMP) && +topics[2] === LESSON_SIZE,
     "build_topics.py packs groups into core's lesson sizes", topics && topics[0]);
}

group("lesson generation");
{
  /* A word built from its end rides in a quiz from chapter 1's second lesson
     (PRON_MIX), on one of the lesson's own words, and is said and assessed. */
  {
    const c1 = STAGES[0].core;
    const first = Q.quizSteps(c1, 0), second = Q.quizSteps(c1, 1);
    ok(!first.some((q) => q.kind === "buildup"), "the first lesson's quiz carries no word building yet");
    /* …and only a word already taught (2026-10-05): chapter 1's second lesson
       has none long enough to build, so the first build comes once one is. */
    const soFar = (u, k) => new Set(Array.from({ length: k + 1 }, (_, j) => lessonWords(u, j)).flat());
    // The spoken step rotates (2026-10-08), so each lesson is drawn a few times.
    const buildIn = (u, k) => {
      for (let r = 0; r < 25; r++) { const b = Q.quizSteps(u, k).find((q) => q.kind === "buildup"); if (b) return b; }
      return null;
    };
    const builds = Array.from({ length: lessonCount(c1) }, (_, k) => k).slice(1)
      .map((k) => [k, buildIn(c1, k)]).filter(([, b]) => b);
    const [bk, b] = builds[0] || [];
    ok(b && b.assess && b.listen && typeof b.i === "number" && b.steps.length >= 2,
       "a chapter 1 quiz builds a word and listens for it", b ? JSON.stringify(b.steps) : "none");
    ok(builds.every(([k, x]) => soFar(c1, k).has(x.i)), "never a word from a later lesson",
       builds.filter(([k, x]) => !soFar(c1, k).has(x.i)).map(([k, x]) => `${k}:${L[x.i].b}`).join(", "));
    ok(!second.length || second[0].kind !== "buildup", "never first");
    // A lesson with a long word of its own builds one of its own.
    const food = UN.find((u) => u.id === "food");
    const own = buildIn(food, 3);
    ok(own && lessonWords(food, 3).includes(own.i), "a lesson with a long word builds its own");
  }
  /* The core words are drilled every time; a lesson's rarer words only where
     a slot is free (the owner, 2026-10-02: "just drill the most common one").
     Swept over every lesson with more words than the quiz has room for. */
  {
    const missed = [];
    for (const u of UN) {
      for (let k = 0; k < lessonCount(u); k++) {
        const ws = lessonWords(u, k);
        // The quiz's length follows the lesson's words (QUIZ_WORDS a word).
        const qn = Math.min(QUIZ_N - 2, Math.max(QUIZ_MIN, QUIZ_WORDS * ws.length));
        if (ws.length <= qn - 2) continue;
        const core = ws.slice().sort((a, b) => a - b).slice(0, qn - 3);
        const asked = new Set(Q.quizSteps(u, k).map((q) => q.i));
        const gone = core.filter((i) => !asked.has(i));
        if (gone.length) missed.push(`${u.id}:${k} ${gone.map((i) => L[i].b).join(",")}`);
      }
    }
    ok(!missed.length, "every lesson's core words are asked in its quiz", missed.slice(0, 5).join("; "));
  }
  const unit = UN.find((u) => u.id === "food");
  const steps = Q.vocabSteps(unit, 0);
  ok(steps[0].t === "grammar", "the first lesson opens on the unit's grammar note");
  // The whole list before the cards (the owner, 2026-09-10).
  const listAt = steps.findIndex((s) => s.t === "list");
  ok(listAt >= 0 && listAt < steps.findIndex((s) => s.t === "word"),
     "the lesson's words are listed together before the first card");
  ok(steps[listAt].words.join() === lessonWords(unit, 0).join(),
     "and the list is exactly this lesson's words");
  for (const u of UN) {
    for (let li = 0; li < lessonCount(u); li++) {
      const s = Q.vocabSteps(u, li);
      if (s.filter((x) => x.t === "list").length !== 1) {
        ok(false, `${u.id}/${li}: exactly one list step`); break;
      }
    }
  }
  ok(true, "every lesson on the route opens on its word list");

  /* The grammar is in every lesson (the owner, 2026-10-04: "This grammar tip is
     randomly in the summary but not anywhere else… Grammar should be embedded in
     the lesson"): the first lesson opens on the card, every later one closes on
     it, and where the card has a form the learner tries it straight after. And,
     over the whole route, nothing a lesson or its quiz grades is a word taught
     later, and no question asks a tense or a case before a card has taught it
     ("you wouldn't ask them to conjugate a past form without having taught them
     the past"). */
  {
    let noCard = 0, noTry = 0, early = 0, untaughtForm = 0, untaughtCase = 0, lessons = 0, futureEarly = 0,
        untaughtShort = 0;
    const shortSeen = [];
    const tableId = (title) => (/^Present/.test(title) ? "present" : /^Past/.test(title) ? "past"
      : /^Imperative/.test(title) ? "imperative" : null);
    for (const u of UN) {
      const reached = Q.unitsUpTo(u);
      const tenses = Q.routeFocus("conjugation", reached) || [];
      const cases = new Set(Q.formsIntroduced(reached).map((c) => c.row).concat("Nominative"));
      const card = Q.formSpec(u) ? u.g || true : u.g;
      for (let li = 0; li < lessonCount(u); li++) {
        lessons++;
        const before = new Set(Q.unitsUpTo(u).filter((x) => x !== u).flatMap((x) => x.w)
          .concat(Array.from({ length: li + 1 }, (_, j) => lessonWords(u, j)).flat()));
        const vs = Q.vocabSteps(u, li);
        // The card is taught once — the unit's own, in its first lesson — and
        // the rule is practised in every lesson (the owner, 2026-10-07).
        const cards = vs.filter((s) => s.t === "grammar").length;
        if (cards !== (li === 0 && u.g ? 1 : 0)) noCard++;
        // A quest whose own card has no form drills nothing rather than its
        // chapter's rule (2026-10-08); everything else practises its rule.
        if (Q.formSpec(u) && (!u.g || u.g.form) && !vs.some((s) => s.drill)) noTry++;
        for (let r = 0; r < 3; r++) {
          for (const q of vs.concat(Q.quizSteps(u, li))) {
            if (typeof q.i === "number" && q.kind && !before.has(q.i) && !q.assess) early++;
            // A perfective's present forms are its future, taught in chapter 9.
            if ((q.kind === "conjugation" || q.kind === "form") && q.table && /^Present/.test(q.table.title)
                && L[q.i] && L[q.i].a === "perfective" && stageIndexOf(u) < 8) futureEarly++;
            if (q.kind === "conjugation" && q.table && !tenses.includes(tableId(q.table.title))) untaughtForm++;
            if ((q.kind === "cases" || q.kind === "agreement") && q.table && Array.isArray(q.at)
                && q.table.rows[q.at[0]] && !cases.has(q.table.rows[q.at[0]][0])) untaughtCase++;
            // No lesson card teaches a short form or a comparison (2026-10-09:
            // "I'm not sure short form has been explained to us").
            if (q.kind === "cloze" && L[q.i] && Array.isArray(q.options)) {
              const shortOrComp = new Set((L[q.i].t || []).filter((t) => /^(Short form|Comparison)/.test(t.title))
                .flatMap((t) => t.rows.flatMap((r) => r.slice(1).flat())).map((f) => fold(f || "")));
              shortOrComp.delete(fold(L[q.i].b));
              // «си́нее» is the neuter as well as the comparative: a form a
              // taught table also holds is taught.
              for (const t of (L[q.i].t || []).filter((t) => /Declension/.test(t.title))) {
                for (const f of t.rows.flatMap((r) => r.slice(1).flat())) shortOrComp.delete(fold(f || ""));
              }
              if (q.options.some((o) => shortOrComp.has(fold(o.label)))) {
                untaughtShort++;
                shortSeen.push(`${L[q.i].b}: ${q.options.map((o) => o.label).join("/")}`);
              }
            }
          }
        }
      }
    }
    ok(noCard === 0, `a unit's card is shown once, in its first lesson (${lessons} lessons)`, String(noCard));
    ok(noTry === 0, "…and every lesson with a rule practises it", String(noTry));
    ok(early === 0, "nothing in a lesson grades a word taught later", String(early));
    ok(untaughtForm === 0, "no conjugation question asks a tense no card has taught", String(untaughtForm));
    ok(untaughtCase === 0, "no case question asks a case no card has taught", String(untaughtCase));
    ok(futureEarly === 0, "no lesson asks a perfective's future before chapter 9", String(futureEarly));
    ok(untaughtShort === 0, "no lesson gap-fill asks or offers a short form or a comparison", shortSeen.slice(0, 3).join("; "));
  }
  ok(steps.filter((s) => s.t === "word").length === lessonWords(unit, 0).length,
     "every new word is presented");
  ok(steps.some((s) => s.options), "questions are interleaved between the words");
  const wordAt = steps.findIndex((s) => s.t === "word");
  const qAt = steps.findIndex((s) => s.options);
  ok(wordAt < qAt, "a word is always taught before it is asked");

  const quiz = Q.quizSteps(unit, 0);
  const speechN = quiz.filter((q) => SPEECH_KINDS.includes(q.kind)).length;
  const formN = quiz.filter((q) => q.kind === "form" && !q.drill).length;
  const drillN = quiz.filter((q) => q.drill).length;
  const reviewN = quiz.filter((q) => q.review).length;
  /* A word is asked only once it was taught (the owner, 2026-10-05: «сколько»
     asked in a chapter 1 quest he had never been shown). With the learner's
     own record passed in, nothing outside it and the lesson is targeted. */
  {
    const fam = UN.find((u) => u.id === "family");
    const c1 = STAGES[0].core;
    const skip = lessonWords(c1, lessonCount(c1) - 1);     // as if a re-cut added a lesson he never saw
    const has = new Set(c1.w.filter((i) => !skip.includes(i)).concat(lessonWords(fam, 0)));
    let leaked = [];
    for (let n = 0; n < 20; n++) {
      const steps = Q.withTaught((i) => has.has(i), () =>
        Q.vocabSteps(fam, 1).concat(Q.quizSteps(fam, 1)));
      const own = new Set(lessonWords(fam, 1));
      leaked = leaked.concat(steps.filter((q) => typeof q.i === "number" && !own.has(q.i) && !has.has(q.i))
        .map((q) => `${q.kind}:${L[q.i].b}`));
    }
    ok(!leaked.length, "no question targets a word the learner was not taught", [...new Set(leaked)].slice(0, 6).join(", "));
    ok(Q.withTaught(() => false, () => 1) === 1 && Q.quizSteps(fam, 1).some((q) => !lessonWords(fam, 1).includes(q.i)),
       "and the rule is cleared after the call");
  }
  /* Cumulative lessons (2026-10-05): every pair of new words is followed by
     a question going back, and the words close on a mixed round over the
     chapter so far. */
  {
    const fam = UN.find((u) => u.id === "family");
    const v = Q.vocabSteps(fam, 1);
    const back = v.filter((q) => q.review);
    const earlier = new Set(Q.unitsUpTo(fam).filter((u) => u !== fam).flatMap((u) => u.w)
      .concat(lessonWords(fam, 0)));
    ok(back.length >= Math.ceil(lessonWords(fam, 1).length / 2), "each pair of new words is followed by one going back",
       String(back.length));
    ok(back.every((q) => earlier.has(q.i) || lessonWords(fam, 1).includes(q.i)), "and it goes back to what was taught");
    /* A quiz is its lesson's words first (2026-10-08); a short lesson fills
       the rest from the chapter so far rather than asking its few words over. */
    let short = 0, reached = 0;
    for (const u of UN) {
      for (let li = 1; li < lessonCount(u); li++) {
        const ws = lessonWords(u, li);
        if (ws.length > 3) continue;
        short++;
        if (Q.quizSteps(u, li).some((q) => typeof q.i === "number" && !q.review && !q.drill && !ws.includes(q.i))) reached++;
      }
    }
    // Since the 2026-10-12 re-cut no lesson on the route is three words or
    // fewer (SHORT_LESSON, the groups); the rule still holds where one appears.
    ok(reached === short, `a short lesson's quiz reaches back over the chapter (${short} lessons)`,
       `${reached}/${short}`);
  }
  const buildN = quiz.filter((q) => q.kind === "buildup").length;
  /* The lesson's words set the length (2026-10-08): QUIZ_WORDS a word, between
     QUIZ_MIN and QUIZ_N − 2, then one each of a spoken step, the form, a
     drill and an earlier word — about twelve at most. */
  {
    const qn = Math.min(QUIZ_N - 2, Math.max(QUIZ_MIN, QUIZ_WORDS * lessonWords(unit, 0).length));
    const words = quiz.length - speechN - formN - drillN - reviewN - buildN;
    ok(words <= qn && words >= Math.min(qn, QUIZ_MIN), `a lesson quiz asks its words about ${qn} times`, String(words));
    ok(speechN + buildN <= 1, "one spoken step at most, not three", `${speechN}+${buildN}`);
    let longest = 0;
    for (const u of UN) for (let li = 0; li < lessonCount(u); li++) longest = Math.max(longest, Q.quizSteps(u, li).length);
    ok(longest <= QUIZ_N + 3, `no quiz runs past ${QUIZ_N + 3} questions`, String(longest));
  }
  /* Spaced review inside the lesson (2026-10-04): words from the route before
     this unit, never this lesson's, on every quiz that has a route behind it. */
  {
    const prior = new Set(Q.unitsUpTo(unit).filter((u) => u !== unit).flatMap((u) => u.w));
    ok(reviewN === REVIEW_MIX.perQuiz, "a quiz asks words from earlier units again", String(reviewN));
    ok(quiz.filter((q) => q.review).every((q) => prior.has(q.i)), "…and only words from before this unit");
    const due = [...prior].slice(0, 3);
    const withDue = Q.quizSteps(unit, 0, due);
    ok(due.filter((i) => withDue.some((q) => q.i === i)).length >= REVIEW_MIX.perQuiz,
       "what is due is what comes back first");
  }
  /* Practice's drills ride in every quiz, on the chapter's own words where
     they can (2026-09-29): as many as DRILL_MIX says, of drills the route has
     opened, and never two of the same drill. */
  ok(drillN === Math.min(DRILL_MIX.perQuiz, Q.drillsIntroduced(Q.unitsUpTo(unit)).size),
     "each quiz carries the chapter's drills", String(drillN));
  ok(quiz.filter((q) => q.drill).every((q) => Q.drillsIntroduced(Q.unitsUpTo(unit)).has(q.kind)),
     "…only drills the route has opened");
  ok(quiz.every(answerable), "every quiz question is answerable");
  ok(quiz.every((q) => !q.options || q.options.filter((o) => o.right).length === 1),
     "each has exactly one right answer");

  // Over many quizzes: never the same word twice in a row, and a short last lesson
  // is topped up from the unit's earlier words rather than left short.
  let adjacent = 0, quizzes = 0;
  for (const u of UN) {
    for (let li = 0; li < lessonCount(u); li++) {
      const qs = Q.quizSteps(u, li);
      quizzes++;
      for (let k = 1; k < qs.length; k++) {
        if (typeof qs[k].i === "number" && qs[k].i === qs[k - 1].i) adjacent++;
      }
    }
  }
  ok(adjacent === 0, `no quiz asks the same word twice in a row (${quizzes} quizzes)`, String(adjacent));

  // Gap-fills: the hole is a whole word, and the sentence is one the learner can
  // read — every word resolvable, the shortest such example.
  let insideWord = 0, unresolved = 0, clozes = 0;
  const letter = /[а-яёА-ЯЁ]/;
  for (let i = 0; i < L.length; i++) {
    const c = Q.clozeFor(i);
    if (!c) continue;
    clozes++;
    const q = Q.present({ t: "cloze", i, ex: c.ex, token: c.token, pool: [] });
    const at = q.prompt.indexOf("_____");
    if (letter.test(q.prompt[at - 1] || " ") || letter.test(q.prompt[at + 5] || " ")) insideWord++;
    const toks = c.ex.ru.match(TOKEN) || [];
    if (toks.some((t) => !IX[fold(t)]) && L[i].x.some((ex) => {
      const tt = ex.ru.match(TOKEN) || [];
      return tt.length >= 3 && tt.every((t) => IX[fold(t)]) && tt.some((t) => (IX[fold(t)] || []).includes(i));
    })) unresolved++;
  }
  ok(insideWord === 0, `the gap never opens inside another word (${clozes} clozes)`, String(insideWord));
  ok(unresolved === 0, "a fully readable example is chosen whenever the word has one", String(unresolved));
  ok(Q.present({ t: "cloze", i: 0, ex: { ru: "Это явление в фокусе.", en: "" }, token: "в", pool: [] }).prompt
     === "Это явление _____ фокусе.", "«в» leaves «явление» whole");
  const small = UN.find((u) => u.w.length % 7 && u.w.length > 7);
  const lastQuiz = Q.quizSteps(small, lessonCount(small) - 1);
  ok(lastQuiz.filter((q) => q.kind !== "hear" && q.kind !== "say").length >= QUIZ_MIN,
     `${small.id}: a short last lesson still gets a full quiz`, String(lastQuiz.length));
  const own = new Set(lessonWords(small, lessonCount(small) - 1));
  ok(lastQuiz.some((q) => typeof q.i === "number" && !own.has(q.i)),
     "topped up with the unit's earlier words");
}

/* The listening step rides on the quiz from SPEECH_MIX.hear on — the first
   chapter's third lesson (P9.22), once a few words have been met. */
group("hearing");
{
  const first = STAGES[0].core;
  const later = STAGES.find((s) => Q.stageOf(s.core) >= SPEECH_MIX.hear.fromStage
                                   && (SPEECH.listen[s.core.id] || []).length).core;
  const lesson = Q.stageOf(later) === SPEECH_MIX.hear.fromStage ? (SPEECH_MIX.hear.fromLesson || 0) : 0;
  ok(!Q.quizSteps(first, 0).some((q) => q.kind === "hear"),
     "the first lesson's quiz is reading-only");
  ok(SPEECH_MIX.hear.fromStage === 0 && SPEECH_MIX.hear.fromLesson === 2,
     "listening joins in chapter 1 from the third lesson");
  // The spoken step rotates (2026-10-08): drawn until a hearing step comes.
  let quiz = [], hears = [];
  for (let k = 0; k < 40 && !hears.length; k++) {
    quiz = Q.quizSteps(later, lesson);
    hears = quiz.filter((q) => q.kind === "hear");
  }
  ok(hears.length === 1, `${later.id}: a hear step comes round, one at a time`, String(hears.length));
  ok(quiz[0].kind !== "hear", "and never first — the quiz opens on a word");
  const h = hears[0];
  ok(h.autoplay === h.target && h.en && h.unit === later.id,
     "it plays the target, carries the meaning and the unit");
  ok(!h.sub && !h.say, "but shows no meaning and offers no speaker before the answer");
  const unlocked = Q.unitsUpTo(later).flatMap((u) => SPEECH.listen[u.id] || []);
  ok(unlocked.some((i) => SPEECH.rows[i][0] === h.target),
     "the sentence comes from a listening pool unlocked by this unit");
  const beyond = UN.filter((u) => !Q.unitsUpTo(later).includes(u))
    .flatMap((u) => SPEECH.listen[u.id] || []);
  ok(!beyond.some((i) => SPEECH.rows[i][0] === h.target) || unlocked.some((i) => SPEECH.rows[i][0] === h.target),
     "and never from a unit further along the route");

  // The route up to a unit: earlier chapters whole, this chapter up to the unit.
  const s1 = STAGES[1];
  const upToBranch = Q.unitsUpTo(s1.branches[0]);
  ok(upToBranch[0] === STAGES[0].core && upToBranch.includes(s1.core)
     && upToBranch[upToBranch.length - 1] === s1.branches[0]
     && !upToBranch.includes(s1.branches[1] || null),
     "unitsUpTo stops at the unit itself", upToBranch.map((u) => u.id).join(","));

  // The first chapter's spine has sayable sentences of its own.
  const firstPool = (SPEECH.speak[first.id] || []).map((i) => SPEECH.rows[i]);
  ok(firstPool.length > 0 && firstPool.every((r) => r[2] <= 12),
     `${first.id}: has sayable sentences of its own`, String(firstPool.length));
  /* A recording from the collection or a bought clip: since every pool
     sentence was bought in one voice (2026-10-01), and the video's own lines
     never had a collection file, the bundle is where most of them are. */
  const boughtFiles = JSON.parse(readFileSync(join(ROOT, "data", "word_audio", "manifest.json"), "utf8")).files || {};
  const boughtKeys = new Set(Object.keys(boughtFiles).map(fold));
  ok(!!DATA.audio.files[fold(h.target)] || boughtKeys.has(fold(h.target)),
     "and has a recording — the pool guarantees one", h.target);
  ok(h.lemmas.length > 0 && h.lemmas.every((i) => L[i]),
     "the lemmas it grades are real curriculum entries");

  // The prompt leans toward the lesson's own words when the pool has any.
  const want = new Set(lessonWords(later, lesson));
  let leaning = 0;
  for (let k = 0; k < 20; k++) {
    const row = Q.speechPrompt("hear", later, lesson).row;
    if (sentenceLemmas(row[0], IX).some((i) => want.has(i))) leaning++;
  }
  const possible = SPEECH.listen[later.id]
    .some((i) => sentenceLemmas(SPEECH.rows[i][0], IX).some((x) => want.has(x)));
  ok(!possible || leaning === 20,
     "every pick contains a lesson word when any pool sentence does", `${leaning}/20`);

  // No pools at all — the web app today — means no speech steps, not blank ones.
  const dry = makeQuestions({ L, IX, UN, STAGES, lessonWords, lessonCount, hasVoice: () => true });
  ok(dry.quizSteps(later, 0).every((q) => !SPEECH_KINDS.includes(q.kind)),
     "without pools a quiz is the eight vocabulary questions");
}

/* The form question (P9.20): the chapter's grammar is asked, not only shown —
   the form the card teaches, from the word's own paradigm, one per quiz. */
group("form questions");
{
  const paradigmHas = (w, label) => (w.t || []).some((t) => t.rows.some((r) =>
    r.slice(1).some((c) => (Array.isArray(c) ? c : [c]).some((f) => f && fold(f) === fold(label)))));
  const isForm = (spec) => (q) => (spec.drill ? q.kind === spec.drill : q.kind === "form");
  ok(!Q.formSpec(STAGES[0].core), "chapter 1's card teaches nothing a table can ask");
  ok(!Q.quizSteps(STAGES[0].core, 1).some((q) => q.kind === "form"), "so chapter 1 has no form question");
  ok(STAGES.slice(1).every((s) => Q.formSpec(s.core)), "every later chapter's card says what form it teaches",
     STAGES.slice(1).filter((s) => !Q.formSpec(s.core)).map((s) => s.core.id).join(","));
  let firstNotFirst = true, answersInParadigm = true, namesTheForm = true, neverHeadword = true;
  STAGES.slice(1).forEach((s, k) => {
    const spec = Q.formSpec(s.core);
    const quiz = Q.quizSteps(s.core, 0);
    const forms = quiz.filter((q) => !q.drill).filter(isForm(spec));
    ok(forms.length === FORM_MIX.perQuiz, `${s.core.id}: one form question per quiz (${spec.drill || spec.table})`,
       String(forms.length));
    if (quiz[0] && isForm(spec)(quiz[0])) firstNotFirst = false;
    if (spec.drill) return;
    const q = forms[0];
    const typed = k + 1 >= FORM_MIX.typedFromStage;
    ok(!!q && (typed ? q.typed && q.target && q.answer : q.options && q.options.length === 4),
       `${s.core.id}: ${typed ? "typed" : "chosen"}, as the chapter index says`);
    if (!q) return;
    const right = typed ? q.answer : q.options.find((o) => o.right).label;
    if (!paradigmHas(L[q.i], right)) answersInParadigm = false;
    if (!q.table || q.table.title !== spec.table || !/^(Choose|Write) the /.test(q.ask)) namesTheForm = false;
    if (fold(right) === fold(L[q.i].w)) neverHeadword = false;
  });
  ok(firstNotFirst, "never first — the quiz opens on a word");
  ok(answersInParadigm, "the right answer is a form of the word asked about");
  ok(namesTheForm, "the question names the form and can show the table");
  ok(neverHeadword, "the form asked for is never the headword on screen");

  // …and no option repeats the prompt, which would be a free elimination. The
  // quiz's form question is written now; the chosen ones are what opens a
  // full grammar run.
  let promptAsOption = 0, drawn = 0;
  for (const s of STAGES.slice(1)) {
    const spec = Q.formSpec(s.core);
    if (!spec || spec.drill) continue;
    for (let k = 0; k < 15; k++) {
      for (const q of Q.grammarRun(s.core, null)) {
        if (!q.options) continue;
        drawn++;
        if (q.options.some((o) => fold(o.label) === fold(q.prompt))) promptAsOption++;
      }
    }
  }
  ok(drawn > 0 && promptAsOption === 0,
     `no option repeats the word on screen (${drawn} chosen form questions)`, String(promptAsOption));

  // The chapter's card names the form; the words are the lesson's when any has it.
  const plural = STAGES.find((s) => (Q.formSpec(s.core) || {}).rows && Q.formSpec(s.core).rows[0] === "Nominative");
  ok(!!plural, "a chapter teaches the plural");
  if (plural) {
    const q = Q.quizSteps(plural.core, 0).find((x) => x.kind === "form");
    ok(q && /nominative plural/.test(q.ask), "core4 asks for the nominative plural", q && q.ask);
    /* The lesson's words are preferred, not required. Requiring them was the
       bug (P11.8): the tiers were a fallback chain, so a chapter whose card
       names a cell few of its words carry asked about the same one or two words
       for ever — chapter 6 could produce seven distinct questions across five
       lessons and every retake. What must hold now is that the lesson's own
       words are still the likeliest subject, and that the pool is wider than
       they are. */
    const own = new Set(lessonWords(plural.core, 0));
    const able = [...own].filter((i) => Q.formPrompt(plural.core, 0, i));
    const drawnAt = [];
    for (let k = 0; k < 200; k++) {
      const d = Q.formPrompt(plural.core, 0);
      if (d && typeof d.i === "number") drawnAt.push(d.i);
    }
    const mine = drawnAt.filter((i) => own.has(i)).length;
    ok(!able.length || mine > drawnAt.length * 0.3,
       "the lesson's own words are the likeliest subject of its form question",
       `${mine} of ${drawnAt.length}`);
    ok(new Set(drawnAt).size > able.length,
       "and the question is not confined to them",
       `${new Set(drawnAt).size} distinct words, ${able.length} in the lesson`);
    const branch = plural.branches[0];
    ok(Q.formSpec(branch) === Q.formSpec(plural.core) || branch.g.form, "a branch inherits its chapter's form or names its own");
  }
  const past = STAGES.find((s) => (Q.formSpec(s.core) || {}).table === "Past");
  if (past) {
    const q = Q.quizSteps(past.core, 0).find((x) => x.kind === "form");
    ok(q && /^Write the past for “(он|она|оно|они)”$/.test(q.ask), "the past is asked by subject, typed", q && q.ask);
  }
  const imperative = STAGES.find((s) => (Q.formSpec(s.core) || {}).table === "Imperative");
  if (imperative) {
    const q = Q.quizSteps(imperative.core, 0).find((x) => x.kind === "form");
    ok(q && /^Write the imperative for “(ты|вы)”$/.test(q.ask), "the imperative by ты or вы", q && q.ask);
  }
  const future = STAGES.find((s) => (Q.formSpec(s.core) || {}).aspect === "perfective");
  if (future) {
    const q = Q.quizSteps(future.core, 0).find((x) => x.kind === "form");
    ok(q && L[q.i].a === "perfective" && /the future for/.test(q.ask), "the future is a perfective verb's present table", q && q.ask);
  }

  // The Cases drill asks only for what the route has taught.
  const reached = (n) => STAGES.slice(0, n).flatMap((s) => [s.core].concat(s.branches));
  ok(Q.formsIntroduced(reached(3)).length === 0, "after three chapters no case has been introduced");
  const c4 = Q.formsIntroduced(reached(4));
  ok(c4.length === 1 && c4[0].row === "Nominative" && c4[0].col === "Plural", "chapter 4 introduces the nominative plural", JSON.stringify(c4));
  // Since the units were built from their videos (Phase 14), chapter 5's side
  // quests (Work, Business) bring the genitive and chapter 6's (Science) the
  // instrumental; each case waits for the chapter whose card teaches it.
  const c5 = Q.formsIntroduced(reached(5));
  ok(c5.some((c) => c.row === "Genitive") && !c5.some((c) => c.row === "Instrumental"),
     "chapter 5's quests add the genitive; the instrumental waits", JSON.stringify(c5));
  const c6 = Q.formsIntroduced(reached(6));
  ok(c6.some((c) => c.row === "Instrumental"), "and chapter 6 brings the instrumental", JSON.stringify(c6));
  ok(Q.drillQuestions("cases", 6, null, []).length === 0, "with nothing introduced the cases drill has no question");
  const gated = Q.drillQuestions("cases", 8, null, [{ row: "Prepositional", col: "Singular" }]);
  ok(gated.length === 8 && gated.every((q) => q.ask === "Choose prepositional singular"),
     "gated, it asks for that cell alone", gated.map((q) => q.ask).join("|"));

  // The learner's own quiz may ask for forms; a unit whose chapter teaches none
  // falls back to the meaning rather than asking nothing.
  ok(QUIZ_KINDS.some((k) => k.id === "form"), "Forms is a kind the custom quiz offers");
  const prep = STAGES.find((s) => (Q.formSpec(s.core) || {}).rows && Q.formSpec(s.core).rows[0] === "Prepositional");
  const custom = Q.customQuiz({ units: [prep.core], kinds: ["form"], n: 10 });
  ok(custom.length === 10 && custom.filter((q) => q.kind === "form").length >= 5,
     "a Forms-only quiz is mostly form questions", custom.map((q) => q.kind).join(","));
  const none = Q.customQuiz({ units: [STAGES[0].core], kinds: ["form"], n: 5 });
  ok(none.length === 5 && none.every((q) => q.kind === "choose-en"), "and meanings where the chapter teaches no form");
}

/* Listening scenes: a few sentences, questions readable before the audio, and a
   quiz of the learner's own choosing (the owner, 2026-09-07). */
group("scenes and custom quizzes");
{
  /* **A conversation is never a quiz question** (the owner, 2026-09-17: "I
     think it's better as a standalone exercise"). The rule is worth a check of
     its own because it is enforced by an *absence* — `SPEECH_MIX` has no
     `scene` key, and `quizSteps` loops over that object — so re-adding one
     would silently put half a minute of audio back inside an eight-question
     quiz with nothing failing. Swept across the route rather than spot-checked,
     since the splice used to be gated by chapter and a single sample would
     have missed it. */
  let sceneInQuiz = 0;
  for (const s of STAGES) {
    for (let i = 0; i < 5; i++) {
      if (Q.quizSteps(s.core, i).some((q) => q.kind === "scene")) sceneInQuiz++;
    }
  }
  ok(sceneInQuiz === 0, "no quiz anywhere splices in a conversation", String(sceneInQuiz));

  /* It is still built, and still the thing Practice → Listening draws. */
  const s = Q.writtenPassage(UN, () => 99);
  ok(!!s, "a written conversation is what the standalone activity offers");

  /* A unit far enough along to have a listening pool worth drawing from — it
     used to be defined by the scene gate, which no longer exists. */
  const later = STAGES.find((x) => (SPEECH.listen[x.core.id] || []).length >= 5).core;
  /* Two shapes share the kind. The **scenario** (§30k) is the one a lesson
     with a script gets: a written conversation between named people and five
     questions about the situation, read by the device voices. The **corpus
     scene** is the fallback where no script exists — a few pooled sentences,
     each with a recording, each with a meaning question. A scene must be one
     or the other, never a corpus scene claiming to be written or a written one
     claiming a recording it lacks. */
  if (s.scenario) {
    ok(s.lines.length >= 8 && s.lines.length <= 16, "a scenario is a conversation of 8-16 turns", String(s.lines.length));
    ok(s.cast.length >= 2 && s.lines.every((l) => s.cast.some((c) => c.id === l.s)),
       "with a cast, and every line belongs to one of them", s.cast.map((c) => c.ru).join(", "));
    ok(s.questions.length === 5, "and five questions about what happened", String(s.questions.length));
    ok(s.topic && s.level, "and says what it is about and where it is from", `${s.topic} / ${s.level}`);
  } else {
    ok(s.lines.length >= 2 && s.lines.length <= 3, "two or three sentences", String(s.lines.length));
    ok(s.lines.every((r) => DATA.audio.files[fold(r.ru)]), "every sentence has a recording");
  }
  ok(s.questions.every((q) => q.options.length === 4 && q.options.filter((o) => o.right).length === 1),
     "four options, one right, on every question");
  ok(s.questions.every((q) => new Set(q.options.map((o) => o.label)).size === 4),
     "and no question offers the same answer twice");
  if (!s.scenario) {
    ok(s.questions.length >= s.lines.length, "a question per sentence at least");
    s.lines.forEach((r, k) => {
      const q = s.questions[k];
      ok(q.row === k && q.options.find((o) => o.right).label === r.en,
         `question ${k + 1} asks the meaning of sentence ${k + 1}`);
    });
    const heardQ = s.questions.find((q) => typeof q.i === "number");
    if (heardQ) {
      ok(s.lemmas.includes(heardQ.i) && !heardQ.options.some((o) => !o.right && s.lemmas.includes(o.i)),
         "the heard word was said and the wrong ones were not");
    }
  }
  ok(!s.autoplay, "nothing plays before the learner presses Play");
  ok(!answerable({ kind: "scene", questions: [{}] }), "a scene without options is not answerable");

  const units = Q.unitsUpTo(later);
  const own = Q.customQuiz({ units, kinds: ["choose-en", "type"], n: 10 });
  ok(own.length === 10 && own.every((q) => q.kind === "choose-en" || q.kind === "type"),
     "a custom quiz asks only the chosen kinds", own.map((q) => q.kind).join(","));
  const wordSet = new Set(units.flatMap((u) => u.w));
  ok(own.every((q) => wordSet.has(q.i)), "and only about the chosen sections' words");
  const mixed = Q.customQuiz({ units, kinds: ["choose-ru", "hear", "say"], n: 12 });
  ok(mixed.some((q) => q.kind === "hear"),
     "sentence kinds join when chosen", mixed.map((q) => q.kind).join(","));
  ok(mixed.filter((q) => q.kind === "hear" || q.kind === "say").length <= 5,
     "and take about a third of the quiz");
  ok(Q.customQuiz({ units, kinds: [], n: 10 }).length === 0
     && Q.customQuiz({ units: [], kinds: ["type"], n: 10 }).length === 0,
     "nothing chosen, nothing asked");
  /* The per-sentence listening scene left Build-a-quiz on 2026-10-13 (the
     shape the owner rejected, §30af): not offered, and not made when asked. */
  ok(!QUIZ_KINDS.some((k) => k.id === "scene")
     && Q.customQuiz({ units, kinds: ["scene"], n: 3 }).length === 0,
     "the corpus scene is not a quiz kind");

  /* The day's recap (2026-10-01): 10 to 20 questions over the whole day's
     work, weak spots a share and never the bulk. */
  {
    const today = units[0].w.slice(0, 12);
    const focus = [today[3], today[7]];
    const recap = Q.recapQuestions({ words: today, focus });
    ok(recap.length >= 10 && recap.length <= 20, "a recap is 10 to 20 questions", recap.length);
    ok(recap.every((q) => q.i === undefined || today.includes(q.i)),
       "and asks only about the day's words", recap.map((q) => q.i).join(","));
    ok(focus.every((i) => recap.some((q) => q.i === i && q.kind === "type")),
       "a weak word is asked to be written", recap.filter((q) => focus.includes(q.i)).map((q) => q.kind).join(","));
    ok(new Set(recap.map((q) => q.kind)).size >= 3, "in several shapes", [...new Set(recap.map((q) => q.kind))].join(","));
    // A refresher of the day, not a list of mistakes (the owner, 2026-10-01).
    const asked = new Set(recap.map((q) => q.i));
    ok(today.slice(0, 3).some((i) => asked.has(i)) && today.slice(-3).some((i) => asked.has(i)),
       "it covers the day from its start to its end", recap.map((q) => today.indexOf(q.i)).join(","));
    const allWeak = Q.recapQuestions({ words: today, focus: today });
    ok(allWeak.filter((q) => q.kind === "type").length <= Math.round(allWeak.length * 0.25),
       "however much went wrong, weak spots are at most a quarter of it",
       `${allWeak.filter((q) => q.kind === "type").length} of ${allWeak.length}`);
    ok(Q.recapQuestions({ words: today.slice(0, 2) }).length === 0, "a day with almost nothing done has no recap");
  }

  /* The final test (the owner, 2026-09-19): fifty questions, every chapter,
     several shapes. Cumulative and diverse by construction, so the draw
     cannot leave a chapter out or ask fifty of one kind. */
  const exam = Q.finalExam(FINAL_N);
  ok(exam.length === FINAL_N, `the final test is ${FINAL_N} questions`, exam.length);
  const chaptersIn = STAGES.filter((s) => {
    const own = new Set(s.core.w);
    return exam.some((q) => typeof q.i === "number" && own.has(q.i));
  }).length;
  ok(chaptersIn === STAGES.length, "and every chapter is in it", chaptersIn);
  const shapes = new Set(exam.map((q) => q.kind));
  ok(shapes.size >= 5 && shapes.has("hear") && shapes.has("type"),
     "in at least five shapes, sentences among them", [...shapes].join(","));
  const sentences = exam.filter((q) => q.kind === "hear" || q.kind === "say").length;
  ok(sentences >= 5 && sentences <= FINAL_N / 4, "a fifth of it sentences, about", sentences);
  ok(exam.every((q) => answerable(q)), "and every question can be answered");
}

/* The written lesson passages (§30l). tools/check_scripts.mjs is what proves the
   Russian stays inside the lesson's vocabulary; this proves the app turns one
   into a scene a learner can actually answer, and that it is preferred over the
   corpus scene wherever a lesson has one. */
/* The three question-quality bugs the second review measured (ROADMAP P11.4 and
   P11.7). Each is asserted as a rate over a population, not on one example: they
   were all found by measuring and none of them shows on a single question. */
group("question quality");
{
  // P11.7a — the answer must not be the only option of its own word class, or
  // the ending gives it away without knowing the word. Was 23.7 % of option sets.
  let sets = 0, lone = 0, second = 0, short = 0;
  const senseKey = (s) => fold(String(s || "").replace(/\s*[([][^)\]]*[)\]]/g, "").trim());
  const allSenses = (w) => new Set(String(w.e || "").split(/[;,]/).map(senseKey).filter(Boolean));
  for (const u of UN) {
    const pool = u.w.length >= 8 ? u.w : UN.flatMap((x) => x.w).slice(0, 400);
    for (const i of u.w.slice(0, 12)) {
      for (const kind of ["choose-en", "choose-ru"]) {
        const q = Q.present({ t: kind, i, pool });
        if (!q || !q.options) continue;
        sets++;
        if (q.options.length < 4) short++;
        const wrong = q.options.filter((o) => !o.right).map((o) => (kind === "choose-en"
          ? L.find((x) => firstSense(x) === o.label)
          : L.find((x) => x.w === o.label))).filter(Boolean);
        if (wrong.length && wrong.every((x) => x.p !== L[i].p)) lone++;
        if (wrong.some((x) => allSenses(L[i]).has(senseKey(firstSense(x)))
                           || allSenses(x).has(senseKey(firstSense(L[i]))))) second++;
      }
    }
  }
  ok(sets > 500, `${sets} option sets measured`);
  ok(lone / sets < 0.08, "the answer is rarely the only option of its own class",
     `${(lone / sets * 100).toFixed(1)}%`);
  ok(second / sets < 0.005, "and almost never has a second right answer among the wrong ones",
     `${(second / sets * 100).toFixed(1)}%`);
  ok(short === 0, "no option set lost a fourth option to the stricter rules", String(short));

  /* The owner, 2026-09-21: "if the word is это, I'd want to hear этот, его…
     Multiple choice should never be that obvious." The wrong options of a
     heard word, and of a Russian word chosen against its meaning, are now the
     words nearest it in spelling, from the whole studied list (§30ao). Measured
     before: 82 % of sets had no option within half the word's length of the
     answer, 0.24 look-alikes a set; after: none without, 2.99 a set. The bar
     here is set well under the measurement so a thin pool cannot flake it. */
  const alike = (a, b) => charDistance(a, b) <= Math.max(1, Math.ceil(fold(a).length / 2));
  let heard = 0, bare = 0, near = 0;
  for (const u of UN) {
    const pool = u.w.length >= 8 ? u.w : UN.flatMap((x) => x.w).slice(0, 400);
    for (const i of u.w.slice(0, 8)) {
      for (const kind of ["listen", "choose-ru"]) {
        const q = Q.present({ t: kind, i, pool });
        if (!q || !q.options) continue;
        heard++;
        const right = q.options.find((o) => o.right).label;
        const n = q.options.filter((o) => !o.right && alike(right, o.label)).length;
        near += n;
        if (!n) bare++;
      }
    }
  }
  ok(heard > 300 && bare / heard < 0.05, "a heard or chosen Russian word stands among look-alikes",
     `${bare} of ${heard} sets with none; ${(near / heard).toFixed(2)} of 3 alike`);
  /* **No two options may read the same on screen.** Drawing look-alikes makes
     a homograph the *nearest* candidate there is — distance 0 — so «мочь» the
     verb was offered against «мочь» the noun. The dedupe was on the meaning,
     which is a different string, and §30r's `dupes` metric folds its
     comparison and could not see it either. The simulator caught it; this
     sweeps every curriculum word rather than waiting for a seed to. */
  let dupes = 0;
  for (const u of UN) {
    const pool = u.w.length >= 8 ? u.w : UN.flatMap((x) => x.w).slice(0, 400);
    for (const i of u.w) {
      for (const kind of ["listen", "choose-ru"]) {
        const q = Q.present({ t: kind, i, pool });
        if (!q || !q.options) continue;
        const labels = q.options.map((o) => o.label);
        if (new Set(labels).size !== labels.length) dupes++;
      }
    }
  }
  ok(dupes === 0, "no heard or chosen option set shows the same word twice", String(dupes));

  /* **An option is a word with a meaning.** «м» — a glossless abbreviation row
     — stood beside «в» as its look-alike in chapter 1's first quiz (the
     walkthrough, 2026-09-30). Swept over every curriculum word. */
  const glossOf = new Map(L.map((w) => [w.w, w.e]));
  const meaningless = [];
  for (const u of UN) {
    for (const i of u.w) {
      for (const kind of ["listen", "choose-ru"]) {
        const q = Q.present({ t: kind, i, pool: u.w.length >= 8 ? u.w : UN.flatMap((x) => x.w).slice(0, 400) });
        for (const o of (q && q.options) || []) {
          if (glossOf.has(o.label) && !glossOf.get(o.label)) meaningless.push(`${L[i].b}: ${o.label}`);
        }
      }
    }
  }
  ok(!meaningless.length, "no option is a word with no meaning", meaningless.slice(0, 5).join(", "));

  const eto = L.findIndex((w) => w.b === "это");
  if (eto >= 0) {
    const q = Q.present({ t: "listen", i: eto, pool: UN[0].w });
    const wrong = q.options.filter((o) => !o.right).map((o) => fold(o.label));
    ok(wrong.length === 3 && wrong.every((w) => charDistance("это", w) <= 2),
       "«это» is heard against its own look-alikes", wrong.join(", "));
  }

  // P11.7c — a typed answer accepts any Russian word with the meaning shown, not
  // only one from the same unit. «тут» for "here" was marked wrong because the
  // unit happened to teach «здесь».
  const here = L.findIndex((w) => w.b === "здесь");
  if (here >= 0) {
    const typed = Q.present({ t: "type", i: here, pool: [here] });
    ok(typed.alts.length > 0, "a typed answer accepts synonyms from outside its own unit",
       typed.alts.join(", "));
  }

  // P11.4 — a retake asked a quarter of the quiz as the same shape about the
  // same word, half of it word for word.
  let same = 0, total = 0;
  for (const s of STAGES) {
    for (const u of [s.core].concat(s.branches)) {
      for (let li = 0; li < lessonCount(u); li++) {
        const a = Q.quizSteps(u, li);
        const b = Q.quizSteps(u, li, null, null, Q.stepKeys(a));
        const before = new Set(Q.stepKeys(a));
        for (const k of Q.stepKeys(b)) { total++; if (before.has(k)) same++; }
      }
    }
  }
  ok(total > 1000 && same / total < 0.08,
     "a retake rarely repeats the same shape about the same word",
     `${(same / total * 100).toFixed(1)}% of ${total}`);

  // P11.4 — and the gap-fill was unreachable in the guaranteed production slots,
  // because `find(type) || find(cloze)` can never reach its second branch.
  const shapes = new Set();
  for (const s of STAGES.slice(0, 4)) {
    for (let d = 0; d < 40; d++) {
      Q.quizSteps(s.core, 0).forEach((q) => shapes.add(q.kind));
    }
  }
  ok(shapes.has("cloze") && shapes.has("type"),
     "both production shapes are reachable in a lesson quiz",
     [...shapes].join(", "));
}

/* The minimal pairs the pronunciation drill is built from (P10.8). The point of
   this group is that neither word of a pair can be invented: they were written
   by an author who is not a native speaker, and a pair whose second member is
   not a real word teaches a wrong word beside a right one. */
group("a lesson does not ask the same thing twice");
{
  /* The owner, 2026-10-12: "a lot of repetition in an unhelpful way". Read off
     the real generators over every lesson on the route, as tools/audit_repeats.mjs
     does with more draws. The zeroes are zero by construction (the walk's
     per-word shape memory, the seeded gap draw the quiz avoids, the fixed grammar
     order the quiz knows, the closed-class rule on the review slot); the two
     bounds are on draws with randomness left in them. */
  const WORD_KINDS = new Set(["choose-en", "choose-ru", "listen", "cloze", "type"]);
  const MEANING = new Set(["choose-ru", "type"]);
  let lessons = 0, walkShape = 0, sameSentence = 0, grammarTwice = 0, reviewAgain = 0,
      freeReview = 0, speechAhead = 0, sameSense = 0, adjacent = 0;
  for (const u of UN) {
    let prevReview = new Set();
    for (let li = 0; li < lessonCount(u); li++) {
      lessons++;
      const words = new Set(lessonWords(u, li));
      const walk = Q.vocabSteps(u, li).filter((q) => q && q.kind);
      const quiz = Q.quizSteps(u, li);
      // A word sharing its first meaning with a commoner lesson word is never
      // asked by that meaning, and may repeat another shape instead. The key
      // is the generator's own (mainSense): parentheticals and "to" stripped.
      const senseOf = (i) => fold(String(firstSense(L[i]) || "").replace(/\s*[([][^)\]]*[)\]]/g, "").trim().replace(/^to\s+/i, ""));
      const firstOf = new Map();
      for (const i of [...words].sort((a, b) => a - b)) {
        const k = senseOf(i);
        if (k && !firstOf.has(k)) firstOf.set(k, i);
      }
      const barred = new Set([...words].filter((i) => firstOf.get(senseOf(i)) !== i));
      const seen = new Set();
      for (const q of walk) {
        if (!WORD_KINDS.has(q.kind) || typeof q.i !== "number" || barred.has(q.i)) continue;
        const k = `${q.kind}:${q.i}`;
        if (seen.has(k)) walkShape++;
        seen.add(k);
      }
      const sent = new Set();
      for (const q of walk.concat(quiz)) {
        if (q.kind !== "cloze" || !q.reveal) continue;
        const k = fold(q.reveal);
        if (sent.has(k)) sameSentence++;
        sent.add(k);
      }
      for (let k = 1; k < quiz.length; k++) {
        if (WORD_KINDS.has(quiz[k].kind) && quiz[k].kind === quiz[k - 1].kind) adjacent++;
      }
      const practised = new Set(walk.filter((q) => q.drill && !q.mixed && typeof q.i === "number").map((q) => q.i));
      for (const q of quiz) if (q.kind === "form" && practised.has(q.i)) grammarTwice++;
      const reviewed = new Set(walk.filter((q) => q.review && typeof q.i === "number" && !words.has(q.i)).map((q) => q.i));
      for (const i of reviewed) if (prevReview.has(i)) reviewAgain++;
      prevReview = reviewed;
      for (const q of quiz) {
        if (q.review && typeof q.i === "number" && q.i < LESSON_FREE_RANK
            && !["noun", "verb", "adjective", "adverb"].includes(L[q.i].p)) freeReview++;
      }
      const met = new Set(Q.metBy(u, li));
      for (const q of quiz) {
        if ((q.kind === "say" || q.kind === "hear") && Array.isArray(q.lemmas)
            && q.lemmas.some((l) => !met.has(l) && u.w.includes(l))) speechAhead++;
      }
      const byMeaning = new Map();
      for (const q of walk.concat(quiz)) {
        if (!MEANING.has(q.kind) || typeof q.i !== "number" || !words.has(q.i)) continue;
        const k = senseOf(q.i);
        if (!k) continue;
        if (!byMeaning.has(k)) byMeaning.set(k, new Set());
        byMeaning.get(k).add(q.i);
      }
      for (const set of byMeaning.values()) if (set.size > 1) sameSense++;
    }
  }
  ok(lessons > 150, `${lessons} lessons swept`);
  ok(walkShape === 0, "a walk never asks a word in the same shape twice", String(walkShape));
  ok(sameSentence === 0, "a gap sentence is never shown twice in a lesson", String(sameSentence));
  ok(grammarTwice === 0, "the quiz's form question is not the walk's grammar word", String(grammarTwice));
  ok(freeReview === 0, "a review slot is never spent on a top-100 closed-class word", String(freeReview));
  ok(speechAhead === 0, "a spoken step uses no word the lesson has not reached", String(speechAhead));
  ok(sameSense === 0, "two words of one meaning are not both asked by that meaning", String(sameSense));
  ok(reviewAgain <= lessons * 0.03, "a chapter word reviewed in one walk is rarely reviewed in the next",
     `${reviewAgain} of ${lessons}`);
  ok(adjacent <= lessons, "quiz questions of one shape rarely follow each other", `${adjacent} in ${lessons} quizzes`);
}

group("minimal pairs");
{
  const pairs = soundPairs();
  ok(pairs.length >= 12, `${pairs.length} pairs`, String(pairs.length));
  const deepWords = new Set(parseDeep(DATA.deep || "").map((x) => fold(x.b)));
  const known = (w) => deepWords.has(fold(pairLemma(w))) || !!IX[fold(pairLemma(w))];

  const missing = pairs.flatMap((p) => [p.a, p.b]).filter((w) => !known(w));
  ok(!missing.length, "every word of every pair is in the dictionary", missing.join(", "));

  const notMinimal = pairs.filter((p) => pairDiff(p.a, p.b) < 0)
    .map((p) => `${p.a}/${p.b}`);
  ok(!notMinimal.length, "and each pair differs in exactly one place", notMinimal.join(", "));

  ok(pairs.every((p) => p.gloss && p.gloss.length === 2 && p.gloss.every(Boolean)),
     "each side is glossed, so a learner can tell which word they heard");
  ok(pairs.every((p) => p.about && p.about.length > 20),
     "and each pair says what the contrast is");
  const dup = pairs.map((p) => `${p.a}/${p.b}`).filter((k, i, a) => a.indexOf(k) !== i);
  ok(!dup.length, "no pair is listed twice", dup.join(", "));
  // A pair whose two words fold to the same key cannot be told apart by the
  // recogniser or by the audio table, so it is not a usable contrast here.
  const folded = pairs.filter((p) => fold(p.a) === fold(p.b)).map((p) => `${p.a}/${p.b}`);
  ok(!folded.length, "and no pair collapses under fold()", folded.join(", "));
}

/* A chapter's grammar run (grammarRun, 2026-09-30): the card's own point,
   with the chapter's words, chosen then written. */
group("a chapter's grammar run");
{
  const { GRAMMAR_N, GRAMMAR_CHOOSE } = await import("../core/questions.js");
  const routeOf = (u) => {
    const k = stageIndexOf(u);
    const s = STAGES[k];
    // Everything up to this unit on the path: earlier chapters whole, this
    // chapter's spine, and this unit — what unitsUpTo answers.
    const out = new Set();
    STAGES.slice(0, k).forEach((x) => [x.core, ...x.branches].forEach((v) => v.w.forEach((i) => out.add(i))));
    s.core.w.forEach((i) => out.add(i));
    u.w.forEach((i) => out.add(i));
    return out;
  };
  const bad = [], short = [], order = [], strangers = [], ahead = [], twice = [];
  // A lesson's run asks nothing from a later lesson of the unit (the run
  // grades what it asks, so that would start a card before it is taught).
  for (const u of UN) {
    for (let i = 0; i < lessonCount(u); i++) {
      const taught = new Set(Array.from({ length: i + 1 }, (_, j) => lessonWords(u, j)).flat());
      const later = new Set(u.w.filter((x) => !taught.has(x)));
      for (const q of Q.grammarRun(u, i)) if (later.has(q.i)) ahead.push(`${u.id}:${i}:${L[q.i].b}`);
    }
  }
  ok(!ahead.length, "a lesson's run never asks a word from a later lesson", ahead.slice(0, 6).join(", "));
  for (const u of UN) {
    const run = Q.grammarRun(u, null);
    const same = run.map((q) => `${q.prompt}|${q.typed ? q.target : (q.options || []).filter((o) => o.right).map((o) => o.label).join("/")}`);
    if (new Set(same).size !== same.length) twice.push(u.id);
    const k = stageIndexOf(u);
    if (k === 0) { if (run.length) bad.push(`${u.id}: chapter 1 has no grammar point and asked ${run.length}`); continue; }
    if (run.length < GRAMMAR_N) short.push(`${u.id} ${run.length}`);
    const keys = run.filter((q) => q.kind === "form").map((q) => `${q.i}:${q.at}`);
    if (new Set(keys).size !== keys.length) bad.push(`${u.id}: the same word and cell twice`);
    const choose = Math.floor(GRAMMAR_N * GRAMMAR_CHOOSE);
    // One chosen to open, every other written (the owner, 2026-10-06).
    if (run.some((q, n) => (n < choose ? q.typed : !q.typed && q.kind !== "stress"))) order.push(u.id);
    if (!run.every((q) => q.note && q.note.title)) bad.push(`${u.id}: a question without the card`);
    const route = routeOf(u);
    for (const q of run) if (q.kind === "form" && !route.has(q.i)) strangers.push(`${u.id}:${L[q.i].b}`);
  }
  ok(!bad.length, "every chapter from 2 on asks its point, never the same word and cell twice", bad.slice(0, 4).join("; "));
  ok(!short.length, `every run fills its ${GRAMMAR_N}`, short.join(", "));
  ok(!twice.length, "no run asks one question twice, chosen and then written", twice.join(", "));
  ok(!order.length, "a run opens on one chosen question and writes the rest", order.join(", "));
  // The two after a lesson's card are both written, and so is the quiz's
  // form question and its drills.
  {
    const u = STAGES[2].core;
    const lesson = Q.grammarRun(u, 0, 2);
    ok(lesson.length && lesson.every((q) => q.typed), "a lesson's two grammar questions are written",
       `${u.id} ` + JSON.stringify(lesson.map((q) => [q.kind, q.typed, q.ask])));
    // Over a few quizzes: one drill a quiz, and it may be stress, which is chosen.
    const grammar = Array.from({ length: 8 }, () => Q.quizSteps(u, 0)).flat()
      .filter((q) => q.kind === "form" || (q.drill && q.kind !== "stress"));
    ok(grammar.length && grammar.every((q) => q.typed), "a quiz's form and drill questions are written",
       grammar.map((q) => `${q.kind}:${!!q.typed}`).join(","));
  }

  /* The case modules (core/cases.js; the owner, 2026-10-08): one case at a
     time, taught by the situations that call for it, drilled on real
     sentences that settle the case. */
  group("case modules");
  {
    const { CASES, checkCases } = await import("../core/cases.js");
    const shape = checkCases();
    ok(!shape.length, "every use has a short label, one sentence, two examples, a trigger", shape.join("; "));
    // Every Russian word an example writes is a real word (§30a).
    const strange = [];
    for (const c of CASES) for (const u of c.uses) for (const [ru] of u.examples) {
      for (const tok of ru.match(/[а-яёА-ЯЁ́]+(?:-[а-яёА-ЯЁ́]+)*/g) || []) {
        if (!IX[fold(tok)] && !/^[А-ЯЁ]/.test(tok)) strange.push(`${c.id}/${u.id}: ${tok}`);
      }
    }
    ok(!strange.length, "no example uses a word the dictionary does not know", strange.join(", "));
    const counts = Q.caseCounts();
    const thin = [];
    for (const c of CASES) for (const u of c.uses) if (counts[c.id][u.id] < 10) thin.push(`${c.id}/${u.id} ${counts[c.id][u.id]}`);
    ok(!thin.length, "every use has at least ten real sentences to drill",
       thin.join(", ") + " | " + JSON.stringify(counts));
    let lessonBad = [], drillBad = [], wrongCase = 0, gaps = 0;
    for (const c of CASES) {
      const steps = Q.caseLesson(c.id);
      const cards = steps.filter((s) => s.t === "grammar").length;
      if (cards !== c.uses.length + 1) lessonBad.push(`${c.id}: ${cards} cards`);
      const qs = steps.filter((s) => s.kind);
      if (qs.length < c.uses.length) lessonBad.push(`${c.id}: ${qs.length} questions`);
      for (let r = 0; r < 4; r++) {
        const run = Q.caseDrill(c.id, 10);
        if (run.length !== 10) drillBad.push(`${c.id}: ${run.length}`);
        for (const q of run) {
          if (!answerable(q)) drillBad.push(`${c.id}: unanswerable ${q.kind}`);
          // A gap's answer is a form of the noun in exactly this case.
          if (q.caseUse && q.typed && q.table) {
            gaps++;
            const rows = q.table.rows.filter((row) => row.slice(1).some((cell) => (cell || []).some((f) => fold(f) === fold(q.answer))));
            if (rows.length !== 1 || rows[0][0] !== c.row) wrongCase++;
            if (!q.prompt.includes("___")) drillBad.push(`${c.id}: a gap with no gap`);
          }
          if (q.options && q.options.filter((o) => o.right).length !== 1) drillBad.push(`${c.id}: not one right option`);
        }
        const uses = new Set(run.map((q) => q.caseUse).filter(Boolean));
        if (uses.size < Math.min(c.uses.length, 2)) drillBad.push(`${c.id}: one use only`);
      }
    }
    ok(!lessonBad.length, "a case's lesson is its card, a card per use, and questions on each", lessonBad.join("; "));
    ok(!drillBad.length, "a case drill fills ten, spread over the uses, each answerable", drillBad.slice(0, 6).join("; "));
    /* A pool of a hundred a case, worked through before a sentence comes back
       (the owner, 2026-10-08): runs that pass on what they asked repeat
       nothing until the pool is used. */
    const small = [], repeats = [];
    for (const c of CASES) {
      const size = Q.casePoolSize(c.id);
      if (size < 100) small.push(`${c.id} ${size}`);
      let recent = [], seenRu = new Set(), first = 0;
      for (let r = 0; r < 12; r++) {
        const asked = Q.caseDrill(c.id, 10, null, recent).map((q) => q.caseRu).filter(Boolean);
        for (const ru of asked) { if (seenRu.has(ru) && !first) first = seenRu.size; seenRu.add(ru); }
        recent = recent.concat(asked).slice(-90);
      }
      if (first && first < 80) repeats.push(`${c.id} after ${first}`);
    }
    ok(!small.length, "every case drills from a pool of at least a hundred sentences", small.join(", "));
    ok(!repeats.length, "no sentence comes back before eighty others have", repeats.join(", "));
    ok(gaps > 0 && wrongCase === 0, `every gap's answer is that case and only that case (${gaps} gaps)`, String(wrongCase));
  }

  /* Case cards (docs/case-cards.md): the trigger catalogue, the sentences
     sorted under it, and the paths built from them. */
  group("case cards");
  {
    const T = await import("../core/triggers.js");
    const CC = await import("../core/casecards.js");
    const shape = T.checkTriggers();
    ok(!shape.length, "the catalogue: one id each, a real case, one way to recognise it, a short meaning, all in TEACH_ORDER",
       shape.join("; "));
    // The only Russian the catalogue holds is its trigger words: each a word
    // the dictionary has (§30a), a verb a verb.
    const unknown = [];
    for (const x of T.TRIGGERS) {
      for (const w of (x.words || []).concat(x.preds || [])) if (!IX[w] && !DEEP_BY_BARE.has(w)) unknown.push(`${x.id}: ${w}`);
      for (const v of x.verbs || []) {
        const d = (IX[v] && L[IX[v][0]]) || DEEP_BY_BARE.get(v + "|verb");
        if (!d || d.p !== "verb") unknown.push(`${x.id}: ${v} (not a verb)`);
      }
    }
    ok(!unknown.length, "every trigger word is in the dictionary, every trigger verb a verb", unknown.join(", "));
    const sight = Q.triggerSightings();
    const offered = CC.offered(sight);
    ok(offered.length >= 40, `at least forty triggers have a path's worth of sentences (${offered.length})`);
    ok(offered.length && offered[0].id === "v-where", "triggers are met in teaching order: «в» meaning where first");
    // Every sighting's noun is in the trigger's case, read off its own table,
    // and the form the card asks for is the form the sentence used.
    const wrongCase = [], wrongForm = [], badTok = [];
    const { CASES } = await import("../core/cases.js");
    const rowOf = Object.fromEntries(CASES.map((c) => [c.id, c.row]));
    for (const x of T.TRIGGERS) for (const s of sight[x.id]) {
      const row = s.table.rows[s.at[0]];
      if (row[0] !== rowOf[x.case]) wrongCase.push(`${x.id}: ${s.ru}`);
      if (!(row[s.at[1]] || []).some((f) => fold(f) === fold(s.token))) wrongForm.push(`${x.id}: ${s.ru}`);
      const toks = s.ru.match(TOKEN) || [];
      if (toks[s.k] !== s.token || (s.j >= 0 && toks[s.j] !== s.gov)) badTok.push(`${x.id}: ${s.ru}`);
      if (fold(s.said) !== fold(s.token)) wrongForm.push(`${x.id}: said ${s.said} for ${s.token}`);
    }
    ok(!wrongCase.length, "every sentence's noun is in its trigger's case", wrongCase.slice(0, 4).join(" | "));
    ok(!wrongForm.length, "the form a card asks for is the cell the sentence used", wrongForm.slice(0, 4).join(" | "));
    ok(!badTok.length, "the marked noun and trigger are the words they say they are", badTok.slice(0, 4).join(" | "));
    // The traps the sorter was built against, each by a sentence that has it.
    const filed = (ru) => T.TRIGGERS.filter((x) => sight[x.id].some((s) => s.ru === ru)).map((x) => x.id);
    const anyRu = (pred) => { for (const x of T.TRIGGERS) for (const s of sight[x.id]) if (pred(s)) return s; return null; };
    const toksOf = (s) => s.ru.match(TOKEN) || [];
    ok(!anyRu((s) => s.trigger === "za-acc" && toksOf(s).slice(Math.max(0, s.j - 2), s.j).some((x) => fold(x) === "что")),
       "«что за» is never «за» meaning for");
    const spanText = (s) => {
      const spans = [...s.ru.matchAll(TOKEN)];
      const [a, b] = s.j < s.k ? [s.j, s.k] : [s.k, s.j];
      return s.ru.slice(spans[a].index + spans[a][0].length, spans[b].index);
    };
    ok(!anyRu((s) => s.j >= 0 && /[\d,]/.test(spanText(s))),
       "no trigger reaches its noun across a figure or a comma («к 2012 го́ду»)");
    ok(!anyRu((s) => s.trigger === "u" && !s.pronoun && s.k - s.j > 1
               && ["него", "нее", "них", "меня", "тебя", "нас", "вас"].includes(fold(toksOf(s)[s.j + 1]))),
       "«у него́ си́льные ру́ки»: a noun after a personal pronoun is not «у»'s");
    const mne = sight.nado.find((s) => /^мне$/i.test(s.token));
    ok(!!mne && sight.pomogat.some((s) => s.pronoun), "pronouns count: «мне на́до», «помоги́ мне»");
    ok(!filed("Мне надо ей сказать.").includes("govorit") || sight.govorit.some((s) => s.ru === "Мне надо ей сказать." && fold(s.token) === "ей"),
       "«мне» in «Мне на́до ей сказа́ть» is «на́до»'s, «ей» is «сказа́ть»'s");
    // A trigger with no words of its own («of») is not a preposition: as one it
    // reached the meaning maker, which read its words and threw (2026-11-24).
    ok(T.TRIGGERS.every((x) => T.triggerKind(x) !== "prep" || (x.words && x.words.length)),
       "only a trigger with words is a preposition");
    ok(T.triggerKind(T.triggerById("of")) === "count", "«of» sits with counting and нет");
    // Siblings: «за» has two, a verb none.
    ok(T.siblingsOf(T.triggerById("za-instr")).map((x) => x.id).join() === "za-acc", "«за» behind and «за» for are siblings");
    ok(!T.siblingsOf(T.triggerById("pomogat")).length, "a verb trigger has no sibling");

    /* The deck. A seeded draw, so a failure names the same deck each run. */
    const R = await import("../core/caserules.js");
    const rules = R.checkCaseRules();
    ok(!rules.length, "the case rules: an id once, a real case, one way to check, a cue no other case has", rules.join("; "));
    let seed = 7;
    const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const lemmaOf = (tok) => { const h = IX[fold(tok)]; return h && L[h[0]] ? L[h[0]].w : tok; };
    const { firstSense: senseOf } = await import("../core/util.js");
    // `bare` is a lexicon that cannot say how often a form is said: the deck
    // must still deal with it (every form and word then counts alike).
    const bare = { word: (i) => L[i], lemma: lemmaOf, stress: lemmaOf, meaning: (i) => (L[i] ? senseOf(L[i]) : null) };
    const { makeFormFreq } = await import("../core/formfreq.js");
    const FQ = makeFormFreq({ L, FF: DATA.ff });
    const lex = DATA.ff ? { ...bare, weight: FQ.cellWeight, said: FQ.said } : bare;
    const nouns = [...new Set(UN.flatMap((u) => u.w))].filter((i) => L[i] && L[i].p === "noun");
    const words = nouns.slice(0, 150).map((i, k) => ({ i, weight: 0.2 + (k % 9) / 3 }));
    // Every ending rule has a course noun that follows it, checked against its own form.
    const noExample = R.ENDING_RULES.filter((r) => !nouns.some((i) => {
      const t = (L[i].t || []).find((x) => /Declension/.test(x.title));
      return t && R.fits(r, L[i], t);
    })).map((r) => r.id);
    ok(!noExample.length, "every ending rule has a real noun that follows it", noExample.join(", "));
    // «друг» is not «стол»: an irregular plural never illustrates -ов.
    const drug = L[IX["друг"][0]], drugT = drug.t.find((x) => /Declension/.test(x.title));
    ok(!R.fits(R.ENDING_RULES.find((r) => r.id === "gen-pl-m"), drug, drugT), "«друзе́й» is never shown under -ов");
    const now = Date.now();
    const cards = {};
    const decks = [];
    for (let d = 0; d < 30; d++) {
      const deck = CC.caseDeck({ sightings: sight, cards, words, nouns, lex, rng, now, first: d === 0 });
      decks.push(deck);
      for (const c of deck) { const k = CC.itemOf(c); if (k && !cards[k]) cards[k] = S.review(null, 3, now - (d + 2) * 86400000); }
    }
    const first = decks[0];
    ok(first.length === CC.DEAL, `a deal is ${CC.DEAL} cards (${first.length})`);
    const types = new Set(decks.flat().map((c) => c.type));
    const missing = CC.CARD_TYPES.filter((x) => !types.has(x.id)).map((x) => x.id);
    ok(!missing.length, `every kind of card is dealt (${types.size} of ${CC.CARD_TYPES.length})`, missing.join(", "));
    ok(first.filter((c) => T.triggerById(c.key) && !c.key.includes(":")).length >= 1, "a first deal meets triggers");
    const newTriggers = new Set(first.filter((c) => T.triggerById(c.key)).map((c) => c.key));
    ok(newTriggers.size <= 3, `a first deal meets at most three new triggers (${newTriggers.size})`);
    ok(first.filter((c) => T.triggerById(c.key)).every((c) => ["trigger-case", "sentence-case", "trigger-meaning"].includes(c.type)),
       "a trigger never met is first met as something to look at");
    const bad = [];
    const takesCase = (w, caseId) => T.TRIGGERS.some((y) => y.case === caseId && (y.words || y.verbs || y.preds || []).includes(fold(w)));
    for (const deck of decks) {
      const keys = new Set(), ru = new Set();
      let last = null;
      for (const c of deck) {
        if (keys.has(c.key)) bad.push(`${c.key} twice in a deal`);
        keys.add(c.key);
        if (c.s) { if (ru.has(c.s.ru)) bad.push(`sentence twice: ${c.s.ru}`); ru.add(c.s.ru); }
        if (c.type === last && new Set(deck.map((x) => x.type)).size > 1) {
          // Allowed only when nothing else could be made; rare enough to report.
        }
        last = c.type;
        const x = T.triggerById(c.key);
        if (c.check === "case" && x && c.answer !== x.case) bad.push(`${c.type} ${c.key}: answer ${c.answer}`);
        if (c.check === "choice") {
          const labels = c.options.map((o) => fold(o.label));
          if (c.options.filter((o) => o.right).length !== 1) bad.push(`${c.type}: ${c.options.filter((o) => o.right).length} right`);
          if (new Set(labels).size !== labels.length) bad.push(`${c.type}: two options alike ${labels}`);
        }
        if (c.type === "case-trigger") {
          for (const o of c.options) if (!o.right && takesCase(o.label, x.case)) bad.push(`case-trigger ${x.case}: «${o.label}» takes it`);
        }
        if (c.type === "form-case") {
          const t = c.back.table, form = fold(c.front.big);
          const rowsWith = t.rows.filter((r) => r.slice(1).some((cell) => (cell || []).some((f) => fold(f) === form)));
          if (rowsWith.length !== 1) bad.push(`form-case «${c.front.big}»: in ${rowsWith.length} rows`);
        }
        if (c.type === "make-case") {
          const cell = c.back.table.rows[c.back.at[0]][c.back.at[1]];
          if (fold(c.back.answer) !== fold(cell.join(" / "))) bad.push(`make-case ${c.front.big}: ${c.back.answer}`);
        }
        if (c.type === "ending") {
          const r = R.ENDING_RULES.find((y) => `end:${y.id}` === c.key);
          // The answer is the word in that form, and nothing else.
          const cell = c.back.table.rows[c.back.at[0]][c.back.at[1]];
          if (!r || fold(c.back.answer) !== fold(cell[0])) bad.push(`ending ${c.key}: ${c.back.answer}`);
          // The word is the question (2026-11-26: "doesn't clearly articulate
          // the question"): a real noun on the front, the case in the pills.
          if (!L.some((w) => w.w === c.front.big) || !c.front.pills.length) bad.push(`ending ${c.key}: no word on the front`);
        }
        if (c.type === "case-trigger" && x && !x.gov) {
          const n = (y) => (sight[y.id] || []).length;
          const top = Math.max(...T.TRIGGERS.filter((y) => y.case === x.case && !y.gov && !!y.words === !!x.words).map(n));
          if (n(x) < 0.25 * top) bad.push(`case-trigger on a rare trigger ${x.id}`);
        }
        // "Which word sets the case" is never a preposition: it is always
        // the word before the noun (2026-11-27: "stupidly obvious").
        if (c.type === "sentence-why" && x && T.triggerKind(x) === "prep") bad.push(`sentence-why on a preposition ${x.id}`);
        // The case's job in this sentence rides with every trigger card.
        if (x && !(c.back.line && c.back.line.use)) bad.push(`${c.type} ${c.key}: case line says no use`);
        if (c.type === "question" && !(c.back.example && c.back.example.en)) bad.push("question words with no English");
        if ((c.type === "gap" || c.type === "sentence-case") && c.s.trigger !== c.key) bad.push(`${c.type}: a ${c.s.trigger} sentence on ${c.key}`);
        // The owner, 2026-11-23: "confusing what's even being asked… we don't
        // know the rule that makes the answer correct"; "a lot of sentences
        // that don't get translated".
        if (!c.front.ask) bad.push(`${c.type}: no question`);
        // A plain irregular («друзья́») has no one-line rule, and is given none.
        if (c.type !== "make-case" && !(c.back.why || []).filter(Boolean).length) bad.push(`${c.type}: no rule on the back`);
        if (c.front.sentence && !c.front.en) bad.push(`${c.type}: a sentence with no English`);
        if (c.back.example && c.back.example.hl && c.back.example.hl.length && !c.back.example.en) bad.push(`${c.type}: an example with no English`);
        if (c.check === "case" && c.back.table && Object.keys(c.misses || {}).length < 3) bad.push(`${c.type}: wrong picks unexplained`);
        if (c.check === "choice" && c.options.some((o) => !o.right && !(c.misses || {})[o.label])) bad.push(`${c.type}: a wrong option unexplained`);
      }
    }
    ok(!bad.length, "every card's answer is right, its options sound, nothing twice in a deal", [...new Set(bad)].slice(0, 6).join("; "));
    // The options narrow the deck.
    const dat = CC.caseDeck({ sightings: sight, cards, words, nouns, lex, rng, now, cases: ["dative"] });
    const caseOfCard = (c) => {
      const x = T.triggerById(c.key);
      if (x) return x.case;
      if (c.key.startsWith("end:")) return R.ENDING_RULES.find((y) => `end:${y.id}` === c.key).case;
      if (c.key.startsWith("q:")) return c.key.slice(2);
      if (c.type === "form-case") return c.answer;
      if (c.type === "make-case") return { Dative: "dative" }[c.front.pills[0]] || c.front.pills[0];
      return "other";
    };
    ok(dat.length && dat.every((c) => caseOfCard(c) === "dative"), "a deck narrowed to the dative is the dative",
       dat.map((c) => `${c.type}:${caseOfCard(c)}`).filter((s) => !s.endsWith("dative")).join(", "));
    const plural = CC.caseDeck({ sightings: sight, cards, words, nouns, lex, rng, now, numbers: ["pl"], types: ["make-case", "ending"] });
    ok(plural.length && plural.every((c) => (c.type === "ending" ? c.front.pills.includes("Plural") : c.front.pills.includes("Plural")
                                                                  || !c.back.table.columns.some((x) => /plural/i.test(x)))),
       "a deck narrowed to the plural asks plurals");
    const focused = CC.caseDeck({ sightings: sight, cards, words, nouns, lex, rng, now, focus: "za-instr" });
    ok(focused.length >= 3 && focused.every((c) => c.key === "za-instr"), `one trigger on its own: every card on it (${focused.length})`);
    const onlyWords = CC.caseDeck({ sightings: sight, cards, words, nouns, lex, rng, now, types: ["make-case"] });
    ok(onlyWords.length === CC.DEAL && onlyWords.every((c) => c.word && L[c.i].b === c.word), "a word card names the word it grades");
    // The words weighted up are the words asked.
    const heavy = words.slice(0, 5).map((x) => ({ ...x, weight: 50 }));
    const light = words.slice(5, 80).map((x) => ({ ...x, weight: 0.1 }));
    const drawn = CC.caseDeck({ sightings: sight, cards, words: heavy.concat(light), nouns, lex, rng, now, types: ["make-case", "form-case"], n: 6 });
    ok(drawn.filter((c) => heavy.some((h) => h.i === c.i)).length >= 4, "a word known well with weak forms is asked first");
    // Due first: a trigger long overdue is in the next deal.
    const old = { ...cards, "k": S.review(null, 1, now - 40 * 86400000) };
    const dueFirst = CC.caseDeck({ sightings: sight, cards: old, words, nouns, lex, rng, now });
    ok(dueFirst.some((c) => c.key === "k"), "a trigger due comes into the deal");
    // Met this sitting goes to the back.
    const lately = first.map((c) => c.key);
    const onward = CC.caseDeck({ sightings: sight, cards, words, nouns, lex, rng, now, lately, n: 4, types: ["trigger-case", "sentence-case"] });
    ok(onward.length && onward.filter((c) => lately.includes(c.key)).length === 0, "the next deal moves on to what this sitting has not met", onward.map((c) => c.key).join(",") + " | " + lately.join(","));
    // Grading.
    ok(CC.gradeOf({ check: "case" }, { right: true }) === 3 && CC.gradeOf({ check: "case" }, { right: false }) === 1
       && CC.gradeOf({ check: "self" }, { grade: 2 }) === 2, "a right tap is Good, a wrong one Again, a said card its grade");
    ok(CC.itemOf({ key: "word:5" }) === null && CC.itemOf({ key: "end:prep-pl" }) === "end:prep-pl", "a word card grades no rule");
    const graded = CC.gradeItem({}, "za-instr", 3, now);
    ok(graded["za-instr"] && graded["za-instr"].reps === 1, "a graded thing gets its card");
    ok(CC.keepRecent(["a", "b"], ["b", "c"]).join() === "a,b,c", "recent keeps the newest last, once");
    const shown = first.filter((c) => c.s).map((c) => c.s.ru);
    const next = CC.caseDeck({ sightings: sight, words, nouns, lex, rng, now, recent: shown, types: ["sentence-case", "gap"] });
    const again = next.filter((c) => c.s && shown.includes(c.s.ru)).map((c) => c.s.ru);
    ok(!again.length, "the next deal draws sentences not just shown", again.slice(0, 3).join(" | "));

    /* Short, practical, and right (the owner, 2026-11-28: "why so many
       words… Why is there an equal sign?"; "weight the most common forms over
       extremely rare forms"). A few hundred cards of every type, every
       trigger and rule already met so that every type can be dealt. */
    const metAll = {};
    for (const x of T.TRIGGERS) metAll[x.id] = S.review(null, 3, now - 5 * 86400000);
    for (const r of R.ENDING_RULES) metAll[`end:${r.id}`] = S.review(null, 3, now - 5 * 86400000);
    const many = [];
    for (const type of CC.CARD_TYPES) {
      let seen = [];
      for (let d = 0; d < 25; d++) {
        const deck = CC.caseDeck({ sightings: sight, cards: metAll, words, nouns, lex, rng, now, types: [type.id], first: false,
                                   lately: seen.slice(-20).map((c) => c.key) });
        seen = seen.concat(deck);
      }
      many.push(...seen);
    }
    const count = (s) => String(s || "").trim().split(/\s+/).filter(Boolean).length;
    const long = [];
    for (const c of many) {
      const f = c.front, b = c.back;
      if (count(f.ask) > CC.ASK_WORDS) long.push(`${c.type}: ask "${f.ask}"`);
      for (const p of f.pills || []) if (f.ask.toLowerCase().includes(String(p).toLowerCase())) long.push(`${c.type}: pill "${p}" repeats the question`);
      if (b.answer && /[=·]/.test(b.answer)) long.push(`${c.type}: answer "${b.answer}"`);
      const why = (b.why || []).filter(Boolean);
      if (why.length > CC.WHY_LINES) long.push(`${c.type}: ${why.length} reasons`);
      for (const w of why) if (count(w) > CC.WHY_WORDS) long.push(`${c.type}: reason of ${count(w)} words`);
      if (b.tableOpen) long.push(`${c.type}: table open`);
      // A word's meaning and kind are behind a tap on it, not on the front.
      if (c.i !== undefined && f.sub && f.sub === lex.meaning(c.i)) long.push(`${c.type}: meaning printed on the front`);
      if (f.sentence && f.sub) long.push(`${c.type}: English on a sentence front`);
    }
    ok(many.length > 1500 && !long.length, `a front is one short question, a back the answer alone (${many.length} cards)`,
       [...new Set(long)].slice(0, 5).join("; "));
    const ofType = (id) => many.filter((c) => c.type === id);
    ok(ofType("ending").every((c) => c.front.info && c.front.info.lines.length === 2)
       && ofType("make-case").every((c) => c.front.info), "the word's meaning and kind are its `info`, for a tap");
    // Common forms of common words.
    const shareOf = (list, pred) => list.filter(pred).length / Math.max(1, list.length);
    const isPl = (c) => /plural/i.test(c.back.table.columns[c.back.at[1]] || "");
    const rowOfCard = (c) => c.back.table.rows[c.back.at[0]][0];
    const made = ofType("make-case").filter((c) => L[c.i].p === "noun");
    if (lex.weight) {
      ok(shareOf(made, isPl) < 0.4, `a word card asks the singular far more than the plural (${Math.round(100 * shareOf(made, isPl))}% plural)`);
      ok(shareOf(made, (c) => isPl(c) && /Dative|Instrumental|Prepositional/.test(rowOfCard(c))) < 0.15,
         "the rare plural cases are rare on the cards");
      const rare = ofType("make-case").concat(ofType("form-case"), ofType("ending")).filter((c) => lex.said(c.i) < 3);
      ok(rare.length <= 0.03 * (made.length + ofType("form-case").length + ofType("ending").length),
         `a word hardly ever said is hardly ever the subject (${rare.length})`, rare.slice(0, 4).map((c) => L[c.i].w).join(", "));
    }
    const plain = CC.caseDeck({ sightings: sight, cards: metAll, words, nouns, lex: bare, rng, now, first: false });
    ok(plain.length === CC.DEAL, "a lexicon with no frequencies still deals a full hand");
    // C1: only things one counts are counted, and each is a real, regular noun.
    const countable = new Set(R.COUNTABLE);
    const notNoun = R.COUNTABLE.filter((b) => { const w = IX[b] && L[IX[b][0]]; return !w || w.p !== "noun" || fold(w.b) !== b || !w.g; });
    ok(!notNoun.length, "every countable noun is a noun in the dictionary", notNoun.join(", "));
    const counted = ofType("counting").filter((c) => c.i !== undefined);
    ok(counted.length > 20 && counted.every((c) => countable.has(fold(L[c.i].b))), "a counting card counts only a thing one counts",
       counted.filter((c) => !countable.has(fold(L[c.i].b))).slice(0, 4).map((c) => c.back.answer).join(", "));
    // C2: a verb is credited only with a noun nothing stands in the way of.
    const { PREPOSITIONS } = await import("../core/cases.js");
    const preps = new Set(PREPOSITIONS);
    const blocked = [];
    for (const x of T.TRIGGERS.filter((y) => y.verbs || y.preds)) for (const s of sight[x.id]) {
      const toks = toksOf(s);
      const [a, b] = s.j < s.k ? [s.j, s.k] : [s.k, s.j];
      for (let m = a + 1; m < b; m++) {
        const h = IX[fold(toks[m])];
        if (preps.has(fold(toks[m])) || !h || L[h[0]].p === "verb") { blocked.push(`${x.id}: ${s.ru}`); break; }
      }
    }
    ok(!blocked.length, "no verb reaches its noun across a preposition, another verb or an unknown word", blocked.slice(0, 3).join(" | "));
    ok(sight.nado.every((s) => s.pronoun || L[s.i].t.some((t) => t.rows.some((r) => r[0] === "Accusative"
         && r.slice(1).some((cell, ci) => cell && cell[0] && fold(cell[0]) === fold(((t.rows.find((q) => q[0] === "Genitive") || [])[ci + 1] || [])[0] || ""))))),
       "«на́до» is about somebody: a pronoun or a living thing");
    // C3: a verb that takes a thing as well is asked about the person, and glossed as itself.
    // Aimed, not sampled (§23): one trigger on its own, so every card is about it.
    const aimed = (ids, type) => ids.flatMap((id) => CC.caseDeck({ sightings: sight, cards: metAll, words, nouns, lex, rng, now,
                                                                     focus: id, types: [type], first: false }));
    const two = aimed(T.TRIGGERS.filter((y) => y.also).map((y) => y.id), "trigger-case");
    const twoBad = two.filter((c) => !/^The person/.test(c.front.ask) || !c.back.why[0].includes(`«${c.front.big}»`));
    ok(two.length > 0 && !twoBad.length, `«дать» is asked "The person: which case?", and the reason names the verb shown (${two.length})`,
       twoBad.slice(0, 3).map((c) => `${c.front.ask} ${c.front.big}: ${c.back.why[0]}`).join(" | "));
    // C4: a preposition governed by the word before it is not a meaning of its own.
    const lemmasOf = (tok) => { const h = IX[fold(tok)]; return [fold(tok)].concat(h && L[h[0]] ? [fold(L[h[0]].b)] : []); };
    const governed = [];
    for (const x of T.TRIGGERS.filter((y) => y.words && !y.after)) for (const s of sight[x.id]) {
      const g = T.GOVERNED[fold(s.gov)];
      if (g && s.j > 0 && lemmasOf(toksOf(s)[s.j - 1]).some((b) => g.includes(b))) governed.push(`${x.id}: ${s.ru}`);
    }
    ok(!governed.length, "«отве́т на вопро́с» is not «на» meaning onto", governed.slice(0, 3).join(" | "));
    ok(sight["igrat-v"].length >= 8 && !sight["v-to"].some((s) => s.j > 0 && lemmasOf(toksOf(s)[s.j - 1]).includes("играть")),
       "«игра́ть в футбо́л» is its own trigger, never \"into\"");
    ok(!anyRu((s) => / по барабану/i.test(fold(s.ru)) && s.trigger === "po"), "slang is not a use of «по»");
    // C5: a milieu and the end of a corridor are places.
    ok(!sight["v-when-prep"].some((s) => fold(L[s.i].b) === "среда")
       && sight["v-when-prep"].filter((s) => ["конец", "начало"].includes(fold(L[s.i].b)))
         .every((s) => { const nx = toksOf(s)[s.k + 1]; return nx && lemmasOf(nx).some((b) => T.TIME_WORDS.includes(b)); }),
       "«в среде́» is never a time, «в конце́» only before a time");
    // C6: a word card always has something to produce, and says only what is true of the word.
    const same = ofType("make-case").filter((c) => fold(c.back.answer.split(" / ")[0]) === fold(c.front.big));
    ok(!same.length, "a word card never asks for the dictionary form over again", same.slice(0, 4).map((c) => c.front.big).join(", "));
    ok(!many.some((c) => (c.back.why || []).some((w) => /usual pattern/.test(w))), "no card says \"does not follow the usual pattern\"");
    ok(ofType("gap").concat(ofType("phrase")).every((c) => fold(c.s.said) !== fold(L[c.s.i].w)), "a gap is never filled with the word as given");
    // C7: spelt alike, and about the word the sentence used.
    const ACUTE = String.fromCharCode(0x301);
    const marked = (w) => w.includes(ACUTE) || /ё/i.test(w) || (w.match(/[аеиоуыэюя]/gi) || []).length <= 1;
    const bareOpt = ofType("case-trigger").flatMap((c) => c.options.map((o) => o.label)).filter((w) => !marked(w));
    ok(!bareOpt.length, "every option of \"which one takes it\" carries its stress", [...new Set(bareOpt)].slice(0, 5).join(", "));
    const counts = aimed(["two-four", "five-up"], "trigger-case");
    ok(counts.length > 0 && counts.every((c) => c.back.why[0].includes(`«${c.front.big}»`) && fold(c.front.big) === fold(c.s.gov)),
       "a number's reason names the number its sentence used");
    // C8: «в» and «на» take two cases, so the front says which meaning.
    const twoCase = aimed(["v-where", "na-where", "v-to", "na-to"], "trigger-case");
    ok(twoCase.length > 0 && twoCase.every((c) => c.front.sub === T.triggerById(c.key).en && count(c.front.ask) + count(c.front.sub) <= 6),
       "«на» is asked with the meaning that settles its case, in six words");
  }
  ok(!strangers.length, "a form question only asks about a word the route has taught", strangers.slice(0, 6).join(", "));
  // A lesson with a verb to conjugate starts its run on it (a lesson of nouns
  // has nothing for a present-tense point and starts on the unit's verbs).
  const core2 = UN.find((u) => u.id === "core2");
  const misses = [];
  for (let i = 0; i < lessonCount(core2); i++) {
    const words = lessonWords(core2, i);
    if (!words.some((x) => L[x].p === "verb")) continue;
    const run = Q.grammarRun(core2, i);
    if (!run.length || !words.includes(run[0].i)) misses.push(`lesson ${i + 1}: ${run[0] && L[run[0].i].b}`);
  }
  ok(!misses.length, "a lesson's run starts on that lesson's words", misses.join(", "));
}

/* The owner, 2026-11-23: «брат» showed 100 with its cases at 0. The score a
   word shows takes in every skill it has; the schedule still runs on the card. */
group("the score a word shows");
{
  const now = Date.now();
  let card = null;
  for (let k = 0; k < 8; k++) card = S.review(card, 4, now - (40 - k * 5) * 86400000);
  const entry = { recognise: card };
  const meaning = S.familiarity(card, 5);
  ok(S.overallScore(entry, 5) === meaning, "a word that does not inflect shows its meaning score");
  const inflected = S.overallScore(entry, 5, { inflects: true });
  ok(inflected === Math.round(meaning / 2), `a noun never asked its forms shows half (${meaning} → ${inflected})`);
  const formsAsked = { ...entry, forms: card };
  ok(S.overallScore(formsAsked, 5, { inflects: true }) === meaning, "forms as strong as the meaning: the same score");
  const weakEnglish = { ...entry, en2ru: S.review(null, 1, now) };
  ok(S.overallScore(weakEnglish, 5) < meaning, "a weak direction pulls the score down");
  ok(S.overallScore({}, 5, { inflects: true }) === null, "no card, no score");
}

/* Immerse → Other (core/media.js): every item a name, its English, a level,
   a short why and a video that plays in the app. */
group("media beyond the app");
{
  const M = await import("../core/media.js");
  const errs = M.checkMedia();
  ok(!errs.length, "every item has its fields, a level, a why under ten words and a video that plays in the app", errs.join("; "));
  ok(["films", "cartoons", "series", "music"].every((id) => M.MEDIA.some((g) => g.id === id)), "films, cartoons, series and music");
}

/* News (core/news.js): both kinds of outlet to read and to watch, every feed
   https, and a feed's text read into items. */
group("the news sources");
{
  const N = await import("../core/news.js");
  const errs = N.checkNews();
  ok(!errs.length, "a state and an independent source to read and to watch, each https", errs.join("; "));
  const items = N.parseFeed("<rss><item><title>A &amp; B</title><link>https://x.example/1</link><pubDate>Tue, 01 Dec 2026 09:00:00 GMT</pubDate></item><item><title>no link</title></item></rss>");
  ok(items.length === 1 && items[0].title === "A & B" && items[0].at > 0, "an item is a title, a link and a time; anything less is dropped");
  const D = await import("../core/drive.js");
  ok(D.digestible("Я не знаю.") && !D.digestible("Нет, он не капитан, он профессор.") && !D.digestible("Том не хочет идти в школу."),
     "a drive's line is one short thing one person says, with no name in it");
}

/* The owner, 2026-11-23: rare words ("to treat") came back day after day.
   How common a word is weighs in the review's draw, and "Common words"
   weighs it again. */
group("common words weigh in the review");
{
  const Qm = await import("../core/queue.js");
  ok(Qm.commonness(1) > 0.9 && Qm.commonness(100) > Qm.commonness(2000) && Qm.commonness(20000) === 0,
     "commonness runs from the commonest word down to nothing past the horizon");
  const now = Date.now(), DAYm = 86400000;
  const held = () => ({ recognise: { state: 2, s: 120, d: 5, reps: 6, lapses: 0, lastAt: now - 30 * DAYm, dueAt: now + 90 * DAYm } });
  const seen = { "общий": held(), "редкий": held() };
  const rank = (w) => (w === "общий" ? 20 : 4500);
  const first = (focus) => Qm.goalSession({ seen, words: ["редкий", "общий"], dirs: ["recognise"], now, daily: null,
                                            owed: 1, rng: () => 0.5, rank, focus }).items[0].word;
  ok(first("personal") === "общий", "two words alike in every other way: the commoner is dealt first");
  // Over many draws, Common words leans harder than Personal.
  let seed = 11;
  const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const share = (focus) => {
    let n = 0;
    for (let k = 0; k < 400; k++) {
      const w = Qm.goalSession({ seen, words: ["редкий", "общий"], dirs: ["recognise"], now, daily: null,
                                 owed: 1, rng, rank, focus }).items[0].word;
      if (w === "общий") n++;
    }
    return n / 400;
  };
  const personal = share("personal"), common = share("common");
  ok(personal > 0.5 && common > personal && common > 0.9,
     `the common word leads ${Math.round(personal * 100)}% of draws, ${Math.round(common * 100)}% on Common words`);
}

/* The agreement drill took the first form of the masculine accusative cell,
   so «___ отца́» wanted «тво́й». An animate noun takes the genitive-like form. */
group("agreement in the accusative");
{
  /* Aimed, not sampled (§23): the adjectives the corpus pairs with an animate
     masculine noun in -а («мужчи́на», «мальчи́шка» — the case the first fix got
     wrong, since «мужчи́ну» is neither nominative nor genitive) and with an
     inanimate one, each asked in the accusative, chosen and written. Animacy
     is the plural rule, stated independently of the generator. */
  const declOf = (w) => (w.t || []).find((tt) => /Declension/.test(tt.title));
  const cellOf = (t, row, col) => (t.rows.find((r) => r[0] === row) || [])[t.columns.indexOf(col)] || [];
  const animate = (w) => {
    const t = declOf(w);
    const acc = cellOf(t, "Accusative", "Plural"), gen = cellOf(t, "Genitive", "Plural");
    return acc.some((f) => gen.some((g) => fold(g) === fold(f)));
  };
  const aims = ["мужчина", "мальчишка", "стол", "дом"].map((b) => L.findIndex((x) => x.b === b && x.p === "noun"))
    .filter((i) => i >= 0);
  const adjs = Object.keys(DATA.pairs || {}).map(Number)
    .filter((a) => (DATA.pairs[a] || []).some((n) => aims.includes(n)) && declOf(L[a]));
  const wrong = [];
  let asked = 0;
  for (const a of adjs) {
    for (let n = 0; n < 30; n++) {
      for (const typed of [false, true]) {
        const q = Q.drillQuestions("agreement", 1, [a], undefined, typed, ["Accusative"])[0];
        if (!q) continue;
        const nounForm = q.prompt.replace(/^___ /, "");
        const noun = L.find((x) => aims.includes(L.indexOf(x))
          && cellOf(declOf(x), "Accusative", "Singular").some((f) => fold(f) === fold(nounForm)));
        if (!noun) continue;
        asked++;
        const answer = q.typed ? q.target : q.options.find((o) => o.right).label;
        const gen = cellOf(declOf(L[a]), "Genitive", "Masculine");
        const saysGen = gen.some((f) => fold(f) === fold(answer));
        if (animate(noun) !== saysGen) wrong.push(`${answer} ${nounForm}`);
        if (q.typed && (q.alts || []).some((f) => gen.some((g) => fold(g) === f) !== animate(noun)))
          wrong.push(`accepts the other animacy for ${nounForm}`);
      }
    }
  }
  ok(asked > 20, "the aimed nouns are actually asked", `${asked} questions`);
  ok(!wrong.length, "«жена́того мужчи́ну», «твоего́ отца́»; «тво́й стол» — animacy by the plural",
     [...new Set(wrong)].slice(0, 5).join(", "));
}

/* The cast (core/cast.js, docs/cast.md, 2026-09-30): one story under the
   whole app, so the places that name a character must agree on who exists. */
group("the cast");
{
  const { CAST: CAST_, EVERYONE, castById: byId, castByName: byName, GUIDE_ID } = await import("../core/cast.js");
  const { PEOPLE } = await import("../core/names.js");
  const { SCENARIOS } = await import("../core/scenarios.js");
  ok(byId[GUIDE_ID] && GUIDE.name === byId[GUIDE_ID].en, "the guide is the main character", GUIDE.name);
  ok(EVERYONE.every((c) => PEOPLE[c.ru] && PEOPLE[c.ru].sex === c.sex), "every character is a scenario name with their sex");
  const mainVoices = CAST_.map((c) => c.voice);
  ok(new Set(mainVoices).size === mainVoices.length, "each main character has a voice of their own", mainVoices.join(", "));
  const strangers = [];
  for (const f of readdirSync(join(ROOT, "data", "curated", "scripts")).filter((x) => x.endsWith(".json"))) {
    const o = JSON.parse(readFileSync(join(ROOT, "data", "curated", "scripts", f), "utf8"));
    for (const [key, e] of Object.entries(o.lessons)) for (const c of e.cast) if (!byName[c.ru]) strangers.push(`${key} ${c.ru}`);
  }
  ok(!strangers.length, "every conversation is spoken by the cast", strangers.join(", "));
  const unknown = SCENARIOS.filter((s) => !byId[s.who] || !s.prompt.includes(byId[s.who].en));
  ok(!unknown.length, "every Talk situation is played by a character", unknown.map((s) => s.id).join(", "));
  ok(CAST_.every((c) => !c.tone || (c.tone.pitch > 0.8 && c.tone.pitch < 1.4 && c.tone.tempo >= 0.8 && c.tone.tempo <= 1.2)),
     "a character's tone stays a shade, not a cartoon effect");
}

/* The guide (§30m). The art is judged by eye; what a suite can hold is that
   every pose ships a picture, and that his one line of copy stays one line. */
group("the guide");
{
  ok(new Set(POSES).size === POSES.length, "the poses are distinct", POSES.join(", "));
  const shipped = new Set(readdirSync(join(ROOT, "native", "assets", "guide")));
  const missing = POSES.filter((p) => !shipped.has(`${p}.png`));
  ok(!missing.length, "every pose ships a picture", missing.join(", "));
  ok(reactionFor(95, true) === "cheer" && reactionFor(72, true) === "thumbs"
     && reactionFor(72, false) === "shrug" && reactionFor(20, false) === "wince",
     "a score's face follows the mark and the pass");

  // The cap is the point: mascot copy grows a word at a time until it is a
  // paragraph, and this app's rule is labels, not prose (rule 20.7).
  const long = Object.entries(LINES).flatMap(([k, ls]) =>
    ls.filter((l) => l.split(/\s+/).length > MAX_WORDS).map((l) => `${k}: ${l}`));
  ok(!long.length, `no line runs past ${MAX_WORDS} words`, long.join(" | "));
  ok(Object.values(LINES).every((ls) => ls.length >= 2),
     "every situation has more than one line, so a repeat run is not word-for-word");
  ok(guideLine("passed", 3) === guideLine("passed", 3), "a line is stable for a given seed");
  ok(guideLine("nope", 0) === null, "an unknown situation says nothing");
  ok(Object.keys(LINES).every((k) => POSES.includes(poseFor(k))),
     "every situation maps to a pose that exists");
  ok(poseFor("failed") !== poseFor("passed"), "and failing does not get the cheer");
}

group("written listening scenarios");
{
  const keys = Object.keys(SCRIPTS);
  ok(keys.length > 0, "the payload ships them", String(keys.length));
  ok(keys.every((k) => /^[a-z0-9_]+:\d+$/.test(k)), "each keyed unit and lesson index");

  // Every script names a lesson that exists, and every one of them builds.
  const byId = new Map(UN.map((u) => [u.id, u]));
  const orphan = keys.filter((k) => {
    const [id, i] = k.split(":");
    const u = byId.get(id);
    return !u || Number(i) >= lessonCount(u);
  });
  ok(!orphan.length, "none names a lesson off the path", orphan.slice(0, 4).join(", "));

  let built = 0, bad = [];
  for (const k of keys) {
    const [id, i] = k.split(":");
    const scene = Q.scriptScene(byId.get(id), Number(i));
    if (!scene) { bad.push(k); continue; }
    built++;
    if (scene.lines.length !== SCRIPTS[k].lines.length) bad.push(`${k}: lost a line`);
    if (!scene.written || !scene.scenario) bad.push(`${k}: not marked as a written scenario`);
    if (scene.questions.length !== 5) bad.push(`${k}: ${scene.questions.length} questions`);
    if (!scene.cast.length) bad.push(`${k}: no cast`);
    if (scene.lines.some((l) => !scene.cast.some((c) => c.id === l.s))) bad.push(`${k}: a line with no speaker`);
    for (const q of scene.questions) {
      if (q.options.length !== 4) bad.push(`${k}: ${q.options.length} options`);
      if (q.options.filter((o) => o.right).length !== 1) bad.push(`${k}: not one right answer`);
      if (new Set(q.options.map((o) => o.label)).size !== 4) bad.push(`${k}: a repeated option`);
    }
  }
  ok(built === keys.length, "every one of them builds into a scenario", `${built} of ${keys.length}`);
  ok(!bad.length, "and each is answerable: four distinct options, one right", bad.slice(0, 4).join(" | "));

  /* The options are shuffled on the way out, and that is load-bearing.
   *
   * All 840 authored questions put the answer at index 0 — it is the file's
   * convention, and `scenarioFor` shuffling is the only reason it is not also
   * the app's behaviour. Nothing asserted it, so "tap the first option" would
   * have scored 100 % on every listening exercise in the product and every
   * suite would still have been green. Checked over the whole corpus rather
   * than one lesson: a shuffle of four can leave the answer in place, and with
   * 840 of them the right answer lands first about a quarter of the time by
   * chance and essentially never much more. */
  {
    const authored = keys.every((k) =>
      SCRIPTS[k].questions.every((q) => (q.answer || 0) === 0));
    ok(authored, "every authored answer is written first, as the files' convention");
    let firstOfFour = 0, total = 0;
    for (const k of keys) {
      const [id, i] = k.split(":");
      for (const q of Q.scriptScene(byId.get(id), Number(i)).questions) {
        total++;
        if (q.options[0].right) firstOfFour++;
      }
    }
    const share = firstOfFour / total;
    ok(share < 0.45, "and the app shuffles them, so the answer is not always first",
       `${(share * 100).toFixed(0)}% first of ${total}`);
  }

  /* A scripted lesson still builds its own written passage — but through
     `scriptScene`, which is what the Conversations screen calls. `speechPrompt`
     no longer has a scene branch at all, because the quiz does not ask for one. */
  const scripted = keys.map((k) => k.split(":")).find(([id]) => byId.get(id));
  if (scripted) {
    const built = Q.scriptScene(byId.get(scripted[0]), Number(scripted[1]));
    ok(built && built.written,
       `${scripted.join(":")}: the lesson's own passage is what the screen draws`);
    ok(Q.speechPrompt("scene", byId.get(scripted[0]), Number(scripted[1])) === null,
       "and the quiz builder refuses to make one");
  }

  // Practice's Listening draws on the lessons actually finished, and never on
  // one that has not been reached.
  const units = Q.unitsUpTo(STAGES[2].core);
  // The conversations sit on each spine's third and fifth lessons (index 2, 4).
  const p = Q.writtenPassage(units, () => 3);
  ok(p && p.written && p.lines.length >= 4, "Practice draws a written scenario too");
  const first = Q.writtenPassage([STAGES[0].core], (u) => 3);
  ok(first && first.unit === STAGES[0].core.id && first.lines.length >= 4,
     "three lessons in, the first chapter's conversation is available");
  ok(!Q.writtenPassage([STAGES[0].core], (u) => 2), "…and not before its lesson is reached");
  ok(Q.writtenPassage(units, () => 0) === null, "no lessons finished, no passage");
}

/* The speaking step joins a chapter later than hearing, and is prompted in English. */
group("speaking");
{
  ok(SPEECH_MIX.say.fromStage > SPEECH_MIX.hear.fromStage,
     "recognition before production: say starts after hear");
  const early = STAGES[SPEECH_MIX.say.fromStage - 1].core;
  ok(!Q.quizSteps(early, 0).some((q) => q.kind === "say"),
     `${early.id}: no speaking step yet`);
  const unit = STAGES.find((s) => Q.stageOf(s.core) >= SPEECH_MIX.say.fromStage
                                  && (SPEECH.speak[s.core.id] || []).length).core;
  /* One spoken step a quiz, rotating between hearing, saying and building a
     word (2026-10-08): over a few quizzes a say step comes round, never two. */
  let says = [], twice = 0;
  for (let k = 0; k < 40; k++) {
    const qs = Q.quizSteps(unit, 0);
    const n = qs.filter((q) => q.kind === "say" || q.kind === "hear" || q.kind === "buildup").length;
    if (n > 1) twice++;
    if (!says.length) says = qs.filter((q) => q.kind === "say");
  }
  ok(says.length === 1 && twice === 0, `${unit.id}: a say step comes round, one spoken step a quiz`,
     `${says.length} / ${twice}`);
  /* Short where the route has short ones ("Too hard", 2026-12-13): every
     spine lesson's say prompt is within its chapter's cap, unless nothing the
     learner can say there is that short. */
  {
    const words = (t) => (String(t).match(/[А-Яа-яЁё́-]+/g) || []).length;
    const over = [];
    for (const st of STAGES) {
      const k = Q.stageOf(st.core);
      if (k < SPEECH_MIX.say.fromStage) continue;
      for (let i = 0; i < lessonCountOf(st.core, lessonSize(k)); i++) {
        const p = Q.speechPrompt("say", st.core, i);
        if (p && words(Array.isArray(p.row) ? p.row[0] : SPEECH.rows[p.row][0]) > SAY_MAX_WORDS[Math.min(k, SAY_MAX_WORDS.length - 1)]) over.push(`${st.core.id}:${i}`);
      }
    }
    ok(over.length <= 2, "a say prompt keeps to its chapter's length where it can", over.join(" "));
  }
  const s = says[0];
  ok(s.prompt === s.en && !s.cyr, "the prompt is the English");
  ok(!s.autoplay && !s.say, "nothing is played before the attempt — that would be copying");
  ok(SPEECH.speak[unit.id].some((i) => SPEECH.rows[i][0] === s.target),
     "the sentence comes from the unit's speaking pool");
  /* A recording is the collection's or a bought one (data/word_audio, §27):
     the video's own lines join the pools voiced only by the bought clips
     (§30bf), so a draw that landed on one failed here for a sentence the app
     plays perfectly. */
  const bought = JSON.parse(readFileSync(join(ROOT, "data", "word_audio", "manifest.json"), "utf8")).files || {};
  ok(!!(DATA.audio.files[fold(s.target)] || bought[fold(s.target)]), "and has a recording to hear afterwards",
     s.target);
  // …and not by luck of the draw (§23): every sentence any unit can ask.
  const unvoiced = [...new Set(Object.values(SPEECH.speak).flat())]
    .map((i) => SPEECH.rows[i][0])
    .filter((ru) => !DATA.audio.files[fold(ru)] && !bought[fold(ru)]);
  ok(!unvoiced.length, "every sentence in every speaking pool has a recording", unvoiced.slice(0, 3).join(" | "));
  ok(s.lemmas.length > 0, "and lemmas to grade");
}

/* Shadowing: hear a sentence and say it straight back (§30o). What is pinned
   here is the size of the pool it draws from — the owner, 2026-09-23: "it
   seems like there's only like 10-20 options or so. I'd like to hear like 100
   options min." */
group("shadowing has something to draw from");
{
  const distinct = (units) => {
    const seen = new Set();
    for (let k = 0; k < 300; k++) for (const s of Q.shadowDrill(units, 6, UN)) seen.add(s.target);
    return seen.size;
  };
  /* The thinnest a learner can be: one chapter's spine. Its own pool is 29
     sentences, which is the same handful every sitting; widening along the
     route is §30ac's rule for a drill pool that cannot fill. */
  const first = [STAGES[0].core];
  const poolOf = (us) => new Set(us.flatMap((u) => SPEECH.speak[u.id] || [])).size;
  const own = poolOf([STAGES[0].core]);
  ok(own < SHADOW_POOL_MIN, "chapter 1's own speaking pool is thin", String(own));
  ok(distinct(first) >= SHADOW_POOL_MIN,
     `a chapter-1 learner still draws from ${SHADOW_POOL_MIN}+ sentences`, String(distinct(first)));
  ok(Q.shadowDrill(first, 6, UN).length === 6, "and a run still fills");

  /* …and only when it has to. A learner with enough of their own is never
     handed a sentence from further along. */
  const deep = STAGES.slice(0, 4).flatMap((s) => [s.core, ...s.branches]);
  ok(poolOf(deep) >= SHADOW_POOL_MIN, "a learner four chapters in has their own hundred");
  ok(Q.shadowDrill(deep, 20, UN).every((s) => !s.beyond),
     "so nothing is drawn from beyond the route");

  /* A sentence from beyond it is marked, because the activity grades nothing
     on one: saying a word back is not a claim to know a word nobody taught. */
  const drawn = Q.shadowDrill(first, 40, UN);
  ok(drawn.some((s) => s.beyond), "a widened pool marks what came from beyond");
  ok(drawn.every((s) => s.target && s.lemmas), "every step still carries its sentence and lemmas");
  ok(Q.shadowDrill(first, 6).every((s) => !s.beyond),
     "and with no route handed in, nothing is widened and nothing is beyond");
}

/* Conversation sessions are budgeted in the learner's own state. */
group("talk allowance");
{
  let sp = speechDefault();
  ok(talkAllowance(sp, 100).left === TALK_SESSIONS_PER_DAY && talkAllowance(sp, 100).turns === TALK_TURNS,
     "a fresh day has every session and twelve turns each");
  sp = startTalkSession(sp, 100);
  sp = startTalkSession(sp, 100);
  ok(talkAllowance(sp, 100).used === 2 && talkAllowance(sp, 100).left === TALK_SESSIONS_PER_DAY - 2,
     "each session started is one fewer left");
  // No cap since 2026-09-07: a fourth session is spent and counted like the rest.
  sp = startTalkSession(sp, 100);
  const fourth = startTalkSession(sp, 100);
  ok(fourth !== sp && talkAllowance(fourth, 100).used === 4 && talkAllowance(fourth, 100).left === Infinity,
     "sessions are counted without a limit");
  ok(talkAllowance(sp, 101).used === 0, "a new day starts the count over");
  ok(SCENARIOS.length === 10 && SCENARIOS.every((s) => s.id && s.unit && s.prompt && s.title && s.en),
     "ten scenarios, each tied to a unit and carrying a prompt");
  ok(SCENARIOS.every((s) => UN.some((u) => u.id === s.unit)), "every scenario's unit exists");
}

/* Tags that arrive after the attempt: the feedback service is slower than the verdict. */
group("late tags");
{
  let sp = recordAttempt(speechDefault(), { ts: 10, key: "а", kind: "say", tags: [] });
  sp = recordAttempt(sp, { ts: 20, key: "б", kind: "say", tags: ["CASE"] });
  const before = sp;
  sp = tagAttempt(sp, 10, ["CASE", "ASPECT", "CASE"]);
  ok(sp !== before && before.attempts[0].tags.length === 0, "returns new objects, leaves the old alone");
  ok(sp.attempts[0].tags.join() === "CASE,ASPECT", "the matching attempt gains the tags, once each",
     sp.attempts[0].tags.join());
  ok(sp.attempts[1].tags.join() === "CASE", "the other attempt is untouched");
  ok(sp.tagCounts.CASE === 2 && sp.tagCounts.ASPECT === 1, "counts add to what recordAttempt counted",
     JSON.stringify(sp.tagCounts));
  const again = tagAttempt(sp, 10, ["CASE"]);
  ok(again.tagCounts.CASE === 2, "tagging the same attempt with the same tag again counts nothing");
  const gone = tagAttempt(sp, 999, ["TENSE"]);
  ok(gone.tagCounts.TENSE === 1 && gone.attempts.length === 2,
     "an attempt no longer held still has its tags counted");
  ok(tagAttempt(sp, 10, []) === sp && tagAttempt(sp, 10, null) === sp, "no tags: same object back");
}

/* The first lemma under a shared form key is the word a speaker means by it —
   every consumer takes IX[key][0] (word links, grading, cloze labels, search),
   and until 2026-09-08 «нет» opened «житься» and «лет» credited «лёт»
   (CLAUDE.md §23; panel.py resolve()). */
/* The dictionary opens on the word that *means* the term (the owner,
   2026-09-24: "the most common word for the search should be placed first").
   An exact sense scores by its place in the gloss, so a word listing the
   term first outranks a commoner word listing it fifth. */
group("search ranks by sense position");
{
  const search = makeSearch({ L, IX, deep: () => parseDeep(DATA.deep) });
  const top = (q, n = 5) => search.scored(q, n).map((x) => x.entry.b);
  const industrious = top("industrious");
  ok(industrious.indexOf("трудолюбивый") >= 0 && industrious.indexOf("трудолюбивый") < industrious.indexOf("исполнительный"),
     "\"industrious\" opens on трудолюбивый before исполнительный (executive, industrious…)",
     industrious.join(" "));
  ok(search.scored("industrious", 1)[0].score >= MATCH, "…and a first-sense hit is still a match, not a mention");
  const white = search.scored("white", 3);
  ok(white[0].entry.b === "белый" && white[0].entry.p === "adjective",
     "\"white\" opens on the adjective белый, not the White Guard noun", white.map((x) => `${x.entry.b}/${x.entry.p}`).join(" "));
  ok(L.filter((x) => x.b === "белый").length === 1, "the studied list carries белый once");
  // A bracketed note does not stop a sense being the term: «кот» is "cat
  // (tom cat)" and sat under "Also", below «кат» (2026-10-01).
  const cat = search.scored("cat", 6);
  const kot = cat.find((x) => x.entry.b === "кот");
  ok(kot && kot.score >= MATCH, "\"cat\" finds кот as a match, its note aside", cat.map((x) => `${x.entry.b}:${x.score}`).join(" "));
  ok(cat.findIndex((x) => x.entry.b === "кот") < cat.findIndex((x) => x.entry.b === "кат"),
     "…and above кат", cat.map((x) => x.entry.b).join(" "));
}

/* The agreement drill pairs an adjective with a noun the corpus actually puts
   after it — never «половая ягода» (the owner, 2026-09-24). */
group("adjective–noun pairs");
{
  const pairs = DATA.pairs || {};
  ok(Object.keys(pairs).length > 300, "the build ships attested pairs", String(Object.keys(pairs).length));
  ok(Object.entries(pairs).every(([a, ns]) => L[a].p === "adjective" && ns.every((n) => L[n].p === "noun")),
     "every pair is an adjective before a noun");
  const qs = Q.drillQuestions("agreement", 20, undefined, undefined, true);
  ok(qs.length >= 10, "the typed agreement drill still fills", String(qs.length));
  const attested = qs.every((q) => {
    const noun = (q.prompt || "").replace(/^___\s*/, "");
    return (IX[fold(noun)] || []).some((n) => (pairs[q.i] || []).includes(n));
  });
  ok(attested, "every noun asked is one the corpus says after that adjective",
     qs.map((q) => `${L[q.i].b} ${q.prompt}`).slice(0, 4).join(" | "));
}

group("lookup index order");
{
  const first = (k) => L[IX[k][0]];
  for (const [k, want] of [["нет", "нет"], ["уже", "уже"], ["после", "после"], ["при", "при"],
                           ["лет", "год"], ["два", "два"], ["три", "три"], ["потом", "потом"],
                           ["надо", "надо"], ["почти", "почти"], ["были", "быть"], ["день", "день"]]) {
    ok(IX[k] && first(k).b === want, `«${k}» resolves first to «${want}»`, IX[k] && first(k).b);
  }
  ok(IX["тут"] && first("тут").p !== "noun", "«тут» is the adverb, not the mulberry", first("тут").p);
  ok(IX["есть"] && first("есть").p !== "verb", "«есть» is \"there is\" before \"eat\"", first("есть").p);
  // No inflection dressed as a headword is taught as a word of its own.
  const stub = /^\s*(\w+\s+)?(form|case|plural|singular|dative|accusative|genitive|genetive|instrumental|prepositional|nominative)\b.*\bof\b/i;
  const stubs = UN.flatMap((u) => u.w).filter((i) => stub.test(L[i].e)).map((i) => L[i].b);
  ok(stubs.length === 0, "no unit teaches a case-form stub", stubs.join(" "));
  for (const b of ["лёт", "быль", "деть", "лета", "житься", "двух"]) {
    ok(!UN.some((u) => u.w.some((i) => L[i].b === b)), `«${b}» is not on the path`);
  }
}

/* Per-word grades from an alignment: what the speech activities hand the scheduler. */
group("speech grading");
{
  const idx = (w) => IX[fold(w)][0];
  ok(idx("чай") >= SPEECH_SKIP_TOP && idx("сахар") >= SPEECH_SKIP_TOP && idx("не") < SPEECH_SKIP_TOP,
     "the fixtures: «чай» and «сахар» are content words, «не» is not");
  const r = compare("Я пью кофе без сахара", "Я пью чай без сахара");
  let g = gradeAlignment(r.alignment, IX, { perfect: false, firstTry: true });
  const by = Object.fromEntries(g.map((x) => [x.i, x.grade]));
  ok(by[idx("чай")] === 1, "a substituted word is Again");
  ok(by[idx("сахар")] === 3, "a correct word in an imperfect sentence is Good");
  ok(g.every((x) => x.grade >= 1 && x.grade <= 4 && L[x.i] && x.i >= SPEECH_SKIP_TOP),
     "grades are 1–4 on real content lemmas; «я», «пью», «без» are no evidence");

  g = gradeAlignment(compare("Я пью чай", "Я пью чай").alignment, IX,
                     { perfect: true, firstTry: true });
  ok(g.length >= 1 && g.every((x) => x.grade === 3),
     "a perfect first attempt is Good — capped, one sentence is not Easy for every word");
  g = gradeAlignment(compare("Я пью чай", "Я пью чай").alignment, IX,
                     { perfect: true, firstTry: false });
  ok(g.every((x) => x.grade === 3), "perfect on a retry is Good too");

  g = gradeAlignment(compare("Я пью чай очень", "Я пью чай").alignment, IX, {});
  ok(!g.some((x) => x.i === idx("очень")), "an inserted word grades nothing");
  g = gradeAlignment(compare("Я пью чай", "Я пью чай").alignment, IX,
                     { perfect: true, firstTry: true, hinted: true });
  ok(g.every((x) => x.grade === 2), "with a hint a right word is Hard, even when perfect");

  // A letter off on the same word — the ending, not the word — is a near miss:
  // Hard, and half credit.
  const near = compare("Я пью чая", "Я пью чай");
  ok(near.alignment.some((a) => nearMiss(a, IX)), "«чая» for «чай» is a near miss");
  ok(gradeAlignment(near.alignment, IX, {}).find((x) => x.i === idx("чай")).grade === 2,
     "and grades Hard, not Again");
  const c = alignmentCredit(near.alignment, IX);
  ok(c.near === 1 && c.ok === 2 && Math.abs(c.credit - 2.5 / 3) < 1e-9,
     "credit counts it half", JSON.stringify(c));
  ok(!compare("Я пью кофе", "Я пью чай").alignment.some((a) => nearMiss(a, IX)),
     "a different word is not a near miss");

  /* The pass rule for a spoken sentence (2026-09-19): every word said or
     nearly said passes; a dropped or different word does not. And of several
     hearings, the closest to the target is the one graded. */
  ok(sayPassed(near.alignment, IX), "a sentence with only a near miss passes");
  ok(sayPassed(compare("Я пью чай", "Я пью чай").alignment, IX), "and a perfect one");
  ok(!sayPassed(compare("Я пью кофе", "Я пью чай").alignment, IX), "a different word fails it");
  ok(!sayPassed(compare("Я пью", "Я пью чай").alignment, IX), "a dropped word fails it");
  ok(!sayPassed([], IX), "and nothing expected is no pass");
  ok(closestTranscript(["Я пью кофе", "Я пью чая", "Я пью чай"], "Я пью чай") === "Я пью чай",
     "the closest hearing is the exact one");
  ok(closestTranscript(["Я пью кофе", "Я пью чая"], "Я пью чай") === "Я пью чая",
     "…or the nearest when none is exact");
  ok(closestTranscript([], "Я пью чай") === null, "no hearings, nothing chosen");

  ok(JSON.stringify(feedbackTags({ grammar: [{ tag: "CASE" }, { tag: "ASPECT" }],
                                   words: [{ tags: ["CASE"] }, { tags: [] }, {}] }))
     === '["CASE","ASPECT"]', "a slip tagged on the word and in the note counts once");
  ok(feedbackTags(null).length === 0, "no feedback, no tags");

  ok(charDistance("книга", "книгу") === 1 && charDistance("книга", "кни́га") === 0
     && charDistance("стол", "книга") > 1, "charDistance: a letter off is 1, stress is 0");

  g = gradeAlignment(compare("Я пью чай, ты пьёшь чай", "Я пью чай, ты пьёшь чай").alignment, IX,
                     { perfect: false });
  ok(g.filter((x) => x.i === idx("чай")).length === 1 && g.find((x) => x.i === idx("чай")).grade === 3,
     "a lemma met twice is graded once");
  g = gradeAlignment(compare("Я пью чай, ты пьёшь кофе", "Я пью чай, ты пьёшь чай").alignment, IX, {});
  ok(g.find((x) => x.i === idx("чай")).grade === 1,
     "and takes its worst grade — right once and dropped once is Again");
  g = gradeAlignment(compare("Я не знаю, хочу", "Я не знаю, не хочу").alignment, IX, {});
  ok(!g.some((x) => x.i === idx("не")), "a function word dropped is not a lapse on «не»");

  ok(sentenceLemmas("Я пью чай.", IX).length === 3, "sentenceLemmas: every studied word once");
  ok(sentenceLemmas("Я не знаю, не хочу.", IX).filter((i) => i === idx("не")).length === 1,
     "a repeated word appears once");
}

group("placement");
{
  const p = Q.placementQuestions();
  ok(p.length === 50, "placement is 50 questions", String(p.length));
  ok(p.every((q) => typeof q.stage === "number"),
     "every question carries the stage it came from — nothing can unlock without it");
  ok(new Set(p.map((q) => q.stage)).size === STAGES.length,
     "all stages are sampled", String(new Set(p.map((q) => q.stage)).size));

  const s = Q.sectionQuestions(UN.find((u) => u.id === "core2"));
  ok(s.length === 30, "a section test is 30 questions", String(s.length));
  ok(s.every((q) => typeof q.lesson === "number"), "each tagged with its sub-lesson");
}

group("drills");
/* Two drills are made of the others and have their own shape (2026-11-28):
   Top to bottom is whole words, never cut mid-table, and a verb's forms are
   written; Mixed holds typed meanings beside chosen forms. */
const COMPOSITE = new Set(["whole", "mixed", "quirks"]);
/* Irregulars (2026-11-30): every question is a form that shows a quirk of its
   word, read off the word's own tables (core/quirks.js). */
{
  const QF = makeQuestions({ L, IX, UN, STAGES, lessonWords, lessonCount, SPEECH, SCRIPTS,
                             PAIRS: DATA.pairs || {}, FF: DATA.ff, hasVoice: () => true });
  const taught = [...new Set(UN.flatMap((u) => u.w))];
  const run = QF.drillQuestions("quirks", 200, taught, null, true);
  const ansOf = (q) => (q.typed ? q.target : q.options.find((o) => o.right).label);
  ok(run.length >= 200 && run.every((q) => q.quirk && q.quirk.label && q.quirk.note), "irregulars: a full run, every question names its quirk", String(run.length));
  ok(new Set(run.map((q) => q.quirk.id)).size >= 14, "irregulars: many kinds of quirk in one run",
     [...new Set(run.map((q) => q.quirk.id))].join(" "));
  ok(run.every((q) => fold(ansOf(q)) !== fold(L[q.i].w) || q.kind === "stress"), "irregulars: never the form on the screen");
  ok(run.filter((q) => q.kind !== "stress").every((q) => (DATA.ff[q.i] || {})[fold(ansOf(q))] > 0),
     "irregulars: only forms the videos say");
  for (const g of QUIRK_GROUPS) {
    const only = QF.drillQuestions("quirks", 10, taught, null, true, [g.id]);
    ok(only.length >= 10 && only.every((q) => (g.id === "stress") === (q.kind === "stress")), `irregulars: “${g.name}” alone fills a run`, String(only.length));
  }
  ok(QF.drillFocus("quirks").length === QUIRK_GROUPS.length, "irregulars: each group can be ticked");
  const chosen = QF.drillQuestions("quirks", 60, taught, null, false);
  ok(chosen.filter((q) => q.options).every((q) => q.options.filter((o) => o.right).length === 1
     && new Set(q.options.map((o) => fold(o.label))).size === q.options.length || q.kind === "stress"),
     "irregulars, chosen: one right answer, no option twice");
  // The detector itself, on words whose quirk is known.
  const of = (b, p) => quirks(L.find((x) => fold(x.b) === b && x.p === p)).map((k) => k.id);
  ok(of("любить", "verb").includes("l"), "quirks: «люблю́» adds л");
  ok(of("бабушка", "noun").includes("insert") && of("бабушка", "noun").includes("seven"), "quirks: «ба́бушек» and «ба́бушки»");
  ok(of("день", "noun").includes("fleeting"), "quirks: «день» → «дня»");
  ok(of("видеть", "verb").includes("ya") && of("писать", "verb").includes("mutation"), "quirks: «ви́жу» in я alone, «пишу́» throughout");
  ok(of("ехать", "verb").includes("stem") && !of("ехать", "verb").includes("mutation"), "quirks: «е́ду» is another stem, not a sound change");
  ok(of("быть", "verb").every((id) => id !== "stem" && id !== "endings"), "quirks: «быть» has no present to conjugate");
  ok(of("читать", "verb").length === 0 && of("стол", "noun").length === 0, "quirks: a regular word has none");
  ok(of("лес", "noun").includes("locative") && of("город", "noun").includes("plural-a"), "quirks: «в лесу́», «города́»");
  // The verdict under any answer names the rule its form shows (2026-11-29).
  const word = (b, p) => L.find((x) => fold(x.b) === b && x.p === p);
  ok((quirkOfForm(word("любить", "verb"), "люблю́") || {}).id === "l", "a form's quirk: «люблю́» is the added л");
  ok(quirkOfForm(word("любить", "verb"), "лю́бишь") === null && quirkOfForm(word("стол", "noun"), "стола́") === null,
     "a form's quirk: a plain form has none");
}
{
  const whole = Q.drillQuestions("whole");
  ok(whole.length >= 10 && whole.every((q) => q.whole && typeof q.i === "number"), "whole: whole words, a run or more", String(whole.length));
  const firstWord = whole.filter((q) => q.i === whole[0].i);
  ok(firstWord.length >= 3 && whole.slice(0, firstWord.length).every((q) => q.i === whole[0].i),
     "whole: one word's forms come together, in order");
  const at = firstWord.map((q) => q.at[1] * 100 + q.at[0]);
  ok(L[whole[0].i].p !== "noun" || at.every((v, k) => k === 0 || v > at[k - 1]), "whole: a noun top to bottom, singular then plural", at.join(" "));
  ok(firstWord.every((q) => fold(q.typed ? q.target : q.options.find((o) => o.right).label) !== fold(L[q.i].w)),
     "whole: never the form on the screen");
  const mixed = Q.drillQuestions("mixed", 30);
  ok(mixed.length >= 30 && new Set(mixed.map((q) => q.kind)).size >= 4, "mixed: many kinds in one run",
     [...new Set(mixed.map((q) => q.kind))].join(" "));
  // A moving stress is asked as a pair: the dictionary form and the form it moves in.
  const stress = Q.drillQuestions("stress", 40);
  const pairs = stress.filter((q) => q.shift);
  ok(pairs.length >= 8, "stress: a good share is stress that moves", String(pairs.length));
  let together = 0;
  stress.forEach((q, k) => { if (q.shift && stress[k + 1] && stress[k + 1].shift && stress[k + 1].i === q.i) together++; });
  ok(together >= 3, "stress: the two forms of a moving stress are asked one after the other", String(together));
}
for (const d of DRILL_TYPES.filter((x) => !COMPOSITE.has(x.id))) {
  const qs = Q.drillQuestions(d.id);
  ok(qs.length === 10, `${d.id}: generates a full set`, String(qs.length));
  // "The stem or the ending?" is a moving stress's whole question: two places.
  ok(qs.every((q) => q.options && q.options.length >= (q.shift ? 2 : 3)),
     `${d.id}: every question has options`);
  ok(qs.every((q) => q.options.filter((o) => o.right).length === 1),
     `${d.id}: exactly one right answer each`);
  if (d.id === "cases") {
    ok(qs.every((q) => q.table), "cases: every question can show its table");
    ok(qs.every((q) => !q.options.some(
      (o) => o.right && fold(o.label) === fold(q.prompt))),
      "cases: never asks for the form already on screen");
  }
  if (d.id === "stress") {
    ok(qs.every((q) => q.options.every((o) => fold(o.label) === fold(q.prompt))),
       "stress: all options are the same word, differing only in accent");
  }
  if (d.id === "aspect") {
    ok(qs.every((q) => q.note), "aspect: the rule is available as a hint");
    /* The multiple-choice partner question scores about 1,400 candidates each
       time. Measured at 5.7 ms a question before the candidates were cached
       with their stems (2026-09-15); the budget docs/PLAYBOOK.md set is a
       hundred questions in 50 ms, and holding it here is what stops a later
       change to the scoring from quietly costing a drill a tenth of a second. */
    let n = 0;
    const t0 = performance.now();
    while (n < 100) {
      const got = Q.drillQuestions("aspect", 20, null, null, false);
      if (!got.length) break;
      n += got.length;
    }
    const ms = performance.now() - t0;
    ok(n >= 100 && ms < 50, "aspect: a hundred partner questions inside 50 ms",
       `${n} in ${ms.toFixed(1)} ms`);
  }
}

group("the writing system");
{
  ok(LETTERS.length === 33, "all 33 letters", String(LETTERS.length));
  ok(LETTERS.every((x) => x.l && x.name && x.ipa && x.like && x.kind),
     "each carries a name, a sound, an English comparison and a class");
  const vowels = LETTERS.filter((x) => x.kind === "vowel");
  const signs = LETTERS.filter((x) => x.kind === "sign");
  ok(vowels.length === 10, "ten vowel letters", String(vowels.length));
  ok(signs.length === 2, "the hard and soft signs", String(signs.length));
  ok(LETTERS.filter((x) => x.kind === "consonant").length === 21, "twenty-one consonants");
  // Alphabetical order, by the Russian alphabet's own sequence.
  const order = "АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ";
  ok(LETTERS.map((x) => x.l[0]).join("") === order, "in alphabetical order");
  const bare = new Set(LETTERS.map((x) => x.l.split(" ")[1]));
  ok(bare.size === 33, "no letter listed twice", String(bare.size));

  ok(VOWEL_PAIRS.length === 5, "five hard/soft vowel pairs", String(VOWEL_PAIRS.length));
  // Every pair's letters are real vowel letters, and every vowel is in a pair.
  const paired = VOWEL_PAIRS.flatMap((p) => [p.hard, p.soft]);
  ok(paired.every((v) => bare.has(v)), "the pairs use real letters");
  ok(new Set(paired).size === 10 && vowels.every((v) => paired.includes(v.l.split(" ")[1])),
     "and every vowel letter is in exactly one pair");
  ok(VOWEL_PAIRS.every((p) => p.example.length === 2 && p.gloss.length === 2
                              && p.example[0] !== p.example[1]),
     "each pair contrasts two real words");

  ok(VOWEL_CHART.length === 6, "six vowel sounds on the chart", String(VOWEL_CHART.length));
  ok(VOWEL_CHART.every((v) => v.x >= 0 && v.x <= 1 && v.y >= 0 && v.y <= 1),
     "every one placed inside the chart");
  // и front and close, у back and close, а open: if these drift the picture lies.
  const at = (v) => VOWEL_CHART.find((x) => x.v === v);
  ok(at("и").x < at("ы").x && at("ы").x < at("у").x, "и is front, ы central, у back");
  ok(at("а").y > at("э").y && at("э").y > at("и").y, "а is the open one, и the closed");

  ok(TRAPS.length === 6, "six letters that look Latin and are not",
     TRAPS.map((x) => x.l[0]).join(""));
  ok(TRAPS.every((x) => x.note && /looks like/i.test(x.note)),
     "each says what it is mistaken for");
}

/* The grammar reference (core/grammar.js, 2026-09-27). Two things can go wrong
   with a hand-authored reference and neither shows on a screen: a Russian word
   that does not exist, and a rule that has quietly grown into a paragraph. */
group("the grammar reference");
{
  const deepBare = new Set();
  for (const line of (DATA.deep || "").split("\n")) {
    const b = line.split("\t")[0];
    if (b) deepBare.add(fold(b));
  }
  const known = (w) => {
    const k = fold(w);
    return !!DATA.index[k] || deepBare.has(k);
  };
  const cards = new Set(DATA.units.filter((u) => u.g).map((u) => u.id));
  const bad = checkGrammar(known, (id) => cards.has(id));
  ok(bad.length === 0, "every word is real and every rule is one sentence",
     bad.slice(0, 4).join(" | "));

  // The two exclusions in russianIn() are narrow on purpose: an invented word
  // still has to be caught, or the check above passes on anything.
  const invented = checkGrammar((w) => w !== "книжкость" && known(w), () => true);
  const planted = { id: "x", title: "X", blurb: "x", sections: [
    { heading: "H", rule: "R", examples: [["книжкость", "not a word"]] }] };
  ok(russianIn(planted).some((r) => r.word === "книжкость"),
     "a word that is not an ending and not a letter is looked up");
  ok(invented.length === 0, "and the real file has no such word");

  ok(TOPICS.some((t) => t.id === "stems"), "hard and soft stems have a topic");
  ok(topicFor("genitive") && topicFor("genitive").id === "cases",
     "a case name finds the cases topic");
  ok(topicFor("conjugation").id === "verbs", "a drill finds the topic behind it");
  ok(topicFor("nonsense") === null && topicFor(null) === null,
     "and an unknown one finds nothing rather than the first");
  // "When do I use the genitive" is the question this topic exists to answer,
  // so the answer has to be in one place rather than spread over four chapters.
  const gen = TOPICS.find((t) => t.id === "cases").sections.find((s) => s.heading === "Genitive");
  ok(gen.uses.length >= 5, "the genitive lists every job it does", String(gen.uses.length));
}

/* What the reference says about a word (core/facts.js, 2026-09-28). Every
   line is derived from the paradigm, so every line can be wrong about a word
   in a way no screenshot would show. The two that *were* wrong, before this
   group existed, are the first two checks. */
/* A deck's stress on a two-way spelling is not trusted (2026-10-03): «Прихо́дите
   в субботу на спектакль» is "Come on Saturday", the imperative «приходи́те».
   Russian Core 5000 mis-stressed hundreds; tools/review_stress.py reads them. */
group("stress in shown sentences");
{
  const rows = DATA.speech.rows.map((r) => r[0]);
  const find = (s) => rows.find((r) => r.normalize("NFD").replace(/́/g, "").normalize("NFC") === s);
  // The sentence sits in the pool only while every word of it is guaranteed on
  // the route (§30bm); when it is there, it carries the imperative's stress.
  const invite = find("Приходите в субботу на спектакль.");
  ok(!invite || invite.startsWith("Приходи́те"),
     "the invitation takes the imperative's stress", invite || "(not in the pool)");
  ok(!rows.some((r) => /(^|\s)По́ра /.test(r)), "no «По́ра» for «пора́» (time)");
}

group("the facts about a word");
{
  const by = (b) => L.find((x) => x.b === b);
  const labels = (w) => wordFacts(w).map((f) => f.label);

  /* A fact's pill opens its rule (2026-10-03): every link must land on a
     section that exists, or the pill is a dead control. */
  const sectionAt = (topic, heading) => (TOPICS.find((t) => t.id === topic) || { sections: [] })
    .sections.find((s) => s.heading === heading);
  const broken = Object.entries(FACT_REFS).filter(([, [topic, heading]]) => !sectionAt(topic, heading));
  ok(!broken.length, "every fact links to a section of the reference", broken.map(([l]) => l).join(", "));
  const linked = L.slice(0, 1500).flatMap(wordFacts).filter((f) => f.ref);
  ok(linked.length > 500 && linked.every((f) => sectionAt(f.ref.topic, f.ref.section)),
     "and the facts drawn on real words carry those links", String(linked.length));
  const noteFor = (w, label) => (wordFacts(w).find((f) => f.label === label) || {}).note || "";

  /* The going verbs (2026-12-05) carry a pill that opens the map of them,
     and a word built on a going root that no longer means going does not. */
  ok(["идти", "ходить", "приехать", "уезжать", "плавать"].every((b) => labels(by(b)).includes("Verb of going")),
     "a going verb says so and links to the map of them");
  ok(!["найти", "происходить", "избегать"].some((b) => by(b) && labels(by(b)).includes("Verb of going")),
     "find, happen and avoid are not going verbs");
  ok(noteFor(by("съездить"), "Verb of going") === "One trip there and back.",
     "a perfective on a habit root is one round trip", noteFor(by("съездить"), "Verb of going"));

  /* «вре́мя» is neuter and ends in -я. The reason used to be looked up by
     gender rather than read off the word, so the app told the learner it was
     neuter "because nouns ending in -о or -е are neuter" — false about the
     word in front of them. */
  const vremya = by("время");
  if (vremya) {
    ok(/мя/.test(noteFor(vremya, "Neuter")), "«время» is explained by its own -мя ending",
       noteFor(vremya, "Neuter"));
    ok(!/-о or -е/.test(noteFor(vremya, "Neuter")), "and not by a rule that does not apply to it");
  }
  /* «друг» ends in г but its plural is «друзья», so the spelling rule was
     asserting something untrue about it. The note is read off the paradigm's
     own plural now. */
  const drug = by("друг");
  if (drug) ok(!labels(drug).includes("Spelling rule"),
               "«друг» is not told its plural is -и, because it is «друзья»", labels(drug).join(", "));
  const kniga = by("книга");
  if (kniga) ok(labels(kniga).includes("Spelling rule"),
                "«книга», whose plural really is -и, is", labels(kniga).join(", "));

  // Gender, and the soft sign that settles nothing.
  for (const [b, label] of [["книга", "Feminine"], ["окно", "Neuter"], ["день", "Masculine"]]) {
    const w = by(b);
    if (w) ok(labels(w).includes(label), `«${b}» is ${label.toLowerCase()}`, labels(w).join(", "));
  }
  const den = by("день"), dver = by("дверь");
  if (den && dver) {
    ok(/either gender/.test(noteFor(den, "Masculine")) && /either gender/.test(noteFor(dver, "Feminine")),
       "a noun in -ь is told its ending cannot decide");
    ok(labels(den).includes("Fleeting vowel"), "«день» loses its vowel", labels(den).join(", "));
  }

  // The verb classifications, on the words that define each class.
  const check = (b, label) => {
    const w = by(b);
    if (w) ok(labels(w).includes(label), `«${b}» — ${label}`, labels(w).join(", "));
  };
  check("читать", "First conjugation");
  check("говорить", "Second conjugation");
  check("хотеть", "Mixed conjugation");    // the one verb that mixes both patterns
  check("писать", "Stem change");
  check("любить", "Stress moves");
  check("учиться", "Reflexive");
  check("хороший", "Hard stem");           // spelled -ий, declines hard
  check("синий", "Soft stem");
  check("большой", "Stressed ending");
  const atak = by("атаковать");
  if (atak) ok(/-овать/.test(noteFor(atak, "Stem change")),
               "«атаковать» is named as the -овать class, not called irregular",
               noteFor(atak, "Stem change"));

  /* What breaks the rules (2026-09-29): read off each word's tables, so the
     checks are the words that define each kind, and the words that look
     irregular and are not. */
  const odd = (b) => { const w = by(b); return w ? irregularities(w).map((x) => x.label) : null; };
  const expectOdd = (b, label) => { const got = odd(b); if (got) ok(got.includes(label), `«${b}» — ${label}`, got.join(", ")); };
  expectOdd("хотеть", "Mixed conjugation");
  expectOdd("дать", "Irregular endings");
  expectOdd("пить", "Irregular stem");
  expectOdd("идти", "Irregular past");
  expectOdd("друг", "Plural in -ья");
  expectOdd("город", "Plural in -а");
  expectOdd("человек", "Different plural");
  expectOdd("мать", "Stem grows");
  expectOdd("хороший", "Irregular comparative");
  for (const b of ["читать", "говорить", "атаковать", "искать", "писать", "платье", "стол", "книга", "новый", "день"]) {
    const got = odd(b);
    if (got) ok(got.length === 0, `«${b}» follows the rules`, got.join(", "));
  }

  /* Nothing may claim a fact it cannot support, and nothing may throw on a
     word with no paradigm at all — the closed-class rows have none. */
  let threw = 0, empty = 0;
  for (const w of L) {
    try { if (!wordFacts(w).length) empty++; } catch (e) { threw++; }
  }
  ok(threw === 0, "no word makes it throw", String(threw));
  ok(empty > 0 && empty < L.length, "and the words with nothing to say are the closed classes",
     `${empty} of ${L.length}`);
}

/* How word endings are said (core/endings.js, 2026-09-28). Hand-authored,
   so the two things that can go wrong are the ones a screen would never
   show: an example that is not a real word, and an example that does not
   carry the ending it is there to illustrate. */
group("word endings");
{
  const deepBare = new Set();
  for (const line of (DATA.deep || "").split("\n")) {
    const b = line.split("\t")[0];
    if (b) deepBare.add(fold(b));
  }
  const known = (w) => !!DATA.index[fold(w)] || deepBare.has(fold(w));
  const bad = checkEndings(known);
  ok(bad.length === 0, "every example is a real word carrying its ending", bad.slice(0, 4).join(" | "));
  ok(ENDINGS.length >= 30, "a full list, not a sample", String(ENDINGS.length));

  /* The trap the design is built around: «мно́го» ends in -ого and keeps a
     real г. It is the commonest -ого word there is, which is exactly why a
     list built by spelling would have chosen it. */
  const ogo = ENDINGS.find((e) => e.id === "ogo");
  ok(!ogo.examples.map(fold).some((x) => ["много", "дорого", "долго", "строго"].includes(x)),
     "-ого is never illustrated by a word whose г stays a г");

  /* The ending's own button must say something a voice can say: a sign on its
     own is read out by name (§30ap). */
  ok(ENDINGS.every((e) => /[аеёиоуыэюя]/.test(e.say) && !/^[ьъ]/.test(e.say)),
     "every ending's button has a vowel and does not open on a sign");

  // …and the checks can fail: a planted bad example and a planted sign.
  const ogoIdx = ENDINGS.findIndex((e) => e.id === "ogo");
  const saved = ENDINGS[ogoIdx];
  ENDINGS[ogoIdx] = { ...saved, examples: ["стол", ...saved.examples.slice(1)], say: "ь" };
  const caught = checkEndings(known);
  ENDINGS[ogoIdx] = saved;
  ok(caught.some((m) => /does not end in/.test(m)) && caught.some((m) => /sign/.test(m)),
     "and the gate names both kinds of mistake", caught.join(" | "));

  // Frequency: counted from real text, commonest first.
  const ranked = rankEndings(DATA.sent.map((r) => r[0]));
  ok(ranked.every((e, k) => k === 0 || ranked[k - 1].count >= e.count), "sorted commonest first");
  ok(ranked.every((e) => e.count > 0), "every ending really occurs in the app's sentences",
     ranked.filter((e) => !e.count).map((e) => e.id).join(", "));
  ok(ranked.find((e) => e.id === "yo").count > 0, "ё is counted though fold() would turn it into е");
}

/* Which table forms may be bought (tools/build_form_audio.mjs, 2026-09-28).
   The voice is handed the bare spelling, so a spelling with two stressed
   syllables would be a guess — those must be caught. And the first version
   of this check, grouping by fold(), cried wolf twelve times over a live
   manifest: ё pairs the voice tells apart, and one-syllable words marked in
   one table and not another. Both directions are pinned. */
group("forms that may be bought");
{
  ok(ambiguousSpellings(["ру́ки", "руки́"]).has("руки"), "«ру́ки» / «руки́» is caught");
  ok(ambiguousSpellings(["лю́бите", "люби́те"]).size === 1, "and so is «лю́бите» / «люби́те»");
  ok(ambiguousSpellings(["чем", "чём"]).size === 0, "«чем» / «чём» is not: the voice is handed the ё");
  ok(ambiguousSpellings(["всё", "все́"]).size === 0, "nor «всё» / «все́»");
  ok(ambiguousSpellings(["тот", "то́т", "го́д", "год"]).size === 0,
     "nor a one-syllable word marked in one table and not another");
  ok(ambiguousSpellings(["ру́ки", "ру́ки"]).size === 0, "and one stress twice is one stress");
  ok(spokenKey("всё") === "всё" && spokenKey("ру́ки") === "руки",
     "what the voice is handed keeps ё and drops the mark");
}

/* `at` says which cell the question is asking for — it marks that cell in the
   reference now rather than blanking it (§30az), but a wrong index would
   still point the learner at the wrong row. Checked against what the question
   is actually asking for, over a real draw. */
group("the cell the reference marks");
{
  const unit = UN.find((u) => u.id === "core4");
  const asked = [];
  for (let k = 0; k < 120; k++) {
    for (const typed of [false, true]) {
      for (const t of ["cases", "agreement", "conjugation"]) {
        const q = Q.drillQuestions(t, 1, null, null, typed)[0];
        if (q && q.table) asked.push(q);
      }
    }
    const f = Q.formPrompt(unit, 0);
    if (f && f.table) asked.push(f);
  }
  ok(asked.length > 40, "a real draw of table questions", String(asked.length));
  const withAt = asked.filter((q) => q.at);
  ok(withAt.length === asked.length, "every one says which cell holds the answer",
     `${withAt.length} of ${asked.length}`);
  const answerOf = (q) => (q.typed ? q.answer : (q.options.find((o) => o.right) || {}).label);
  const wrong = asked.filter((q) => {
    const cell = (q.table.rows[q.at[0]] || [])[q.at[1]];
    const holds = Array.isArray(cell) ? cell : [cell];
    return !holds.some((f) => f !== undefined && fold(String(f)) === fold(String(answerOf(q))));
  });
  ok(wrong.length === 0, "and that cell is the one holding the answer",
     wrong.slice(0, 2).map((q) => `${q.kind}: ${answerOf(q)} not at ${q.at}`).join(" | "));
}

/* Recognition to meet a word, production to keep it (ROADMAP P10.1). */
group("production on a known word");
{
  const unit = UN.find((u) => u.id === "food");
  const words = lessonWords(unit, 0);
  const RECOGNITION = ["choose-en", "choose-ru", "listen"];
  const kindsFor = (seen) => {
    const out = new Set();
    for (let k = 0; k < 40; k++) {
      for (const q of Q.quizSteps(unit, 0, [], seen)) {
        // The chapter's `form` question has its own chosen-then-typed rule
        // (FORM_MIX) and is not drawn from candidates().
        if (q.kind !== "form" && typeof q.i === "number" && words.includes(q.i)) out.add(q.kind);
      }
    }
    return out;
  };
  const fresh = kindsFor({});
  ok(RECOGNITION.some((k) => fresh.has(k)),
     "a word just met is asked by recognition", [...fresh].join(","));

  // The same words, now held by the scheduler past PRODUCE_AT.
  const known = {};
  for (const i of words) known[L[i].b] = { recognise: { s: PRODUCE_AT + 2, d: 5, dueAt: 0, state: 2, reps: 4, lapses: 0 } };
  const mature = kindsFor(known);
  ok(!RECOGNITION.some((k) => mature.has(k)),
     "a word the scheduler holds is never asked by multiple choice", [...mature].join(","));
  ok(mature.has("type") || mature.has("cloze"),
     "it is typed or filled into a gap instead", [...mature].join(","));

  // Just below the line it is still recognition: the rule is stability, not age.
  const young = {};
  for (const i of words) young[L[i].b] = { produce: { s: PRODUCE_AT - 1, d: 5, dueAt: 0, state: 2, reps: 2, lapses: 0 } };
  ok(RECOGNITION.some((k) => kindsFor(young).has(k)),
     `below ${PRODUCE_AT} days of stability recognition is still offered`);
  // And a platform that passes no schedule behaves exactly as before.
  ok(RECOGNITION.some((k) => kindsFor(undefined).has(k)),
     "with no schedule given, nothing changes");

  /* **The shape the word most needs** (2026-10-29, core/skills.js): among the
     production shapes a held word is asked in, the one of its weakest skill —
     a gap-fill is "In a sentence", a typed word "English → Russian". Held in a
     sentence and never typed: typed, every time. */
  const slot = (s, reps) => ({ s, d: 5, dueAt: 0, lastAt: 0, state: 2, reps, lapses: 0 });
  // The kinds each held word of a lesson is asked in, over twenty draws.
  const byWord = (u, li, seen) => {
    const ws = lessonWords(u, li), out = new Map();
    for (let k = 0; k < 20; k++) {
      for (const q of Q.quizSteps(u, li, [], seen)) {
        if (q.kind === "form" || !ws.includes(q.i)) continue;
        if (!out.has(q.i)) out.set(q.i, new Set());
        out.get(q.i).add(q.kind);
      }
    }
    return out;
  };
  const kindsIn = (u, li, seen) => new Set([...byWord(u, li, seen).values()].flatMap((s) => [...s]));
  const heldAs = (u, li, extra) => {
    const seen = {};
    for (const i of lessonWords(u, li)) seen[L[i].b] = { recognise: slot(PRODUCE_AT + 2, 4), ...extra };
    return seen;
  };
  // A lesson whose held words can be gapped at all — the food unit's first cannot.
  let where = null;
  for (const u of UN) {
    for (let li = 0; li < lessonCount(u) && !where; li++) if (kindsIn(u, li, heldAs(u, li, {})).has("cloze")) where = [u, li];
    if (where) break;
  }
  ok(!!where, "some lesson's held words are asked through a gap", where ? `${where[0].id}:${where[1]}` : "none");
  if (where) {
    const t1 = kindsIn(where[0], where[1], heldAs(where[0], where[1], { usage: slot(40, 6) }));
    ok(t1.has("type") && !t1.has("cloze"), "a held word strong in a sentence and never typed is typed, never gapped", [...t1].join(","));
    // A word with a sentence to gap is gapped and never typed; one without is still typed.
    const t2 = byWord(where[0], where[1], heldAs(where[0], where[1], { en2ru: slot(40, 6) }));
    const gapped = [...t2.values()].filter((s) => s.has("cloze"));
    ok(gapped.length > 0 && gapped.every((s) => !s.has("type")),
       "…and one strong at typing is asked through a gap wherever it has a sentence, never typed there",
       [...t2.values()].map((s) => [...s].join("+")).join(" | "));
  }
  // Below the bar the preference does not fire: a new word is met by recognition (§30j).
  const youngSkilled = {};
  for (const i of words) youngSkilled[L[i].b] = { recognise: slot(1, 1), ru2en: slot(1, 1) };
  ok(RECOGNITION.some((k) => kindsFor(youngSkilled).has(k)),
     "a word met this week with one skill scored is still asked by recognition");
}

/* A drill is a pool of questions, not a handful the learner sees again and again
   (the owner, 2026-09-10). Measured at the point on the route where each opens:
   the numbers below are floors, and a run is DRILL_N. */
group("drill variety");
{
  const route = STAGES.flatMap((s) => [s.core].concat(s.branches));
  const distinct = (type, units) => {
    const pool = [...new Set(units.flatMap((u) => u.w))];
    const seen = new Set();
    for (let k = 0; k < 25; k++) {
      for (const q of Q.drillQuestions(type, 30, pool)) seen.add(Q.drillKey(q));
    }
    return seen.size;
  };
  // Each drill, from the chapter that opens it, must beat a run several times over.
  // A drill opens in the first chapter whose cards introduce its rule; stress is
  // open from the start (-1).
  const drillOpensAt = (d) => (d === "stress" ? -1
    : STAGES.findIndex((s) => Q.drillsIntroduced([s.core].concat(s.branches || [])).has(d)));
  const FLOOR = 100;
  for (const d of DRILL_TYPES) {
    const at = drillOpensAt(d.id);
    const units = route.slice(0, Math.max(3, (at + 1) * 3));
    const n = distinct(d.id, units);
    ok(n >= FLOOR, `${d.id}: ${n} distinct questions where it opens (floor ${FLOOR})`, String(n));
  }
  // The identity of a question includes its answer: a shape whose content is all
  // in its options carries no prompt, and keying on the prompt let only one of
  // them into a run.
  const bare = Q.drillQuestions("aspect", 10, route.flatMap((u) => u.w))
    .filter((q) => !q.prompt);
  ok(new Set(bare.map(Q.drillKey)).size === bare.length,
     "promptless questions are still told apart", `${bare.length} drawn`);

  /* A drill opens when the route has taught its rule, so nobody drills aspect in
     chapter 1 — where their words could fill fifteen questions. */
  ok(drillOpensAt("aspect") === 7 && drillOpensAt("cases") === 3
     && drillOpensAt("conjugation") === 1 && drillOpensAt("agreement") === 2,
     "each drill opens at the chapter that teaches it",
     DRILL_TYPES.map((d) => `${d.id}:${drillOpensAt(d.id) + 1}`).join(" "));
  const first = Q.drillsIntroduced(route.slice(0, 3));
  ok(first.has("stress") && !first.has("aspect") && !first.has("cases"),
     "chapter 1 opens one of the five", [...first].join(","));
  ok(Q.drillsIntroduced(route).size === DRILL_TYPES.filter((d) => !COMPOSITE.has(d.id)).length,
     "and the whole route opens them all");
}

/* What a drill will ask about, chosen before it starts (the owner,
   2026-09-16: *"imagine I want to focus on imperative only"*). */
group("drill focus");
{
  const route = STAGES.flatMap((s) => [s.core].concat(s.branches));
  const pool = [...new Set(route.flatMap((u) => u.w))];
  const ids = (type) => Q.drillFocus(type).map((o) => o.id);

  ok(ids("conjugation").join(",") === "present,past,imperative,who",
     "conjugation narrows to a tense, or to reading a form",
     ids("conjugation").join(","));
  ok(ids("aspect").join(",") === "partner,which", "aspect narrows to either shape");
  ok(!ids("stress").length, "stress has nothing to narrow, so it is never asked");
  /* All six cases are on offer (the owner, 2026-09-26: "select each case or
     all cases"); the route's cases are the *default ticks*, so an untouched
     cog is still §30i's drill — a chapter-3 learner is not asked the
     instrumental unless they ask for it. */
  ok(ids("cases").join(",") === CASE_ROWS.join(","), "cases offers all six", ids("cases").join(","));
  ok(ids("agreement").join(",") === CASE_ROWS.concat(ADJ_STEMS.map((s) => s.id)).join(","),
     "agreement offers the six cases and the three stem classes");
  let cut = 0;
  while (cut < route.length && !Q.defaultFocus("cases", route.slice(0, cut))) cut++;
  const early = Q.defaultFocus("cases", route.slice(0, cut));
  ok(early && early.length && early.length < CASE_ROWS.length && early.every((r) => CASE_ROWS.includes(r)),
     "the default ticks are the cases the route has taught",
     `${early && early.length} of ${CASE_ROWS.length} by unit ${cut}`);
  ok(Q.defaultFocus("cases", []) === null && Q.defaultFocus("conjugation", route) === null,
     "…and nothing before the first case chapter, or for a drill without cases");
  /* Narrowed to a stem class, every adjective is of that class. */
  for (const s of ADJ_STEMS) {
    const qs = Q.drillQuestions("agreement", 8, pool, undefined, true, CASE_ROWS.concat([s.id]));
    const stemOf = (q) => adjStem(bare(q.sub.split(" ")[0]));
    ok(qs.length === 8 && qs.every((q) => stemOf(q) === s.id),
       `agreement → ${s.id} asks only that stem`, `${qs.length} drawn: ${[...new Set(qs.map(stemOf))].join(",")}`);
  }
  ok(adjStem("новый") === "stem:hard" && adjStem("русский") === "stem:soft" && adjStem("большой") === "stem:stressed",
     "the stem class is read off the dictionary ending");

  /* The point of the whole feature: ticking one thing gets that thing. */
  const imper = Q.drillQuestions("conjugation", 12, pool, undefined, true, ["imperative"]);
  ok(imper.length >= 10 && imper.every((q) => q.table && q.table.title === "Imperative"),
     "narrowed to the imperative, every question is an imperative",
     `${imper.length} drawn, ${imper.filter((q) => q.table && q.table.title === "Imperative").length} imperative`);
  const past = Q.drillQuestions("conjugation", 12, pool, undefined, false, ["past"]);
  ok(past.length >= 10 && past.every((q) => q.table && q.table.title === "Past"),
     "…and the same when the answers are chosen rather than written");

  /* A narrowed drill still has to fill a run, or the toggle is a way to build
     an exercise that cannot start. */
  for (const id of ids("conjugation")) {
    const qs = Q.drillQuestions("conjugation", 10, pool, undefined, true, [id]);
    ok(qs.length === 10, `conjugation → ${id} still fills a run`, String(qs.length));
  }
  for (const id of ids("aspect")) {
    const qs = Q.drillQuestions("aspect", 10, pool, undefined, false, [id]);
    ok(qs.length === 10, `aspect → ${id} still fills a run`, String(qs.length));
  }
  /* "Which of these is perfective?" is a question about a list and has nothing
     to write, so a typed run narrowed to it is a chosen run rather than none. */
  const which = Q.drillQuestions("aspect", 8, pool, undefined, true, ["which"]);
  ok(which.length === 8 && which.every((q) => !q.typed),
     "a shape that cannot be written is still asked, as a choice", String(which.length));

  ok(Q.drillQuestions("conjugation", 8, pool, undefined, true, []).length === 8,
     "nothing ticked is read as everything, never as a dead drill");
  const both = Q.drillQuestions("conjugation", 20, pool, undefined, true,
                                ["present", "past", "imperative", "who"]);
  ok(new Set(both.map((q) => q.table && q.table.title)).size > 1,
     "and everything ticked still mixes the tables");
}

/* The 2026-10-14 generator items (COURSE-ROADMAP WP9): a partner the course
   teaches, a drill's second line as one meaning, and no «я» for a verb nobody
   says of themselves. */
group("the drills ask what a learner can answer");
{
  const idx = (b) => L.findIndex((l) => l && l.b === b && l.p === "verb");
  const taughtSet = new Set(UN.flatMap((u) => u.w));
  // «видеть» lists two perfectives; the one shown is the taught one.
  const videt = idx("видеть");
  if (videt >= 0 && String(L[videt].pt || "").includes(",")) {
    const typed = Q.drillQuestions("aspect", 6, [videt], undefined, true, ["partner"]);
    const chosen = Q.drillQuestions("aspect", 6, [videt], undefined, false, ["partner"]);
    const shown = typed.map((q) => q.target).concat(chosen.flatMap((q) => (q.options || []).filter((o) => o.right).map((o) => o.label)));
    const isTaught = (s) => taughtSet.has(L.findIndex((l) => l && fold(l.b) === fold(s)));
    ok(shown.length > 0 && shown.every(isTaught),
       "the aspect drill shows the partner the course teaches", [...new Set(shown)].join(","));
  }
  // The second line under a drill prompt is one meaning, not the gloss.
  const subs = ["cases", "aspect", "conjugation", "agreement"].flatMap((d) => Q.drillQuestions(d, 6, undefined, undefined, true))
    .map((q) => q.sub).filter((s) => typeof s === "string");
  ok(subs.length > 0 && subs.every((s) => !s.includes(";")),
     "a drill's second line is the first meaning, not the whole gloss", subs.find((s) => s.includes(";")) || "");
  // A verb with no first- or second-person use in its examples is asked only
  // in the third person.
  const nach = idx("начинаться");
  if (nach >= 0) {
    const qs = Q.drillQuestions("conjugation", 20, [nach], undefined, true, ["present", "past", "imperative", "who"]);
    const persons = qs.map((q) => (q.ask || "").match(/“([^”]+)”/)).filter(Boolean).map((m) => m[1]);
    ok(qs.length > 0 && persons.every((p) => !/^(я|ты|мы|вы)$/.test(p)),
       "«начинаться» is never asked for я, ты, мы or вы", [...new Set(persons)].join(","));
  }
  // …while a verb said of oneself still is.
  const hotet = idx("хотеть");
  const hq = Q.drillQuestions("conjugation", 30, [hotet], undefined, true, ["present"]);
  ok(hq.some((q) => /“(я|ты|мы|вы)”/.test(q.ask || "")), "«хотеть» is still asked for я or ты");
}

/* Gender is what the agreement drill and the chapter's form question read, so
   a noun the curriculum teaches without one cannot be asked about properly
   (ROADMAP 13.28). OpenRussian left 18 of them blank; `build_lexicon.py`
   derives gender from the ending where Russian makes it unambiguous, and
   refuses where it does not (-ь, plural-only). */
group("every noun taught has a gender");
{
  const taught = new Set();
  for (const u of UN) for (const i of u.w || []) taught.add(i);
  const gaps = [...taught].map((i) => L[i]).filter((w) => w && w.p === "noun" && !w.g);
  /* «деньги» is correct to have none: a plural-only noun has no gender to
     give, and inventing one would be worse than the gap. */
  ok(gaps.every((w) => w.pl),
     "the only nouns without a gender are the plural-only ones",
     gaps.map((w) => w.b + (w.pl ? " (pl)" : "")).join(", ") || "none");
  ok(taught.size > 900, `${taught.size} words taught`, String(taught.size));

  /* The derivation, spot-checked on the endings it rests on. A soft sign is
     genuinely ambiguous («дверь» f, «словарь» m) and must stay unguessed. */
  const gOf = (bare) => {
    const hit = (IX[fold(bare)] || [])[0];
    return hit === undefined ? null : L[hit].g;
  };
  ok(gOf("сын") === "m" && gOf("рыба") === "f" && gOf("крыло") === "n",
     "a consonant is masculine, -а feminine, -о neuter",
     `${gOf("сын")}/${gOf("рыба")}/${gOf("крыло")}`);
  ok(gOf("время") === "n" && gOf("имя") === "n",
     "…and the ten nouns in -мя are neuter rather than feminine",
     `${gOf("время")}/${gOf("имя")}`);
  ok(gOf("дверь") === "f" && gOf("словарь") === "m",
     "a soft sign is never guessed — these come from the source",
     `${gOf("дверь")}/${gOf("словарь")}`);
}

/* A gap at the start of a sentence used to capitalise its own answer
   (ROADMAP 13.15). The gap-fill takes the answer from the sentence exactly as
   written, and the distractors from the paradigm and the index, which are
   lowercase — so «_____ Ду́ма провела́…» offered «Госуда́рственная» against
   three lowercase forms. Measured at **10 % of gap-fills** before the fix with
   `tools/audit_options.mjs --sample 1500`, 0 % after. */
group("a gap gives nothing away by its capital");
{
  const caps = (s) => {
    const c = String(s).trim().charAt(0);
    return !!c && c === c.toUpperCase() && c !== c.toLowerCase();
  };
  let asked = 0, tell = 0, initial = 0;
  // Distractors come from anywhere — a wrong option needs no acquaintance.
  const everything = Array.from({ length: L.length }, (_, n) => n);
  for (let k = 0; k < 900; k++) {
    const i = Math.floor(Math.random() * L.length);
    const c = Q.clozeFor(i);
    if (!c) continue;
    const q = Q.present({ t: "cloze", i, ex: c.ex, token: c.token, pool: everything });
    if (!q || !q.options) continue;
    asked++;
    const up = q.options.filter((o) => caps(o.label)).length;
    const right = q.options.find((o) => o.right);
    if (caps(c.token)) initial++;
    /* The tell is the **answer** standing alone in its case, either way round.
       A distractor standing alone is a different (much smaller) thing and
       happens legitimately — a form beginning with a digit or a Latin letter
       cannot be case-matched at all («SMS-сообщение»). Keyed on `right`, as
       tools/audit_options.mjs is. */
    if (right && ((caps(right.label) && up === 1)
                  || (!caps(right.label) && up === q.options.length - 1))) tell++;
  }
  ok(asked > 200, `${asked} gap-fills drawn`, String(asked));
  ok(initial > 5, "…including some whose gap is at the start of the sentence",
     `${initial} of ${asked}`);
  ok(tell === 0, "no option stands alone by its capital letter", `${tell} of ${asked}`);
}

/* The app says when something opens, because twelve things open along the
   route and none of them used to (core/openings.js, 2026-09-17). */
group("what has just opened");
{
  const { OPENINGS, isOpen, newlyOpen, nextOpening, markOpening }
    = await import("../core/openings.js");
  const at = (stage, lesson = 0, met = []) => ({ stage, lesson, met });

  ok(new Set(OPENINGS.map((o) => o.id)).size === OPENINGS.length, "every opening has its own id");
  ok(OPENINGS.every((o) => o.name && o.blurb), "…and a name and a line");
  /* Rule 20.7 applies to these as to everything else: they are labels. */
  ok(OPENINGS.every((o) => o.blurb.split(/\s+/).length <= 10),
     "no blurb runs past ten words",
     OPENINGS.map((o) => o.blurb.split(/\s+/).length).join(","));

  /* **The one that matters.** A learner on their first screen has met nothing,
     and a wall of nine notes is the thing this feature exists to avoid. */
  ok(newlyOpen(at(0, 0)).length === 0, "nothing is announced before anything has opened",
     newlyOpen(at(0, 0)).map((o) => o.id).join(","));
  ok(nextOpening(at(0, 0)) === null, "…and there is nothing to show");

  // The first one is the listening question, at the first chapter's third lesson.
  ok(nextOpening(at(0, 2)).id === "hear", "the first is listen-and-type, at lesson three",
     String((nextOpening(at(0, 2)) || {}).id));
  ok(nextOpening(at(0, 1)) === null, "…and not at lesson two");

  /* One at a time, oldest first: somebody arriving after an update has a
     backlog, and they should meet it one per visit. */
  const late = at(9, 0);
  ok(newlyOpen(late).length > 3, "a learner deep in the route has a backlog",
     String(newlyOpen(late).length));
  ok(nextOpening(late).id === "hear", "…and meets the oldest of it first");
  const after = at(9, 0, ["hear"]);
  ok(nextOpening(after).id !== "hear", "…then the next one");

  /* Nothing in Practice is locked (2026-09-23), so no drill and not Talk is
     announced: a note saying "this was always here" is noise on the first
     screen. What is announced arrives inside the lessons, and the chapters
     named here are the ones the quiz mixes actually use. */
  ok(!OPENINGS.some((o) => o.drill || o.id === "talk"), "no drill and not Talk is announced");
  const scene = OPENINGS.find((o) => o.id === "scene"), say = OPENINGS.find((o) => o.id === "say");
  ok(isOpen(say, at(SPEECH_MIX.say.fromStage)) && !isOpen(say, at(SPEECH_MIX.say.fromStage - 1)),
     "saying it aloud is announced at the chapter the quiz adds it");
  ok(isOpen(scene, at(1)) && !isOpen(scene, at(0, 5)), "the conversations at chapter 2");

  // Everything is eventually announced, or an entry is unreachable.
  const end = at(STAGES.length - 1, Infinity);
  ok(newlyOpen(end).length === OPENINGS.length,
     "every opening is reachable by the end of the route",
     `${newlyOpen(end).length} of ${OPENINGS.length}`);

  ok(markOpening(["a"], "b").join() === "a,b" && markOpening(["a"], "a").join() === "a",
     "marking one seen is idempotent");
  ok(markOpening(undefined, "a").join() === "a", "…and survives a profile that has none");

  /* Developer mode unlocks every lesson (rule 20.9) and must not count as
     having arrived: the facts come from `routePosition`, which reads the route
     rather than the flag. Asserted here as the shape of the contract — nothing
     in this module takes a `dev`. */
  ok(!Object.keys(at(0, 0)).includes("dev"), "arrival is the route's, not developer mode's");
}

/* A drill asks only about the learner's own words when given a pool. */
group("drill pool");
{
  const pool = UN.find((u) => u.id === "core1").w.concat(UN.find((u) => u.id === "core2").w);
  const inPool = new Set(pool);
  for (const type of ["cases", "conjugation", "stress"]) {
    const qs = Q.drillQuestions(type, 6, pool);
    ok(qs.every((q) => inPool.has(q.i)), `${type}: every question is about a pooled word`,
       qs.filter((q) => !inPool.has(q.i)).map((q) => q.prompt).join(","));
  }
  const tiny = Q.drillQuestions("cases", 6, [pool[0]]);
  ok(tiny.length <= 1 || tiny.every((q) => q.i === pool[0]),
     "a one-word pool yields at most that word's questions");
  ok(Q.drillQuestions("cases", 6).length === 6, "no pool: the whole curriculum, as before");
}

/* The owner, 2026-09-11: *"fill in the blank allows the user to generate it
   completely rather than guess"*. Every drill question used to be four options,
   which is §30j's point about recognition made against the app itself. */
/* Cyrillic that has been through a PowerShell round trip.
 *
 * §23 has warned about this since the first time it happened, and it happened
 * twice again on 2026-09-11 — once silently mojibaking a test file, once making
 * a measurement report "0 verbs with a partner" and nearly sending the work down
 * a wrong path. Knowing the rule is plainly not the same as being unable to
 * break it, so here is the check instead of another paragraph.
 *
 * UTF-8 Cyrillic read as cp1252 comes out as U+00D0 or U+00D1 followed by more
 * Latin-1 — every Cyrillic letter becomes two characters, the first of them one
 * of those two. U+FFFD is the other direction, a decode that gave up. Neither
 * belongs in a source file.
 *
 * The example is written as code points rather than spelled out, because this
 * check reads this file too: the first run failed on its own comment, which is
 * at least a sign it works. Skipping this file would have been the wrong fix —
 * it is as able to be corrupted as any other. */
group("text that survived the shell");
{
  const roots = ["core", "tools", "native/src", "native/__tests__", "data/curated/scripts"];
  const bad = [];
  const walk = (dir) => {
    for (const f of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
      const rel = `${dir}/${f.name}`;
      if (f.isDirectory()) { if (f.name !== "node_modules") walk(rel); continue; }
      if (!/\.(js|mjs|json|py)$/.test(f.name)) continue;
      const s = readFileSync(join(ROOT, rel), "utf8");
      // Built from escapes, so the file that looks for mis-decoded Cyrillic
      // does not contain any. The first run failed on its own regex.
      const m = s.match(new RegExp("[\\u00D0\\u00D1][\\u0080-\\u00BF]|\\uFFFD"));
      if (m) bad.push(`${rel}: ${JSON.stringify(s.slice(Math.max(0, s.indexOf(m[0]) - 20), s.indexOf(m[0]) + 20))}`);
    }
  };
  roots.forEach(walk);
  ok(bad.length === 0, "no source file carries mis-decoded Cyrillic", bad.slice(0, 3).join(" | "));
}

/* The parts list in tools/payload.mjs is a second copy of NATIVE_PARTS in
   build_site.py, and a part missing from it does not fail — every tool simply
   reads the payload without it, and any check written against that part passes
   on nothing. `senses` was missed exactly that way. */
group("the payload the tools read");
{
  const src = readFileSync(join(ROOT, "tools/build_site.py"), "utf8");
  const m = src.match(/NATIVE_PARTS\s*=\s*\[([^\]]*)\]/);
  const named = m ? m[1].match(/"([^"]+)"/g).map((s) => s.replace(/"/g, "")) : [];
  ok(named.length > 0, "build_site names the parts it writes", named.join(", "));
  ok(named.every((p) => PARTS.includes(p)),
     "and the tools' loader knows every one of them",
     named.filter((p) => !PARTS.includes(p)).join(", ") || "none missing");
}

group("drills the learner writes");
{
  for (const type of ["cases", "agreement", "conjugation", "aspect"]) {
    const qs = Q.drillQuestions(type, 8, null, undefined, true);
    ok(qs.length === 8, `${type}: a written run fills up`, String(qs.length));
    const written = qs.filter((q) => q.typed);
    ok(written.length, `${type}: and is written, not chosen`, `${written.length} of ${qs.length}`);
    ok(written.every((q) => q.target && q.answer && !q.options),
       `${type}: a written question carries its answer and offers no options`);
    ok(written.every((q) => /^Write /.test(q.ask)),
       `${type}: and says so`, written.map((q) => q.ask)[0]);
  }

  /* The answer must never be sitting on the screen already — and this check
   * used to sample eight questions a type, so it failed about **one run in
   * six** and passed the rest. That is the worst kind of test: it reported a
   * real defect (the imperative of «расти» is «расти», so "write the
   * imperative for ты" printed its own answer) as noise, and the reflex it
   * trains is to re-run and move on. It was committed over once, which is how
   * it got found.
   *
   * Two changes make it say the same thing every time: the draw is **seeded**,
   * and the sample is large enough that a defect at the rate this one ran at
   * (3 in 3,200) cannot hide in it. */
  {
    /* **Aimed, not sampled.** A random draw finds this about once in a
       thousand questions, which is why the first version of the check failed
       one run in six and why raising the sample did not fix it — a seeded run
       of 1,200 per type still walked straight past the defect and passed.
       `drillQuestions` takes a pool, so the test hands it exactly the verbs
       that can trigger the trap and every draw is a real attempt at it. */
    const trapped = DATA.lemmas
      .map((w, i) => [w, i])
      .filter(([w]) => w.p === "verb" && (w.t || []).some((t) =>
        (t.rows || []).some((r) => {
          const form = Array.isArray(r[1]) ? r[1][0] : r[1];
          return form && fold(form) === fold(w.w);
        })));
    ok(trapped.length > 0,
       "some verb spells a form exactly like its headword — the guard has something to guard",
       trapped.slice(0, 4).map(([w]) => w.b).join(", "));

    const pool = trapped.map(([, i]) => i);
    const bad = [];
    let drawn = 0;
    for (let run = 0; run < 40; run++) {
      for (const q of Q.drillQuestions("conjugation", 8, pool, undefined, true)) {
        if (!q.typed) continue;
        drawn++;
        if (fold(q.target) === fold(q.prompt || "")) bad.push(`${q.prompt} → ${q.target} (${q.ask})`);
      }
    }
    ok(drawn > 50, "the aimed pool really does produce conjugation questions", String(drawn));
    ok(!bad.length,
       `conjugation: never asks for the word it is showing (${drawn} drawn from the verbs that can)`,
       bad.slice(0, 3).join("; "));
  }

  // And the same invariant across the other three, where nothing has ever
  // broken it — sampled, because there is no trap to aim at.
  for (const type of ["cases", "agreement", "aspect"]) {
    const bad = [];
    for (let run = 0; run < 25; run++) {
      for (const q of Q.drillQuestions(type, 8, null, undefined, true)) {
        if (q.typed && fold(q.target) === fold(q.prompt || "")) bad.push(`${q.prompt} → ${q.target}`);
      }
    }
    ok(!bad.length, `${type}: never asks for the word it is showing`, bad.slice(0, 3).join("; "));
  }

  /* Stress cannot be written — where the mark falls is a choice among copies of
     the word — so it stays chosen, and a run still fills. */
  {
    const qs = Q.drillQuestions("stress", 6, null, undefined, true);
    ok(qs.length === 6 && qs.every((q) => !q.typed && q.options),
       "stress: nothing to write, so it is still chosen", String(qs.length));
  }

  /* The rule rides on the question (§30al): every cases, agreement and
     conjugation question carries the chapter card that teaches it, aspect its
     own, and the form question the card it was built on — so a wrong answer can
     show the rule. Stress carries none: it is not a rule the path introduces. */
  for (const type of ["cases", "agreement", "conjugation", "aspect"]) {
    const qs = Q.drillQuestions(type, 6, null, undefined, true);
    ok(qs.length && qs.every((q) => q.note && q.note.title && q.note.body),
       `${type}: every question carries the rule it is about`, String(qs.filter((q) => !q.note).length));
  }
  ok(Q.drillQuestions("stress", 4, null, undefined, true).every((q) => !q.note), "stress carries no rule");
  {
    const withForm = STAGES.map((s) => s.core).find((u) => u.g && u.g.form && !u.g.form.drill);
    const fq = withForm && Q.formPrompt(withForm, 0);
    ok(!!fq && !!fq.note && fq.note === withForm.g,
       "a form question carries the card it was built on", withForm ? withForm.id : "none");
  }
  ok(!DRILL_TYPES.some((d) => d.id === "grammar"), "the Grammar rules drill is gone");

  // Written questions are still told apart, or a run holds one of them.
  const many = Q.drillQuestions("cases", 12, null, undefined, true);
  ok(new Set(many.map(Q.drillKey)).size === many.length,
     "written questions are distinct from each other", `${many.length} drawn`);

  // Any other form in the same cell is right too: «о столе» and «о столу» both.
  ok(many.every((q) => !q.alts || q.alts.every((a) => typeof a === "string")),
     "alternative forms ride along folded, as the typed answer expects");
}

group("question shape");
{
  // Both runners read these fields; a missing one is a blank screen on one platform.
  const all = [].concat(Q.quizSteps(UN[0], 0), Q.drillQuestions("cases", 4));
  ok(all.every((q) => typeof q.ask === "string" && q.ask.length),
     "every question states what is being asked");
  ok(all.every(answerable), "and offers a way to answer");
  ok(all.filter((q) => q.typed).every((q) => q.target && q.answer),
     "typed questions carry both the target and the displayed answer");
}

/* ----------------------------------------------------------------- forms */

group("naming the form a learner just tapped");
{
  // Tables are rebuilt on the way in now, so an entry has to be hydrated before it
  // has any to describe.
  const byBare = (b) => hydrate(DATA.lemmas.find((l) => l.b === b));

  // A noun: the cell knows its own case and number.
  const kniga = byBare("книга");
  if (kniga) {
    const acc = describeForm(kniga, "книгу");
    ok(!!acc, "an inflected noun form is found in the paradigm");
    ok(acc && /singular/i.test(acc.text) && /accusative/i.test(acc.text),
       "and is named by case and number", acc && acc.text);
    ok(describeForm(kniga, "книга").text.toLowerCase().includes("nominative"),
       "the headword itself resolves to the nominative");
  }

  // A verb: the row label is the whole answer, so the generic "Form" column is
  // dropped rather than producing "я form".
  const verb = DATA.lemmas.find((l) => l.p === "verb" && (l.t || []).length);
  if (verb) {
    const cell = verb.t[0].rows.find((r) => (Array.isArray(r[1]) ? r[1][0] : r[1]));
    const one = Array.isArray(cell[1]) ? cell[1][0] : cell[1];
    const d = describeForm(verb, one);
    ok(!!d, "a verb form is found");
    ok(d && !/\bform\b/i.test(d.text), "and is not described as a “form”", d && d.text);
  }

  /* The snapshot's flags (2026-10-04): what the form met is, in words, every
     cell it fits — an inanimate noun's accusative is its nominative. */
  if (kniga) {
    ok(JSON.stringify(formFlags(kniga, "книгу")) === JSON.stringify(["accusative", "singular"]),
       "flags name a noun form's case and number", formFlags(kniga, "книгу").join(", "));
  }
  const vypusk = byBare("выпуск");
  if (vypusk) {
    ok(JSON.stringify(formFlags(vypusk, "выпуск")) === JSON.stringify(["nominative / accusative", "singular"]),
       "a form in two cells is flagged with both", formFlags(vypusk, "выпуск").join(", "));
  }
  const vzyat = byBare("взять");
  if (vzyat) {
    ok(JSON.stringify(formFlags(vzyat, "возьмёт")) === JSON.stringify(["future", "3rd person", "singular"]),
       "a perfective's present-tense cell is the future, with person and number", formFlags(vzyat, "возьмёт").join(", "));
  }
  const chitat = byBare("читать");
  if (chitat) {
    ok(JSON.stringify(formFlags(chitat, "читали")) === JSON.stringify(["past", "plural"]),
       "a past form says past and its subject", formFlags(chitat, "читали").join(", "));
  }
  ok(formFlags(kniga || DATA.lemmas[0], "zzzz").length === 0, "a form not in the tables has no flags");
  ok(!grammarTags({ p: "other" }).includes("other"), "OpenRussian's 'other' is never a flag");

  ok(describeForm(kniga || DATA.lemmas[0], "zzzz") === null,
     "a form that is not in the paradigm returns null rather than guessing");
  ok(describeForm(null, "книгу") === null, "a missing lemma is handled");
  ok(describeForm({ b: "x" }, "x") === null, "a lemma with no tables is handled");

  const s = summarise(kniga || DATA.lemmas[0], "книгу");
  ok(!!s && !!s.gloss, "a summary carries a gloss");
  ok(s.tags.length > 0, "and the standing grammatical tags", s.tags.join(", "));
  const same = summarise(kniga || DATA.lemmas[0], (kniga || DATA.lemmas[0]).b);
  ok(same.surface === null,
     "the surface form is only reported when it differs from the headword");
}

/* -------------------------------------------------- paradigm reconstruction */

group("paradigms rebuilt from shared ending-shapes");
{
  const deep = DEEP;
  const byBare = DEEP_BY_BARE;

  ok(deep.length > 40000, "the dictionary carries every glossed lemma", String(deep.length));
  const withPar = deep.filter((d) => d.shape !== "").length;
  ok(withPar > 40000, "and a paradigm for almost all of them", String(withPar));

  /* The layout lives twice — here and in panel.py, which still serves the CLI. The
     build emits a sample of Python-built tables precisely so drift cannot go
     unnoticed. */
  const sample = DATA.tsample || [];
  ok(sample.length > 0, "the build shipped a table sample to check against",
     String(sample.length));
  let same = 0, differed = null;
  for (const s of sample) {
    const rec = byBare.get(fold(s.b) + "|" + s.p) || byBare.get(fold(s.b));
    if (!rec) continue;
    const mine = buildTables(s.p, slotsOf(rec, decodeShapes(DATA.shapes), DATA.slots));
    if (JSON.stringify(mine) === JSON.stringify(s.t)) same++;
    else if (!differed) differed = s.b + ": " + JSON.stringify(mine).slice(0, 120);
  }
  ok(same === sample.length,
     "core/paradigm.js reproduces panel.py's tables exactly",
     differed || `${same}/${sample.length}`);

  // Stress has to survive the round trip or every table is subtly wrong.
  const kniga = byBare.get("книга");
  if (kniga) {
    const slots = slotsOf(kniga, decodeShapes(DATA.shapes), DATA.slots);
    ok(slots.sg_acc && slots.sg_acc[0] === "кни́гу",
       "an inflected form comes back with its stress intact",
       slots.sg_acc && slots.sg_acc[0]);
  }

  // A word outside the curriculum gets the same treatment as one inside it.
  const vino = byBare.get("виноград");
  ok(!!vino, "a word the curriculum never teaches is in the dictionary");
  if (vino) {
    hydrate(vino);
    ok(vino.t.length > 0, "and it has a paradigm", vino.t.map((t) => t.title).join(", "));
    ok(vino.t[0].rows.length === 6, "with every case", String(vino.t[0].rows.length));
  }

  // Studied lemmas are hydrated from the same store, not from a second copy.
  // Read the file again rather than the in-memory object: hydration mutates, and
  // an earlier group in this file has already filled this one in.
  const fresh = JSON.parse(readFileSync(join(ROOT, "native/assets/data.json"), "utf8")).lemmas;
  const onDisk = fresh.find((x) => x.b === "книга");
  ok(onDisk && onDisk.t === undefined && onDisk.x === undefined,
     "the payload no longer carries a second copy of tables or sentences");
  // …but every studied row carries its compressed record, so the curriculum
  // hydrates without the dictionary: a hydrator that refuses to open it still
  // fills every word out (P9.24). The sentence pool is opened on the first
  // example read, not before.
  let poolOpened = 0;
  const strict = makeHydrator({
    deepIndex: () => { throw new Error("the dictionary was opened to hydrate a studied word"); },
    shapes: DATA.shapes, slots: DATA.slots, sent: () => { poolOpened++; return DATA.sent; },
  });
  ok(fresh.every((w) => w.shape !== undefined), "every studied row carries a paradigm record");
  fresh.forEach(strict);
  ok(poolOpened === 0, "registering the words opens no sentence pool");
  let filled = 0;
  try {
    for (const w of fresh) if (w.t.length || w.x.length) filled++;
  } catch (e) { ok(false, "hydrating the curriculum needs no dictionary", e.message); }
  ok(filled > fresh.length * 0.95, "and nearly every studied word has tables or sentences",
     `${filled}/${fresh.length}`);
  ok(poolOpened === 1, "the sentence pool was opened once, on first use", String(poolOpened));
  const l = DATA.lemmas.find((x) => x.b === "книга");
  hydrate(l);
  ok(l.t.length > 0 && l.x.length > 0,
     "which hydration restores", `${l.t.length} table(s), ${l.x.length} example(s)`);
  ok(describeForm(l, "книгу") !== null,
     "and form description still works off the rebuilt tables");
}

/* The review of 2026-10-01: thirteen defects in the generators, each found by a
   script that measured it and each pinned here by a check that failed before
   its fix. Aimed rather than sampled wherever the defect was rare (§23: a check
   that fails one run in six gets committed over). */
group("the review, 2026-10-01");
{
  const studiedR = [...new Set(UN.flatMap((u) => u.w))];
  const plainR = (s) => String(s).normalize("NFD").replace(/[̀́]/g, "").normalize("NFC");
  const acuteR = (s) => /́/.test(String(s).normalize("NFD"));
  const sylR = (s) => (plainR(s).match(/[аеёиоуыэюя]/gi) || []).length;
  const formsR = (w) => (w.t || []).flatMap((t) => t.rows.flatMap((r) => r.slice(1)
    .flatMap((c) => (Array.isArray(c) ? c : [c])).filter(Boolean)));
  const GC = { m: "Masculine", f: "Feminine", n: "Neuter" };
  const declension = (x) => (x.t || []).find((t) => /Declension/.test(t.title));
  /* The noun of an agreement question, and every adjective form that agrees
     with some reading of its form (the two-form accusative cells left out:
     which of those agrees is the noun's animacy, asked separately above). */
  const readingsOf = (q) => {
    const nounForm = q.prompt.replace(/^___ /, "");
    const noun = (DATA.pairs[q.i] || []).map((i) => L[i]).find((x) => x && x.p === "noun"
      && declension(x) && declension(x).rows.some((r) => (r[1] || []).includes(nounForm)));
    if (!noun) return null;
    const out = [];
    declension(noun).rows.forEach((r) => [[1, GC[noun.g]], [2, "Plural"]].forEach(([ci, name]) => {
      if (!(r[ci] || []).some((f) => fold(f) === fold(nounForm))) return;
      const ar = q.table.rows.find((x) => x[0] === r[0]);
      const col = q.table.columns.indexOf(name);
      if (!ar || col < 1 || !ar[col] || (r[0] === "Accusative" && ar[col].length > 1)) return;
      for (const f of ar[col]) out.push({ f, why: `${r[0]} ${ci === 1 ? "sg" : "pl"}` });
    }));
    return out;
  };

  // 1. «___ ле́кции» is genitive singular and nominative plural at once.
  let typedN = 0, unnamed = 0;
  const refused = [], offered = [];
  for (let k = 0; k < 30; k++) {
    for (const q of Q.drillQuestions("agreement", 10, studiedR, undefined, true)) {
      typedN++;
      if (!q.sub.includes(q.table.rows[q.at[0]][0].toLowerCase())) unnamed++;
      const accepted = new Set([fold(q.target), ...q.alts]);
      for (const r of readingsOf(q) || []) if (!accepted.has(fold(r.f))) refused.push(`${q.prompt}: ${r.f} (${r.why})`);
    }
    for (const q of Q.drillQuestions("agreement", 10, studiedR, undefined, false)) {
      const good = new Set((readingsOf(q) || []).map((r) => fold(r.f)));
      for (const o of q.options) if (!o.right && good.has(fold(o.label))) offered.push(`${q.prompt}: ${o.label}`);
    }
  }
  ok(!refused.length, "a written agreement answer agreeing with any reading of the noun form is accepted",
     `${refused.length}: ${refused.slice(0, 3).join("; ")}`);
  ok(unnamed === 0, "and the written agreement question names the case it asks", `${unnamed}/${typedN}`);
  ok(!offered.length, "a chosen agreement question never offers an agreeing form as wrong",
     offered.slice(0, 3).join("; "));

  // 2. «лови́ть» → "поймать,изловить" is two partners, not one.
  const listed = (x) => String(x.pt || "").split(",").map((p) => fold(p.trim())).filter(Boolean);
  const multi = studiedR.filter((i) => L[i].p === "verb" && L[i].a && /,/.test(L[i].pt || ""));
  let comma = 0;
  const badTyped = [];
  for (let k = 0; k < 20; k++) {
    for (const q of Q.drillQuestions("aspect", 10, multi, undefined, false, ["partner"])) {
      if ((q.options || []).some((o) => /,/.test(o.label))) comma++;
    }
    for (const q of Q.drillQuestions("aspect", 10, multi, undefined, true, ["partner"])) {
      if (!q.typed) continue;
      const all = listed(L[q.i]).filter((p) => p !== fold(L[q.i].w));
      if (/,/.test(q.target) || !all.every((p) => p === fold(q.target) || q.alts.includes(p))) {
        badTyped.push(`${q.prompt} → ${q.target}`);
      }
    }
  }
  ok(multi.length && comma === 0, "no aspect option is two partners joined by a comma", `${comma} of ${multi.length} verbs`);
  ok(!badTyped.length, "a written partner may be any one the lexicon lists", badTyped.slice(0, 3).join("; "));

  // 3. «ви́деть»: «уви́деть» records «ви́деть» as its partner, so it is no wrong answer.
  const pairsR = new Map();
  const link = (a, b) => { if (!pairsR.has(a)) pairsR.set(a, new Set()); pairsR.get(a).add(b); };
  for (const x of L) if (x.p === "verb") for (const p of listed(x)) { link(fold(x.w), p); link(p, fold(x.w)); }
  // Aimed: verbs some *other* verb lists as its partner, where the trap is.
  const claimed = studiedR.filter((i) => L[i].p === "verb" && L[i].a && L[i].pt
    && (pairsR.get(fold(L[i].w)) || new Set()).size > listed(L[i]).length);
  let partnerOffered = 0, partnerAsked = 0;
  for (let k = 0; k < 40; k++) {
    for (const q of Q.drillQuestions("aspect", 10, claimed, undefined, false, ["partner"])) {
      if (!q.options || !q.prompt) continue;
      partnerAsked++;
      const pp = pairsR.get(fold(q.prompt)) || new Set();
      if (q.options.some((o) => !o.right && pp.has(fold(o.label)))) partnerOffered++;
    }
  }
  ok(partnerAsked > 0 && partnerOffered === 0,
     "an aspect distractor is never a recorded partner of the prompt, either way round",
     `${partnerOffered}/${partnerAsked}`);

  // 4. A drill inside a lesson keeps to what the route has introduced.
  const tablesOn = (units) => units.map((u) => u.g && u.g.form)
    .filter((s) => s && s.pos === "verb").map((s) => s.table.split(" ")[0]);
  const ahead = [];
  STAGES.forEach((s) => {
    const route = Q.unitsUpTo(s.core);
    const rows = new Set(["Nominative"].concat(Q.formsIntroduced(route).map((c) => c.row)));
    const tabs = tablesOn(route);
    for (let r = 0; r < 25; r++) {
      for (const q of Q.quizSteps(s.core, 1)) {
        if (!q.drill) continue;
        const row = q.table && q.table.rows[q.at[0]][0];
        if (q.kind === "agreement" && !rows.has(row)) ahead.push(`${s.core.id} agreement ${row}`);
        if (q.kind === "conjugation" && !tabs.some((t) => q.table.title.startsWith(t))) {
          ahead.push(`${s.core.id} conjugation ${q.table.title}`);
        }
      }
    }
  });
  ok(!ahead.length, "a drill in a lesson asks only the cases and tenses the route has introduced",
     [...new Set(ahead)].slice(0, 5).join("; "));
  const agreeStage = STAGES.find((s) => s.core.g && s.core.g.form && s.core.g.form.drill === "agreement");
  const own = [...Array(20)].map(() => Q.formPrompt(agreeStage.core, 0)).filter(Boolean)
    .concat(Q.grammarRun(agreeStage.core, 0));
  ok(own.length && own.every((q) => q.kind !== "agreement" || q.table.rows[q.at[0]][0] === "Nominative"),
     `${agreeStage.core.id}'s own point, agreement, is asked in the nominative`,
     [...new Set(own.map((q) => q.table && q.table.rows[q.at[0]][0]))].join(","));
  const early = Q.unitsUpTo(STAGES[1].core).flatMap((u) => u.w);
  const chosenPast = Q.drillQuestions("conjugation", 10, early, undefined, false, ["past"]);
  ok(chosenPast.length && chosenPast.every((q) => /^Past/.test(q.table.title)),
     "but a Practice drill the learner narrowed to the past still asks the past");

  // 5. A gap-fill's options all show their stress, or none do.
  let clozeN = 0;
  const uneven = [];
  for (const i of studiedR.slice(0, 1500)) {
    for (let r = 0; r < 2; r++) {
      const c = Q.clozeFor(i);
      if (!c) break;
      const q = Q.present({ t: "cloze", i, ex: c.ex, token: c.token, pool: studiedR });
      clozeN++;
      const poly = q.options.filter((o) => sylR(o.label) >= 2);
      const shows = poly.filter((o) => acuteR(o.label) || /[ёЁ]/.test(o.label)).length;
      const anyAcute = q.options.some((o) => acuteR(o.label));
      const monoAcute = q.options.some((o) => sylR(o.label) < 2 && acuteR(o.label));
      if ((anyAcute && shows !== poly.length) || monoAcute) {
        uneven.push(q.options.map((o) => (o.right ? "*" : "") + o.label).join(" | "));
      }
    }
  }
  ok(!uneven.length, "a gap-fill marks stress on all its options or on none",
     `${uneven.length}/${clozeN}: ${uneven[0] || ""}`);

  // 6. Never the same question twice in one quiz.
  const twice = [];
  STAGES.forEach((s) => [s.core].concat(s.branches).forEach((u) => {
    for (let li = 0; li < lessonCount(u); li++) {
      for (let r = 0; r < 2; r++) {
        const keys = Q.quizSteps(u, li).filter((q) => typeof q.i === "number" && !q.drill && q.kind !== "form")
          .map((q) => `${q.kind}:${L[q.i].b}:${q.prompt || ""}`);
        const d = keys.filter((x, n) => keys.indexOf(x) !== n);
        if (d.length) twice.push(`${u.id}:${li} ${d[0]}`);
      }
    }
  }));
  ok(!twice.length, "no lesson quiz asks the same question twice", `${twice.length}: ${twice.slice(0, 3).join("; ")}`);

  // 7. The cases drill never offers the headword printed above it.
  let casesN = 0, head = 0;
  for (let k = 0; k < 30; k++) {
    for (const q of Q.drillQuestions("cases", 10, studiedR, undefined, false)) {
      casesN++;
      if (q.options.some((o) => !o.right && fold(o.label) === fold(L[q.i].w))) head++;
    }
  }
  ok(casesN > 0 && head === 0, "the cases drill never offers the headword as a wrong option", `${head}/${casesN}`);

  // 9. «есть» "eat" is reachable beside «есть» "there is"; «мой», listed twice
  // with one gloss, is one hit.
  const searchR = makeSearch({ L, IX, deep: DEEP });
  const est = searchR("есть", 12).filter((e) => fold(e.b) === "есть");
  const moi = searchR("мой", 12).filter((e) => fold(e.b) === "мой");
  ok(est.some((e) => e.p === "verb") && est.some((e) => e.p !== "verb"),
     "a search finds both homographs of «есть»", est.map((e) => e.p).join(","));
  ok(moi.length === 1, "and one word listed twice with one meaning is one hit", String(moi.length));

  // 10. (A quiz of scenes used to be checked here; the kind left Build-a-quiz on 2026-10-13.)

  // 11. Where a word spells two forms alike but stresses them apart, neither is a wrong answer.
  const twins = studiedR.filter((i) => {
    const by = new Map();
    for (const f of formsR(L[i]).filter(acuteR)) {
      const k = plainR(f);
      if (!by.has(k)) by.set(k, new Set());
      by.get(k).add(f.normalize("NFC"));
    }
    return /́/.test(L[i].w.normalize("NFD")) && L[i].b.length > 3 && [...by.values()].some((s) => s.size > 1);
  });
  let stressN = 0, stressTwo = 0;
  for (let k = 0; k < 40; k++) {
    for (const q of Q.drillQuestions("stress", 10, twins)) {
      stressN++;
      const real = new Set(formsR(L[q.i]).concat(L[q.i].w).map((f) => f.normalize("NFC")));
      if (q.options.some((o) => !o.right && real.has(o.label.normalize("NFC")))) stressTwo++;
    }
  }
  ok(twins.length && stressN > 0 && stressTwo === 0,
     "a stress question never offers another real form of the word as wrong", `${stressTwo}/${stressN}`);

  // 12. What a learner may be assumed to have met: this chapter's spine and
  // every earlier one, earlier chapters' required quests, and the unit itself.
  // Stated here rather than read off `unitsUpTo`, which is what is under test.
  const expectRoute = (k, u) => STAGES.slice(0, k)
    .flatMap((x) => [x.core].concat(x.branches.filter((b) => !b.opt)))
    .concat(u === STAGES[k].core ? [u] : [STAGES[k].core, u]);
  const routeBad = [], beside = [];
  STAGES.forEach((s, k) => [s.core].concat(s.branches).forEach((u) => {
    const route = expectRoute(k, u);
    const got = Q.unitsUpTo(u);
    if (got.map((x) => x.id).join() !== route.map((x) => x.id).join()) {
      routeBad.push(`${u.id}: ${got.filter((x) => !route.includes(x)).map((x) => x.id).join(",")}`);
    }
    const met = new Set(route.flatMap((x) => x.w));
    const off = new Set(STAGES.slice(0, k + 1).flatMap((x) => [x.core].concat(x.branches))
      .filter((x) => !route.includes(x)).flatMap((x) => x.w).filter((i) => !met.has(i)));
    for (let li = 0; li < lessonCount(u); li++) {
      for (let r = 0; r < 2; r++) {
        for (const q of Q.quizSteps(u, li)) {
          const used = (q.kind === "hear" || q.kind === "say") ? q.lemmas || []
            : typeof q.i === "number" ? [q.i] : [];
          const hit = used.find((i) => off.has(i));
          if (hit !== undefined) beside.push(`${u.id}:${li} ${q.kind} ${L[hit].b}`);
        }
      }
    }
  }));
  ok(!routeBad.length, "the route to a unit holds no sibling quest and no optional quest but itself",
     routeBad.slice(0, 3).join("; "));
  ok(!beside.length, "no lesson quiz uses a word only a sibling or optional quest teaches",
     `${beside.length}: ${beside.slice(0, 4).join("; ")}`);

  // 13. ц is always hard; the present's «он / она» row has its English.
  ok(nounStem("се́рдце") === "hard" && nounStem("со́лнце") === "hard" && nounStem("мо́ре") === "soft",
     "«сердце» and «солнце» are hard stems, «море» soft");
  const noEnglish = [];
  for (const q of Q.drillQuestions("conjugation", 10, studiedR, undefined, true, ["present"])) {
    for (const [ru, en] of (q.note && q.note.examples) || []) if (!en) noEnglish.push(ru);
  }
  ok(!noEnglish.length, "every row of a conjugation note carries its English", noEnglish.slice(0, 3).join("; "));

  // 14. A headword resolves to itself, not to the word it is also a form of.
  const resolveR = makeResolve({ L, IX, deep: DEEP });
  const astray = [];
  for (const x of L.concat(DEEP)) {
    const e = resolveR(x.b);
    if (!e || fold(e.b) !== fold(x.b)) astray.push(`${x.b} → ${e && e.b}`);
  }
  ok(!astray.length, "every studied word and dictionary headword resolves to itself",
     `${astray.length}: ${astray.slice(0, 5).join("; ")}`);
  const verb = resolveR("есть", "verb");
  ok(verb && verb.p === "verb", "and to the part of speech asked for", verb && verb.p);
}

/* ------------------------------------------------ the day's goal (2026-10-05)
 * The owner: "the user 'fights' that number… Each day the user should review
 * 20 words plus whatever their setting for new words is. If they skip a day,
 * this number climbs… they will only get cards pushed on those days." */
{
  const DAY = 86400000;
  const t0 = Date.UTC(2026, 9, 5, 12);              // a Monday
  const day0 = S.dayOf(t0);
  ok(weekdayOf(day0) === new Date(t0).getUTCDay(), "the weekday of a study day matches the calendar",
     `${weekdayOf(day0)} vs ${new Date(t0).getUTCDay()}`);
  const per = goalPerDay(5);
  ok(per === GOAL_REVIEWS + 5, "a day's goal is 20 reviews plus the new-word setting", String(per));
  const g0 = rollGoal(null, t0, { newPerDay: 5 });
  ok(g0.owed === per && g0.done === 0, "the first day starts at one day's goal");
  ok(rollGoal(g0, t0 + 1000, { newPerDay: 5 }) === g0, "the same day rolls nothing");
  const spent = spendGoal(spendGoal(g0));
  ok(spent.owed === per - 2 && spent.done === 2, "each card answered takes one off");
  ok(spendGoal({ day: day0, owed: 0, done: 25 }).owed === 0, "and never below zero");
  const skipped = rollGoal(spent, t0 + DAY, { newPerDay: 5 });
  ok(skipped.owed === per - 2 + per && skipped.done === 0, "a day not finished carries and the number climbs",
     String(skipped.owed));
  ok(rollGoal(spent, t0 + 2 * DAY, { newPerDay: 5 }).owed === GOAL_MAX, "but never past fifty");
  const away = rollGoal(g0, t0 + 40 * DAY, { newPerDay: 5 });
  ok(away.owed === GOAL_MAX, "nor after a long absence", String(away.owed));
  ok(rollGoal({ day: day0, owed: 90, done: 0 }, t0, { newPerDay: 5 }).owed === GOAL_MAX,
     "a goal saved over the cap reads capped");
  ok(rollGoal(null, t0, { newPerDay: 60 }).owed === goalPerDay(60), "a day's goal larger than the cap is its own cap");
  ok(GOAL_CAP_DAYS > 1, "the week's carry still bounds a small goal");
  // Weekdays only: Saturday and Sunday add nothing and the badge is quiet.
  const weekdays = [1, 2, 3, 4, 5];
  const sat = t0 + 5 * DAY;
  ok(!isStudyDay(S.dayOf(sat), weekdays) && isStudyDay(day0, weekdays), "study days are the ones chosen");
  ok(goalBadge(g0, sat, { newPerDay: 5, days: weekdays }) === 0, "nothing is pushed on a day off");
  const friday = { day: day0 + 4, owed: 0, done: 0 };
  ok(rollGoal(friday, t0 + 7 * DAY, { newPerDay: 0, days: weekdays }).owed === goalPerDay(0),
     "Friday to Monday on weekdays adds Monday's goal alone");

  /* The session meets the goal from the learner's own cards when little is
     due — a weighted draw (fillPriority); with a constant rng it is a sort by
     priority, so the weakest come first. Every card here was last answered
     twenty days ago on a thirty-day interval: past the cooldown and past its
     hold (fillHoldDays), not yet due. */
  const card = (s, state = 2) => ({ recognise: { s, d: 5, state, dueAt: t0 + 10 * DAY, lastAt: t0 - 20 * DAY, reps: 3, lapses: 0 } });
  const seen = {};
  const words = [];
  for (let k = 0; k < 30; k++) { const w = `w${k}`; words.push(w); seen[w] = card(k < 25 ? 1 + k : 400); }
  const familiar = (w, c) => (c.s >= 400 ? 95 : Math.round(c.s * 2));
  const sess = goalSession({ seen, words, now: t0, owed: 16, rng: () => 0.5, familiar });
  ok(sess.items.length === 16, "a session is the goal's size when nothing is due", String(sess.items.length));
  const fam = sess.items.filter((x) => seen[x.word].recognise.s < 400).map((x) => seen[x.word].recognise.s);
  ok(fam.every((s, k) => k === 0 || s >= fam[k - 1]), "the weakest come first");
  /* A real draw bounces around (2026-11-12): a mastered card turns up in some
     sessions and the weak ones still fill most of the slots. */
  {
    let s0 = 11;
    const lcg = () => { s0 = (s0 * 1103515245 + 12345) & 0x7fffffff; return s0 / 0x7fffffff; };
    let withMastered = 0, masteredSlots = 0;
    for (let n = 0; n < 40; n++) {
      const d = goalSession({ seen, words, now: t0, owed: 16, rng: lcg, familiar });
      const m = d.items.filter((x) => seen[x.word].recognise.s >= 400).length;
      if (m) withMastered++;
      masteredSlots += m;
    }
    ok(withMastered > 0 && masteredSlots < 40 * 8, "a mastered card is drawn now and then, never most of the pile",
       `${withMastered} sessions, ${masteredSlots} slots`);
  }
  /* Never two days running: a card answered yesterday is out of the fill. */
  const yesterday = { ...seen, w3: { recognise: { ...seen.w3.recognise, lastAt: t0 - DAY } } };
  ok(!goalSession({ seen: yesterday, words, now: t0, owed: 25, rng: () => 0.5, familiar }).items.some((x) => x.word === "w3"),
     "a card answered yesterday is not dealt again today");
  ok(FILL_COOLDOWN_DAYS >= 1 && !cooledDown(yesterday.w3.recognise, t0) && cooledDown(seen.w3.recognise, t0),
     "the cooldown is at least a day");
  /* **A card held well rests** (2026-11-17): out of the fill until half its
     interval has passed, a day at least, three weeks at most. An Easy gives
     a longer interval, so an Easy buys the longer rest. */
  {
    const held = (interval, ago) => ({ s: interval, d: 5, state: 2, dueAt: t0 - ago * DAY + interval * DAY,
                                       lastAt: t0 - ago * DAY, reps: 5, lapses: 0 });
    ok(fillHoldDays(held(10, 0)) === 5 && fillHoldDays(held(1, 0)) === FILL_COOLDOWN_DAYS
       && fillHoldDays(held(200, 0)) === FILL_HOLD_MAX_DAYS && fillHoldDays({ s: 3 }) === FILL_COOLDOWN_DAYS,
       "the hold is half the interval, floored at the cooldown and capped at three weeks",
       `${fillHoldDays(held(10, 0))} ${fillHoldDays(held(1, 0))} ${fillHoldDays(held(200, 0))}`);
    ok(!fillReady(held(40, 10), t0) && fillReady(held(40, 20), t0) && !fillReady(held(400, 20), t0) && fillReady(held(400, 21), t0),
       "a card inside its hold is out of the fill, past it in");
    const resting = { ...seen, w3: { recognise: held(60, 10) }, w4: { recognise: held(60, 30) } };
    const dealt = goalSession({ seen: resting, words, now: t0, owed: 30, rng: () => 0.5, familiar }).items.map((x) => x.word);
    ok(!dealt.includes("w3") && dealt.includes("w4"),
       "a card pressed Easy ten days ago on a sixty-day interval is not dealt; one thirty days ago is", dealt.join(" "));
    // Every dealt card says why, with the numbers the draw used.
    const why = goalSession({ seen, words, now: t0, owed: 5, rng: () => 0.5, familiar }).items[0].why;
    ok(why && why.source === "fill" && Number.isFinite(why.p) && why.parts && Number.isFinite(why.parts.since)
       && Number.isFinite(why.key) && Number.isFinite(why.weight) && why.hold === fillHoldDays(seen[words[0]].recognise),
       "a card from the make-up draw carries its priority, parts, key and hold", JSON.stringify(why));
  }
  /* What moves the priority, each part alone. */
  {
    const base = { card: { s: 10, d: 5, lastAt: t0 - 5 * DAY }, entry: {}, r: 0.9, score: 50, now: t0 };
    const p = fillPriority(base);
    ok(fillPriority({ ...base, card: { ...base.card, lastAt: t0 - 40 * DAY } }) > p, "longer unseen: higher");
    ok(fillPriority({ ...base, r: 0.5 }) > p, "more forgotten: higher");
    ok(fillPriority({ ...base, score: 10 }) > p && fillPriority({ ...base, score: 100 }) < p, "a lower score: higher");
    ok(fillPriority({ ...base, card: { ...base.card, d: 9 } }) > p, "harder to acquire: higher");
    ok(meaningHole({}) === 0.5 && meaningHole({ ru2en: { s: 30 } }) === 1
       && meaningHole({ ru2en: { s: 30 }, en2ru: { s: 30 } }) === 0
       && meaningHole({ ru2en: { s: 90 }, en2ru: { s: 1 } }) > 0.5, "a hole between the two meaning skills");
    ok(fillPriority({ ...base, entry: { ru2en: { s: 30 } } }) > p, "a hole: higher");
  }
  /* A low-priority card is in the draw at a fraction of its weight: dealt now
     and then, far less than its twin. */
  {
    let s1 = 5;
    const lcg = () => { s1 = (s1 * 1103515245 + 12345) & 0x7fffffff; return s1 / 0x7fffffff; };
    const twins = {};
    const ws = [];
    for (let k = 0; k < 10; k++) { const w = `t${k}`; ws.push(w); twins[w] = card(5); }
    const old = (days) => { const c = card(5); return { recognise: { ...c.recognise, lastAt: t0 - days * DAY, dueAt: t0 - DAY } }; };
    twins.rare = old(60);
    const run = (seenNow, list, owed) => {
      let dealt = 0;
      for (let n = 0; n < 400; n++) {
        if (goalSession({ seen: seenNow, words: list, rare: ["rare"], now: t0, owed, rng: lcg, familiar }).items.some((x) => x.word === "rare")) dealt++;
      }
      return dealt;
    };
    const dealt = run(twins, ws, 5);
    ok(dealt > 0 && dealt < 400 * 2 * RARE_CHANCE, "a low-priority card is dealt rarely, not never", String(dealt));
    ok(RARE_CHANCE > 0 && RARE_CHANCE <= 0.15, "rare means a chunk in eight at most");
    // Weeks unseen is what made it look the most forgotten card in the pool:
    // it is never used to make up a chunk the ordinary cards cannot fill…
    ok(run(twins, ws.slice(0, 3), 5) === 0, "a short pool is not filled with low-priority cards");
    // …and one answered inside the hold stays out whatever its grade.
    ok(run({ ...twins, rare: old(RARE_HOLD_DAYS - 2) }, ws, 5) === 0, "a low-priority card answered lately is held");
  }
  ok(goalSession({ seen, words, now: t0, owed: 0 }).items.length === 0, "a met goal deals nothing");
  ok(goalSession({ seen, words, now: t0, owed: 0, beyond: true }).items.length === QUEUE_DEFAULTS.sessionSize,
     "and Keep going deals a chunk past it");
  /* A card answered today is never dealt again today (2026-10-19). With every
     card answered this minute and the goal still owed, the session is
     exhausted and nothing remains for a next chunk — not the same cards. */
  const answered = {};
  for (const w of words) answered[w] = { recognise: { ...seen[w].recognise, lastAt: t0 - 1000, dueAt: t0 + 8 * DAY } };
  const drained = goalSession({ seen: answered, words, now: t0, owed: 16, rng: () => 0.5 });
  ok(drained.items.length === 0 && drained.exhausted === true && drained.remaining === 0,
     "a pool answered today deals nothing and says it is exhausted", JSON.stringify([drained.items.length, drained.exhausted, drained.remaining]));
  ok(goalSession({ seen: answered, words, now: t0, owed: 0, beyond: true, rng: () => 0.5 }).items.length === 0,
     "and Keep going has nothing to deal from it either");
  ok(sess.exhausted === false, "a pool that fills the goal is not exhausted");
  /* "From the start" (2026-11-02): `order` replaces the fade for the fill.
     Every word here is met and none due, so the whole session is fill. */
  const byName = (w) => Number(String(w).replace(/\D/g, "")) || 0;
  const ordered = goalSession({ seen, words, now: t0, owed: 16, rng: () => 0.5, order: byName });
  const ranks = ordered.items.map((x) => byName(x.word));
  ok(ranks.length > 2 && ranks.every((r, k) => !k || r >= ranks[k - 1]),
     "an order handed in is the order the fill is dealt", ranks.join(" "));
}

group("drive mode: a Pimsleur lesson, played");
{
  const { driveScript, driveLength, buildEpisodes, DRIVE_CARRY, EPISODE_WORDS, DRIVE_GAP, DRIVE_BETWEEN,
          parseCommand, focusScript, focusTables, COMMANDS, FOCUS } = await import("../core/drive.js");
  const w = (ru, en) => ({ ru, en, kind: "word" });
  const numbers = { name: "Numbers", items: [w("один", "one"), w("два", "two"), w("три", "three"), w("четыре", "four")],
                    sentences: [{ ru: "Два кота.", en: "Two cats.", kind: "sentence" }] };
  const family = { name: "Family", items: [w("мама", "mom"), w("папа", "dad"), w("брат", "brother")], sentences: [] };
  // "full" is the fuller script these checks were written for; light is checked below.
  const sc = driveScript([numbers, family], { repeat: "full" });
  const marks = sc.filter((s) => s.t === "mark");
  {
    /* Light, the default (2026-11-30: "a little TOO repetitive"): fewer
       prompts, and the Russian twice only the first time a word is given. */
    const light = driveScript([numbers, family]);
    const lm = light.filter((s) => s.t === "mark");
    ok(lm.length < marks.length, "light repetition asks less than full", `${lm.length} against ${marks.length}`);
    ok(lm.filter((m) => m.first && m.item.kind === "word").length === 7, "…and still meets every word");
    let once = true;
    light.forEach((s, k) => { if (s.t === "mark" && !s.hear && !s.first) once = once && !(light[k + 4].t === "gap" && light[k + 5] && light[k + 5].t === "ru" && light[k + 5].text === s.item.ru); });
    ok(once, "…with the Russian once on a recall");
  }
  // Clusters, not a pile: every prompt of a group comes before the next group's name,
  // except the few carried over to open it.
  const famAt = sc.findIndex((s) => s.t === "group" && s.name === "Family");
  const numAt = sc.findIndex((s) => s.t === "group" && s.name === "Numbers");
  ok(numAt === 0 && famAt > 0, "each group is announced before its words");
  const famWords = new Set(family.items.map((x) => x.ru));
  ok(sc.slice(0, famAt).filter((s) => s.t === "mark").every((m) => !famWords.has(m.item.ru)),
     "no word of the next group before its name");
  const carried = sc.slice(famAt - 20, famAt).filter((s) => s.t === "mark");
  ok(carried.slice(-DRIVE_CARRY).every((m) => !m.first && numbers.items.some((x) => x.ru === m.item.ru)),
     "the next group opens by recalling the last one's words");
  ok(marks.filter((m) => m.first && m.item.kind === "word").length === 7, "every word is met once as new");
  let fine = true;
  sc.forEach((s, k) => { if (s.t === "mark" && !s.hear) fine = fine && sc[k + 1].t === "en" && sc[k + 2].t === "gap" && sc[k + 3].t === "ru"; });
  ok(fine, "the English, a pause to say it, then the Russian");
  // 2026-11-11: the Russian twice on every prompt, a recall as much as a first meeting.
  let twiceAll = true;
  sc.forEach((s, k) => { if (s.t === "mark" && !s.hear) twiceAll = twiceAll && sc[k + 4].t === "gap" && sc[k + 5].t === "ru" && sc[k + 5].text === s.item.ru; });
  ok(twiceAll && marks.some((m) => !m.first && !m.hear), "…and the Russian again, on a recall as on a first meeting");
  ok(DRIVE_GAP.word === 3900 && DRIVE_GAP.sentence === 6300, "the pause is 3.9 s a word, 6.3 s a sentence (2026-11-30: slower)");
  // 2026-11-30: a word comes back twice inside its group, two words on and five on.
  const oneAt = marks.map((m, k) => (m.item.ru === "один" ? k : -1)).filter((k) => k >= 0);
  ok(oneAt.length >= 3, "a word is recalled more than once inside its group");

  // A drive that builds sentences: a few targets, each worked up to.
  {
    const { sentenceDrive, buildTails, sentenceParts, buildable, driveTexts, DRIVE_NEW_WORDS,
            taskOf, TASK_CUES, answersFor } = await import("../core/drive.js");
    /* What a spoken answer may be (2026-12-04: "if it's NOT a one to one
       match, perhaps multiple answers are accepted… perfective vs imperfective
       … should accept either"). */
    {
      const taught = [...new Set(DATA.units.flatMap((u) => u.w || []))];
      const ctx = { lemmas: DATA.lemmas, ix: DATA.index, taught };
      const has = (ru, ...want) => {
        const got = answersFor(ru, ctx).map((x) => fold(x));
        return want.every((w) => got.includes(fold(w)));
      };
      ok(has("смотреть", "посмотреть", "выглядеть") && has("ехать", "ездить", "поехать") && has("купить", "покупать"),
         "a word prompt accepts every taught word with its English, and its aspect partner");
      ok(answersFor("Я дома.", ctx).length === 1, "a sentence is asked for itself");
    }
    ok(JSON.stringify(buildTails("Тут пицца и паста.")) === JSON.stringify(["Пицца и паста."]),
       "a sentence is built from its end, never on a lone word or a hanging «и»");
    ok(buildTails("Да тут.").length === 0, "two words build nothing");
    const long = buildTails("Через неделю не устроишься на работу — поставлю на учёт.");
    ok(long.length === 3 && long.every((x, k) => !k || x.length > long[k - 1].length)
       && long.every((x) => x.endsWith("на учёт.")), "a long one in at most three pieces, each ending where it ends");
    const A = { ru: "Тут пицца и паста.", en: "Here there is pizza and pasta.", words: [w("тут", "here"), w("пицца", "pizza"), w("паста", "pasta")] };
    const B = { ru: "Да тут пицца.", en: "Yes, there is pizza here.", words: [w("да", "yes"), w("тут", "here"), w("пицца", "pizza")] };
    const sd = sentenceDrive([A, B], { repeat: "full" });
    const sm = sd.filter((s) => s.t === "mark");
    {
      const light = sentenceDrive([A, B]);
      const said = (list, text) => list.filter((s) => s.t === "ru" && s.text.includes(text)).length;
      ok(said(light, "пицца") <= said(sd, "пицца") * 0.6, "light repetition: a word of a sentence is said far fewer times",
         `${said(light, "пицца")} against ${said(sd, "пицца")}`);
      ok(light.filter((s) => s.t === "mark" && s.item.ru === B.ru && !s.preview).length >= 2, "…and each sentence is still asked whole, and at the end");
    }
    ok(sm[0].preview && sd[sd.indexOf(sm[0]) + 1].text === A.ru, "a sentence is heard whole before anything is asked");
    ok(sm.filter((m) => m.first && m.item.kind === "word").map((m) => m.item.ru).join() === "тут,пицца,паста,да",
       "only the sentences' own words are taught, each once");
    ok(sm.filter((m) => m.build).every((m) => A.ru.endsWith(m.item.ru.slice(1)) || B.ru.endsWith(m.item.ru.slice(1))), "the pieces are the sentence's own ending");
    const wholeB = sm.filter((m) => m.item.ru === B.ru && !m.preview).length;
    ok(wholeB >= 3 && sm.filter((m) => m.item.ru === A.ru && !m.preview).length >= 3,
       "each sentence is asked whole, again after the one before it, and at the end");
    ok(sm.every((m) => m.label), "every mark says which sentence it is working on");
    // Over the cap, the commonest words are the ones taught, a word asked for before any.
    const many = { ru: "Один два три четыре пять шесть.", en: "x", words: ["один", "два", "три", "четыре", "пять", "шесть"]
      .map((r, k) => ({ ...w(r, r), rank: 10 - k, want: k === 0 })) };
    const taughtNow = sentenceDrive([many]).filter((s) => s.t === "mark" && s.first && s.item.kind === "word").map((m) => m.item.ru);
    ok(taughtNow.length === DRIVE_NEW_WORDS && taughtNow.join() === "один,четыре,пять,шесть",
       "a sentence teaches its commonest few words, in its own order");
    ok(sentenceDrive([A], { has: () => false }).every((s) => !s.build), "a piece with no recording is left out");
    // Feedback: the pauses a learner answers in Russian say what the answer is.
    const answered = sd.filter((s) => s.t === "gap" && s.answer);
    ok(answered.length > 0 && sd.every((s, k) => !(s.t === "gap" && s.answer) || (sd[k + 1].t === "ru" && sd[k + 1].text === s.answer)
       || sd[k - 1].text === s.answer), "an answered pause carries its answer: the Russian said next, or the piece just heard");
    ok(sc.some((s) => s.t === "gap" && s.answer) && driveScript([numbers], { direction: "hear" }).every((s) => !s.answer),
       "…in a word episode too, and never where the answer is English");
    ok(sm.every((m) => m.of === A.ru || m.of === B.ru), "every mark names the sentence it works towards");
    for (const [said, cmd] of [["remove", "remove"], ["skip", "next"], ["feedback", "feedback"], ["I don't know", "answer"],
                               ["slow down", "slower"], ["дальше", "next"], ["ещё раз", "again"], ["убери", "remove"]]) {
      ok((parseCommand(said) || {}).cmd === cmd, `"${said}" is ${cmd}`);
    }
    ok(parseCommand("ещё раз", "again ещё раз") === null && parseCommand("дальше", "further да́льше") === null,
       "a command the answer itself contains is the answer");
    ok(COMMANDS.every((c) => c.does && c.say.length && /^[a-z]/.test(c.say[0])), "every command has a line for the list and an English way first");
    // Heard by a recogniser following Russian while Feedback waits (2026-12-04).
    for (const [said, cmd] of [["скип", "next"], ["бэк", "back"], ["ансер", "answer"], ["фидбэк", "feedback"],
                               ["next chapter", "nextLesson"]]) {
      ok((parseCommand(said) || {}).cmd === cmd, `"${said}" is ${cmd}`);
    }
    // The task said before it: an example, a repeat, a translation (2026-12-04).
    ok(taskOf(sm.find((m) => m.preview)) === "example" && taskOf(sm.find((m) => m.build)) === "repeat"
       && taskOf(sm.find((m) => !m.preview && !m.build)) === "translate" && taskOf({ t: "gap" }) === null
       && Object.values(TASK_CUES).every((c) => /^[A-Z][a-z]+$/.test(c)), "every mark names its task, said in one English word");
    const cut = sentenceParts(new Array(13).fill(0)).map((x) => x.length);
    ok(DRIVE_NEW_WORDS <= 4 && cut.every((n) => n >= 3 && n <= 4) && cut.reduce((a, b) => a + b, 0) === 13, "a few sentences a drive");
    ok(buildable("Да тут пицца.") && !buildable("Да.") && !buildable(new Array(14).fill("слово").join(" ")), "a target is a short sentence");
    const texts = driveTexts(DATA);
    ok(texts.length > 300 && texts.every((x) => /\s/.test(x.ru)) && texts.some((x) => x.unit === null) && texts.some((x) => x.unit),
       "the pieces to record: every video line's, and the film's lines");
  }
  ok(sc.find((s) => s.t === "gap").ms === DRIVE_BETWEEN && sc.filter((s) => s.t === "gap").some((s) => s.ms === DRIVE_GAP.word),
     "and a word's pause is that value");
  ok(marks.some((m) => m.item.kind === "sentence"), "a group closes on a sentence that uses it");
  const hear = driveScript([numbers], { direction: "hear" });
  const hm = hear.findIndex((s) => s.t === "mark");
  ok(hear[hm + 1].t === "ru" && hear[hm + 3].t === "en", "Understand it: the Russian first, the English after the pause");
  ok(driveScript([numbers], { twice: false, names: false, sentences: false }).filter((s) => s.t === "ru").length
     < sc.filter((s) => s.t === "ru").length, "the options take things out");
  ok(driveLength(driveScript([numbers], { pause: "long" })) > driveLength(driveScript([numbers], { pause: "short" })),
     "a longer pause is a longer drive");

  // The playlist: the real course's groups, cut into episodes.
  const course = [];
  STAGES.forEach((s, k) => [s.core].concat(s.branches).forEach((u) => (u.gr || []).forEach(([name, , ws]) =>
    course.push({ name, chapter: k + 1, idxs: ws, items: ws.map((i) => w(L[i].b, "x")) }))));
  const eps = buildEpisodes(course);
  // Chapter by chapter (2026-11-10): an episode never straddles two, every
  // chapter has at least one, and the parts of a chapter are numbered.
  ok(eps.every((e) => e.groups.every((g) => g.chapter === e.chapter)), "an episode is one chapter's words");
  ok(new Set(eps.map((e) => e.chapter)).size === STAGES.length, "every chapter has an episode");
  ok(eps.every((e, k) => k === 0 || e.chapter >= eps[k - 1].chapter), "they follow the chapters, simplest first");
  ok(eps[0].chapter === 1 && eps[eps.length - 1].chapter === STAGES.length, "from chapter 1 to the last");
  ok(eps.every((e) => e.part >= 1 && e.part <= e.parts && e.id === eps.indexOf(e) + 1), "parts are numbered within a chapter");
  const placed = eps.flatMap((e) => e.groups.flatMap((g) => g.items)).length;
  ok(placed === course.reduce((s, g) => s + g.items.length, 0), "every word of the course is in one episode");
  ok(eps.every((e) => e.groups.every((g) => g.items.length >= 2 || e.groups.length === 1)),
     "no group of one word stands alone");
  const sizes = eps.map((e) => e.words);
  ok(sizes.every((n) => n <= 2 * EPISODE_WORDS), "no episode is twice the size asked for", sizes.join(","));
  ok(eps.every((e) => e.title && e.title.length < 80), "each has a name from its groups", eps[0].title);

  // Spoken commands (2026-11-10): the word, or a phrase ending on it; never a
  // Russian answer the English engine has misheard.
  ok(parseCommand("repeat").cmd === "repeat" && parseCommand("okay repeat").cmd === "repeat", "a command, alone or at the end");
  ok(parseCommand("Pause.").cmd === "pause" && parseCommand("say it again").cmd === "again", "punctuation and phrases");
  ok(parseCommand("go back").cmd === "back" && parseCommand("carry on").cmd === "continue", "the longer phrases win");
  // "next lesson" is its own command (the owner, 2026-12-03), and "next" alone is still the next item.
  ok(parseCommand("next lesson").cmd === "nextLesson" && parseCommand("okay, skip this lesson").cmd === "nextLesson"
     && parseCommand("следующий урок").cmd === "nextLesson", "\"next lesson\" moves on a whole lesson");
  ok(parseCommand("next").cmd === "next" && parseCommand("skip").cmd === "next", "\"next\" alone is still the next item");
  ok(parseCommand("genitive").cmd === "focus" && parseCommand("genitive").id === "genitive", "a case is a focus");
  ok(parseCommand("past tense").id === "past" && parseCommand("imperative").id === "imperative", "a tense is a focus");
  ok(parseCommand("mama") === null && parseCommand("") === null && parseCommand("backpack") === null,
     "a non-command, nothing, or a word that only contains one is nothing");
  ok(COMMANDS.concat(FOCUS).every((c) => c.say.every((s) => parseCommand(s) !== null)), "every way of saying one parses");
  ok(parseCommand("to repeat", "to repeat") === null && parseCommand("back", "back, backwards") === null,
     "the item's own English said into the pause is an answer, not a command");
  ok(parseCommand("pause", "to repeat").cmd === "pause", "…and any other command still is");

  // A word's tables as a drive: a verb its tenses with their pronouns, a noun
  // its cases, a cell asked in English then said in Russian.
  const verb = L.find((x) => x.b === "читать");
  const vs = focusScript(verb);
  const vm = vs.filter((s) => s.t === "mark");
  ok(vs.filter((s) => s.t === "group").map((s) => s.name).join(",") === "Present,Past,Imperative",
     "a verb's three tables, each announced", vs.filter((s) => s.t === "group").map((s) => s.name).join(","));
  ok(vm.some((m) => m.item.en === "she" && m.item.ru === "она чита́ла"), "a past form carries its pronoun");
  ok(vm.some((m) => m.item.en === "you, plural" && m.item.ru === "чита́йте"), "an imperative stands alone");
  ok(vm.every((m) => m.focus && m.item.b === "читать"), "every item is the word's own");
  vs.forEach((s, k) => { if (s.t === "mark") ok(vs[k + 1].t === "en" && vs[k + 2].t === "gap" && vs[k + 3].t === "ru", "English, pause, Russian"); });
  ok(focusScript(verb, { only: "past" }).filter((s) => s.t === "group").length === 1, "narrowed to one tense");
  ok(focusTables(verb, "genitive").length === 0, "a verb has no genitive");
  const perf = L.find((x) => x.b === "сказать");
  ok(focusScript(perf, { only: "future" }).find((s) => s.t === "group").name === "Future", "a perfective's personal forms are its future");
  const noun = L.find((x) => x.b === "книга");
  const ns = focusScript(noun);
  const nm = ns.filter((s) => s.t === "mark");
  ok(nm.some((m) => m.item.en === "genitive, plural" && m.item.ru === "кни́г"), "a noun's cell is case and number");
  ok(focusScript(noun, { only: "dative" }).filter((s) => s.t === "mark").length === 2, "one case is its two numbers");
  ok(focusTables(noun, "past").length === 0, "a noun has no past");
  ok(focusScript({ b: "вчера", p: "adverb", t: [] }).length === 0, "an indeclinable has nothing to play");
}

group("tester reports, 2026-10-15");
{
  const { forVoice, rebuyLadder, clipId } = await import("../tools/build_word_audio.mjs");
  const { lexiconSpellings } = await import("../tools/build_form_audio.mjs");
  // «бар.» was read as «барона»; units after a number are read as words, rightly.
  ok(forVoice("Мы решили пойти в бар.").said === "Мы решили пойти в бар", "«бар.» loses the stop it was misread through");
  ok(!forVoice("Это 5 кг.").fixed, "a unit after a number keeps its stop");
  // A double space bought a 1.3 s pause after «ты».
  ok(forVoice("я знаю,  ты знаешь").said === "я знаю, ты знаешь", "one space between words, never two");
  ok(DATA.units.every((u) => !u.g || (u.g.examples || []).every(([ru]) => !/\s{2}/.test(ru))),
     "no grammar card example carries a double space");
  // A flagged sentence that already ends on its stop is not bought as «…..».
  ok(rebuyLadder("Я знаю.", null, { verdicts: [] }, clipId("Я знаю.")).length === 0,
     "a sentence's stop is not doubled to make a new rendering");
  // «Всё хорошо.» was the one example of «все» "everybody".
  const yoOff = [];
  for (const w of DATA.lemmas) {
    const forms = new Set([w.b, w.w].concat((w.t || []).flatMap((t) => t.rows.flatMap((r) => r.slice(1).flat()))).filter(Boolean));
    if ([...forms].some((f) => /ё/i.test(f))) continue;
    const keys = new Set([...forms].map(fold));
    for (const ex of w.x || []) {
      const toks = (ex.ru.match(/[А-Яа-яЁё́]+/g) || []).filter((t) => keys.has(fold(t)));
      if (toks.length && toks.every((t) => /ё/i.test(t))) yoOff.push(`${w.b}: ${ex.ru}`);
    }
  }
  ok(yoOff.length === 0, "no example shows a word through a ё the word does not have", yoOff.slice(0, 3).join(" · "));
  // «полку́» (regiment) was bought from «полку», which the voice read as «по́лку» (shelf).
  ok(ambiguousSpellings(lexiconSpellings(DATA)).has("полку"),
     "a spelling two dictionary words stress differently is caught", "полку");
  /* Aimed, not sampled (§23): Military's first lesson teaches «а́рмия» and
     «фронт», which share «Красная А́рмия наступа́ла на все́х фро́нта́х.», and the
     quiz's production slots were drawn side by side — 13 quizzes in 2,000
     gapped it twice before the fix, which the lesson sweep above met about
     one run in five. */
  const mil = UN.find((u) => u.id === "military");
  let twice = 0;
  for (let k = 0; mil && k < 1500; k++) {
    const gaps = Q.quizSteps(mil, 0).filter((q) => q.kind === "cloze" && q.reveal).map((q) => fold(q.reveal));
    if (new Set(gaps).size < gaps.length) twice++;
  }
  ok(mil && twice === 0, "two words sharing a sentence never both gap it in one quiz", String(twice));
}

group("one word does not take over the course, 2026-10-20");
{
  // "this" asked «этот» and marked «эта», «это», «эти» wrong.
  const eto = L.findIndex((w) => w.b === "этот");
  const big = L.findIndex((w) => w.b === "большой");
  const typed = (i) => Q.present({ t: "type", i, pool: [i] });
  ok(["эта", "это", "эти"].every((f) => typed(eto).alts.includes(f)), "«этот» typed for \"this\" accepts its other forms",
     JSON.stringify(typed(eto).alts));
  ok(["большая", "большое", "большие"].every((f) => typed(big).alts.includes(f)), "an adjective accepts every gender");
  const kniga = L.findIndex((w) => w.b === "книга");
  ok(!typed(kniga).alts.includes("книги"), "a noun's plural is not \"book\"");
  // Nor «это» offered as a wrong answer to "this".
  let bad = 0;
  for (let k = 0; k < 300; k++) {
    const c = Q.present({ t: "choose-ru", i: eto, pool: UN.flatMap((u) => u.w) });
    if (c.options.some((o) => !o.right && ["это", "эта", "эти"].includes(fold(o.label)))) bad++;
  }
  ok(bad === 0, "no wrong option is one of the answer's own forms", String(bad));
  /* A word due and weak, answered wrong in one lesson, does not lead the next
     lesson that day: it led every lesson, 183 of a learner's (tools/
     audit_targets.mjs). Aimed: chapter 3's lessons, where «этот» is a review. */
  const now = Date.now();
  const card = (lastAt) => ({ [L[eto].b]: { recognise: { state: 2, s: 0.5, d: 9, reps: 12, lapses: 6, lastAt, dueAt: now + 60000 } } });
  let today = 0, yesterday = 0, lessons = 0;
  for (const u of [STAGES[2].core].concat(STAGES[2].branches)) {
    for (let i = 0; i < lessonCount(u); i++) {
      lessons++;
      if (Q.quizSteps(u, i, [eto], card(now - 1000)).some((q) => q.i === eto)) today++;
      if (Q.quizSteps(u, i, [eto], card(now - 2 * 86400000)).some((q) => q.i === eto)) yesterday++;
    }
  }
  ok(yesterday > lessons / 2, "a due word not yet seen today is reviewed", `${yesterday} of ${lessons}`);
  ok(today === 0, "a word answered today is not the review again", `${today} of ${lessons}`);
}

/* The Drills button on the back of a flashcard (2026-10-31): every way the
   app can ask about one word, read off the word, and every run aimed at it. */
group("drills for one word, 2026-10-31");
{
  const ids = WORD_DRILLS.map((d) => d.id);
  ok(new Set(ids).size === ids.length, "every word drill has its own id");
  ok(DRILL_TYPES.every((d) => ids.includes(d.id) || ["stress", "mixed", "quirks"].includes(d.id)) && !ids.includes("stress"),
     "every grammar drill but Stress is a word drill too (the owner, 2026-10-31)");
  ok(WORD_DRILLS.every((d) => d.skills.every((s) => SK.isSkill(s))), "a drill names only real skills");
  ok(ids[0] === "meaning" && ids[ids.length - 1] === "say", "meaning first, the mouth last");

  const byBare = (b) => L.findIndex((w) => w.b === b);
  const kniga = byBare("книга"), chitat = byBare("читать"), novy = byBare("новый"), v = byBare("в");
  const has = (i) => Q.wordDrills(i).map((d) => d.id);
  ok(has(kniga).includes("cases") && has(kniga).includes("agreement")
     && !has(kniga).includes("conjugation") && !has(kniga).includes("aspect"),
     "a noun has cases and agreement, no conjugation or aspect", has(kniga).join(" "));
  ok(has(chitat).includes("conjugation") && has(chitat).includes("aspect") && !has(chitat).includes("cases"),
     "a verb has conjugation and its aspect pair, no cases", has(chitat).join(" "));
  ok(has(novy).includes("agreement") && !has(novy).includes("cases"), "an adjective has agreement", has(novy).join(" "));
  ok(has(v).join(" ") === "meaning sentence", "a preposition has its meaning and its sentences and nothing else", has(v).join(" "));

  // Meaning: recognition before production, and a preposition's run is still four.
  const meaning = Q.wordDrill(kniga, "meaning");
  ok(meaning.map((q) => q.kind).join(" ") === "choose-en listen choose-ru type",
     "Meaning asks the meaning, the sound, the Russian, then writing it", meaning.map((q) => q.kind).join(" "));
  ok(meaning.every((q) => q.i === kniga), "…every one about the word");

  // In a sentence: distinct sentences, every one containing the word.
  const sent = Q.wordDrill(kniga, "sentence");
  const sentOf = (q) => (q.kind === "cloze" ? q.reveal : q.target);
  ok(sent.length >= 3 && sent.length <= WORD_DRILL_N, "a common word has sentences to be met in", String(sent.length));
  ok(new Set(sent.map((q) => fold(sentOf(q)))).size === sent.length, "no sentence twice");
  ok(sent.every((q) => sentenceLemmas(sentOf(q), IX).includes(kniga)), "every sentence uses the word");
  ok(sent.filter((q) => q.kind === "cloze").length <= WORD_SENTENCE_MIX.cloze
     && sent.filter((q) => q.kind === "hear").length <= WORD_SENTENCE_MIX.hear
     && sent.filter((q) => q.kind === "say").length <= WORD_SENTENCE_MIX.say, "gap-fills, then heard, then said, each capped");
  const kinds = sent.map((q) => q.kind);
  ok(kinds.join(" ") === kinds.slice().sort((a, b) => ["cloze", "hear", "say"].indexOf(a) - ["cloze", "hear", "say"].indexOf(b)).join(" "),
     "read before heard before said");

  // A noun's agreement drill: the adjectives the corpus puts beside it, agreeing with it.
  const agree = Q.wordDrill(kniga, "agreement");
  const nounForms = new Set(Q.present({ t: "type", i: kniga, pool: [kniga] }).alts.concat([fold(L[kniga].b)]));
  const formsOfNoun = new Set();
  for (const t of L[kniga].t || []) for (const r of t.rows) for (const c of r.slice(1)) for (const f of c || []) formsOfNoun.add(fold(f));
  ok(agree.length >= 4 && agree.every((q) => q.kind === "agreement" && formsOfNoun.has(fold(q.prompt.replace(/^___\s*/, "")))),
     "a noun's agreement questions all stand an adjective beside this noun", agree.map((q) => q.prompt).join(" · "));
  ok(agree.every((q) => L[q.i] && L[q.i].p === "adjective"), "…and grade the adjective whose form is written");
  void nounForms;

  // The grammar drills with a pool of one are every question about it, none twice.
  const cases = Q.wordDrill(kniga, "cases");
  ok(cases.length >= 6 && cases.every((q) => q.i === kniga && q.typed), "a noun's cases drill writes its own forms", String(cases.length));
  ok(new Set(cases.map(Q.drillKey)).size === cases.length, "…no cell twice");
  const chosen = Q.wordDrill(kniga, "cases", { typed: false });
  ok(chosen.length >= 6 && chosen.every((q) => q.options && q.options.length === 4), "…or chooses them, four options each");
  const aspect = Q.wordDrill(chitat, "aspect");
  ok(aspect.length >= 1 && aspect.every((q) => q.i === chitat), "a verb's aspect drill asks for its partner");
  const say = Q.wordDrill(byBare("спасибо"), "say");
  ok(say.length === 1 && say[0].kind === "buildup" && say[0].assess === true && say[0].i === byBare("спасибо"),
     "Say it is the word built from its end, then said and assessed");
  ok(!has(byBare("дом")).includes("say"), "a short word is not built");
  ok(Q.wordDrill(kniga, "conjugation").length === 0 && Q.wordDrill(-1, "meaning").length === 0,
     "a drill a word has not got, or a word there is not, is no questions");

  /* Over the course: every word has drills, every drill listed fills, every
     question has a view and is aimed at the word. Every third word, for time. */
  const sweep = [...new Set(UN.flatMap((u) => u.w))].filter((_, k) => k % 3 === 0);
  const faults = [];
  for (const i of sweep) {
    const ds = Q.wordDrills(i);
    if (!ds.some((d) => d.id === "meaning")) faults.push(`${L[i].b}: no Meaning`);
    for (const d of ds) {
      const qs = Q.wordDrill(i, d.id);
      if (!qs.length) { faults.push(`${L[i].b} ${d.id}: listed, empty`); continue; }
      if (qs.length > WORD_DRILL_N && d.id !== "whole") faults.push(`${L[i].b} ${d.id}: ${qs.length} questions`);
      // A sentence question is its sentence (drillKey reads a hear's empty
      // prompt and no options, so every hear would key alike); a grammar
      // drill's is what it shows, asks and answers.
      const keyOf = d.id === "sentence" ? (q) => fold(sentOf(q)) : Q.drillKey;
      if (new Set(qs.map(keyOf)).size !== qs.length) faults.push(`${L[i].b} ${d.id}: a question twice`);
      for (const q of qs) {
        if (!(q.kind in SK.SKILL_OF_KIND)) faults.push(`${L[i].b} ${d.id}: kind ${q.kind}`);
        if (!(answerable(q) || q.kind === "buildup")) faults.push(`${L[i].b} ${d.id}: unanswerable ${q.kind}`);
        const aimed = d.id === "agreement" ? (L[q.i] && L[q.i].p === "adjective")
          : d.id === "sentence" ? sentenceLemmas(sentOf(q), IX).includes(i)
          : q.i === i;
        if (!aimed) faults.push(`${L[i].b} ${d.id}: ${q.kind} about ${q.i}`);
      }
    }
  }
  ok(!faults.length, `every word's drills fill and aim at the word (${sweep.length} words)`, faults.slice(0, 6).join("; "));
}

/* One direction ahead of the other (core/lean.js, 2026-10-31). */
group("one direction ahead of the other, 2026-10-31");
{
  const now = Date.now(), DAYMS = 86400000;
  const card = (s, reps) => ({ dueAt: now + 30 * DAYMS, lastAt: now - DAYMS, s, d: 5, state: 2, steps: 0, reps, lapses: 0 });
  // n words met from the Russian side (ru2en stability s), the other side unasked.
  const oneSided = (n, s = 20, reps = 6) => {
    const seen = {};
    for (let k = 0; k < n; k++) seen["w" + k] = { recognise: card(s, reps), ru2en: card(s, reps) };
    return seen;
  };
  const level = (n) => {
    const seen = {};
    for (let k = 0; k < n; k++) seen["w" + k] = { recognise: card(20, 6), ru2en: card(20, 3), en2ru: card(18, 3) };
    return seen;
  };
  const rank = () => 500;
  ok(leanOf(oneSided(30), rank).behind === "en2ru", "thirty words met from the Russian only: English → Russian is behind",
     JSON.stringify(leanOf(oneSided(30), rank)));
  ok(leanOf(oneSided(LEAN_MIN_WORDS - 1), rank).behind === null, "fewer words than the floor say nothing");
  ok(leanOf(level(40), rank).behind === null, "two sides level: no lean", JSON.stringify(leanOf(level(40), rank)));
  /* A few words leaning hard do not carry the verdict: 40 level words and 8
     one-sided ones is a gap on a fifth of the words, under LEAN_SHARE. */
  const mixed = { ...level(40), ...Object.fromEntries(Object.entries(oneSided(8, 300, 30)).map(([k, v]) => ["x" + k, v])) };
  ok(leanOf(mixed, rank).behind === null, "a handful of lopsided words is not a habit", JSON.stringify(leanOf(mixed, rank)));
  // …and the trimming: the most extreme tenth at each end does not move the mean.
  const seen = leanOf(oneSided(30), rank);
  ok(seen.gap >= LEAN_GAP && seen.share >= LEAN_SHARE, "the lean reports its gap and its share", JSON.stringify(seen));
  // The other way round.
  const eng = {};
  for (let k = 0; k < 30; k++) eng["e" + k] = { recognise: card(20, 6), en2ru: card(20, 6) };
  ok(leanOf(eng, rank).behind === "ru2en", "met from the English only: Russian → English is behind");

  // The nudge: quiet unless the behind front is not ticked, and not again for days.
  const n1 = leanNudge({ seen: oneSided(30), rankOf: rank, fronts: ["recognise"], nudged: null, now });
  ok(n1 && n1.skill === "en2ru" && n1.front === "produce", "the nudge names the skill behind and the front that practises it");
  ok(leanNudge({ seen: oneSided(30), rankOf: rank, fronts: ["recognise", "produce"], now }) === null,
     "both fronts ticked: nothing to say");
  ok(leanNudge({ seen: oneSided(30), rankOf: rank, fronts: ["produce"], now }) === null,
     "the behind front alone ticked: nothing to say");
  const today = S.dayOf(now);
  ok(leanNudge({ seen: oneSided(30), rankOf: rank, fronts: ["recognise"], nudged: { day: today, skill: "en2ru" }, now }) !== null,
     "shown through the day it appeared");
  ok(leanNudge({ seen: oneSided(30), rankOf: rank, fronts: ["recognise"], nudged: { day: today - 1, skill: "en2ru" }, now }) === null,
     "quiet the day after");
  ok(leanNudge({ seen: oneSided(30), rankOf: rank, fronts: ["recognise"], nudged: { day: today - LEAN_EVERY_DAYS, skill: "en2ru" }, now }) !== null,
     `back after ${LEAN_EVERY_DAYS} days`);
  ok(leanNudge({ seen: oneSided(30), rankOf: rank, fronts: ["recognise"], nudged: { day: today - 1, skill: "ru2en" }, now }) !== null,
     "a nudge the other way does not silence this one");
}

group("the partial hint, 2026-11-06");
{
  // A form starts at its root, then one letter more a press.
  const steps = hintSteps("зна́ешь", { base: "знать" });
  ok(steps[0] === 3 && steps[steps.length - 1] === 6, "a conjugated form opens on its root", JSON.stringify(steps));
  ok(hintMask("зна́ешь", 3) === "зна́___", "the stress mark rides on its vowel and the rest is blank", hintMask("зна́ешь", 3));
  ok(hintMask("зна́ешь", 4) === "зна́е__", "each press shows one letter more");
  // The root never gives away all but the last letter on its own.
  ok(hintSteps("книга", { base: "книга" })[0] === 3, "a form that is its dictionary form stops two short");
  // Without a word behind it, one letter at a time.
  ok(hintSteps("free").join() === "1,2,3,4" && hintMask("free", 1) === "f___", "a meaning goes a letter at a time");
  ok(hintMask("to read", 2) === "to ____", "spaces keep the shape of the answer");
  // A sentence a word at a time, punctuation kept.
  const s = "Я не знаю, где он живёт.";
  ok(hintMode(s) === "words" && hintSteps(s).length === 6, "a sentence goes a word at a time");
  ok(hintMask(s, 3) === "Я не знаю, ___ __ _____.", "unrevealed words are blanks of their length", hintMask(s, 3));
  // Which questions offer one, and what they give away.
  const typedQ = { kind: "conjugation", typed: true, target: "зна́ешь", i: 0 };
  const fake = [{ b: "знать" }];
  ok(partialFor(typedQ, fake).base === "знать", "a written form drill starts from the word's root");
  ok(partialFor({ kind: "choose-en", options: [{ label: "book", right: true }, { label: "x" }], i: 0 }, fake).answer === "book",
     "a chosen question gives away its right option");
  ok(partialFor({ kind: "type", target: "книга", i: 0 }, fake).base === undefined, "a word to produce has no root to start from");
  ok(partialFor({ kind: "stress", options: [{ label: "ру́ки", right: true }] }, fake) === null, "stress: the letters are the answer's in every option");
  ok(partialFor({ kind: "match", pairs: [] }, fake) === null, "a match has no single answer");

  // The quiz's review slot never takes a word set aside (native data.js lowPriority).
  const unitOf = UN.find((u) => STAGES.findIndex((st) => st.core === u || st.branches.includes(u)) >= 2);
  const reviewed = new Set();
  for (let r = 0; r < 40; r++) for (const q of Q.quizSteps(unitOf, 0)) if (q.review && typeof q.i === "number") reviewed.add(q.i);
  ok(reviewed.size > 0, "the quiz has a review slot to test", unitOf && unitOf.id);
  let leaked = 0;
  for (let r = 0; r < 40; r++) {
    for (const q of Q.quizSteps(unitOf, 0, [], undefined, undefined, reviewed)) if (q.review && reviewed.has(q.i)) leaked++;
  }
  ok(leaked === 0, "a word set aside is never the review slot's word", `${leaked} leaked`);
}

group("the grammar reference, in teaching order, 2026-11-06");
{
  // Each topic names the unit that first teaches it; the list runs in the
  // order of those units' chapters, as the courses order the grammar.
  const chapterOf = (id) => STAGES.findIndex((s) => s.core.id === id || s.branches.some((b) => b.id === id)) + 1;
  const chapters = TOPICS.filter((t) => t.from).map((t) => [t.id, chapterOf(t.from)]);
  ok(chapters.every(([, n]) => n > 0), "every topic's unit is on the route", JSON.stringify(chapters));
  ok(chapters.every(([, n], k) => !k || n >= chapters[k - 1][1]), "the topics run in the order they are taught",
     chapters.map(([id, n]) => `${id}:${n}`).join(" "));
  // The cases in the order courses teach them, prepositional first.
  const cases = TOPICS.find((t) => t.id === "cases").sections.filter((s) => s.page).map((s) => s.heading);
  ok(cases.join() === "Nominative,Prepositional,Accusative,Genitive,Dative,Instrumental", "the cases in teaching order", cases.join());
  // Every case is shown on real words and with a pair that turns on it.
  const pages = TOPICS.find((t) => t.id === "cases").sections.filter((s) => s.page && s.heading !== "Nominative");
  ok(pages.every((s) => (s.table || (s.tables || [])[0]) && (s.table || s.tables[0]).rows.some((r) => /\|/.test(String(r[2])) || /[а-яё]/i.test(String(r[1])))),
     "every case page has a table of real nouns");
  ok(pages.every((s) => (s.contrast || []).length), "every case page has a contrast");
  // A contrast is only worth drawing where its lines differ in some word.
  let flat = 0;
  for (const t of TOPICS) for (const s of t.sections) for (const c of s.contrast || []) {
    const sets = c.lines.map(([ru]) => new Set((ru.match(/[\p{L}̀́-]+/gu) || []).map((w) => fold(w))));
    const differ = sets.some((a, i) => [...a].some((w) => sets.every((b, j) => j === i || !b.has(w))));
    if (!differ && !/question/.test(c.lines.map((l) => l[2]).join(" "))) flat++;
  }
  ok(flat === 0, "every contrast differs in a word, or is a question said with the voice", `${flat} flat`);
  // The facts' links still land on sections that exist.
  ok(Object.values(FACT_REFS).every(([topic, heading]) => {
    const t = TOPICS.find((x) => x.id === topic);
    return t && t.sections.some((s) => s.heading === heading);
  }), "every fact links to a section that exists");
}

group("a word that will not stick, and a review with no end, 2026-11-06");
{
  const now = Date.now(), today = S.dayOf(now);
  // Nine misses in a row count; the tenth rests the word.
  let rest = {};
  for (let k = 1; k < STUCK_AT; k++) rest = noteAnswer(rest, "дом", 1, now).rest;
  ok(rest["дом"].run === STUCK_AT - 1 && !isResting(rest, "дом", now), "misses are counted, the word still in play");
  const r = noteAnswer(rest, "дом", 1, now);
  ok(r.rested && r.rest["дом"].until === today + REST_DAYS && isResting(r.rest, "дом", now),
     "the tenth Again in a row rests it", JSON.stringify(r.rest));
  ok(!isResting(r.rest, "дом", now + REST_DAYS * S.DAY), "and it is back when its days are up");
  // Any other answer breaks the run.
  ok(noteAnswer({ "дом": { run: 7 } }, "дом", 2, now).rest["дом"] === undefined, "a Hard breaks the run");
  // A rest that has run its course is dropped, and the count starts again.
  const old = { "дом": { until: today - 1 }, "кот": { until: today + 2 } };
  const after = noteAnswer(old, "дом", 1, now).rest;
  ok(after["дом"].run === 1 && after["кот"].until === today + 2, "a finished rest starts a new count", JSON.stringify(after));
  // The gap grows, and stops growing.
  ok([1, 2, 3, 4, 9].map((n) => againGap(n, 3)).join() === "3,6,9,12,12", "an Again comes back later each miss");

  // Past the goal, once the met cards are answered today, new words carry on.
  const seen = { "дом": { recognise: { state: 2, s: 5, d: 5, reps: 3, lapses: 0, steps: 0, lastAt: now - 60000, dueAt: now + 5 * S.DAY } } };
  const plain = goalSession({ seen, words: ["дом"], now, owed: 0, beyond: true });
  ok(plain.items.length === 0, "without new words to hand, a review past the goal has nothing");
  const more = goalSession({ seen, words: ["дом"], now, owed: 0, beyond: true, next: ["кот", "дом", "сад"] });
  ok(more.items.map((x) => x.word).join() === "кот,сад" && more.items.every((x) => x.kind === "new"),
     "…with them, it goes on in their order, never a card answered today", more.items.map((x) => x.word).join());
  const inside = goalSession({ seen, words: ["дом"], now, owed: 5, next: ["кот"] });
  ok(!inside.items.some((x) => x.word === "кот"), "inside the goal, new words keep to the day's ration");
}

group("a written question can show four choices");
{
  // The hybrid (the owner, 2026-11-29): written first, choices on request,
  // built from the written question itself (choicesFor).
  let made = 0, bad = [];
  for (const type of ["cases", "agreement", "conjugation", "aspect"]) {
    for (const q of Q.drillQuestions(type, 40, null, null, true)) {
      if (!q.typed) continue;
      const c = Q.choicesFor(q);
      if (!c) continue;
      made++;
      const labels = c.map((o) => fold(o.label));
      const right = c.filter((o) => o.right);
      const alts = new Set(q.alts || []);
      if (c.length !== 4 || new Set(labels).size !== 4) bad.push(`${type} ${q.prompt}: not four distinct`);
      else if (right.length !== 1 || fold(right[0].label) !== fold(q.target)) bad.push(`${type} ${q.prompt}: right is not the answer`);
      else if (c.some((o) => !o.right && alts.has(fold(o.label)))) bad.push(`${type} ${q.prompt}: a wrong option is a right answer`);
      else if (q.i !== undefined && c.some((o) => !o.right && fold(o.label) === fold(L[q.i].w))) bad.push(`${type} ${q.prompt}: offers the headword`);
    }
  }
  ok(made > 60, "most written drill questions have choices to offer", String(made));
  ok(bad.length === 0, "four distinct options, one right, never another right answer or the headword", bad.slice(0, 3).join("; "));
  ok(Q.choicesFor({ kind: "cases", options: [] }) === null, "a chosen question has none to add");
}
console.log("\n" + checks + " checks · " +
            (failures ? failures + " FAILED" : "all passed"));
process.exit(failures ? 1 : 0);
