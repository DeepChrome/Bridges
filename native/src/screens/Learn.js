/* Learn — the path. A spine of chapters, and at each chapter a fork.
 *
 * Each unit is a disc carrying its own progress as a ring, with its name beneath
 * it. The spine runs down the centre; at each chapter lanes curve out to that
 * chapter's quests, drawn in ranks of three, and the main road carries on
 * underneath to the next chapter.
 *
 * **The whole map is drawn from the first screen, and every track on it is
 * empty until the node above it is done** (the owner, 2026-09-23: *"empty
 * lines, almost like a negative track… once a lesson is complete, it unlocks
 * the next node by connecting it with a line. Think of games… like Diablo where
 * you have to connect the nodes with a path"*). So a locked quest is a padlocked
 * disc at the end of a pale track; finishing the spine lays the brand colour
 * down that track and the disc opens. A finished quest lays its own lane back
 * to the road, and the road runs on to the next chapter once the chapter's
 * required quests are done. The first cut of this (2026-09-22) hid the lanes
 * and the quests until the spine was finished — which showed nothing to
 * connect, and was not what he asked for.
 *
 * The quests are not all optional: the chapter requires every one that
 * `build_topics.py` did not mark `opt`, so finishing them is what opens the
 * next chapter. The optional few say so under their names.
 *
 * The web app draws the ring with a conic gradient, which React Native has no
 * equivalent for; here it is a stroked circle with a dash offset. Same four states,
 * same colours, different renderer — that is the kind of difference rule 20a allows.
 */

import React, { useEffect, useMemo, useState } from "react";
import { View, Pressable, Animated, useWindowDimensions } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { useSession } from "../session";
import { useTheme, space, radius, look } from "../theme";
import { MetroMap, MetroHero } from "./MetroMap";
import { TodayHome } from "./Today";
import { smartStart, smartHome } from "../smart";
import { Screen, Btn, Pill, UnitIcon, Muted, SectionLabel, Text } from "../ui";
import {
  STAGES, lessonCount, lessonDone, unitFineProgress, unitProgress, unitState,
  stageDone, stageUnlocked, unitUnlocked, nextStep, forkOpen, optional, dueCount,
  routePosition, todaysWork, recapKey, RECAP_FROM, stepRoute,
} from "../data";
import { launchOffer, clearRun } from "../resume";
import { ResumeSheet } from "../resumesheet";
import { launchUpdate, putBackUpdate, recheckUpdate, UpdateSheet, UpdateBanner, installState, lastCheckResult } from "../update";
import { nextOpening, markOpening } from "@core/openings";
import { dayDone } from "@core/scheduler";
import { today } from "@core/util";
import { useSweep, useDraw, useFill } from "../motion";

/* An SVG circle whose stroke offset can be animated; a path likewise. */
const ASvgCircle = Animated.createAnimatedComponent(Circle);
const ASvgPath = Animated.createAnimatedComponent(Path);

/* The chapter task (ROADMAP P10.5) sat here, offered on the path once a
   chapter's spine was finished. The owner, 2026-09-28: "Remove the random
   introduce yourself task in the lesson tree." The path was its only way in,
   so the screen, its content and its Worker route went with it (§12). */

/* The final test, at the foot of the path (the owner, 2026-09-19). Offered once
   the spine is walked — the same rule the chapters unlock by, since the side
   quests are optional — and in developer mode, which unlocks everything (rule
   20.9). **Absent until then** (2026-09-28: "you can leave it hidden until
   it's unlocked"): it used to sit locked at the end of the road so the road
   was seen to lead somewhere, and a locked card saying so was one more thing
   on a path that already shows where it goes. It says what it is and nothing
   more — "50 questions · every chapter" went the same day. */
/* An ordinary button, sized to its label like every other (the owner,
   2026-10-02: "far too wide and bulky"), with the best score beside it. */
function FinalRow({ best, onOpen }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10,
                   marginTop: 26 }}>
      <Btn kind="pri" testID="final-test" label="Final Test" onPress={onOpen} />
      {best ? <Pill tone="good">{`${best}%`}</Pill> : null}
    </View>
  );
}


const STROKE = 5;
// A finished disc's ring, closed and heavier, so done reads at a glance.
const STROKE_DONE = 7;
/* How far a disc sinks under a finger. One number, so a spine node and a side
   quest are pressed by the same amount. */
const PRESS_DROP = 2;
const LANE_H = 64;          // height of the fork drawing
const MERGE_H = 44;         // and of the lanes coming back to the road
const ROW_GAP = 40;         // between ranks of side quests, when there is more than one
/* A rank of quest discs with their names, tall enough for a name on two lines
   in the serif, which is wider than the face before it: "Food & Drink" wrapped
   on the owner's phone and the second line ran under the lanes below. */
const ROW_H = 132;
const QUEST_COLS = 3;       // quests to a rank: a fourth overlaps its neighbours' names
const TRUNK_W = 4;          // a track wide enough to read as empty, not as a hairline

/* A chapter's side quests in ranks of QUEST_COLS, each rank centred on the road:
   eight quests read 3 · 3 · 2. Every rank keeps the curriculum's order. */
export function questRanks(branches) {
  const ranks = [];
  for (let k = 0; k < branches.length; k += QUEST_COLS) ranks.push(branches.slice(k, k + QUEST_COLS));
  return ranks;
}

/* Where a rank's discs sit across the drawing's width W. */
function rankXs(rank, W) {
  const n = rank.length;
  const spacing = Math.min(120, Math.floor(W / QUEST_COLS));
  return rank.map((_, k) => W / 2 + (k - (n - 1) / 2) * spacing);
}

function PathNode({ unit, open, branch, onOpen, dx = 0, fam = "brand" }) {
  const { st } = useSession();
  const t = useTheme();
  const [pressed, setPressed] = React.useState(false);

  const pr = unitFineProgress(st, unit);
  const complete = unitProgress(st, unit) >= 1;
  let done = 0;
  for (let i = 0; i < lessonCount(unit); i++) if (lessonDone(st, unit, i)) done++;

  /* **One disc is marked, and it is the one Continue would open** — larger,
   * with a dim brand ring that fills as its lessons are done. It was a solid
   * brand fill until 2026-10-05, which read as finished.
   *
   * Every open disc used to be a white circle with a pale ring, so a path of
   * eight units was eight identical empty rings and nothing said where the
   * learner was — the owner, 2026-09-17: *"everything looks AI generated"*, and
   * this screen was the clearest case of it. Duolingo's path works because
   * exactly one node is loud; the rest are quiet states around it.
   *
   * Filling *every* open disc is the mistake to avoid: developer mode unlocks
   * the whole course (rule 20.9), so "open" is true almost everywhere and the
   * screen would be a wall of indigo saying nothing. `nextStep` is the same
   * answer the Continue button gives, so the disc and the button cannot
   * disagree about where you are. */
  const step = nextStep(st);
  const current = open && !complete && !!step && step.unit.id === unit.id;

  /* A colour family a disc, so the path reads as a set of subjects rather
     than a column of one tint (the owner, 2026-10-02, with HelloChinese's
     path beside ours: "the icons for the lessons look way way better and
     refined"). Three of the palette's audited pairs — the spine in the
     brand, a chapter's quests in green and blue by the side they sit on —
     never a new colour. The *current* disc keeps its family's face and is
     set apart by size and its ring, so the hierarchy §30ah set holds. */
  const famBg = fam === "brand" ? t.brandBg : fam === "good" ? t.goodBg : t.infoBg;
  const famInk = fam === "brand" ? t.brandInk : fam === "good" ? t.good : t.info;

  /* Five states, and the disc says which without a word. "Underway" keys on fine
     progress rather than completed lessons: a unit with a video needs that video
     watched before any lesson counts as done, so finished lesson bodies would
     otherwise still show as untouched.

     The arcs keep the colours `path.test.js` pins — the ring is the progress
     reading and this change is to the face beneath it. */
  const tone = complete
    /* Finished: the path encircles the disc (the owner, 2026-09-23 — "draw
       the path to encircle the completed lesson"). The full ring is in the
       brand colour, the same the lit track arrives in, so the road reads as
       running into the node, round it, and on. A tick-green ring was a
       separate mark that the track did not continue into. */
    ? { arc: t.brand, p: 1, face: famBg, icon: famInk, track: t.surface3, nm: t.ink, width: STROKE_DONE }
    : !open
    // Locked: greyed as a whole — face, padlock and name — not just quieter.
    // A solid grey disc, not a ghost: the map is meant to be read ahead
    // (§30ar), and at 0.55 the locked discs sank into the page (2026-11-18).
    ? { arc: null, p: 0, face: t.surface3, icon: t.ink3, track: t.lineSoft, nm: t.ink3, dim: true }
    : current
    /* Where you are: the same face as any open disc, larger, with its track
       in a dim brand so the ring reads as one being filled — the bar goes
       round as lessons are done, and a full ring is finished. It used to be
       a solid brand fill, and the owner read that as complete (2026-10-05:
       "It really seems to indicate that the left lesson is complete. I liked
       how on the right the bar went around the circle until it was
       complete"). */
    /* One yellow line and nothing else yellow (the owner, 2026-10-05: "it
       looks like there are two… it should make a single clockwise yellow
       line around the circle"): the track and the edge under the disc were
       a dim yellow here and on finished discs, and read as a second ring. */
    ? { arc: pr > 0 ? t.brand : null, p: pr, face: famBg, icon: famInk,
        track: t.surface3, nm: t.ink }
    : pr > 0
    ? { arc: t.brand, p: pr, face: famBg, icon: famInk, track: t.surface3, nm: t.ink }
    // Open but not where you are: quiet, and the icon carries the invitation. A
    // full coloured ring has to mean finished, or a fresh unit and a completed
    // one look identical.
    : { arc: null, p: 0, face: famBg, icon: famInk, track: t.surface3, nm: t.ink };

  /* The current disc is bigger, because size is the cheapest hierarchy there
     is and a path is read at arm's length. */
  const size = branch ? (current ? 62 : 56) : (current ? 80 : 68);
  const iconSize = branch ? (current ? 25 : 22) : (current ? 31 : 26);
  const sw = tone.width || STROKE;
  const r = (size - sw) / 2;
  const c = 2 * Math.PI * r;
  /* The face sits wholly inside the ring, one concentric circle inside
     another (the owner, 2026-10-08, the second time: "the yellow stroke
     around the circle is not aligned to the tile… make it a stroke around the
     outside with perfectly even centering"). There used to be a lip — the
     same circle offset LIP below — and it showed as a grey crescent under the
     ring, so the ring looked off-centre against the tile. No lip now; a
     press sinks the whole disc a little instead. */
  const face = size - 2 * sw;
  const drop = pressed && open ? PRESS_DROP : 0;
  const sweep = useSweep(c * (1 - Math.min(1, tone.p)));

  return (
    <Pressable
      onPress={open ? () => onOpen(unit) : undefined}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      testID={`node-${unit.id}`}
      accessibilityRole="button"
      accessibilityState={{ disabled: !open }}
      accessibilityLabel={
        !open ? `${unit.name}, locked`
          : done === 0 ? `${unit.name}, ${lessonCount(unit)} lessons`
          : `${unit.name}, ${done} of ${lessonCount(unit)} lessons done`
      }
      style={{
        alignItems: "center", width: branch ? 96 : 118, paddingTop: 6,
        paddingBottom: 10, transform: [{ translateX: dx }],
        opacity: tone.dim ? 0.75 : 1,
      }}
    >
      <View style={{ width: size, height: size + PRESS_DROP }}>
        <View testID={current ? `here-${unit.id}` : undefined}
              style={{ position: "absolute", left: 0, top: drop, width: size,
                       height: size, alignItems: "center", justifyContent: "center" }}>
          <View testID={`face-${unit.id}`}
                style={{ position: "absolute", left: sw, top: sw, width: face, height: face,
                         borderRadius: face / 2, backgroundColor: tone.face }} />
          <Svg width={size} height={size} style={{ position: "absolute", left: 0, top: 0 }}>
            <Circle cx={size / 2} cy={size / 2} r={r} stroke={tone.track}
                    strokeWidth={sw} fill="none" />
            {/* The ring sweeps to its new value instead of being redrawn at it.
                Coming back to the path after a lesson, this is the only thing
                on the screen that says the lesson counted, and it used to
                simply already be further round. An SVG stroke offset is not a
                transform, so this one is off the native driver — one value on
                one circle per unit, which is what that can carry. */}
            {tone.arc && tone.p > 0 ? (
              <ASvgCircle testID={`arc-${unit.id}`}
                      cx={size / 2} cy={size / 2} r={r} stroke={tone.arc}
                      strokeWidth={sw} fill="none" strokeLinecap="round"
                      strokeDasharray={`${c} ${c}`}
                      strokeDashoffset={sweep}
                      rotation={-90} originX={size / 2} originY={size / 2} />
            ) : null}
          </Svg>
          {open ? (
            <UnitIcon id={unit.id} size={iconSize} color={tone.icon} weight={2.3} />
          ) : (
            <Svg width={iconSize} height={iconSize} viewBox="0 0 24 24" fill="none"
                 stroke={tone.icon} strokeWidth={1.8} strokeLinecap="round"
                 strokeLinejoin="round">
              <Path d="M5 11h14v9H5zM8 11V8a4 4 0 0 1 8 0v3" />
            </Svg>
          )}
        </View>
      </View>
      {/* A fixed width, not a maximum, and the simple line breaker. A name that
          only just fits ("Food & Drink" at a larger system font) was measured
          as one line and drawn as two, and Android cut the second line off
          (the owner's phone, 2026-10-01) — measure and draw must agree on the
          width. */}
      <Text textBreakStrategy="simple"
            style={{ color: tone.nm, fontSize: 12, fontWeight: "600", lineHeight: 15,
                     textAlign: "center", marginTop: 7,
                     width: branch ? 92 : 112 }}>
        {unit.name}
      </Text>
      {/* Which of a chapter's quests it does not require. Since 2026-09-22 the
          rest do gate the next chapter, so this is a *state the learner cannot
          otherwise see* — rule 20.7's one allowance — and not a caption saying
          what the row does. Without it a learner clearing a chapter has no way
          to tell which discs they must finish and which are theirs to take. */}
      {optional(unit) ? (
        <Text testID={`optional-${unit.id}`}
              style={{ color: t.ink3, fontSize: 10, fontWeight: "600", marginTop: 2 }}>
          Optional
        </Text>
      ) : null}
    </Pressable>
  );
}

/* A stretch of the main road between things on it: the empty track, and the
   brand colour filling it from the top once `on` — the same model as the
   lanes, in a View because a straight vertical stretch needs no SVG. */
function Trunk({ height = 18, on, testID }) {
  const t = useTheme();
  const fill = useFill(on ? 1 : 0);
  return (
    <View testID={testID}
          style={{ width: TRUNK_W, height, backgroundColor: t.lineSoft, borderRadius: 2,
                   overflow: "hidden" }}>
      {on ? (
        <Animated.View testID={testID ? `${testID}-lit` : undefined}
                       style={{ width: TRUNK_W, height: fill, backgroundColor: t.brand }} />
      ) : null}
    </View>
  );
}

/* Near enough the length of a cubic, for the draw animation's dash: twelve
   chords. A lane is a gentle S-curve, so the error is under a percent and the
   dash it feeds is invisible either way. */
export function cubicLength(x0, y0, x1, y1, x2, y2, x3, y3) {
  let len = 0, px = x0, py = y0;
  for (let i = 1; i <= 12; i++) {
    const s = i / 12, u = 1 - s;
    const x = u * u * u * x0 + 3 * u * u * s * x1 + 3 * u * s * s * x2 + s * s * s * x3;
    const y = u * u * u * y0 + 3 * u * u * s * y1 + 3 * u * s * s * y2 + s * s * s * y3;
    len += Math.hypot(x - px, y - py);
    px = x; py = y;
  }
  return len;
}

/* The lit half of a track: the same line in the brand colour, laying itself
   down from the top. `useDraw` runs the dash offset from the whole length to
   nothing, so coming back to the path after the lesson that opened a node is
   the one place the connection is *seen* to be made. */
function Lit({ d, length, testID }) {
  const t = useTheme();
  const offset = useDraw(length);
  return (
    <ASvgPath testID={testID} d={d} stroke={t.brand} strokeWidth={TRUNK_W} fill="none"
              strokeLinecap="round" strokeDasharray={`${length} ${length}`}
              strokeDashoffset={offset} />
  );
}

/* One track on the map: the empty line always — `track-<id>` — and, once the
   node it runs from is done, the lit one over it — `<id>`. The two ids are
   what the tests read: a lane exists before it is open, and lights when it is. */
function Track({ id, d, length, on }) {
  const t = useTheme();
  return (
    <>
      <Path testID={`track-${id}`} d={d} stroke={t.lineSoft} strokeWidth={TRUNK_W} fill="none"
            strokeLinecap="round" />
      {on ? <Lit testID={id} d={d} length={length} /> : null}
    </>
  );
}

/* Lanes fanning out from one point to a rank of quests. `laneOn(unit)` says
   whether the lane to that quest is connected yet. There is no road drawn
   through the fan: the lanes *are* the road (see `Fork`). */
function FanOut({ rank, xs, W, height, laneOn }) {
  return (
    <Svg width={W} height={height}>
      {xs.map((x, k) => (
        <Track key={rank[k].id} id={`lane-${rank[k].id}`}
               d={`M ${W / 2} 0 C ${W / 2} ${height * 0.55}, ${x} ${height * 0.35}, ${x} ${height}`}
               length={cubicLength(W / 2, 0, W / 2, height * 0.55, x, height * 0.35, x, height)}
               on={laneOn(rank[k])} />
      ))}
    </Svg>
  );
}

/* Lanes coming back from a rank's **required** quests to one point. An optional
   quest has no lane out of it: it unlocks nothing, so a line leaving it would
   lead nowhere (the owner, 2026-09-24). `backOn(unit)` lights a lane once that
   quest is finished. */
function Merge({ rank, xs, W, height, backOn }) {
  return (
    <Svg width={W} height={height}>
      {rank.map((u, k) => (optional(u) ? null : (
        <Track key={u.id} id={`merge-${u.id}`}
               d={`M ${xs[k]} 0 C ${xs[k]} ${height * 0.65}, ${W / 2} ${height * 0.45}, ${W / 2} ${height}`}
               length={cubicLength(xs[k], 0, xs[k], height * 0.65, W / 2, height * 0.45, W / 2, height)}
               on={backOn(u)} />
      )))}
    </Svg>
  );
}

/* A chapter's quests in ranks, the required ones first. The road through a
   fork is a chain — out to a rank, back from it, out to the next — and it can
   only continue from quests that have a lane back, so the optional ones sit
   in the last ranks as leaves. */
export function questOrder(branches) {
  return branches.filter((u) => !optional(u)).concat(branches.filter(optional));
}

/* The fork: the chapter's side quests in ranks of QUEST_COLS (the eighth
   chapter's eight quests used to sit in one row and their names ran into each
   other — the owner, 2026-09-08), joined to the road as a chain.
 *
 * **A line is drawn only where it leads to a node** (the owner, 2026-09-24:
 * *"it still has this random line in the middle that goes to nothing. That's
 * super ugly."*). The old drawing ran the road straight down the centre of
 * the fork, behind the quests, with a gap through every rank; what was meant
 * as "the road goes on" read as a stub to nowhere. There is no centre line
 * now. The road out of a chapter is: the stem from the spine disc, lanes out
 * to the first rank, lanes back from that rank's required quests to a point,
 * lanes out from that point to the next rank, and so on; after the last rank
 * with a required quest, the trunk on to the next chapter. Optional quests
 * take a lane in and none out.
 *
 * What lights what — each edge by the node it runs *from*:
 *   - the stem and the lanes out, by the spine unit being finished
 *     (`forkOpen`; developer mode counts, rule 20.9), which is exactly when
 *     the quest discs unlock (`unitUnlocked`), so a lit lane and an open disc
 *     cannot disagree;
 *   - each lane back, by that quest being finished;
 *   - the trunk on to the next chapter, by the chapter being done — every
 *     required quest finished — which is when the next spine disc unlocks. */
function Fork({ stage, chapterOpen, onOpen }) {
  const { st } = useSession();
  const { width: screenW } = useWindowDimensions();
  const open = chapterOpen && forkOpen(st, stage);
  const done = stageDone(st, stage);
  const W = Math.min(screenW - space.pad * 2, 400);
  const ranks = questRanks(questOrder(stage.branches));
  const xs = ranks.map((rank) => rankXs(rank, W));
  const laneOn = (u) => unitUnlocked(st, u);
  const backOn = (u) => unitProgress(st, u) >= 1;
  /* The last rank that has a lane back: the road on to the next chapter
     leaves from there. A rank of optional quests below it hangs off the
     same point with nothing after it. */
  const lastRequired = ranks.reduce((a, rank, r) => (rank.some((u) => !optional(u)) ? r : a), -1);
  /* A chapter whose quests are all optional — chapters 8 and 10 are — has no
     lane coming back, so the road on to the next chapter started from nothing:
     a stub under the quests leading nowhere, the thing §30av ruled out. The
     road runs straight down past them instead, and they hang off it. */
  const allOptional = lastRequired < 0;
  const rowH = ROW_H;
  const through = ranks.reduce((n, _, r) => n + (r ? ROW_GAP : LANE_H) + rowH, 0);

  return (
    <View testID={`fork-${stage.core.id}`} accessibilityLabel="Side quests"
          style={{ alignItems: "center", alignSelf: "stretch" }}>
      <Trunk height={10} on={open} testID={`stem-${stage.core.id}`} />
      {allOptional ? (
        <View pointerEvents="none"
              style={{ position: "absolute", top: 10, left: "50%", marginLeft: -TRUNK_W / 2 }}>
          <Trunk height={through} on={done} testID={`road-through-${stage.core.id}`} />
        </View>
      ) : null}
      {ranks.map((rank, r) => (
        <React.Fragment key={r}>
          <FanOut rank={rank} xs={xs[r]} W={W} height={r ? ROW_GAP : LANE_H} laneOn={laneOn} />
          <View testID={`rank-${stage.core.id}-${r}`} style={{ width: W, height: ROW_H }}>
            {rank.map((u, k) => (
              <View key={u.id} style={{ position: "absolute", left: xs[r][k] - 48, top: 0 }}>
                <PathNode unit={u} open={unitUnlocked(st, u)} branch onOpen={onOpen}
                          fam={["good", "info", "brand"][(r + k) % 3]} />
              </View>
            ))}
          </View>
          {/* Back to a point after a rank that has required quests, when there
              is anything after it to reach: another rank, or the next chapter. */}
          {r <= lastRequired && rank.some((u) => !optional(u)) ? (
            <Merge rank={rank} xs={xs[r]} W={W} height={MERGE_H} backOn={backOn} />
          ) : null}
        </React.Fragment>
      ))}
      {/* On to the next chapter: from the lanes coming back, or, when every
          quest is optional, from the road running through (above). */}
      <Trunk height={10} on={done} testID={`road-on-${stage.core.id}`} />
    </View>
  );
}

export default function Learn({ navigation, route }) {
  const { st, update, ready } = useSession();
  /* Night's home is "today first" (Today.js); the path map is then a screen
     of its own, this component again with `map` set (route `Map`). */
  const asMap = !!(route && route.params && route.params.map);
  const todayFirst = look.path === "today" && !asMap;
  const t = useTheme();
  /* A run left part-way, offered once each time the app is opened (resume.js;
     the owner, 2026-10-02: "if the app restarts it can prompt them if they'd
     like to continue where they left off or start again"). */
  const [offer, setOffer] = useState(null);
  useEffect(() => { if (ready && !asMap) setOffer(launchOffer()); }, [ready]);   // eslint-disable-line react-hooks/exhaustive-deps
  /* A newer build on the download host, asked for once a launch (update.js;
     the owner, 2026-11-12: "detects the latest upgrade each time it's
     launched"). Shown after the resume sheet, if there is one: a learner
     halfway through a quiz is offered the quiz first. */
  const [upd, setUpd] = useState(null);
  useEffect(() => {
    if (!ready || asMap) return undefined;
    let alive = true;
    launchUpdate().then((u) => { if (!u) return; if (alive) setUpd(u); else putBackUpdate(); });
    return () => { alive = false; };
  }, [ready]);
  /* A pull down the path asks the host again (the owner, 2026-11-18: "drag
     up on the home screen and it will refresh and check for an update"); with
     nothing newer it says so for a moment, since a spinner that stops is not
     an answer. */
  const [upToDate, setUpToDate] = useState(false);
  useEffect(() => {
    if (!upToDate) return undefined;
    const timer = setTimeout(() => setUpToDate(false), 2500);
    return () => clearTimeout(timer);
  }, [upToDate]);
  const refresh = async () => {
    const u = await recheckUpdate();
    if (u) setUpd(u);
    else setUpToDate(lastCheckResult() === "failed" ? "failed" : lastCheckResult() === "silent" ? "silent" : "ok");
  };
  const goRun = (run, params) => {
    setOffer(null);
    if (run.tab) navigation.navigate(run.tab, { screen: run.route, params });
    else navigation.navigate(run.route, params);
  };
  const next = nextStep(st);
  const done = dayDone(st, dueCount(st), today());
  const openUnit = (unit) => navigation.navigate("Unit", { unitId: unit.id });
  const recapDue = useMemo(() => {
    if ((st.drills || {})[recapKey()]) return false;
    return todaysWork(st).words.length >= RECAP_FROM;
  }, [st.seen, st.drills, st.misses]);

  const opening = useMemo(
    () => nextOpening({ ...routePosition(st), met: st.met }),
    [st.unit, st.met]);
  const seeOpening = () => {
    if (opening) update((p) => ({ ...p, met: markOpening(p.met, opening.id) }));
  };

  /* The Metro theme draws the same path as a metro map (MetroMap.js), with
     its own poster at the top in place of the Continue button. */
  const metro = look.path === "metro";
  /* Smart study (smart.js): one press and the app leads from cards to the
     lesson to a drill and round again. Back on the path, it is over. */
  useEffect(() => {
    if (!navigation.addListener) return undefined;
    return navigation.addListener("focus", () => smartHome());
  }, [navigation]);

  return (
    <Screen onRefresh={refresh}>
      {metro ? <MetroHero navigation={navigation} quiet={done} /> : null}
      {offer ? (
        <ResumeSheet run={offer}
                     onContinue={() => goRun(offer, { ...offer.params, resume: true })}
                     onRestart={() => { clearRun(offer.key); goRun(offer, offer.params); }}
                     onClose={() => setOffer(null)} />
      ) : upd ? (
        <UpdateSheet update={upd} onClose={() => setUpd(null)} />
      ) : null}
      {/* An install under way, or failed, whatever screen it was started from
          (update.js); a press reopens the sheet. */}
      <UpdateBanner onPress={() => { const s = installState(); if (s) setUpd(s.update); }} />
      {upToDate ? (
        <Muted testID={upToDate === "failed" ? "update-failed" : "update-none"} style={{ textAlign: "center", marginBottom: 10 }}>
          {upToDate === "failed" ? "Couldn't check for updates" : upToDate === "silent" ? "This build doesn't check for updates" : "Up to date"}
        </Muted>
      ) : null}
      {/* The streak and the "Review · N due" button used to open this screen.
          Both went on 2026-09-29 (the owner: "remove the review from the top
          of the Learn page"; the streak "can just be on the profile page").
          The path is the path: what is due is badged on the Study tab, and
          the run of days is on You and in Statistics. */}
      {/* Something has opened that was not open before (core/openings.js).
       *
       * Twelve activities appear as the route is walked and none of them used
       * to say so — the owner studied for a week without meeting the
       * word-building drill and asked twice where things were, for features he
       * had commissioned days earlier. A first-run tour cannot fix that: it
       * cannot tell anyone on day one about a drill that opens in chapter 8.
       *
       * So it is said once, where the learner already is, at the moment it
       * becomes true. One at a time — someone arriving after an update has a
       * backlog, and five of these stacked on the path is the wall this exists
       * to avoid. A name, one line, and the way in. */}
      {opening ? (
        <View testID="opening"
              style={{ marginTop: 16, borderWidth: 1, borderColor: t.brandDim,
                       backgroundColor: t.brandBg, borderRadius: radius.lg, padding: 14 }}>
          <Muted size={11} style={{ color: t.brandInk, fontWeight: "700" }}>
            Now open
          </Muted>
          <Text style={{ color: t.ink, fontSize: 17, fontWeight: "700", marginTop: 4 }}>
            {opening.name}
          </Text>
          <Muted style={{ marginTop: 2 }}>{opening.blurb}</Muted>
          <View style={{ flexDirection: "row", gap: 8, marginTop: 12 }}>
            {opening.screen ? (
              <Btn kind="pri" testID="opening-go" label="Try it" style={{ flex: 1 }}
                   onPress={() => { seeOpening(); navigation.navigate(opening.tab || "Practice",
                     { screen: opening.screen, params: opening.params }); }} />
            ) : null}
            {/* "Got it" rather than a cross: the note is information, and a
                dismiss that looks like closing an advert reads as one. */}
            <Btn kind={opening.screen ? "ghost" : "pri"} testID="opening-seen"
                 label="Got it" style={{ flex: 1 }} onPress={seeOpening} />
          </View>
        </View>
      ) : null}

      {/* One primary action, full width, and the day's recap as a quiet link
          under it. They were side by side (2026-10-31) and "Continue (Pronouns
          & Being)" beside "Today's recap" broke onto two lines on a phone —
          the owner, 2026-11-12: "buttons that have text on two lines, the top
          of the lessons page still has side by side awkward looking buttons".
          Every established learning app puts one primary call to action on
          the screen and makes the secondary one a text link; two equal
          buttons in a row only work with one-word labels. */}
      {ready && todayFirst ? <TodayHome navigation={navigation} done={done} recapDue={recapDue} /> : null}
      {ready && !todayFirst ? (
        <View testID="path-actions" style={{ alignItems: "center", gap: 6, marginTop: 12 }}>
          {/* Night's map (the owner, 2026-12-03: "put the smart study button
              next to the continue button"): the two side by side, as on the
              home, so the labels are one word; the unit is the disc that is lit. */}
          <View style={look.bare ? { flexDirection: "row", gap: 10, alignSelf: "stretch" } : { alignSelf: "stretch", gap: 6 }}>
          {next && !metro ? (
            // Straight to the next undone step of the next lesson — a question
            // within seconds, not a unit list and a lesson list first.
            <Btn
              // Quiet once the day is done, for the same reason and by the same
              // means as review-first: the learner may carry on and nothing says
              // they should not, but the app stops pushing.
              kind={done ? "plain" : "pri"}
              testID="next-step"
              block={!look.bare}
              style={look.bare ? { flex: 1.3 } : null}
              label={look.bare ? (unitFineProgress(st, next.unit) > 0 ? "Continue" : "Start")
                : `${unitFineProgress(st, next.unit) > 0 ? "Continue" : "Start"} · ${next.unit.name}`}
              onPress={() => navigation.navigate(...stepRoute(next.step, next.unit, next.index))}
            />
          ) : null}
          <Btn kind="plain" block={!look.bare} style={look.bare ? { flex: 1 } : null} testID="smart-start"
               label="Smart study" onPress={() => smartStart(st)} />
          </View>
          {/* The day's recap, once there is a day's work to recap and until it is
              done (the owner, 2026-10-01: "a daily recap… that reviews things you
              specifically did that day"). Under Continue, quieter than it. */}
          {recapDue ? (
            <Btn kind={next || metro ? "link" : "plain"} testID="recap-open" label="Today's recap"
                 onPress={() => navigation.navigate("Recap")} />
          ) : null}
        </View>
      ) : null}

      {metro ? <MetroMap navigation={navigation} /> : null}
      <View style={{ alignItems: "center" }}>
        {metro || todayFirst ? null : STAGES.map((stage, i) => {
          const open = stageUnlocked(st, i);
          return (
            <View key={stage.core.id} style={{ alignItems: "center", alignSelf: "stretch" }}>
              <View style={{ alignItems: "center", marginTop: 22, marginBottom: 12 }}>
                {/* One string, not two children: a screen reader should hear
                    "Chapter 1", not "Chapter" then "1". */}
                <SectionLabel style={{ marginBottom: 0 }}>{`Chapter ${stage.n || i + 1}`}</SectionLabel>
                {stage.title ? (
                  <Text style={{ color: t.ink, fontSize: 18, fontWeight: "700",
                                 letterSpacing: -0.2, marginTop: 1, textAlign: "center" }}>
                    {stage.title}
                  </Text>
                ) : null}
                {/* No "done" pill (the owner, 2026-11-17): a finished chapter
                    is its discs encircled and its tracks lit (§30as, §30ar),
                    and a word under the title said it again. A locked one is
                    greyed as a whole, and says so once. */}
                {!open ? <View style={{ marginTop: 6 }}><Pill>locked</Pill></View> : null}
              </View>
              <PathNode unit={stage.core} open={open} branch={false} onOpen={openUnit} />
              {stage.branches.length ? (
                <Fork stage={stage} chapterOpen={open} onOpen={openUnit} />
              ) : (
                <Trunk height={LANE_H} on={stageDone(st, stage)} testID={`road-on-${stage.core.id}`} />
              )}
            </View>
          );
        })}
        {todayFirst ? null : st.dev || STAGES.every((s) => !!unitState(st, s.core.id).done) ? (
          <FinalRow best={((st.drills || {}).final || {}).best}
                     onOpen={() => navigation.navigate("Final")} />
        ) : null}
      </View>
    </Screen>
  );
}
