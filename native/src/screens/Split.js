/* Split screen: two modules at once, one above the other (the owner,
 * 2026-12-10: "Modular split screen mode where you can load two modules side
 * by side. Here you could crop out a lot of the non essential things… the
 * person could be doing some drill but want to look up a word or try and use
 * it in their own sentence simultaneously").
 *
 * The phone is held upright (app.json locks portrait), so "side by side" is
 * top and bottom; sideways it would be left and right, and the frame lays
 * itself out by which way is longer.
 *
 * Two screens:
 *
 *   Split     the chooser. Two slots, and the modules as a list to fill them
 *             from. The last pair is remembered (`st.split`).
 *   SplitRun  the two halves. No app header and no tab bar: each half has a
 *             slim bar of its own (leave, back, the module's name — which
 *             opens the list again — its options, and on the lower bar a
 *             grip to drag the divide and a key to swap the halves).
 *
 * **A half is a navigator of its own.** Every module is an ordinary screen of
 * the app, unchanged, mounted in an independent navigation tree — so a drill
 * can push its word's entry, the dictionary its result and the rules a topic,
 * each inside its own half, and Back steps that half back. A screen that
 * navigates somewhere the half does not hold (a video, another tab) is handed
 * to the app's own navigator and opens over the split; Back returns to both
 * halves as they were. Nothing is a dead button (§23).
 *
 * What the frame owns, once, for both halves (ui.js PaneContext): the status
 * bar, the gesture bar and the keyboard. With the keyboard up, the half last
 * touched takes the larger share of what is left.
 *
 * **Flip** is the other layout (the owner, the same day: "a persistent button
 * that allows them to return quickly to the other page. Almost like two
 * separate browser instances"): the same two halves, one drawn at a time on
 * the whole screen, the other kept exactly as it was behind a key on the bar
 * that names it. One key turns either layout into the other.
 *
 * With the dictionary in one half, "More" on any word opens its entry there
 * (words.js setFullSink) instead of over the whole screen.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { View, Pressable, PanResponder, BackHandler, useWindowDimensions } from "react-native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import Svg, { Path, Circle } from "react-native-svg";
import { NavigationContainer, NavigationIndependentTree, createNavigationContainerRef,
         useTheme as useNavTheme, useIsFocused, StackActions, CommonActions } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";

import { useTheme, radius } from "../theme";
import { useSession } from "../session";
import { Screen, SectionLabel, List, Row, Thumb, RowText, Btn, Sheet, Text, Tick, SegmentTabs,
         PaneContext, useKeyboardPad } from "../ui";
import { navRef, setFullSink } from "../words";
import { useOptionsFor, openFeedback } from "../headermenu";
import { DRILL_TYPES } from "../questions";

import Study from "./Study";
import Search from "./Search";
import WordScreen from "./Word";
import Translate from "./Translate";
import Grammar from "./Grammar";
import Endings from "./Endings";
import Sounds from "./Sounds";
import Tutor from "./Tutor";
import Talk from "./Talk";
import { DrillFlow, WordDrillFlow, SoundDrillFlow, BuildDrillFlow, GrammarFlow } from "../flows/Drills";
import { FormCardsFlow } from "../flows/FormCards";
import { CaseHub, CaseModule, CaseFlow } from "../flows/Cases";

/* What a half can hold, in the order a learner would reach for it: something
   to work through, something to look things up in, something to talk to.
   Each is a screen the app already has (`route`, as the half's navigator
   names it, and its `params`). Left out on purpose: the videos and Drive,
   which want the whole screen, and the lesson flows, which belong to the path. */
const DRILLS = DRILL_TYPES.filter((d) => !["mixed", "quirks", "cases"].includes(d.id));
export const MODULES = [
  { group: "Cards", items: [
    { id: "cards", name: "Flashcards", icon: "cards", tone: "brand", route: "Cards", params: { tab: "words" } },
    { id: "casecards", name: "Case cards", icon: "casecards", tone: "brand", route: "Cards", params: { tab: "cases" } },
    { id: "formcards", name: "Form cards", icon: "formcards", tone: "brand", route: "FormCards" },
  ] },
  { group: "Look up", items: [
    { id: "dictionary", name: "Dictionary", icon: "dictionary", tone: "info", route: "Words" },
    { id: "translate", name: "Translate", icon: "translate", tone: "info", route: "Translate" },
    { id: "rules", name: "Rules", icon: "rules", tone: "info", route: "Grammar" },
    { id: "endings", name: "Word endings", icon: "endings", tone: "info", route: "Endings" },
    { id: "letters", name: "Alphabet", icon: "letters", tone: "info", route: "Sounds" },
  ] },
  { group: "Drills", items: [
    { id: "mixed", name: "Mixed", icon: "mixed", tone: "good", route: "Drill", params: { type: "mixed" } },
    { id: "quirks", name: "Irregulars", icon: "quirks", tone: "good", route: "Drill", params: { type: "quirks" } },
    { id: "cases", name: "Cases", icon: "cases", tone: "good", route: "CaseHub" },
  ].concat(DRILLS.map((d) => (
    { id: `drill-${d.id}`, name: d.name, icon: d.icon, tone: "good", route: "Drill", params: { type: d.id } }))) },
  { group: "Talk", items: [
    { id: "tutor", name: "Tutor", icon: "tutor", tone: "brand", route: "Tutor" },
    { id: "talk", name: "Talk", icon: "talk", tone: "brand", route: "Talk" },
  ] },
];
const ALL = MODULES.flatMap((g) => g.items);
export const moduleById = (id) => ALL.find((m) => m.id === id) || null;
export const SPLIT_DEFAULT = ["cards", "translate"];
/* A stored pair is used only while both halves still name a module and
   differ; anything else is the default. */
export function splitPair(saved) {
  const ok = Array.isArray(saved) && saved.length === 2 && saved[0] !== saved[1]
    && saved.every((id) => moduleById(id));
  return ok ? saved : SPLIT_DEFAULT;
}

/* Every screen a half can show: the modules themselves, and what they open
   from inside (a card's entry and drills, a rule's topic, a case's lesson).
   Named as the app's own stacks name them, so a screen's `navigate` finds the
   same thing here as there. */
const SCREENS = [
  ["Cards", Study], ["ListCards", Study], ["WordDrill", WordDrillFlow], ["Word", WordScreen],
  ["Words", Search], ["Translate", Translate], ["Grammar", Grammar], ["Endings", Endings],
  ["Sounds", Sounds], ["SoundDrill", SoundDrillFlow], ["BuildDrill", BuildDrillFlow],
  ["Drill", DrillFlow], ["GrammarRun", GrammarFlow], ["FormCards", FormCardsFlow],
  ["CaseHub", CaseHub], ["CaseModule", CaseModule], ["CaseRun", CaseFlow],
  ["Tutor", Tutor], ["Talk", Talk],
];
export const PANE_ROUTES = SCREENS.map((s) => s[0]);

/* ------------------------------------------------------------ catalogue */

/* The modules as a list, a section a kind. `value` is ticked; `other` (what
   the other half holds) is marked, since picking it swaps the two. */
function Catalogue({ value, other, onPick, prefix = "split-mod" }) {
  const t = useTheme();
  return MODULES.map((g, k) => (
    <View key={g.group}>
      <SectionLabel gap={k > 0}>{g.group}</SectionLabel>
      <List>
        {g.items.map((m) => (
          <Row key={m.id} testID={`${prefix}-${m.id}`} onPress={() => onPick(m.id)}>
            <Thumb id={m.icon} tone={m.tone} />
            <RowText title={m.name} />
            {m.id === value ? <Tick on />
              : m.id === other ? <Text style={{ color: t.ink3, fontSize: 13 }}>Other half</Text> : null}
          </Row>
        ))}
      </List>
    </View>
  ));
}

/* One of the chooser's two slots: which half, and what is in it. */
function Slot({ label, mod, on, onPress, testID }) {
  const t = useTheme();
  return (
    <Pressable testID={testID} onPress={onPress} accessibilityRole="button"
               accessibilityState={{ selected: on }} accessibilityLabel={`${label}: ${mod.name}`}
               style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 10, padding: 10,
                        borderRadius: radius.lg, borderWidth: 2, backgroundColor: t.surface,
                        borderColor: on ? t.brand : t.surface }}>
      <Thumb id={mod.icon} tone={mod.tone} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ color: on ? t.brandInk : t.ink3, fontSize: 12, fontWeight: "700" }}>{label}</Text>
        <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}
              style={{ color: t.ink, fontSize: 16, fontWeight: "600" }}>{mod.name}</Text>
      </View>
    </Pressable>
  );
}

const LAYOUTS = [{ id: "split", name: "Side by side" }, { id: "flip", name: "Flip" }];

/* Putting `id` in half `at` of a pair. A module already in the other half
   changes places with what was here: the same module is never open twice. */
export function placed(pair, at, id) {
  const next = pair.slice();
  if (next[1 - at] === id) next[1 - at] = next[at];
  next[at] = id;
  return next;
}

export function SplitSetup({ navigation }) {
  const { st, update, ready } = useSession();
  const [pair, setPair] = useState(() => splitPair(st.split));
  const [at, setAt] = useState(0);
  // The pair used last is the profile's: read once it has loaded (§30bc).
  useEffect(() => { if (ready) setPair(splitPair(st.split)); }, [ready]);   // eslint-disable-line react-hooks/exhaustive-deps
  const [flip, setFlip] = useState(!!st.splitFlip);
  useEffect(() => { if (ready) setFlip(!!st.splitFlip); }, [ready]);   // eslint-disable-line react-hooks/exhaustive-deps
  if (!ready) return <Screen />;
  const pick = (id) => { setPair((p) => placed(p, at, id)); setAt(1 - at); };
  const start = () => {
    update((p) => ({ ...p, split: pair, splitFlip: flip }));
    navigation.navigate("SplitRun", { top: pair[0], bottom: pair[1], flip });
  };
  return (
    <Screen footer={<Btn block kind="pri" label="Start" testID="split-start" onPress={start} />}>
      {/* Both at once, or one at a time with a key to flip between them. */}
      <SegmentTabs testID="split-layout" options={LAYOUTS} value={flip ? "flip" : "split"}
                   onPick={(id) => setFlip(id === "flip")} />
      <View style={{ flexDirection: "row", gap: 10, marginTop: 14, marginBottom: 6 }}>
        <Slot testID="split-slot-top" label={flip ? "First" : "Top"} mod={moduleById(pair[0])} on={at === 0} onPress={() => setAt(0)} />
        <Slot testID="split-slot-bottom" label={flip ? "Second" : "Bottom"} mod={moduleById(pair[1])} on={at === 1} onPress={() => setAt(1)} />
      </View>
      <Catalogue value={pair[at]} other={pair[1 - at]} onPick={pick} />
    </Screen>
  );
}

/* --------------------------------------------------------------- a half */

const PaneStack = createNativeStackNavigator();
const PANE_OPTIONS = { headerShown: false, animation: "slide_from_right", animationDuration: 220 };

/* Memoised on purpose: dragging the divide redraws the frame many times a
   second, and none of that is a reason to redraw a navigator. */
const Pane = React.memo(function Pane({ mod, paneRef, theme, onState, onUnhandled }) {
  return (
    <NavigationIndependentTree>
      <NavigationContainer ref={paneRef} theme={theme} onReady={onState} onStateChange={onState}
                           onUnhandledAction={onUnhandled}>
        <PaneStack.Navigator initialRouteName={mod.route} screenOptions={PANE_OPTIONS}>
          {SCREENS.map(([name, component]) => (
            <PaneStack.Screen key={name} name={name} component={component}
                              initialParams={name === mod.route ? mod.params : undefined} />
          ))}
        </PaneStack.Navigator>
      </NavigationContainer>
    </NavigationIndependentTree>
  );
});

const BAR = 40;
const Glyph = ({ color, children, size = 20 }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2}
       strokeLinecap="round" strokeLinejoin="round">{children}</Svg>
);
function BarKey({ testID, label, onPress, children }) {
  return (
    <Pressable testID={testID} onPress={onPress} accessibilityRole="button" accessibilityLabel={label}
               hitSlop={{ top: 4, bottom: 4, left: 2, right: 2 }}
               style={({ pressed }) => ({ width: 40, height: BAR, alignItems: "center", justifyContent: "center",
                                          opacity: pressed ? 0.5 : 1 })}>
      {children}
    </Pressable>
  );
}

/* A half's bar. On the upper half it carries the way out and the report flag;
   on the lower it is the divide itself: its middle is the grip, and the swap
   key sits at its end. */
/* `solo` (the Flip layout): the one bar on screen. It names the other module
   on a key that flips to it, as it was left (the owner, 2026-12-10: "a
   persistent button that allows them to return quickly to the other page.
   Almost like two separate browser instances"). `onLayout` turns one layout
   into the other without restarting either module. */
function PaneBar({ id, mod, info, upper, solo, other, grip, onBack, onPick, onLeave, onSwap, onFlip, onLayout }) {
  const t = useTheme();
  // Only for a route of this half: with none, the registry answers with the
  // newest screen anywhere, which may be the other half's.
  const found = useOptionsFor(info.route || { key: `split-none-${id}` });
  const options = info.route ? found : null;
  return (
    <View testID={`split-bar-${id}`}
          style={{ height: BAR, flexDirection: "row", alignItems: "center", backgroundColor: t.surface2,
                   borderTopWidth: upper ? 0 : 1, borderBottomWidth: 1, borderColor: t.lineSoft }}>
      {upper ? (
        <BarKey testID="split-leave" label="Leave split screen" onPress={onLeave}>
          <Glyph color={t.ink2}><Path d="M6 6l12 12M18 6L6 18" /></Glyph>
        </BarKey>
      ) : null}
      {info.depth > 0 ? (
        <BarKey testID={`split-back-${id}`} label="Back" onPress={onBack}>
          <Glyph color={t.ink}><Path d="M15 5l-7 7 7 7" /></Glyph>
        </BarKey>
      ) : null}
      <Pressable testID={`split-name-${id}`} onPress={onPick} accessibilityRole="button"
                 accessibilityLabel={`${mod.name}, change`}
                 style={({ pressed }) => ({ height: BAR, flexDirection: "row", alignItems: "center", gap: 4,
                                            paddingLeft: upper || info.depth > 0 ? 2 : 14, paddingRight: 8,
                                            flexShrink: 1, opacity: pressed ? 0.6 : 1 })}>
        <Text numberOfLines={1} style={{ color: t.ink, fontSize: 14, fontWeight: "700", flexShrink: 1 }}>{mod.name}</Text>
        <Glyph color={t.ink3} size={14}><Path d="M6 9l6 6 6-6" /></Glyph>
      </Pressable>
      {solo ? (
        <>
          <View style={{ flex: 1, minWidth: 4 }} />
          <Pressable testID="split-flip" onPress={onFlip} accessibilityRole="button"
                     accessibilityLabel={`Flip to ${other.name}`} hitSlop={{ top: 6, bottom: 6 }}
                     style={({ pressed }) => ({ height: 32, flexDirection: "row", alignItems: "center", gap: 6,
                                                paddingHorizontal: 12, borderRadius: 16, flexShrink: 1,
                                                backgroundColor: t.brandBg, opacity: pressed ? 0.6 : 1 })}>
            <Glyph color={t.brandInk} size={16}><Path d="M4 8h14M18 8l-3.5-3.5M18 8l-3.5 3.5M20 16H6M6 16l3.5-3.5M6 16l3.5 3.5" /></Glyph>
            <Text numberOfLines={1} style={{ color: t.brandInk, fontSize: 14, fontWeight: "700", flexShrink: 1 }}>{other.name}</Text>
          </Pressable>
        </>
      ) : upper ? <View style={{ flex: 1 }} /> : (
        <View testID="split-grip" {...grip} accessibilityLabel="Drag to resize"
              style={{ flex: 1, height: BAR, alignItems: "center", justifyContent: "center" }}>
          <View style={{ width: 44, height: 5, borderRadius: 3, backgroundColor: t.ink3, opacity: 0.6 }} />
        </View>
      )}
      {options ? (
        <BarKey testID={`split-options-${id}`} label={options.label} onPress={() => options.open()}>
          <Glyph color={t.ink2}>
            <Path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><Circle cx="16" cy="7" r="2" /><Circle cx="10" cy="17" r="2" />
          </Glyph>
        </BarKey>
      ) : null}
      {upper ? (
        <>
          <BarKey testID="split-layout-key" label={solo ? "Show both" : "One at a time"} onPress={onLayout}>
            <Glyph color={t.ink2}>
              <Path d="M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z" />
              {solo ? <Path d="M4 12h16" /> : null}
            </Glyph>
          </BarKey>
          <BarKey testID="split-report" label="Report a problem" onPress={() => openFeedback("SplitRun")}>
            <Glyph color={t.ink2}><Path d="M5 21V4M5 4h11l-2 4 2 4H5" /></Glyph>
          </BarKey>
        </>
      ) : (
        <BarKey testID="split-swap" label="Swap the halves" onPress={onSwap}>
          <Glyph color={t.ink2}><Path d="M8 4v16M8 4L4.5 7.5M8 4l3.5 3.5M16 20V4M16 20l-3.5-3.5M16 20l3.5-3.5" /></Glyph>
        </BarKey>
      )}
    </View>
  );
}

/* ---------------------------------------------------------- the two halves */

const SHARE_MIN = 0.25, SHARE_MAX = 0.75;   // the upper half's share of the height
const KEYS_SHARE = 0.62;                    // the touched half's, while the keyboard is up
const clamp = (v) => Math.min(SHARE_MAX, Math.max(SHARE_MIN, v));
const EMPTY = { depth: 0, route: null };

/* What a half's navigator could not do itself. Back with nothing to go back
   to (a finished run's Back, say) offers the list for that half; a screen the
   half does not hold goes to the app's navigator and opens over the split.
   → "pick" | an action for the app | null. Exported for the test. */
export function forwarded(action) {
  const type = action && action.type;
  if (type === "GO_BACK" || type === "POP" || type === "POP_TO_TOP") return "pick";
  const p = (action && action.payload) || {};
  if (!p.name) return null;
  if (type === "PUSH") return StackActions.push(p.name, p.params);
  // A replace would replace the split itself; over it is what was meant.
  if (type === "NAVIGATE" || type === "REPLACE" || type === "JUMP_TO") return CommonActions.navigate(p.name, p.params);
  return null;
}

export function SplitRun({ navigation, route }) {
  const t = useTheme();
  const navTheme = useNavTheme();
  const { update } = useSession();
  const focused = useIsFocused();
  const insets = React.useContext(SafeAreaInsetsContext) || { top: 0, bottom: 0 };
  const win = useWindowDimensions();
  const wide = win.width > win.height;
  const p = (route && route.params) || {};
  const first = useRef(splitPair([p.top, p.bottom])).current;

  /* The two halves keep their identity (0 and 1) for as long as the screen
     lives; `flipped` only changes which is drawn first, so swapping them
     moves both without restarting either. `n` restarts one, for a module
     picked again. */
  const [mods, setMods] = useState(() => [{ id: first[0], n: 0 }, { id: first[1], n: 0 }]);
  const [flipped, setFlipped] = useState(false);
  const [share, setShare] = useState(0.5);
  const [info, setInfo] = useState([EMPTY, EMPTY]);
  const [picking, setPicking] = useState(null);
  const [active, setActive] = useState(0);
  /* The Flip layout: one half on screen, the other kept as it was behind a
     key on the bar. The half on show is the one last touched (`active`). */
  const [solo, setSolo] = useState(!!p.flip);
  const soloRef = useRef(solo);
  soloRef.current = solo;
  const refs = useRef([createNavigationContainerRef(), createNavigationContainerRef()]).current;
  const upper = flipped ? 1 : 0;

  const onState = useMemo(() => [0, 1].map((k) => () => {
    const ref = refs[k];
    if (!ref.isReady()) return;
    const state = ref.getRootState();
    const r = ref.getCurrentRoute() || null;
    const depth = state ? state.index || 0 : 0;
    setInfo((old) => {
      if (old[k].depth === depth && (old[k].route && old[k].route.key) === (r && r.key)) return old;
      const next = old.slice();
      next[k] = { depth, route: r };
      return next;
    });
  }), [refs]);
  const onUnhandled = useMemo(() => [0, 1].map((k) => (action) => {
    const to = forwarded(action);
    if (to === "pick") setPicking(k);
    else if (to && navRef.isReady()) navRef.dispatch(to);
  }), []);

  const pick = (k, id) => {
    setPicking(null);
    // The module the other half holds: the halves change places instead.
    if (mods[1 - k].id === id) { if (solo) setActive(1 - k); else setFlipped((f) => !f); return; }
    setMods((old) => { const next = old.slice(); next[k] = { id, n: old[k].n + 1 }; return next; });
    setInfo((old) => { const next = old.slice(); next[k] = EMPTY; return next; });
  };
  // What is open is what the chooser offers next time, in the order drawn.
  const ids = flipped ? [mods[1].id, mods[0].id] : [mods[0].id, mods[1].id];
  const idsKey = ids.join(",");
  useEffect(() => {
    update((s) => (String(s.split) === idsKey && !!s.splitFlip === solo ? s
      : { ...s, split: idsKey.split(","), splitFlip: solo }));
  }, [idsKey, solo]);   // eslint-disable-line react-hooks/exhaustive-deps

  /* Hardware Back belongs to the half last touched, then to leaving. Every
     navigation container listens for Back whether or not it is on screen, a
     half's included, and the newest listener is asked first: so this one is
     registered after the halves' (a parent's effect runs after its
     children's, and again whenever a half restarts) and always answers —
     with something pushed over the split, by stepping the app back as its own
     container would have. */
  const activeRef = useRef(0);
  activeRef.current = active;
  const restarts = `${mods[0].id}:${mods[0].n}|${mods[1].id}:${mods[1].n}`;
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (!navigation.isFocused()) {
        if (navRef.isReady() && navRef.canGoBack()) { navRef.goBack(); return true; }
        return false;
      }
      const mine = refs[activeRef.current];
      if (mine.isReady() && mine.canGoBack()) mine.goBack();
      else navigation.goBack();
      return true;
    });
    return () => sub.remove();
  }, [navigation, refs, restarts]);

  /* The dictionary half takes every full entry asked for while the split is
     in front (words.js). */
  const dict = mods[0].id === "dictionary" ? 0 : mods[1].id === "dictionary" ? 1 : -1;
  useEffect(() => {
    if (!focused || dict < 0) return undefined;
    const sink = (entry) => {
      const ref = refs[dict];
      if (!ref.isReady()) return false;
      ref.dispatch(StackActions.push("Word", entry.pos ? { word: entry.key, pos: entry.pos } : { word: entry.key }));
      // One at a time: the entry is what was asked for, so it comes forward.
      if (soloRef.current) setActive(dict);
      return true;
    };
    setFullSink(sink);
    return () => setFullSink(null);
  }, [focused, dict, refs]);

  /* Dragging the lower bar moves the divide. */
  const length = useRef(0);
  const shareRef = useRef(share);
  shareRef.current = share;
  const from = useRef(0.5);
  const wideRef = useRef(wide);
  wideRef.current = wide;
  const grip = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: () => { from.current = shareRef.current; },
    onPanResponderMove: (_e, g) => {
      if (!length.current) return;
      setShare(clamp(from.current + (wideRef.current ? g.dx : g.dy) / length.current));
    },
  })).current;

  const keys = useKeyboardPad();
  const upperShare = keys > 0 ? (active === upper ? Math.max(share, KEYS_SHARE) : Math.min(share, 1 - KEYS_SHARE)) : share;
  const flexOf = (k) => (solo ? 1 : k === upper ? upperShare : 1 - upperShare);
  const isUpper = (k) => (solo ? k === active : k === upper);
  const touch = (k) => () => { if (!soloRef.current && activeRef.current !== k) setActive(k); };

  const half = (k) => {
    const mod = moduleById(mods[k].id);
    return (
      <View key={k} testID={`split-pane-${k}`} onTouchStart={touch(k)}
            style={{ flex: flexOf(k), minHeight: 0, minWidth: 0, overflow: "hidden",
                     display: solo && k !== active ? "none" : "flex" }}>
        <PaneBar id={k} mod={mod} info={info[k]} upper={isUpper(k)} grip={grip.panHandlers}
                 solo={solo} other={moduleById(mods[1 - k].id)}
                 onFlip={() => setActive(1 - k)} onLayout={() => setSolo((v) => !v)}
                 onBack={() => { if (refs[k].isReady() && refs[k].canGoBack()) refs[k].goBack(); }}
                 onPick={() => setPicking(k)}
                 onLeave={() => navigation.goBack()}
                 onSwap={() => setFlipped((f) => !f)} />
        <View style={{ flex: 1 }}>
          <Pane key={`${mods[k].id}:${mods[k].n}`} mod={mod} paneRef={refs[k]} theme={navTheme}
                onState={onState[k]} onUnhandled={onUnhandled[k]} />
        </View>
      </View>
    );
  };

  const reverse = flipped ? "-reverse" : "";
  return (
    <PaneContext.Provider value={true}>
      <View testID="split-run"
            style={{ flex: 1, backgroundColor: t.bg, paddingTop: insets.top,
                     paddingBottom: keys > 0 ? keys : insets.bottom }}>
        <View style={{ flex: 1, flexDirection: `${wide ? "row" : "column"}${reverse}` }}
              onLayout={(e) => { length.current = wide ? e.nativeEvent.layout.width : e.nativeEvent.layout.height; }}>
          {half(0)}
          {half(1)}
        </View>
      </View>
      {picking !== null ? (
        <Sheet testID="split-picker" title={solo ? "Change" : picking === upper ? "Top" : "Bottom"} onClose={() => setPicking(null)}
               maxHeight="80%">
          <Catalogue prefix="split-pick" value={mods[picking].id} other={mods[1 - picking].id}
                     onPick={(id) => pick(picking, id)} />
        </Sheet>
      ) : null}
    </PaneContext.Provider>
  );
}
