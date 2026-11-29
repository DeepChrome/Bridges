/* One place that owns the active profile and its learner state.
 *
 * Screens read `st` and call `update(fn)`; the write is coalesced by store.js. Keeping
 * mutation behind a single updater is what stops the async storage from racing the
 * way scattered `save()` calls would.
 *
 * The save runs from an effect on `st`, not inside the updater: React may call an
 * updater lazily or twice, and a side effect there is a write that may or may
 * not happen. Only state the learner changed is written (`dirty`): a loaded
 * profile is not re-saved on the way in, which is what protects an unreadable
 * row (store.js) from being replaced by the defaults shown in its place.
 */

import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { AppState } from "react-native";
import {
  DEFAULTS, loadAccounts, saveAccounts, loadState, saveState, flushState, setAside,
  onWriteError, newId, touchStreak,
} from "./store";
import { reconcileCurriculum } from "./data";
import { hasSkillSlots, replayLog, schedulerOpts } from "@core/scheduler";
import { loadImmerse, flushImmerse } from "./immerse";
import { loadResume } from "./resume";
import { APP_NAME } from "./brand";
import { onPulled, applyOps, syncOnOpen, setActiveProfile } from "./sync";

const Ctx = createContext(null);

/* What the learner is told when the save layer fails. Kept short; the banner in
   App.js shows it with the choices that fit. */
export const ERRORS = {
  unreadable: "Your saved progress could not be read. It has been kept aside; "
    + "this is a fresh start unless you restore a backup.",
  write: "Progress could not be saved. Check the phone's storage.",
  recovered: "Progress was restored from an older copy.",
};

export function SessionProvider({ children }) {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(null);       // { kind, text } | null
  const [accounts, setAccounts] = useState({ list: [], active: null });
  const [st, setSt] = useState(DEFAULTS);
  const dirty = useRef(false);
  /* Review rows waiting for the next save. They are handed in beside an
     update rather than produced inside it: an updater may run twice, and a
     row pushed from inside one would be a review logged twice. */
  const log = useRef([]);
  const drops = useRef([]);          // log rows to remove: an undone review
  /* The active profile, for the sync pull listener below, which outlives
     renders (src/sync.js is told too, for its own triggers). */
  const activeRef = useRef(null);
  useEffect(() => { activeRef.current = accounts.active; setActiveProfile(accounts.active); }, [accounts.active]);
  /* A linked profile pulls once when it is opened. */
  useEffect(() => { if (ready && accounts.active) syncOnOpen(accounts.active); }, [ready, accounts.active]);

  const adopt = async (id) => {
    // Where this profile was in Immerse (immerse.js), ready before any screen reads it.
    await loadImmerse(id);
    await loadResume(id);
    const { state, bad, recovered } = await loadState(id);
    if (bad) {
      await setAside(id, bad);
      setError({ kind: "unreadable", text: ERRORS.unreadable });
      return state;                                  // shown, not saved
    }
    if (recovered) setError({ kind: "recovered", text: ERRORS.recovered });
    // A rebuilt curriculum re-derives lesson progress once (data.js).
    const carried = reconcileCurriculum(state);
    const touched = touchStreak(carried);
    // The streak advanced, or the progress was carried across: worth writing.
    if (touched !== state) { dirty.current = true; }
    return touched;
  };

  useEffect(() => {
    // Guarded: the load is asynchronous, and setting state on a provider that has
    // already gone away is a real bug, not just a warning — it lands on a detached
    // tree and the next mount can inherit the mess.
    let live = true;
    (async () => {
      try {
        const acc = await loadAccounts();
        if (!live) return;
        setAccounts(acc);
        if (acc.active) {
          const loaded = await adopt(acc.active);
          if (!live) return;
          setSt(loaded);
        }
      } catch (e) {
        if (live) setError({ kind: "boot", text: `${APP_NAME} could not start: ${e && e.message}` });
      }
      if (live) setReady(true);
    })();
    const offWrite = onWriteError(() => { if (live) setError({ kind: "write", text: ERRORS.write }); });
    // Leaving the app is when a pending write is most likely to be lost.
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "background" || s === "inactive") { flushState(); flushImmerse(); }
    });
    /* What another device changed, pulled by the sync client (src/sync.js):
       folded into the state on screen. Not a change of the learner's here,
       so `dirty` is left alone — the rows are already in the database and
       in the copy a save is diffed against (store.js absorbOps). */
    const offPulled = onPulled((id, ops) => {
      if (!live || id !== activeRef.current) return;
      setSt((prev) => applyOps(prev, ops));
    });
    return () => { live = false; offWrite(); offPulled(); sub.remove(); flushState(); };
  }, []);

  useEffect(() => {
    if (!ready || !accounts.active || !dirty.current) return;
    const rows = log.current, gone = drops.current;
    log.current = [];
    drops.current = [];
    saveState(accounts.active, st, rows, gone);
  }, [st, ready, accounts.active]);

  const value = useMemo(() => ({
    ready,
    error,
    accounts,
    account: accounts.list.find((a) => a.id === accounts.active) || null,
    st,

    /* `rows` are the review-log rows this change earns (core/scheduler.js
       reviewRows), built by the caller from the state it graded; `undo` the
       keys of rows this change takes back. */
    update(fn, rows, undo) {
      dirty.current = true;
      if (rows && rows.length) log.current.push(...rows);
      if (undo && undo.length) drops.current.push(...undo);
      // The learner has acted on what is shown; from here on it is saved.
      setError((e) => (e && e.kind === "unreadable" ? null : e));
      setSt((prev) => fn(prev));
    },

    clearError() { setError(null); },

    /* Fields on the profile record itself (name, avatar, placement), saved with
       the accounts, not the state. */
    async updateAccount(patch) {
      const acc = { ...accounts, list: accounts.list.map((a) => (a.id === accounts.active ? { ...a, ...patch } : a)) };
      setAccounts(acc);
      await saveAccounts(acc);
    },

    /* `first`: settings chosen on the way in (the pace), laid over the
       defaults before the first save. */
    async createProfile(name, avatar, first) {
      const a = { id: newId(), name: name || "Learner", avatar,
                  created: Math.floor(Date.now() / 86400000), placed: null };
      const acc = { list: accounts.list.concat(a), active: a.id };
      setAccounts(acc);
      await saveAccounts(acc);
      await loadImmerse(a.id);
      await loadResume(a.id);
      const fresh = touchStreak({ ...DEFAULTS, ...(first || {}) });
      dirty.current = true;
      setSt(fresh);
      saveState(a.id, fresh);
      return a;
    },

    async selectProfile(id) {
      await flushState();
      const acc = { ...accounts, active: id };
      setAccounts(acc);
      await saveAccounts(acc);
      dirty.current = false;
      const loaded = await adopt(id);
      setSt(loaded);
    },

    /* Replace the whole state — a restored backup — with the review log it
       carried, if any. Saved at once. */
    restore(state, rows) {
      dirty.current = true;
      if (rows && rows.length) log.current.push(...rows);
      setError(null);
      /* A backup from before the skill scores (core/skills.js) carries the
         log the scores are rebuilt from; one made since carries the scores
         themselves, and replaying its log on top would count every answer
         twice. */
      const seen = hasSkillSlots(state.seen) ? state.seen : replayLog(state.seen, rows, schedulerOpts(state));
      setSt(touchStreak(seen === state.seen ? state : { ...state, seen }));
    },

    async signOut() {
      await flushState();
      const acc = { ...accounts, active: null };
      setAccounts(acc);
      await saveAccounts(acc);
      dirty.current = false;
      flushImmerse();
      await loadImmerse(null);
      await loadResume(null);
      setSt(DEFAULTS);
    },
  }), [ready, error, accounts, st]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useSession = () => useContext(Ctx);
