/* Hands-free flashcards — the review as a drive (the owner, 2026-12-08: "a
 * flashcard specific drive mode. This will wait after each card is presented
 * for the user to give the verbal self assessment"; reshaped 2026-12-09).
 *
 * Each card: its front read aloud, then the microphone open until the learner
 * says anything at all — the word, its translation, "next", "okay" — and the
 * card turns and its back is read. Then the microphone again, until they say
 * how it went — again, hard, good, easy — and the card is graded exactly as
 * the button would grade it (the screen's own `grade`, so nothing here can
 * schedule differently). The grade chosen is held on screen a moment with its
 * sound: the wrong-answer sound for Again and Hard, the right one for Good and
 * Easy.
 *
 * It waits. Nothing is graded for the learner, and the microphone stays open
 * until HANDS_TIMEOUT_MS go by with nothing said, the last HANDS_TICKS seconds
 * ticking. Front up, the answer is then given anyway; waiting for the grade,
 * the wrong-answer sound plays and the card sits there for a tap or "Listen". "Repeat", "undo", "skip" and "stop" work while it listens
 * (core/handsfree.js says what was said).
 *
 * The screen hands in what it already knows how to do — read a side, turn,
 * grade, undo, skip, switch off — and keys the loop on the card in front, so
 * a grade, an Undo, a Skip or a button pressed by hand all start the next
 * card's run and end this one (`run`, the trackSeq rule of §23: an attempt
 * learns it was superseded after every await). */

import { useEffect, useRef, useState } from "react";
import { useRecognizer, LANG, LANG_EN } from "./speech";
import { speakLine, stop, whenIdle, waitMs, cue } from "./audio";
import { parseHandsFree, HANDS_WORDS, isSpeech, isEcho, gradeCue,
         HANDS_TIMEOUT_MS, HANDS_TICKS } from "@core/handsfree";

/* English first, following into Russian where the engine can («хорошо», or
   the card's own word said back). */
const HEAR = { lang: LANG_EN, langs: [LANG_EN, LANG], bias: HANDS_WORDS };
/* The speaker falling quiet before the microphone opens. A player reports the
   end of a clip before the last of it has left the speaker, and a car's
   Bluetooth is several hundred milliseconds behind that: at 400 the card
   heard its own reading and turned at once (2026-12-09). */
const HEAR_SETTLE_MS = 1000;
/* …and for this long after it opens, a hearing made only of the words just
   read is that reading, not the learner (core/handsfree.js isEcho). */
const ECHO_MS = 3000;
const LIVE_HOLD_MS = 700;            // a partial that reads as an answer, unchanged this long, is one
const GRADE_NAMES = { 1: "Again", 2: "Hard", 3: "Good", 4: "Easy" };
const PAUSED = "Paused. Tap Listen.";
const CUE_SETTLE_MS = 300;           // the microphone handing the audio back, before a sound
const CHOSEN_MS = 900;               // the chosen grade shown, with its sound, before the next card
const RETRY_MS = 250;                // an attempt that ended on nothing, before the next
const CUE_VOLUME = 0.9;              // heard over a car, like drive mode's
const ASK = "Again, hard, good, or easy?";

/* → { status, heard, chosen, resume, blocked, getModel }
   status: "reading" | "answer" | "listening" | "waiting" | null (off).
   chosen: the grade being applied (1–4), while the buttons show it. */
export function useHandsFree({ on, cardKey, revealed, avoid, front, back, frontText, backText,
                               turn, grade, undo, skip, off }) {
  const [status, setStatus] = useState(null);
  const [heard, setHeard] = useState(null);
  const [chosen, setChosen] = useState(null);
  const [wake, setWake] = useState(0);
  const cb = useRef({});
  cb.current = { front, back, frontText, backText, turn, grade, undo, skip, off, avoid };
  const revealedRef = useRef(revealed);
  revealedRef.current = revealed;
  const run = useRef(0);
  const pending = useRef(null);
  const liveTimer = useRef(null);
  const settle = (v) => {
    if (liveTimer.current) { clearTimeout(liveTimer.current); liveTimer.current = null; }
    const r = pending.current; pending.current = null; if (r) r(v);
  };
  const parse = (text) => parseHandsFree(text, cb.current.avoid);

  const rec = useRecognizer({
    bias: HANDS_WORDS,
    /* A grade or a command in a partial acts once it has stood unchanged for
       a moment, without waiting out the engine's own pause — but not at once:
       "okay… hard" graded Good on its first word (2026-12-09). */
    onLive: (text) => {
      if (liveTimer.current) { clearTimeout(liveTimer.current); liveTimer.current = null; }
      if (!pending.current || !parse(text)) return;
      const mine = pending.current;
      liveTimer.current = setTimeout(() => {
        liveTimer.current = null;
        if (pending.current === mine) { recRef.current.cancel(); settle(text); }
      }, LIVE_HOLD_MS);
    },
    onFinal: (text, _latency, alternatives) => {
      const hit = [text, ...(alternatives || [])].find((a) => parse(a));
      settle(hit || text);
    },
    onQuiet: () => settle(null),
    onError: () => settle(null),
  });
  const recRef = useRef(rec);
  recRef.current = rec;

  /* One attempt, ended by the engine, by `until`, or by `stopIf` turning true. */
  const hear = (gone, until, stopIf) => {
    const got = new Promise((resolve) => { pending.current = resolve; });
    const mine = pending.current;
    const ms = Math.max(0, until - Date.now());
    // One session for the whole wait: restarting every few seconds left gaps
    // in which a one-word answer was lost.
    recRef.current.listen({ ...HEAR, nothingMs: ms });
    waitMs(ms, () => gone() || stopIf() || pending.current !== mine).then(() => {
      if (pending.current === mine) { recRef.current.cancel(); settle(null); }
    });
    return got;
  };

  /* The last seconds before giving up, ticking. Runs beside the listening and
     ends with it. */
  const countdown = (gone, deadline, over) => {
    (async () => {
      let last = HANDS_TICKS + 1;
      while (!gone() && !over()) {
        const left = Math.ceil((deadline - Date.now()) / 1000);
        if (left >= 1 && left <= HANDS_TICKS && left < last) { last = left; cue("tick", CUE_VOLUME); }
        await waitMs(100, () => gone() || over());
      }
    })();
  };

  /* Listens until a person says something, or HANDS_TIMEOUT_MS of nothing.
     → { said } | { timeout } | { blocked } | { interrupted } (stopIf). */
  const awaitSpeech = async (gone, label, read, stopIf = () => false) => {
    // What was just read aloud must not be what is heard.
    await waitMs(HEAR_SETTLE_MS, () => gone() || stopIf());
    if (gone()) return {};
    setStatus(label);   // shown when the microphone really opens
    const opened = Date.now();
    const deadline = opened + HANDS_TIMEOUT_MS;
    let over = false;
    countdown(gone, deadline, () => over);
    try {
      for (;;) {
        if (gone()) return {};
        if (stopIf()) return { interrupted: true };
        if (Date.now() >= deadline) return { timeout: true };
        const said = await hear(gone, deadline, stopIf);
        if (gone()) return {};
        recRef.current.cancel();
        // The microphone refused (no model, no permission): nothing to wait on.
        if (recRef.current.block) return { blocked: true };
        const own = Date.now() - opened < ECHO_MS && read && isEcho(said, read);
        if (said && isSpeech(said) && !own) return { said };
        await waitMs(RETRY_MS, () => gone() || stopIf());
      }
    } finally { over = true; }
  };

  useEffect(() => {
    if (!on) { setStatus(null); setHeard(null); setChosen(null); return undefined; }
    setChosen(null);
    if (!cardKey) { setStatus(null); return undefined; }
    const token = ++run.current;
    const gone = () => token !== run.current;
    // Thirty seconds of nothing: the countdown has ticked, the wrong sound, and wait.
    const giveUp = async () => {
      setStatus("waiting");
      await waitMs(CUE_SETTLE_MS, gone);
      if (gone()) return;
      cue("wrong", CUE_VOLUME);
      await waitMs(CHOSEN_MS, gone);
      if (!gone()) await speakLine(PAUSED, { lang: "en" });
    };
    (async () => {
      await whenIdle();
      if (gone()) return;
      if (!revealedRef.current) {
        setHeard(null);
        let readFront = true;
        for (;;) {
          if (readFront) {
            setStatus("reading");
            await cb.current.front();
            if (gone()) return;
            readFront = false;
          }
          // Turned by hand in the meantime: no more waiting.
          const r = await awaitSpeech(gone, "answer", cb.current.frontText, () => revealedRef.current);
          if (gone()) return;
          if (r.blocked) { setStatus("waiting"); return; }
          /* Thirty seconds and nothing said: the answer is given anyway (the
             owner, 2026-12-09: "Maybe it plays auto after 30 seconds"). The
             countdown has ticked; the grade is still theirs to say. */
          if (r.timeout) { if (!revealedRef.current) cb.current.turn(); break; }
          if (r.interrupted) break;
          const p = parse(r.said);
          if (p && p.command === "stop") { cb.current.off(); return; }
          if (p && p.command === "repeat") { readFront = true; continue; }
          if (p && p.command === "undo" && cb.current.undo()) return;
          // Anything else said is the answer, whatever it was: show the back.
          setHeard(r.said);
          if (!revealedRef.current) cb.current.turn();
          break;
        }
      }
      let readBack = true;
      for (;;) {
        if (readBack) {
          setStatus("reading");
          await cb.current.back();
          if (gone()) return;
          readBack = false;
        }
        const r = await awaitSpeech(gone, "listening", cb.current.backText);
        if (gone()) return;
        if (r.blocked) { setStatus("waiting"); return; }
        if (r.timeout) { await giveUp(); return; }
        const said = r.said;
        const p = parse(said);
        if (p && p.grade) {
          setHeard(null);
          setStatus(null);
          setChosen(p.grade);
          // Its sound once the microphone has let the audio go, then the next card.
          await waitMs(CUE_SETTLE_MS, gone);
          if (gone()) return;
          cue(gradeCue(p.grade), CUE_VOLUME);
          await waitMs(CHOSEN_MS, gone);
          if (gone()) return;
          // The grade said back: a mishearing can be heard, and undone by voice.
          await speakLine(GRADE_NAMES[p.grade], { lang: "en" });
          if (gone()) return;
          cb.current.grade(p.grade);
          return;
        }
        if (p && p.command === "repeat") { setHeard(null); readBack = true; continue; }
        if (p && p.command === "skip") { setHeard(null); cb.current.skip(); return; }
        if (p && p.command === "stop") { setHeard(null); cb.current.off(); return; }
        if (p && p.command === "undo") {
          setHeard(null);
          if (cb.current.undo()) return;
          continue;   // nothing to take back: still this card
        }
        // Something, but not an answer: say what it wants, and listen again.
        setHeard(said);
        setStatus("reading");
        await speakLine(ASK, { lang: "en" });
        if (gone()) return;
      }
    })();
    return () => {
      run.current += 1;
      settle(null);
      recRef.current.cancel();
      stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, cardKey, wake]);

  return {
    status, heard, chosen,
    blocked: rec.block || null,
    getModel: rec.getModel,
    resume: () => { if (rec.clearBlock) rec.clearBlock(); setWake((w) => w + 1); },
  };
}
