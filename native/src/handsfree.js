/* Hands-free flashcards — the review as a drive (the owner, 2026-12-08: "a
 * flashcard specific drive mode. This will wait after each card is presented
 * for the user to give the verbal self assessment").
 *
 * Each card: its front read aloud, a pause to answer in one's head, the card
 * turned and its back read, then the microphone open until the learner says
 * how it went — again, hard, good, easy — and the card is graded exactly as
 * the button would grade it (the screen's own `grade`, so nothing here can
 * schedule differently). It waits: nothing is graded for the learner, and
 * after QUIET_TRIES silences the microphone is put down and the card simply
 * sits there for a tap or "Listen". "Repeat", "undo", "skip" and "stop" work
 * while it listens (core/handsfree.js says what was said).
 *
 * The screen hands in what it already knows how to do — read a side, turn,
 * grade, undo, skip, switch off — and keys the loop on the card in front, so
 * a grade, an Undo, a Skip or a button pressed by hand all start the next
 * card's run and end this one (`run`, the trackSeq rule of §23: an attempt
 * learns it was superseded after every await). */

import { useEffect, useRef, useState } from "react";
import { useRecognizer, LANG, LANG_EN } from "./speech";
import { speakLine, stop, whenIdle, waitMs, cue } from "./audio";
import { parseHandsFree, HANDS_WORDS, QUIET_TRIES } from "@core/handsfree";

/* English first, following into Russian where the engine can («хорошо»). */
const HEAR = { lang: LANG_EN, langs: [LANG_EN, LANG], bias: HANDS_WORDS };
const HEAR_MAX_MS = 20000;           // one attempt at the very most
const CUE_SETTLE_MS = 300;           // the microphone handing the audio back, before the ding
const CUE_MS = 450;
const ASK = "Again, hard, good, or easy?";

/* → { status, heard, resume, blocked }
   status: "reading" | "thinking" | "listening" | "waiting" | null (off). */
export function useHandsFree({ on, cardKey, revealed, think, front, back, turn, grade, undo, skip, off }) {
  const [status, setStatus] = useState(null);
  const [heard, setHeard] = useState(null);
  const [wake, setWake] = useState(0);
  const cb = useRef({});
  cb.current = { front, back, turn, grade, undo, skip, off, think };
  const revealedRef = useRef(revealed);
  revealedRef.current = revealed;
  const run = useRef(0);
  const pending = useRef(null);
  const settle = (v) => { const r = pending.current; pending.current = null; if (r) r(v); };

  const rec = useRecognizer({
    bias: HANDS_WORDS,
    // A grade or a command in a partial acts at once, as drive mode's do.
    onLive: (text) => {
      if (pending.current && parseHandsFree(text)) { recRef.current.cancel(); settle(text); }
    },
    onFinal: (text, _latency, alternatives) => {
      const hit = [text, ...(alternatives || [])].find((a) => parseHandsFree(a));
      settle(hit || text);
    },
    onQuiet: () => settle(null),
    onError: () => settle(null),
  });
  const recRef = useRef(rec);
  recRef.current = rec;

  const hear = (gone) => {
    const got = new Promise((resolve) => { pending.current = resolve; });
    const mine = pending.current;
    recRef.current.listen(HEAR);
    // A recogniser that never answers must not hold the card for ever.
    waitMs(HEAR_MAX_MS, () => gone() || pending.current !== mine).then(() => {
      if (pending.current === mine) { recRef.current.cancel(); settle(null); }
    });
    return got;
  };

  useEffect(() => {
    if (!on) { setStatus(null); setHeard(null); return undefined; }
    if (!cardKey) { setStatus(null); return undefined; }
    const token = ++run.current;
    const gone = () => token !== run.current;
    (async () => {
      await whenIdle();
      if (gone()) return;
      if (!revealedRef.current) {
        setStatus("reading");
        await cb.current.front();
        if (gone()) return;
        setStatus("thinking");
        // Turned by hand in the meantime: no more waiting.
        await waitMs(cb.current.think || 3000, () => gone() || revealedRef.current);
        if (gone()) return;
        if (!revealedRef.current) cb.current.turn();
      }
      let readBack = true, quiet = 0;
      for (;;) {
        if (readBack) {
          setStatus("reading");
          await cb.current.back();
          if (gone()) return;
          readBack = false;
        }
        setStatus("listening");
        const said = await hear(gone);
        if (gone()) return;
        recRef.current.cancel();
        // The microphone refused (no model, no permission): nothing to wait on.
        if (recRef.current.block) { setStatus("waiting"); return; }
        const p = said ? parseHandsFree(said) : null;
        if (p && p.grade) {
          setHeard(null);
          // A ding to say it was heard, once the microphone has let the audio go.
          await waitMs(CUE_SETTLE_MS, gone);
          if (gone()) return;
          cue("right");
          await waitMs(CUE_MS, gone);
          if (gone()) return;
          cb.current.grade(p.grade);
          return;
        }
        if (p && p.command === "repeat") { setHeard(null); readBack = true; quiet = 0; continue; }
        if (p && p.command === "skip") { setHeard(null); cb.current.skip(); return; }
        if (p && p.command === "stop") { setHeard(null); cb.current.off(); return; }
        if (p && p.command === "undo") {
          setHeard(null);
          if (cb.current.undo()) return;
          continue;   // nothing to take back: still this card
        }
        if (said) {
          // Something, but not an answer: say what it wants, and listen again.
          quiet = 0;
          setHeard(said);
          await speakLine(ASK, { lang: "en" });
          if (gone()) return;
          continue;
        }
        quiet += 1;
        if (quiet >= QUIET_TRIES) { setStatus("waiting"); return; }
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
    status, heard,
    blocked: rec.block || null,
    getModel: rec.getModel,
    resume: () => setWake((w) => w + 1),
  };
}
