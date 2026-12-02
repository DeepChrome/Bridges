/* Drive mode (the owner, 2026-10-15: *"a drive mode feature where it plays
 * audio russian lessons… Perhaps learn russian podcast or something?"*): a
 * hands-free audio lesson, built the way Pimsleur builds one, because that is
 * the method designed for a listener who cannot look at a screen.
 *
 *   - **Prompt, pause, answer.** The English is read, then a silence long
 *     enough to say the Russian aloud, then the Russian. The pause is the
 *     exercise: recall before the answer, out loud — production (§30j).
 *   - **Twice on first meeting** — the Russian again after a beat, to repeat.
 *   - **Graduated recall**, inside one sitting.
 *
 * **In clusters, never a pile** (the owner, the same evening: *"it should have
 * different clusters of words that are similar so it's not just a bunch of
 * random ass words"*). A drive is a run of the course's own named groups
 * (`u.gr`, §30bi: Seasons, Greetings, Parents and children): each group is
 * announced, its words taught in its own order, each recalled two words on,
 * then the whole group recalled once and a sentence or two that use it. The
 * next group opens by recalling a couple of the last one's words, so the
 * spacing crosses clusters without mixing them.
 *
 * Pure: groups in, segments out; the screen plays them. Nothing is graded and
 * nothing enters the scheduler (§30z).
 */

// Time to say it, ms. Raised 30 % from 2.6 / 4.2 s on 2026-11-11 (the owner:
// "increase the pause between words by 30%").
// …and 15 % again, with more air after an item, on 2026-11-30 ("a little bit
// slower, a little more repetition").
export const DRIVE_GAP = { word: 3900, sentence: 6300 };
export const DRIVE_REPEAT_GAP = 1400;                       // between the two readings
export const DRIVE_BETWEEN = 1300;                          // after an item
export const DRIVE_RECALL = [2, 5];                         // a word comes back this many words on, twice ("full")
/* **How much is said again** (the owner, the evening of 2026-11-30, after the
   morning's "a little more repetition": "a little TOO repetitive. A little
   bit is fine especially with new words but repeating тебе like 100 times is
   kinda nuts"). Counted on one sentence of a sentence drive, a word in it was
   said about seventeen times. `repeat: "light"` is the default now: a new
   word or sentence is given twice the first time and once after, a word comes
   back once (LIGHT_RECALL words on), a piece of a sentence is said once, and
   a sentence is not asked a third time after the one before it. "full" is
   the morning's script, for a learner who wants it. */
export const LIGHT_RECALL = [3];
export const DRIVE_CARRY = 2;                               // words of the last group recalled at the next

export const DRIVE_OPTIONS = {
  direction: [{ id: "say", name: "Say it" }, { id: "hear", name: "Understand it" }, { id: "mix", name: "Both" }],
  pause: [{ id: "short", name: "Short" }, { id: "normal", name: "Normal" }, { id: "long", name: "Long" }],
  speed: [{ id: "relaxed", name: "Relaxed" }, { id: "normal", name: "Normal" }, { id: "slower", name: "Slower" }],
  repeat: [{ id: "light", name: "Light" }, { id: "full", name: "Full" }],
};
/* The rate each speed plays at, Russian and English alike. Relaxed is the
   default (the owner, 2026-12-02: "it speaks a little too fast in drive
   mode"): a car is not a desk, and a learner repeating aloud wants the line a
   little slower than the flashcards play it. */
export const DRIVE_RATES = { relaxed: 0.88, normal: 1.0, slower: 0.78 };
export const DRIVE_DEFAULTS = { direction: "say", pause: "normal", speed: "relaxed", repeat: "light",
                                twice: true, sentences: true, names: true, next: true, voice: true,
                                // Feedback: the pause waits for the answer and checks it (below).
                                interactive: false,
                                // Words and sentences already mastered are left out.
                                mastered: true };
/* **Feedback** (the owner, 2026-11-30: *"interactive mode… the prompt will wait
   for feedback. When it senses feedback it will assess and either make the
   correct ding noise or repeat the challenge. It will give the user 3
   opportunities before moving on"*). A gap the learner answers in Russian
   carries `answer`; with Feedback on the screen listens there instead of
   counting the pause out, and the answer in the script follows either way. */
export const FEEDBACK_TRIES = 3;
export const PAUSE_SCALE = { short: 0.7, normal: 1, long: 1.5 };

/* **The playlist** (the owner, 2026-10-15: *"different 'episodes' which are
   blocks of associated words, the earlier blocks simpler and later blocks
   more complex… select it like a podcast or playlist… largely coincide with
   vocab and sentences learned in the chapters"*): `buildEpisodes` below. */
export const REVIEW_GROUPS = 5;

export const drivePrefs = (p) => ({ ...DRIVE_DEFAULTS, ...(p || {}) });

/* groups: [{ name, items: [{ ru, en, kind: "word" }], sentences: [{ ru, en, kind: "sentence" }] }]
   → segments:
   { t: "en" | "ru", text } | { t: "gap", ms } | { t: "group", name } | { t: "mark", group, item, first } */
export function driveScript(groups, prefs = {}) {
  const o = drivePrefs(prefs);
  const scale = PAUSE_SCALE[o.pause] || 1;
  const gap = (it) => Math.round((DRIVE_GAP[it.kind] || DRIVE_GAP.word) * scale);
  const out = [];
  const full = o.repeat === "full";
  let turn = 0;                                   // for "both": alternates prompt by prompt
  const prompt = (it, g, first) => {
    const hear = o.direction === "hear" || (o.direction === "mix" && turn++ % 2 === 1);
    // Light: the Russian twice only the first time a thing is given.
    const twice = o.twice && (full || first);
    out.push({ t: "mark", group: g, item: it, first, hear });
    // The Russian is given twice on every prompt, not only the first (the
    // owner, 2026-11-11: "state the word once and then repeat the translation
    // twice"); `twice` off gives it once.
    if (hear) {
      // Understanding: the Russian, a pause to say what it means, the English.
      out.push({ t: "ru", text: it.ru });
      out.push({ t: "gap", ms: gap(it) });
      out.push({ t: "en", text: it.en });
      if (twice) { out.push({ t: "gap", ms: DRIVE_REPEAT_GAP }); out.push({ t: "ru", text: it.ru }); }
    } else {
      out.push({ t: "en", text: it.en });
      out.push({ t: "gap", ms: gap(it), answer: it.ru });
      out.push({ t: "ru", text: it.ru });
      if (twice) { out.push({ t: "gap", ms: DRIVE_REPEAT_GAP }); out.push({ t: "ru", text: it.ru }); }
    }
    out.push({ t: "gap", ms: DRIVE_BETWEEN });
  };
  let carry = [];
  groups.forEach((grp, g) => {
    if (!grp.items.length) return;
    // A couple of the last group's words first: spacing across clusters.
    for (const it of carry) prompt(it, g - 1, false);
    if (o.names && grp.name) {
      out.push({ t: "group", name: grp.name });
      out.push({ t: "en", text: grp.name });
      out.push({ t: "gap", ms: DRIVE_BETWEEN });
    }
    const due = new Map();
    grp.items.forEach((it, k) => {
      for (const r of due.get(k) || []) prompt(grp.items[r], g, false);
      prompt(it, g, true);
      for (const step of (full ? DRIVE_RECALL : LIGHT_RECALL)) {
        const at = k + step;
        if (at < grp.items.length) { if (!due.has(at)) due.set(at, []); due.get(at).push(k); }
      }
    });
    // The group once more, start to finish, nothing given first.
    grp.items.forEach((it) => prompt(it, g, false));
    if (o.sentences) for (const s of grp.sentences || []) prompt(s, g, true);
    carry = grp.items.slice(full ? -DRIVE_CARRY : -1);
  });
  return out;
}

/* **A drive that builds sentences** (the owner, 2026-11-30: *"a little bit
 * slower, a little more repetition, and a little bit more consecutive building
 * of sentences… a smaller set of words in general with the goal of building a
 * few sentences… synched with the YouTube episodes and with the brat movie
 * chapters in a sense that we're working towards those sentences"*).
 *
 * The targets are a few sentences a video really says (a unit's goal video's
 * lines, a film part's key lines). For each: the sentence is heard once with
 * its meaning, so the learner knows where this is going; its words not yet met
 * in this drive are prompted and recalled; the sentence is built **from its
 * end** (Pimsleur's direction: every piece ends where the sentence ends, so the
 * intonation is right from the first repetition), each piece said twice with
 * room to say it back; then the whole sentence is asked from its English, the
 * sentence before it is recalled, and it is asked again. The drive closes on
 * every sentence once more. Nothing but those sentences' words is taught.
 *
 * A piece is a recording like any other (bought by build_word_audio.mjs from
 * `buildTails`, the one definition both use), so the build is in one voice. */
export const DRIVE_SENTENCES = 4;          // sentences an episode works towards
export const VIDEO_SENTENCES = 8;          // of a video's lines, the ones made of the commonest words
export const DRIVE_NEW_WORDS = 4;          // new words taught before one sentence, at most
export const BUILD_STEPS = 3;              // pieces a sentence is built through, at most
export const ECHO_GAP = { base: 1300, word: 450 };   // room to say a piece back

/* Words that lean on the one after them: a piece never ends on one, and never
   starts with the word it belongs to cut off. */
const PROCLITIC = new Set(("в во на с со к ко у о об обо и а но не ни по за из от до для без при про над под "
  + "через перед между же ли бы что как это").split(" "));
const HAS_WORD = /[А-Яа-яЁё0-9]/;
const bareTok = (tok) => tok.toLowerCase().replace(/[^а-яё-]/g, "");

/* A sentence → the pieces it is built through, shortest first, the whole
   sentence not among them. Each is the sentence's own ending, two full words
   or more («и паста» is one: a lone word has a recording of its own and
   builds nothing), starting on a word boundary a speaker could start on. */
export function buildTails(ru, steps = BUILD_STEPS) {
  const toks = String(ru || "").replace(/[̀́]/g, "").trim().split(/\s+/).filter(Boolean);
  // Chunks: a proclitic or a lone dash joins what follows it.
  const chunks = [];
  let lead = [];
  for (const tok of toks) {
    lead.push(tok);
    if (!HAS_WORD.test(tok) || PROCLITIC.has(bareTok(tok))) continue;
    chunks.push(lead); lead = [];
  }
  if (lead.length) { if (chunks.length) chunks[chunks.length - 1].push(...lead); else chunks.push(lead); }
  const all = [];
  for (let k = chunks.length - 2; k >= 1; k--) {
    const cs = chunks.slice(k);
    const text = cs.flat().join(" ").replace(/^[^А-Яа-яЁё0-9«"]+/, "");
    all.push(text.replace(/[А-Яа-яЁё]/, (c) => c.toUpperCase()));
  }
  if (all.length <= steps) return all;
  // Too many: the shortest, the longest, and what lies evenly between.
  const out = [];
  for (let s = 0; s < steps; s++) out.push(all[Math.round(s * (all.length - 1) / (steps - 1))]);
  return [...new Set(out)];
}

/* targets: [{ ru, en, words: [{ ru, en, kind: "word", … }] }] → segments, as
   driveScript's, each mark carrying its own `label`. A word is taught before
   the first sentence that needs it and not again. */
export function sentenceDrive(targets, prefs = {}) {
  const o = drivePrefs(prefs);
  const scale = PAUSE_SCALE[o.pause] || 1;
  const gap = (it) => Math.round((DRIVE_GAP[it.kind === "word" ? "word" : "sentence"]) * scale);
  const out = [];
  const full = o.repeat === "full";
  let turn = 0;
  // `of`: the sentence a mark is working towards, so a sentence taken out of
  // the drive ("remove") takes its words' prompts and its pieces with it.
  const prompt = (it, label, first, of) => {
    const hear = o.direction === "hear" || (o.direction === "mix" && turn++ % 2 === 1);
    out.push({ t: "mark", item: it, label, first, hear, of });
    out.push(hear ? { t: "ru", text: it.ru } : { t: "en", text: it.en });
    out.push(hear ? { t: "gap", ms: gap(it) } : { t: "gap", ms: gap(it), answer: it.ru });
    out.push(hear ? { t: "en", text: it.en } : { t: "ru", text: it.ru });
    if (o.twice && (full || first)) { out.push({ t: "gap", ms: DRIVE_REPEAT_GAP }); out.push({ t: "ru", text: it.ru }); }
    out.push({ t: "gap", ms: DRIVE_BETWEEN });
  };
  const taught = new Set();
  targets.forEach((s, k) => {
    const label = `Sentence ${k + 1} of ${targets.length}`;
    const whole = { ru: s.ru, en: s.en, kind: "sentence" };
    // Where this is going: the sentence, then what it means.
    out.push({ t: "group", name: label });
    out.push({ t: "mark", item: whole, label, first: true, hear: true, preview: true, of: s.ru });
    out.push({ t: "ru", text: s.ru });
    out.push({ t: "gap", ms: DRIVE_BETWEEN });
    out.push({ t: "en", text: s.en });
    out.push({ t: "gap", ms: DRIVE_BETWEEN });
    // Its words not yet met in this drive, each prompted, then all once more.
    // Over the cap, the commonest are the ones taught (`rank`: lower is
    // commoner; the owner, 2026-11-30: "focus on the most common words"),
    // a word asked for by name (`want`) before any, in the sentence's order.
    const unmet = (s.words || []).filter((w) => !taught.has(w.ru));
    const order = (w) => (w.want ? -1 : typeof w.rank === "number" ? w.rank : 1e9);
    const keep = new Set(unmet.slice().sort((a, b) => order(a) - order(b)).slice(0, DRIVE_NEW_WORDS));
    const fresh = unmet.filter((w) => keep.has(w));
    for (const w of fresh) { taught.add(w.ru); prompt(w, label, true, s.ru); }
    if (full && fresh.length > 1) for (const w of fresh) prompt(w, label, false, s.ru);
    // Built from its end: each piece heard, said back, heard, said back.
    for (const tail of buildTails(s.ru)) {
      // A piece with no recording is left out, never read by another voice.
      if (prefs.has && !prefs.has(tail)) continue;
      const n = tail.split(/\s+/).length;
      const echo = Math.round((ECHO_GAP.base + ECHO_GAP.word * n) * scale);
      out.push({ t: "mark", item: { ru: tail, en: s.en, kind: "build" }, label, first: false, hear: true, build: true, of: s.ru });
      out.push({ t: "ru", text: tail });
      out.push({ t: "gap", ms: echo, answer: tail });
      if (full) { out.push({ t: "ru", text: tail }); out.push({ t: "gap", ms: echo }); }
    }
    // Whole, from its meaning; the one before it; whole again.
    prompt(whole, label, true, s.ru);
    if (k > 0) {
      const prev = targets[k - 1];
      prompt({ ru: prev.ru, en: prev.en, kind: "sentence" }, `Sentence ${k} of ${targets.length}`, false, prev.ru);
      if (full) prompt(whole, label, false, s.ru);
    }
  });
  // Every sentence once more, start to finish.
  if (targets.length > 1) {
    out.push({ t: "group", name: "All together" });
    targets.forEach((s, k) => prompt({ ru: s.ru, en: s.en, kind: "sentence" }, `Sentence ${k + 1} of ${targets.length}`, false, s.ru));
  }
  return out;
}

/* A list of sentences cut into drives of about `per`, evenly (13 → 4 · 3 · 3 · 3). */
export function sentenceParts(lines, per = DRIVE_SENTENCES) {
  if (!lines.length) return [];
  const n = Math.ceil(lines.length / per);
  const out = [];
  for (let p = 0; p < n; p++) out.push(lines.slice(Math.round(p * lines.length / n), Math.round((p + 1) * lines.length / n)));
  return out.filter((x) => x.length);
}

/* Whether a video line is one to build towards: long enough to be a sentence,
   short enough to hold in the head while driving. */
export const buildable = (ru, max = 10) => {
  const n = String(ru || "").split(/\s+/).filter((tok) => HAS_WORD.test(tok)).length;
  return n >= 2 && n <= max;
};

/* **A sentence worth driving** (the owner, 2026-12-01: "really lazy stuff and
   sentences being the focus… blended sentences between multiple parties. Or
   complex sentences. Focus on what's important for the learner. Useful
   phrases. Common words. Digestible"). One short thing one person says: two
   to `max` words, one sentence, at most one comma, no dialogue dash, no
   figure or Latin, and no word said twice — «Нет, он не капитан, он
   профессор» is a question's answer and its correction run together, and the
   repeated word is how that shows. */
export const DIGEST_WORDS = 7;
export function digestible(ru, max = DIGEST_WORDS) {
  const text = String(ru || "").replace(/[̀́]/g, "").trim();
  if (!text || /[0-9A-Za-z:;«»"]/.test(text)) return false;
  if (/(^|\s)[—–-](\s|$)/.test(text)) return false;
  if ((text.match(/,/g) || []).length > 1) return false;
  if (/[.!?…]\s*[А-Яа-яЁё]/.test(text)) return false;
  // A name: a capital inside the sentence, or the corpus's Tom and Mary at its head.
  if (/\s[А-ЯЁ]/.test(text) || /^(Том|Мэри)[а-яё]*[\s,]/.test(text)) return false;
  const words = text.split(/\s+/).map(bareTok).filter(Boolean);
  if (words.length < 2 || words.length > max) return false;
  return new Set(words.map((w) => w.replace(/ё/g, "е"))).size === words.length;
}
/* The daily drive's block: how many sentences come from the cards under
   review, from the chapter being worked on, and from just ahead. A sentence
   driven in the last DRIVE_FRESH_DAYS is not offered again while others are. */
export const DAILY = { review: 2, current: 2, fresh: 1 };
export const DRIVE_FRESH_DAYS = 4;
export const DRIVE_HEARD_KEPT = 400;

/* Everything a sentence drive says that is not already a pool sentence: the
   pieces of each buildable video line (with the unit whose video it is), and a
   film's key lines and their pieces. What the audio tools buy and pack. */
export function driveTexts(payload) {
  const out = [];
  const rows = (payload.speech && payload.speech.rows) || [];
  for (const u of payload.units || []) {
    for (const [r] of (u.v && u.v.lines) || []) {
      const row = rows[r];
      if (row && buildable(row[0])) for (const tail of buildTails(row[0])) out.push({ ru: tail, unit: u.id });
    }
  }
  for (const id in payload.films || {}) {
    for (const part of payload.films[id].parts || []) {
      for (const m of part.moments || []) {
        if (!m.ru || !m.en) continue;
        out.push({ ru: m.ru, unit: null });
        for (const tail of buildTails(m.ru)) out.push({ ru: tail, unit: null });
      }
    }
  }
  return out;
}

/* **Spoken commands** (the owner, 2026-11-10: *"I'd like drive mode to be able
 * to take a few commands in English… Repeat… Continue… Back… Pause… Again…
 * Conjugate… Forms… you can say a case or a tense and it will drill those"*).
 *
 * The phone listens during the pauses — the only moments nothing is playing
 * (§30h′: a microphone open under a speaker hears the speaker) — for English,
 * and a word on this list is a command. Each has a few ways of being said,
 * longest matched first; the transcript has to *be* the command or end on it
 * («мама», heard by the English engine as "mama", matches nothing). */
/* `does` is the line the Commands sheet shows. The Russian ways of saying one
   are there because with Feedback on the phone is listening for a Russian
   answer, and an engine following Russian writes "skip" as nonsense. */
export const COMMANDS = [
  { id: "pause", does: "Pause", say: ["pause", "stop", "wait", "hold on", "пауза", "стоп", "подожди"] },
  { id: "play", does: "Carry on after a pause", say: ["play", "start", "играй"] },
  { id: "next", does: "Skip to the next one", say: ["next", "skip", "forward", "дальше", "пропусти", "следующее"] },
  { id: "back", does: "Go back one", say: ["back", "go back", "previous", "назад"] },
  { id: "again", does: "Hear this one once more", say: ["again", "once more", "one more time", "say it again", "say that again", "еще раз", "повтори"] },
  { id: "repeat", does: "Keep repeating this one", say: ["repeat", "keep repeating", "loop", "повторяй"] },
  { id: "continue", does: "Stop repeating; back to the lesson", say: ["continue", "carry on", "go on", "keep going", "resume", "продолжай"] },
  { id: "answer", does: "Give me the answer", say: ["answer", "tell me", "i don't know", "show me", "give up", "не знаю", "ответ", "скажи"] },
  { id: "remove", does: "Set this one aside as low priority", say: ["remove", "remove it", "delete", "drop it", "i know this", "убери", "удали"] },
  { id: "feedback", does: "Check my answers, on or off", say: ["feedback", "interactive", "check me", "проверка"] },
  { id: "slower", does: "Slower Russian", say: ["slower", "slow down", "медленнее"] },
  { id: "faster", does: "Normal speed", say: ["faster", "speed up", "быстрее"] },
  { id: "conjugate", does: "Drill this verb's tenses", say: ["conjugate", "conjugation", "conjugations", "tenses"] },
  { id: "forms", does: "Drill this word's cases", say: ["forms", "form", "cases", "declension", "decline"] },
];
/* What a focus can be narrowed to: a verb's tables by tense, a declension by
   case. `table` picks tables by title, `row` picks rows by their label. */
export const FOCUS = [
  { id: "present", name: "Present", say: ["present", "present tense"], table: /^Present/, kind: "verb" },
  { id: "future", name: "Future", say: ["future", "future tense"], table: /^Present/, kind: "verb" },
  { id: "past", name: "Past", say: ["past", "past tense"], table: /^Past/, kind: "verb" },
  { id: "imperative", name: "Imperative", say: ["imperative", "command form", "commands"], table: /^Imperative/, kind: "verb" },
  { id: "nominative", name: "Nominative", say: ["nominative"], row: "Nominative", kind: "noun" },
  { id: "genitive", name: "Genitive", say: ["genitive"], row: "Genitive", kind: "noun" },
  { id: "dative", name: "Dative", say: ["dative"], row: "Dative", kind: "noun" },
  { id: "accusative", name: "Accusative", say: ["accusative"], row: "Accusative", kind: "noun" },
  { id: "instrumental", name: "Instrumental", say: ["instrumental"], row: "Instrumental", kind: "noun" },
  { id: "prepositional", name: "Prepositional", say: ["prepositional", "locative"], row: "Prepositional", kind: "noun" },
];
/* Every way a command can be said, for the recogniser's hint list. */
export const COMMAND_WORDS = COMMANDS.concat(FOCUS).flatMap((c) => c.say);

const normalise = (s) => String(s || "").toLowerCase().replace(/[\u0300\u0301]/g, "").replace(/ё/g, "е")
  .replace(/[^a-zа-я' ]+/g, " ").replace(/\s+/g, " ").trim();

/* A transcript → { cmd } or { cmd: "focus", id }, or null. `avoid` is the
   English of the item being answered: with the prompt reversed ("Understand
   it") the learner says the meaning aloud into the pause, and «повторя́ть»
   is "to repeat", «наза́д» "back", «опя́ть» "again" — an answer, not an
   order. A command the item's own English contains is not one. */
export function parseCommand(text, avoid) {
  const t = normalise(text);
  if (!t) return null;
  const said = avoid ? ` ${normalise(avoid)} ` : "";
  const hit = (xs) => xs.slice().sort((a, b) => b.length - a.length)
    .find((w) => (t === w || t.endsWith(" " + w)) && !(said && said.includes(` ${w} `)));
  for (const f of FOCUS) if (hit(f.say)) return { cmd: "focus", id: f.id };
  for (const c of COMMANDS) if (hit(c.say)) return { cmd: c.id };
  return null;
}

/* **A word's tables, as a drive** — "conjugate" or "forms" on the word being
 * played. One cell at a time: the English of the cell ("she", "genitive
 * plural"), the pause, the Russian; each table announced as it opens. The
 * Russian of a verb's personal form is said with its pronoun («она чита́ла»),
 * since that is how the form is used; an imperative or a declined form alone.
 * Nothing is graded; "continue" returns to the lesson where it was.
 *
 * `entry` is a hydrated lemma ({ w, p, a, t }); `only` a FOCUS id. For a verb
 * the tables are its tenses, for anything declined its Declension. A verb
 * asked for "forms", or a noun for "conjugate", gets the tables it has. */
const PRONOUN_EN = { "я": "I", "ты": "you", "он / она": "he or she", "он": "he", "она": "she", "оно": "it",
                     "мы": "we", "вы": "you, plural", "они": "they" };
const VERB_TABLE = /^(Present|Past|Imperative)/;
const VERB_TABLE_NAME = { "Past": "Past", "Imperative": "Imperative" };

export function focusTables(entry, only) {
  const want = only ? FOCUS.find((f) => f.id === only) : null;
  const verb = entry && entry.p === "verb";
  let tables = (entry && entry.t || []).filter((t) => (verb ? VERB_TABLE : /^Declension$/).test(t.title || ""));
  if (want && want.table) tables = tables.filter((t) => want.table.test(t.title || ""));
  if (want && want.row) tables = tables.map((t) => ({ ...t, rows: (t.rows || []).filter((r) => r[0] === want.row) }))
    .filter((t) => t.rows.length);
  return tables;
}

/* The name a table is announced by. A verb's "Present / Future" is one or the
   other by its aspect (core/forms.js tableLabel's rule, kept here so core/drive
   stays free of that import's other baggage). */
export function focusTableName(title, entry) {
  if (/^Present/.test(title)) {
    const a = entry && entry.a;
    return a === "perfective" ? "Future" : a === "imperfective" ? "Present" : "Present or future";
  }
  return VERB_TABLE_NAME[title] || "Forms";
}

export function focusScript(entry, opts = {}) {
  const o = drivePrefs(opts.prefs);
  const scale = PAUSE_SCALE[o.pause] || 1;
  const gap = Math.round(DRIVE_GAP.word * scale);
  const out = [];
  const tables = focusTables(entry, opts.only);
  for (const t of tables) {
    const name = focusTableName(t.title, entry);
    out.push({ t: "group", name });
    out.push({ t: "en", text: name });
    out.push({ t: "gap", ms: DRIVE_BETWEEN });
    const verb = VERB_TABLE.test(t.title || "");
    const cols = t.columns || [];
    for (const row of t.rows || []) {
      const label = String(row[0] || "").trim();
      for (let ci = 1; ci < row.length; ci++) {
        const forms = Array.isArray(row[ci]) ? row[ci] : [row[ci]];
        const form = forms.find(Boolean);
        if (!form) continue;
        const col = String(cols[ci] || "").trim();
        const generic = /^(form|forms)?$/i.test(col);
        let en, ru, parts;
        if (verb) {
          en = PRONOUN_EN[label] || label;
          const pronoun = /^Imperative/.test(t.title) ? null : label.split(" / ")[0];
          parts = pronoun ? [pronoun, form] : [form];
          ru = parts.join(" ");
        } else {
          en = generic ? label.toLowerCase() : `${label.toLowerCase()}, ${col.toLowerCase()}`;
          parts = [form];
          ru = form;
        }
        out.push({ t: "mark", item: { ru, en, kind: "word", b: entry.b }, focus: true, first: false, hear: false });
        out.push({ t: "en", text: en });
        out.push({ t: "gap", ms: gap });
        parts.forEach((p, k) => { if (k) out.push({ t: "gap", ms: 200 }); out.push({ t: "ru", text: p }); });
        out.push({ t: "gap", ms: DRIVE_BETWEEN });
      }
    }
  }
  return out;
}

/* About how long a script runs: the gaps exactly, speech estimated. */
export function driveLength(script) {
  let ms = 0;
  for (const s of script) {
    if (s.t === "gap") ms += s.ms;
    else if (s.t === "en" || s.t === "ru") ms += 600 + String(s.text).length * 70;
  }
  return ms;
}

/* The course cut into episodes, **chapter by chapter** (the owner, 2026-11-10:
   *"ensure the categories make sense… synch it with the chapters… organized
   by words learned in specific chapters"*). `groups` is every usable group in
   course order ({ name, chapter, items, … }). A chapter's groups are cut into
   as many episodes as its words fill at about `EPISODE_WORDS` each, each a run
   of whole groups holding an equal share, so an episode never straddles two
   chapters and the list reads as the course does. A group is never split, and
   a group of one word joins its neighbour rather than making a cluster of one.
   The old cut was 25 equal shares over the whole course, whose titles ("Swamps
   & Berries") said nothing about where a learner was. */
export const EPISODE_WORDS = 50;

export function buildEpisodes(groups, perEpisode = EPISODE_WORDS) {
  const usable = [];
  for (const g of groups) {
    if (!g.items.length) continue;
    const prev = usable[usable.length - 1];
    if (g.items.length < 2 && prev && prev.chapter === g.chapter) {
      usable[usable.length - 1] = { ...prev, items: prev.items.concat(g.items),
                                    idxs: (prev.idxs || []).concat(g.idxs || []) };
    } else usable.push(g);
  }
  const out = [];
  const chapters = [...new Set(usable.map((g) => g.chapter))];
  for (const ch of chapters) {
    const mine = usable.filter((g) => g.chapter === ch);
    const total = mine.reduce((s, g) => s + g.items.length, 0);
    const episodes = Math.max(1, Math.min(mine.length, Math.round(total / perEpisode)));
    const per = total / episodes;
    const runs = [];
    let cur = [], done = 0;
    mine.forEach((g, k) => {
      cur.push(g); done += g.items.length;
      const left = mine.length - k - 1;                // groups not yet placed
      const slotsLeft = episodes - runs.length - 1;    // episodes still to open after this one
      if (slotsLeft <= 0) return;                      // the last takes everything left
      // Close at this episode's share of the words — or now, if waiting would
      // leave fewer groups than the episodes still to fill.
      const share = done >= per * (runs.length + 1);
      if ((share && left >= slotsLeft) || left === slotsLeft) { runs.push(cur); cur = []; }
    });
    if (cur.length) runs.push(cur);
    runs.forEach((gs, k) => out.push({
      id: out.length + 1,
      title: episodeTitle(gs),
      chapter: ch,
      part: k + 1, parts: runs.length,
      groups: gs,
      words: gs.reduce((s, g) => s + g.items.length, 0),
    }));
  }
  return out;
}

/* An episode's name: its groups, largest first, up to three. */
export function episodeTitle(groups) {
  const names = [...new Set(groups.slice().sort((a, b) => b.items.length - a.items.length).map((g) => g.name))];
  return names.slice(0, 3).join(" · ") + (names.length > 3 ? " …" : "");
}

/* The sleep timer's choices, in minutes (the owner, 2026-11-10: *"a little
   sleep button… set a number of minutes for it to keep playing before the
   exercise ends"*). */
export const SLEEP_MINUTES = [10, 20, 30, 45, 60];
