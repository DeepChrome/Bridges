/* Shared UI primitives — the look since 2026-11-18 (CLAUDE.md 30cz): Inter
 * with real weights, rounded corners, no shadows, a control told from a
 * container by a solid tonal fill and never by a hairline alone. The shapes
 * are components so spacing, radii and colours stay in one place instead of
 * being retyped per screen; a screen that draws its own button, row or
 * heading is the defect, not the exception (§30s).
 */

import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import {
  View, Pressable, ScrollView, ActivityIndicator, StyleSheet, Modal, Animated, Image, Switch, Keyboard,
  RefreshControl,
} from "react-native";
/* Renamed on the way in: the app's own `Text` and `TextInput` are defined below
   and are what everything else imports (font.test.js). */
import { Text as RNText, TextInput as RNTextInput } from "react-native";
import * as Clipboard from "expo-clipboard";
import { SafeAreaView, SafeAreaInsetsContext } from "react-native-safe-area-context";
import { hidesTabBar } from "./fullscreen";
import Svg, { Path, SvgXml, Circle } from "react-native-svg";
import { iconFor } from "@core/icons";
import { AV, AV_IDS, AV_LEGACY, avatarOf } from "@core/avatars";
import { CAST_FACES } from "./castfaces";
import { useTheme, radius, space, type, faceFor, useShadow, look, capsStyle, useChrome } from "./theme";
import { useFill, usePress, useEnter, motionOff } from "./motion";
import { say, hasRealAudio, hasRussianVoice, probeVoices, onVoicesChanged, onAudioFailure } from "./audio";
import { MicButton } from "./mic";
import { Linked, navRef } from "./words";

/* How deep a control's edge is, and how far it travels when pressed. One
   number, so a quiz answer and the primary button are pressed by the same
   amount. */
export const LIP = 4;

/* A control that is pressed *into its own edge*.
 *
 * Every pressable in the app already had an edge — a thicker bottom border that
 * thinned on press — and it read as flat anyway, because **the control never
 * moved**. Thinning a border changes the box; it does not look like something
 * being pushed. The owner, 2026-09-17, after a pass that only recoloured
 * things: *"I don't see any differences in the UI feel."*
 *
 * The model that works is the one the path discs already used: a container of
 * fixed height painted in the edge colour, with the face sliding down into it.
 * Height never changes, so nothing below reflows — which is the reason the
 * naive version (shrink the border, translate the view) cannot be used in a
 * flex column.
 *
 * `edge` is a darker tint of the face, never a blur: the depth here is physical.
 * The caller owns layout, so `style` goes on the container and the face keeps
 * only what it looks like — the same split `Btn` makes, and what keeps a
 * control's own style readable in the render tree (§20a). */
/* Prose can be selected and copied — a long press on a sentence, a word's
   meaning, the AI's answer (the owner, 2026-10-13: "standard long
   pressability to highlight and copy/paste things throughout the app").
   Not inside a control: on Android a selectable text takes the touch for
   itself, and a row or button holding one stops pressing. So `Lift`, `Row`
   and `Chip` put their children under `NoSelect`, and the prose components
   (`Linked`, `Marked`, `Note`) ask `useSelectable()` before turning it on.
   A caller may still say `selectable={false}` on one piece. */
const NoSelect = React.createContext(false);
export const useSelectable = () => !React.useContext(NoSelect);
export const Unselectable = ({ children }) => <NoSelect.Provider value>{children}</NoSelect.Provider>;

export function Lift({ children, edge, fill, border, r = radius.md, style, flat,
                      onPress, disabled, testID, label, hint, role = "button", state,
                      lip = LIP, bw = 2 }) {
  const live = !disabled && !!onPress;
  const t = useTheme();
  /* A look with no depth (Metro, themes.js): the control is a soft slab — a
     hairline round a pale fill, nothing round a coloured one (the border is
     the fill's own colour, so sizes do not move) — and a press dims it
     instead of sinking it. The ink outline it first had read as harsh. */
  if (look.flat && !flat) {
    const neutral = fill === t.surface || fill === t.surface2 || fill === t.bg;
    /* `bare` (Night): nothing is outlined. A card is a lighter surface on the
       page and a control a fill, as on the design the owner chose; a hairline
       round each made a screen of boxes. */
    const outline = neutral && !look.bare ? t.line : fill;
    return (
      <View style={[{ borderRadius: r }, style]}>
        <Pressable testID={testID} onPress={live ? onPress : undefined} accessibilityRole={role}
                   accessibilityLabel={label} accessibilityHint={hint} accessibilityState={state}
                   style={({ pressed }) => ({ backgroundColor: fill, borderColor: outline, borderWidth: 1.5,
                     borderRadius: r, opacity: pressed && live ? 0.72 : 1 })}>
          <NoSelect.Provider value>{children}</NoSelect.Provider>
        </Pressable>
      </View>
    );
  }
  return (
    <View style={[{ backgroundColor: flat ? "transparent" : edge, borderRadius: r,
                    paddingBottom: flat ? 0 : lip }, style]}>
      <Pressable
        testID={testID}
        onPress={live ? onPress : undefined}
        accessibilityRole={role}
        accessibilityLabel={label}
        accessibilityHint={hint}
        accessibilityState={state}
        style={({ pressed }) => ({
          backgroundColor: fill,
          borderColor: border === undefined ? edge : border,
          borderWidth: flat ? 0 : bw,
          borderRadius: r,
          transform: [{ translateY: pressed && live && !flat ? lip : 0 }],
        })}
      >
        <NoSelect.Provider value>{children}</NoSelect.Provider>
      </Pressable>
    </View>
  );
}

/* The app's `Text`, and the only one anything may import.
 *
 * React Native has no global font: a `Text` that names a size and not a family
 * silently falls back to the system one, and two typefaces on a screen read as a
 * bug rather than as a choice. So every piece of text in the app comes through
 * here, `font.test.js` asserts that nothing imports `Text` from react-native,
 * and the typeface is set in exactly one place.
 *
 * It also turns a weight into a **face**. Android does not synthesise weights
 * for a named family — `fontWeight: "700"` on the regular file is ignored and
 * the text comes out light while the code says bold — so the weight asked for
 * picks the file that has it. A caller writes `fontWeight` as it always did.
 *
 * `flatten` because a style may be an array, and the weight can be in any of
 * its entries. */
/* **A text with no colour of its own is the theme's ink, not black** (the
   owner, 2026-10-03: "the text was black when I thought we already fixed
   that"). React Native's default is black whatever the theme, so a heading
   written without a colour vanished on the dark paper — the resume prompt's
   title, and before it the restore screen. Only the outermost text takes the
   default: a span inside another text inherits its parent's colour, as a word
   link inside a brand-coloured sentence must. */
const InText = React.createContext(false);
/* What dims the screen behind a Sheet or a Bubble — one value, so the two
   cannot drift apart (they were 0.45 and 0.55). Not a theme token: it sits
   over both palettes and is black in both. */
const SCRIM = "rgba(0,0,0,0.5)";
export function Text({ style, children, ...rest }) {
  const t = useTheme();
  const nested = React.useContext(InText);
  const flat = StyleSheet.flatten(style) || {};
  /* The face carries the weight. Each face is one file, and Android asked
     for a weight a family has no file for falls back to the system font —
     the path's chapter titles and every button once came out in Roboto
     while 700 happened to match (§30bj). */
  const weight = !flat.fontFamily ? { fontWeight: "normal" } : null;
  const ink = nested || flat.color ? null : { color: t.ink };
  return (
    <RNText {...rest} style={[ink, style, { fontFamily: flat.fontFamily || faceFor(flat.fontWeight) }, weight]}>
      {/* Plain strings cannot hold a nested text, so they need no provider
          (and stay the text's own children, which is what a test reads). */}
      {nested || typeof children === "string" || typeof children === "number"
        ? children : <InText.Provider value>{children}</InText.Provider>}
    </RNText>
  );
}

/* Typed answers are text too, in the same face as everything else. */
export function TextInput({ style, placeholderTextColor, ...rest }) {
  const t = useTheme();
  const flat = StyleSheet.flatten(style) || {};
  /* The ink is the theme's unless the caller says otherwise: a bare input
     took Android's default black, which on the dark theme put the tutor's
     typed question in black on near-black (the emulator, 2026-10-15). */
  return <RNTextInput {...rest} placeholderTextColor={placeholderTextColor || t.ink3}
                      style={[{ color: t.ink }, style, { fontFamily: faceFor(flat.fontWeight) }, { fontWeight: "normal" }]} />;
}

/* `fill` makes the content container grow to the height of the screen, which is what
   lets a step's primary action sit at the foot of it with marginTop:"auto" instead of
   floating wherever the card happens to end. Opt-in per screen: a list does not want
   its last row shoved to the bottom. */
/* `safeTop` keeps the status-bar inset. Only the gate wants it: every other
   screen sits under a navigation header that has already taken that space, and
   taking it a second time put an empty band the height of the status bar at the
   top of every screen in the app — about 48 px of nothing under every header,
   which is most of why the screens read as floating. */
/* `footer` pins a screen's action to the bottom, off the scroll.
 *
 * `fill` puts it at the foot of the *content*, which is right when the content
 * is shorter than the screen and wrong when it is longer: the quiz builder's
 * Start sat under thirty-four chapters of unit chips, so the one thing the
 * screen is for could only be reached by scrolling past everything it offers.
 *
 * For a screen that keeps the tab bar — which is every screen long enough to
 * want this, since a run has no tab bar and its action already sits at the foot
 * via `fill`. A run that wants a pinned footer would need to add the bottom
 * safe-area inset itself; nothing does yet, and guessing at it here is how the
 * inset came to be applied twice in the first place. */
/* The three together (screen.test.js renders all eight combinations):
 *
 *   prop     | on                                    | off
 *   ---------|---------------------------------------|---------------------------
 *   fill     | content container grows to the screen | content is as tall as it is
 *   safeTop  | the status-bar inset is taken here    | a header above took it
 *   footer   | a bar off the scroll, hairline above, | nothing; scroll padding 40
 *            | scroll padding 24 to clear it         |
 */
/* How much of the screen the keyboard covers, while it is up. The app draws
   edge to edge, so `adjustResize` does nothing and the window is never what
   resizes (Gate.js found this first): a text field at the foot of a screen
   sits behind the keys, and a scroll view's last rows cannot be reached. A
   screen that holds one pads its foot by this. */
export function useKeyboardPad() {
  const [pad, setPad] = useState(0);
  useKeyboardEvents((e) => setPad(e.height), () => setPad(0));
  return pad;
}

function useKeyboardEvents(onShow, onHide) {
  const latest = useRef({ onShow, onHide });
  latest.current = { onShow, onHide };
  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", (e) => {
      const c = (e && e.endCoordinates) || {};
      latest.current.onShow({ height: c.height || 0, top: c.screenY });
    });
    const hide = Keyboard.addListener("keyboardDidHide", () => latest.current.onHide());
    return () => { show.remove(); hide.remove(); };
  }, []);
}

/* How far the keyboard overlaps a view anchored at the foot of the screen —
   a sheet. Measured, not assumed: a Modal is its own window, and whether
   Android resizes it for the keyboard differs by device, so a fixed pad
   would shrink a resized sheet twice. The view's bottom is measured when the
   keyboard opens; only the part under the keys is padded. `measure` is
   injectable for the tests, which have no layout. */
export function useKeyboardOverlap(measure = measureBottom) {
  const ref = useRef(null);
  const [pad, setPad] = useState(0);
  useKeyboardEvents((k) => {
    if (!Number.isFinite(k.top)) { setPad(k.height); return; }
    measure(ref.current, (bottom) => setPad(bottom == null ? k.height : Math.max(0, Math.round(bottom - k.top))));
  }, () => setPad(0));
  return [ref, pad];
}
function measureBottom(node, cb) {
  if (!node || typeof node.measureInWindow !== "function") { cb(null); return; }
  node.measureInWindow((x, y, w, h) => cb(y + h));
}

/* `onRefresh`: a pull down the page runs it (the path asks the download host
   again). `footer` on a screen with no tab bar under it — a run, a video's
   summary — takes the bottom inset itself, or its button sits on the gesture
   bar (the owner, 2026-11-18, of "Watch video": "the padding issue still
   exists on the bottom"); a screen with the tab bar leaves the inset to it.
   Which it is comes off the navigator's current route (fullscreen.js), and
   nothing when there is no navigator, as in the tests. */
/* True inside one half of split screen (screens/Split.js). The split's own
   frame makes room for the keyboard and the gesture bar once, for both
   halves; a screen drawn in a half must not make it again. */
export const PaneContext = createContext(false);

export function Screen({ children, scroll = true, fill = false, safeTop = false, footer,
                         restoreY, onScrollY, keyboard = false, onRefresh }) {
  const t = useTheme();
  const Body = scroll ? ScrollView : View;
  const inPane = useContext(PaneContext);
  // `keyboard`: the screen has a text field, and makes room for the keys.
  const pad = useKeyboardPad();
  const keyboardPad = keyboard && !inPane ? pad : 0;
  // The context, not the hook: the hook throws with no provider above it,
  // which is every screen a test renders on its own; no provider is no inset.
  const insets = React.useContext(SafeAreaInsetsContext) || { bottom: 0 };
  const route = navRef.isReady && navRef.isReady() && navRef.getCurrentRoute ? navRef.getCurrentRoute() : null;
  const bare = !inPane && route && hidesTabBar(route.name) ? insets.bottom || 0 : 0;   // no tab bar under the screen
  const footerInset = footer ? bare : 0;
  /* A screen that lays itself out to the foot (scroll off, no footer) on a
     run with no tab bar: its last row sat on the gesture bar. Translate's two
     microphone labels did (the emulator walk, 2026-12-02). */
  const footInset = !scroll && !footer ? bare : 0;
  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    setRefreshing(true);
    try { await onRefresh(); } finally { setRefreshing(false); }
  };
  /* `restoreY`/`onScrollY`: a screen that keeps its place (Immerse, 2026-10-01:
     "if you navigate away from the immerse page, it remembers the exact
     state you were in"). The offset is applied once, when the content is tall
     enough to hold it — before that a scrollTo lands short. */
  const body = useRef(null);
  const restored = useRef(!(restoreY > 0));
  const remember = scroll && (onScrollY || restoreY > 0) ? {
    ref: body,
    scrollEventThrottle: 200,
    onScroll: onScrollY ? (e) => onScrollY(e.nativeEvent.contentOffset.y) : undefined,
    onContentSizeChange: (_w, h) => {
      if (restored.current || !body.current || h < restoreY) return;
      restored.current = true;
      body.current.scrollTo({ y: restoreY, animated: false });
    },
  } : null;
  /* Every screen's content arrives rather than appearing. The stack already
     slides the screen in (App.js `withMe`); this is the half-step *inside* it
     that makes the arrival read as one movement instead of a slide followed by
     a snap. Content only — the ground does not move, or the whole app swims.
     Reduced motion is the end state, and under test it lands on the first frame
     (§30n′), so nothing has to settle before it can be pressed or found. */
  const enter = useEnter();
  return (
    <SafeAreaView testID="screen-root" edges={safeTop ? ["top"] : []}
                  style={{ flex: 1, backgroundColor: t.bg }}>
      <Animated.View testID="screen-pane" style={[{ flex: 1, paddingBottom: keyboardPad }, enter]}>
      <Body
        testID="screen-body"
        style={{ flex: 1, paddingBottom: footInset }}
        contentContainerStyle={scroll
          // Clear of the footer, so the last row is not sitting under it.
          ? { padding: space.pad, paddingBottom: footer ? 24 : 40,
              ...(fill ? { flexGrow: 1 } : null) }
          : null}
        // With the keyboard up, a ScrollView's default is to spend the first touch
        // dismissing it and deliver nothing. Every typed answer's Check, the gate's
        // Continue and a tapped search result needed two presses; found on the
        // emulator walkthrough. "handled" lets the button take the press.
        {...(scroll ? { keyboardShouldPersistTaps: "handled" } : null)}
        {...(scroll && onRefresh ? { refreshControl: <RefreshControl refreshing={refreshing} onRefresh={refresh}
                                                                      tintColor={t.brand} colors={[t.brand]} /> } : null)}
        {...remember}
      >
        {children}
      </Body>
      {footer ? (
        <View testID="screen-footer"
              style={{ borderTopWidth: 1, borderTopColor: t.lineSoft,
                       backgroundColor: t.bg,
                       paddingHorizontal: space.pad, paddingTop: 10, paddingBottom: 12 + footerInset }}>
          {footer}
        </View>
      ) : null}
      </Animated.View>
    </SafeAreaView>
  );
}

/* A page's title, at the scale's `title` (COURSE-ROADMAP WP8: two heading
   sizes for the app — a page is `type.title`, a section is `Heading`). */
export function Title({ children, sub }) {
  const t = useTheme();
  return (
    <View style={{ marginBottom: 14 }}>
      <Text style={[{ color: t.ink, fontSize: type.title, fontWeight: "700" }, capsStyle()]}>{children}</Text>
      {sub ? <Text style={{ color: t.ink3, fontSize: type.small, marginTop: 2 }}>{sub}</Text> : null}
    </View>
  );
}

/* The text of a row — a title, an optional second line — at the body size.
   It was written by hand in a hundred rows («<View style={{ flex: 1 }}><Text
   fontSize 15…>»), most of them a point under the type scale; one component
   is what keeps a list reading as one list (COURSE-ROADMAP WP8). */
export function RowText({ title, sub, bold = true, numberOfLines, testID, children }) {
  const t = useTheme();
  return (
    <View style={{ flex: 1 }}>
      <Text testID={testID} numberOfLines={numberOfLines}
            style={{ color: t.ink, fontSize: type.body, fontWeight: bold ? "600" : "400" }}>{title}</Text>
      {sub ? <Muted numberOfLines={numberOfLines}>{sub}</Muted> : null}
      {children || null}
    </View>
  );
}

/* A row with a switch on the right: the whole row toggles it. The nine
   settings rows each wrote the Switch by hand; one component means one track
   colour and one way to say disabled. */
export function ToggleRow({ title, sub, value, onValueChange, testID, disabled, children, last, at }) {
  const t = useTheme();
  return (
    // `last` and `at` are what `List` hands its rows (the hairline, the
    // stagger); a wrapper that dropped them broke the group's last hairline.
    <Row onPress={disabled ? undefined : () => onValueChange(!value)} last={last} at={at}>
      <RowText title={title} sub={sub} bold={false}>{children}</RowText>
      <Switch testID={testID} value={!!value} disabled={disabled} onValueChange={onValueChange}
              accessibilityLabel={typeof title === "string" ? title : undefined}
              trackColor={{ true: look.bare ? t.brand : t.good, false: t.surface3 }}
              thumbColor={look.bare ? (value ? t.ink : t.ink3) : undefined} />
    </Row>
  );
}

/* A round control holding one glyph — the cog, the bulb, a replay, a jump
   to a moment. Eleven screens drew their own at 34, 36, 40 and 44 px; this is
   the one (COURSE-ROADMAP WP8). `size` is what is drawn; the touch target is
   always at least 44 (rule 20.12), the rest made up in `hitSlop`. `on` lights
   it in the brand tint; `fill` replaces the surface (a filled disc). */
export const ICON_TARGET = 44;
/* A filled disc, not a ring: a hairline circle on the page read as an empty
   circle, and the glyph inside it as decoration (the sweep, 2026-11-18). The
   tone is a step up from the page, the brand tint when `on`. */
export function IconButton({ onPress, label, testID, size = 40, on, fill, border = false, children,
                             selected, state, style }) {
  const t = useTheme();
  const slop = Math.max(4, Math.ceil((ICON_TARGET - size) / 2));
  return (
    <Pressable onPress={onPress} testID={testID} hitSlop={slop}
               accessibilityRole="button" accessibilityLabel={label}
               accessibilityState={state || (selected === undefined ? undefined : { selected: !!selected })}
               style={({ pressed }) => [{ width: size, height: size, borderRadius: size / 2,
                 alignItems: "center", justifyContent: "center",
                 borderWidth: border ? 1 : 0, borderColor: on ? t.brand : t.line,
                 backgroundColor: fill || (on ? t.brandBg : t.surface2), opacity: pressed ? 0.6 : 1 }, style]}>
      {children}
    </Pressable>
  );
}

/* `testID` is forwarded deliberately: a wrapper that quietly drops the prop it
   was given has now cost time on Row, Btn and Muted (see the note in §23 about
   props that vanish), and a test then fails on a thing that is plainly drawn. */
export function Card({ children, style, testID }) {
  const t = useTheme();
  const raised = useShadow();
  return (
    <View testID={testID}
          style={[{ backgroundColor: t.surface, borderColor: look.bare ? t.surface : look.flat ? t.line : t.lineSoft, borderWidth: 1,
                    borderRadius: radius.lg, padding: 16 }, raised, style,
                  // Night: a card is its fill; a caller's outline colour is not drawn
                  // (an accent edge on one side, `borderLeftColor`, still is).
                  look.bare ? { borderColor: "transparent" } : null]}>
      {children}
    </View>
  );
}

/* Where the hairlines go is the List's business, not each row's.
 *
 * Every call site used to work it out for itself — `last={k === xs.length - 1}`,
 * or a bare `last` on whichever row happened to be written down last — and the
 * moment a row is inserted *after* the one carrying it, the group loses a
 * hairline in its middle and nothing fails. That is exactly what happened to
 * Settings when "Show the tour" landed under "Right-answer sound", both rows
 * then claiming `last={!st.dev}` (ROADMAP P11.9).
 *
 * The List already knows which of its children renders last, so it says so.
 * `Children.toArray` drops the ones that rendered nothing, which is why a
 * trailing `{cond ? <Row/> : null}` no longer needs the row above it to
 * second-guess the condition. A row nested inside a wrapper is out of reach and
 * keeps its own `last`, as before. */
export function List({ children }) {
  const t = useTheme();
  const raised = useShadow();
  const rows = React.Children.toArray(children);
  return (
    <View style={[{ backgroundColor: t.surface, borderColor: look.bare ? t.surface : look.flat ? t.line : t.lineSoft, borderWidth: 1,
                    borderRadius: radius.lg, overflow: "hidden" }, raised]}>
      {rows.map((row, k) => (
        React.isValidElement(row)
          // `at` staggers the arrival; the row decides what to do with it.
          ? React.cloneElement(row, { last: k === rows.length - 1, at: k })
          : row
      ))}
    </View>
  );
}

export function Row({ children, onPress, disabled, last, testID, at = 0 }) {
  const t = useTheme();
  /* A row presses less than a button does: it sits in a group, and a row that
     shrinks as much as a standalone control makes the whole list look loose. */
  const press = usePress({ to: 0.985 });
  const live = !disabled && !!onPress;
  /* Rows arrive one after another rather than all at once — a short stagger
     inside the screen's own arrival, so a list reads as filling in rather than
     as a block that was already there. Capped at six: beyond that the last rows
     would still be moving after the learner had started reading the first, and
     a stagger that outlasts attention is decoration (§25). Six pixels, not ten,
     because the screen is already rising underneath it. */
  const enter = useEnter([], { delay: Math.min(at, 5) * 35, distance: 6 });
  /* The scale lives on a wrapper, not on the Pressable. Making the Pressable
     itself animated hid its resolved style from the render tree, and §20a says
     a native visual contract is held there — three tests that read a hairline
     and a fill colour went blind in the same commit that added the animation. */
  /* Both transforms in one list, not two styles in an array. A style array
     merges by property, so `transform` from the second would have replaced the
     first outright: the rows would have faded in without moving, and every test
     here would still have passed. */
  const arriving = live
    ? { opacity: enter.opacity, transform: enter.transform.concat(press.style.transform) }
    : enter;
  return (
    <Animated.View style={arriving}>
      <Pressable
        testID={testID}
        /* A row that does something is a button and has to say so. Without a
           role a screen reader reads the text inside and gives no hint that
           it can be activated — the control is invisible to exactly the
           person who most needs telling. A row with no `onPress` is not a
           button and must not claim to be. */
        accessibilityRole={onPress ? "button" : undefined}
        accessibilityState={onPress ? { disabled: !!disabled } : undefined}
        onPress={disabled ? undefined : onPress}
        onPressIn={live ? press.onPressIn : undefined}
        onPressOut={live ? press.onPressOut : undefined}
        style={({ pressed }) => ({
          flexDirection: "row", alignItems: "center", gap: 12,
          paddingVertical: 14, paddingHorizontal: 16,
          borderBottomWidth: last ? 0 : 1, borderBottomColor: t.lineSoft,
          backgroundColor: pressed && !disabled ? t.surface2 : "transparent",
          opacity: disabled ? 0.5 : 1,
          minHeight: 56,
        })}
      >
        {onPress ? <NoSelect.Provider value>{children}</NoSelect.Provider> : children}
      </Pressable>
    </Animated.View>
  );
}

/* How big a button is (2026-10-01, the owner: "buttons should be less bulky
   and AI looking. Make them polished, text centered, only as big as they
   need to be"). It was every button full width, 48 px tall inside a 2 px
   border on a 4 px lip — a slab. Now a button is as wide as its label with
   room either side, 44 px tall, its edge a 3 px lip and no border on a filled
   one; `block` keeps the full width for the one action a screen or sheet is
   for (a footer, the quiz's Check). */
const BTN_LIP = 3;
/* The fill, edge and label colour of each kind of button — read by `Btn` and
   by Study's grade buttons, which used to keep a copy (COURSE-ROADMAP WP8). */
export function toneOf(t, kind) {
  return {
    plain: { bg: t.surface2, border: t.surface2, fg: t.ink, edge: t.surface3 },
    pri: { bg: t.brand, border: t.brandDim, fg: t.brandOn, edge: t.brandDim },
    good: { bg: t.good, border: t.goodDim, fg: t.goodOn, edge: t.goodDim },
    bad: { bg: t.bad, border: t.badDim, fg: t.badOn, edge: t.badDim },
    danger: { bg: t.badBg, border: t.badBg, fg: t.bad, edge: t.line },
    ghost: { bg: "transparent", border: "transparent", fg: t.ink2, edge: t.line },
    link: { bg: "transparent", border: "transparent", fg: t.brandInk, edge: t.line },
  }[kind];
}
export function Btn({ label, onPress, kind = "plain", disabled, style, testID, block }) {
  const t = useTheme();
  const tone = {
    /* A solid tone, no hairline. A plain button used to carry the surface
       colour, the line colour and the card radius — which is a card, and on
       the unit screen "Test out of this section" read as an empty panel
       somebody had forgotten to fill in. A control has to differ from a
       container somewhere: a container here is a surface with a soft line
       round it, so a control is a solid fill with a darker edge under it and
       no line at all (the owner, 2026-11-18: "buttons should be clearly
       buttons"). */
    plain: { bg: t.surface2, border: t.surface2, fg: t.ink },
    pri: { bg: t.brand, border: t.brandDim, fg: t.brandOn },
    good: { bg: t.good, border: t.goodDim, fg: t.goodOn },
    bad: { bg: t.bad, border: t.badDim, fg: t.badOn },
    /* An action that destroys something — Reset progress — looked like every
       button beside it (the walkthrough, 2026-09-30). Tinted, not filled: it
       must look dangerous, not urgent. `bad` on `badBg` is an audited text pair
       (tools/contrast.js), so nothing here is picked by eye. */
    danger: { bg: t.badBg, border: t.badBg, fg: t.bad },
    ghost: { bg: "transparent", border: "transparent", fg: t.ink2 },
    /* A ghost that has nothing around it to say it is a control.
     *
       A `ghost` reads as a control because of where it sits — beside a row's
       text, in a sheet's footer — and the grey is deliberate restraint. On its
       own in the middle of a screen that context is gone, and it reads as a
       caption: "Show the table · counts as a hint" sat above the answer box on
       every written drill looking exactly like an instruction, so the one hint
       the runner offers was invisible. Colour is the cheapest thing that says
       "press me" without giving it a box back. */
    link: { bg: "transparent", border: "transparent", fg: t.brandInk },
  }[kind];
  /* The three-pixel bottom border is the button's weight; pressing takes it to
     one and drops the button by two, which is the shape of something being
     pushed down. That part was already right — what was missing is that it
     happened in one frame. The scale spring is what makes it read as physical
     rather than as a redraw. */
  const press = usePress();
  /* A disabled button stops looking like the button it is. Fading a filled
     primary to 45 % still reads as a filled primary with pale text — on the
     way-in screen (§30p) the Continue looked live until you pressed it. A
     disabled control takes the neutral tone whatever kind it was asked for,
     which is the difference between "not yet" and "broken". */
  /* …except a ghost, which has no box to keep. Giving it the neutral fill drew
     a grey panel where there had been bare text, so "◀ Previous" on the first
     card of Study sat in a box beside a boxless "Skip ▶" — a pair of controls
     that stopped looking like a pair the moment one of them was unavailable. */
  const shown = disabled
    ? (kind === "ghost" ? { ...tone, fg: t.ink3 } : { bg: t.surface2, border: t.line, fg: t.ink3 })
    : tone;
  /* The caller's `style` is always layout — a margin, or `flex: 1` in a row of
     two buttons — so it goes on the wrapper with the transform, and the
     Pressable keeps only what it looks like. That split is also what keeps the
     button's own style readable in the render tree (§20a). */
  /* The one control that is the point of the screen sits above it. Only `pri`,
     and only when it is live: a shadow under a button nobody may press says the
     opposite of what it is for. */
  const lift = useShadow("lift");
  /* A ghost and a link have no box, so they have no edge to be pressed into;
     they keep the scale alone. Everything with a fill goes through `Lift` and
     actually travels — the border used to thin from 3 to 1, which changes the
     shape of a button without ever looking like one being pushed. */
  const flat = kind === "ghost" || kind === "link";
  /* `edge` is a darker tint of the fill, which is what makes the depth read as
     the control's own rather than as a grey line under it. `plain` and every
     disabled control take the neutral line, since their fill is already a
     neutral. */
  const edge = disabled ? t.line
    : kind === "pri" ? t.brandDim
    : kind === "good" ? t.goodDim
    : kind === "bad" ? t.badDim
    : kind === "plain" ? t.surface3
    : t.line;
  return (
    /* Content-sized unless `block`. The floor on width is for a box — a one-word
       box looks like a chip — and a ghost or a link has none: given one, the
       creators' "Patreon · Site · YouTube" stopped fitting a row and wrapped. */
    <Animated.View style={[block ? { alignSelf: "stretch" }
                                 : { alignSelf: "center", minWidth: flat ? undefined : 120 },
                           style, disabled ? null : press.style,
                           kind === "pri" && !disabled ? lift : null]}>
      <Lift
        testID={testID}
        flat={flat}
        edge={edge}
        fill={shown.bg}
        border={shown.border}
        // `pill` (Night): a button is a capsule, as on the chosen design.
        r={look.pill && !flat ? 28 : radius.md}
        lip={BTN_LIP}
        bw={disabled ? 1 : 0}
        disabled={disabled}
        onPress={onPress}
        /* The label is read off the text inside, so it is deliberately not
           repeated as an `accessibilityLabel` — one there would *replace*
           what the button says rather than add to it. What was missing is the
           role and the state: a control that looks greyed out has to announce
           that it is, and a reader that cannot tell a button from a caption
           cannot use the app at all. */
        state={{ disabled: !!disabled }}
      >
        <View style={{ paddingVertical: 12, paddingHorizontal: 22,
                       alignItems: "center", minHeight: 48,
                       justifyContent: "center" }}>
          {/* Semibold at 16: the label reads as a control without shouting.
              **One line, always** (the owner, 2026-11-12: "I see buttons that
              have text on two lines"): a label is a label (rule 20.7), and a
              button that wraps is a layout putting two long buttons side by
              side — fix the layout; this is the floor under it, shrinking the
              type a little rather than breaking the line. */}
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}
                style={{ color: shown.fg, fontWeight: "600", fontSize: 16, textAlign: "center",
                         ...(look.caps && !flat ? { textTransform: "uppercase", letterSpacing: 1.6 } : null) }}>{label}</Text>
        </View>
      </Lift>
    </Animated.View>
  );
}

/* A bottom sheet — the one shape for a word's summary, a question's table, the
   Study picker and Settings, which each used to carry the same backdrop, handle
   and radius in their own words (P9.16). A press on the backdrop closes it;
   `title` (a string) or `header` (a node) sits above the scrolling body and
   `footer` below it, off the scroll, so the sheet's action never scrolls away.

   **The backdrop is a sibling behind the sheet, not a parent around it.** It
   used to be a Pressable wrapping the sheet, with a second, do-nothing
   Pressable as the sheet itself to stop taps reaching the backdrop. A
   Pressable claims the touch responder the moment a finger lands on it, so
   every swipe that began on the sheet's content was taken by that
   press-swallower and never reached the ScrollView — the body scrolled only
   where a child happened to claim the touch first (a horizontal table, a word
   link). The owner, 2026-09-28: *"it's very hard to scroll by swiping. Seems
   like I have to click in specific places."* Stacked this way the sheet is on
   top, touches on it never reach the backdrop at all, and there is nothing
   between a finger and the scroll.

   The ScrollView also shrinks now (`flexShrink: 1`). React Native's default is
   0, so inside a sheet capped at `maxHeight` a long body grew to its content's
   height instead of scrolling within the cap, and pushed the footer down with
   it. */
/* `tall` opens the sheet at TALL_HEIGHT of the screen whatever it holds, for a
   sheet that is a place to stay — the AI conversation — rather than a glance;
   its body grows to fill, so the input sits at the foot. */
const TALL_HEIGHT = "88%";
export function Sheet({ visible = true, onClose, title, header, children, footer,
                        maxHeight = "85%", tall, testID }) {
  const t = useTheme();
  // A sheet with a text field (the ask sheet, the feedback form) makes room
  // for the keys; see useKeyboardOverlap.
  const [panel, keyboardPad] = useKeyboardOverlap();
  return (
    <Modal transparent animationType="slide" visible={visible} onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: "flex-end" }}>
        <Pressable
          testID="sheet-backdrop"
          accessibilityRole="button"
          accessibilityLabel="Close"
          onPress={onClose}
          style={[StyleSheet.absoluteFill, { backgroundColor: SCRIM }]}
        />
        <View
          ref={panel}
          testID={testID}
          style={{ backgroundColor: t.bg, borderTopLeftRadius: radius.xl,
                   borderTopRightRadius: radius.xl, padding: 16, paddingBottom: 22 + keyboardPad,
                   ...(tall ? { height: TALL_HEIGHT } : { maxHeight }) }}
        >
          <View style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: t.surface3,
                         alignSelf: "center", marginBottom: 14 }} />
          {header ? header : title ? (
            <Text style={{ color: t.ink, fontSize: type.head, fontWeight: "700", marginBottom: 14 }}>
              {title}
            </Text>
          ) : null}
          <ScrollView testID="sheet-body" style={{ flexGrow: tall ? 1 : 0, flexShrink: 1 }}
                      keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
          {footer || null}
        </View>
      </View>
    </Modal>
  );
}

/* The detail behind a short label, in a bubble over a dimmed screen (the
   owner, 2026-10-04: "only provide details if clicked in sort of a bubble
   format that shades out the rest of the screen… use this type of
   interaction as often as possible"). A label on the screen, the sentence
   behind a tap. Smaller than a Sheet and centred, because it is a glance,
   not a place. The backdrop is a sibling behind the card, as in Sheet (§23:
   a Pressable around a ScrollView takes the swipe). */
export function Bubble({ visible = true, onClose, title, children, footer, testID = "bubble" }) {
  const t = useTheme();
  return (
    <Modal transparent animationType="fade" visible={visible} onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: "center", alignItems: "center", padding: 24 }}>
        <Pressable testID="bubble-backdrop" accessibilityRole="button" accessibilityLabel="Close"
                   onPress={onClose}
                   style={[StyleSheet.absoluteFill, { backgroundColor: SCRIM }]} />
        <View testID={testID}
              style={{ width: "100%", maxWidth: 380, maxHeight: "70%", backgroundColor: t.surface,
                       borderRadius: radius.xl, borderWidth: 1, borderColor: t.lineSoft, padding: 20 }}>
          {title ? (
            <Text style={{ color: t.ink, fontSize: type.head, fontWeight: "700", marginBottom: 8 }}>{title}</Text>
          ) : null}
          <ScrollView style={{ flexGrow: 0, flexShrink: 1 }}>{children}</ScrollView>
          {footer || null}
        </View>
      </View>
    </Modal>
  );
}

/* The cog, drawn once, on the video overlay (screens/Video.js). A screen's
   options open from the header's menu since 2026-11-19 (headermenu.js); the
   `CogButton` that sat beside a drill's progress went with that. */
export const COG_PATH = "M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z";

/* The reference a learner can always reach for (the owner, 2026-09-27: *"when
   you're asking them to perform a specific skill, make sure there's a
   lightbulb available"*). Same 40 px disc as the cog, because they are the two
   icon controls a run screen carries and two shapes would read as two
   unrelated things; `on` lights it while its sheet is open.

   The path is here rather than in Talk.js, which drew the app's only bulb
   until now — one drawing, so the hint in a conversation and the reference in
   a drill are visibly the same offer. */
export const BULB_PATH = "M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.6 1 1.4 1 2.5h6c0-1.1.3-1.9 1-2.5A6 6 0 0 0 12 3z";

export function BulbButton({ onPress, testID = "bulb", label = "Reference", on, size = 40 }) {
  const t = useTheme();
  const glyph = Math.round(size / 2);
  return (
    <IconButton onPress={onPress} testID={testID} label={label} on={on} size={size}>
      <Svg width={glyph} height={glyph} viewBox="0 0 24 24" fill="none"
           stroke={on ? t.brandInk : t.ink2}
           strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
        <Path d={BULB_PATH} />
      </Svg>
    </IconButton>
  );
}

/* ---- text *about* Russian: one treatment, everywhere the app writes it ---- */

/* The app writes English about Russian in four places — the verdict's
 * explanation, Say's feedback, Talk's summary, the tutor's note — and until
 * 2026-09-26 each was a flat grey paragraph. The owner, of the first
 * explanation to reach his phone: *"a large ugly verbose block of text… I'd
 * like to see it be concise, and also have some sort of consistent formatting
 * throughout the app."*
 *
 * The treatment is one rule: **the Russian in the sentence is the loud part.**
 * A form inside «guillemets» is drawn in the brand colour at weight 700 and
 * the guillemets themselves are dropped, because colour and weight are the
 * quoting. The eye lands on «книги» before it reads the clause around it,
 * which is the whole of what the learner needs from a two-line note.
 *
 * **It does not depend on the model remembering.** Every prompt asks for
 * guillemets, and a reply that forgets them still reads right: with none in
 * the string, the Cyrillic runs are marked instead. A renderer that only
 * worked when the model behaved would be a formatting rule that quietly
 * stops applying.
 */
/* Non-global sources: a `g` regex carries `lastIndex` between calls, so the
   shared constants are compiled fresh per call rather than reused. */
const MARKED = "«([^»]+)»";
const CYR_RUN = "[\\u0400-\\u04FF\\u0300\\u0301]+(?:-[\\u0400-\\u04FF\\u0300\\u0301]+)*";

/* -> [{ text, mark? }]. Exported for the test. */
export function splitMarked(text) {
  const s = text == null ? "" : String(text);
  const out = [];
  let last = 0, m;
  const re = new RegExp(new RegExp(MARKED).test(s) ? MARKED : CYR_RUN, "g");
  while ((m = re.exec(s))) {
    if (m.index > last) out.push({ text: s.slice(last, m.index) });
    out.push({ text: m[1] === undefined ? m[0] : m[1], mark: true });
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push({ text: s.slice(last) });
  return out;
}

/* The Russian a `Marked` line sets apart is a link to its entry, as every
   other Russian word in the app is (the owner, 2026-12-04, of the grammar
   pages: "Highlighted words maybe should also be underlined and clickable").
   words.js fills this — ui.js cannot import it — with `open` and `linkable`;
   with no provider (a test, the tour) the marks stay plain. */
export const MarkLinks = createContext(null);
const MARK_WORD = /[А-Яа-яЁё́-]+/g;

export function Marked({ text, size = 15, color, italic, style, testID, numberOfLines,
                         accessibilityLabel, selectable }) {
  const t = useTheme();
  const canSelect = useSelectable();
  // Never inside a control (a Row, a Lift, a Chip set NoSelect): a link there
  // would take the press meant for the control.
  const markLinks = useContext(MarkLinks);
  const links = canSelect ? markLinks : null;
  const parts = splitMarked(text);
  const markStyle = { color: t.brandInk, fontWeight: "700", fontStyle: "normal" };
  // A marked span, its words each a link where the dictionary has them.
  const marked = (p, k) => {
    if (!links) return <Text key={k} style={markStyle}>{p.text}</Text>;
    const bits = [];
    let last = 0, m;
    const re = new RegExp(MARK_WORD.source, "g");
    while ((m = re.exec(p.text))) {
      if (m.index > last) bits.push(<Text key={bits.length}>{p.text.slice(last, m.index)}</Text>);
      const w = m[0].replace(/^-+|-+$/g, "");
      // «-а», «-и»: an ending named in a rule is not the word «а» or «и».
      const ending = m[0].startsWith("-");
      bits.push(w && !ending && links.linkable(w) ? (
        <Text key={bits.length} accessibilityRole="link" accessibilityLabel={`${w}, open word`}
              onPress={() => links.open(w)} onLongPress={() => {}}
              style={{ textDecorationLine: "underline", textDecorationColor: t.brand }}>{m[0]}</Text>
      ) : <Text key={bits.length}>{m[0]}</Text>);
      last = m.index + m[0].length;
    }
    if (last < p.text.length) bits.push(<Text key={bits.length}>{p.text.slice(last)}</Text>);
    return <Text key={k} testID="marked-span" style={markStyle}>{bits}</Text>;
  };
  /* One label for the whole line when a caller gives one: a reader announcing
     each marked span separately would read the sentence in pieces. */
  return (
    <Text testID={testID} numberOfLines={numberOfLines} accessibilityLabel={accessibilityLabel}
          selectable={selectable === undefined ? canSelect : selectable}
          style={[{ color: color || t.ink, fontSize: size, lineHeight: Math.round(size * 1.4),
                    fontStyle: italic ? "italic" : "normal" }, style]}>
      {parts.map((p, k) => (p.mark ? marked(p, k) : <Text key={k}>{p.text}</Text>))}
    </Text>
  );
}

/* Every sentence the app writes *about* Russian, one sentence to a line.
 *
 * The owner, 2026-09-27: *"One thing I really want to focus on is formatting
 * of any text blocks. We need to get away from ugly blocks of text and
 * verbose."* The caps on what the model may write were already tight — a
 * verdict's why is 24 words, a tutor's note 30 — and two short sentences run
 * together still read as a block, because nothing in a paragraph tells the eye
 * where one fact ends and the next begins.
 *
 * So a note is not a paragraph: it is its sentences, each on its own line with
 * air between them. Two facts look like two facts. `Marked` still does the
 * work inside a line, so the Russian is the loud part of each.
 *
 * Splitting on a full stop is safe here because the text is English prose
 * about Russian and the Russian inside it is never abbreviated — but a
 * decimal or an abbreviation would split wrongly, so a fragment shorter than
 * MIN_SENTENCE characters is joined back onto the one before it. */
const MIN_SENTENCE = 12;

export function sentences(text) {
  const s = (text == null ? "" : String(text)).trim();
  if (!s) return [];
  const out = [];
  for (const piece of s.split(/(?<=[.!?])\s+/)) {
    if (out.length && piece.length < MIN_SENTENCE) out[out.length - 1] += " " + piece;
    else out.push(piece);
  }
  return out;
}

export function Note({ text, size, color, italic, style, testID, gap = 8 }) {
  const lines = sentences(text);
  if (!lines.length) return null;
  return (
    <View testID={testID} style={[{ gap }, style]}>
      {lines.map((line, k) => (
        <Marked key={k} text={line} size={size === undefined ? type.body : size}
                color={color} italic={italic} />
      ))}
    </View>
  );
}

/* A small drop-down: the current choice and a caret, opening a sheet of the
   options with a tick on the chosen one.
 *
 * Immerse carried two of these built by hand (channel, sort) beside a row of
 * chips for the watched filter, and the owner wanted the three to match
 * (2026-09-28: *"make those filters look more standardized. I like the two
 * dropdowns on the right… make one for all/unwatched/watched too"*). One
 * component, so they cannot drift apart again.
 *
 *   options   [{ id, name, note? }] — `note` is a quiet count on the right
 *   testID    the trigger; the sheet is `${testID}-sheet` unless `sheetTestID`
 *             says otherwise, and each option `${optionPrefix}${id}` */
export function Dropdown({ testID, sheetTestID, optionPrefix, title, label, value, options, onPick,
                           style }) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.id === value) || options[0];
  const prefix = optionPrefix === undefined ? `${testID}-` : optionPrefix;
  return (
    <>
      <Pressable testID={testID} accessibilityRole="button"
                 accessibilityLabel={`${label}: ${current ? current.name : ""}`}
                 onPress={() => setOpen(true)} hitSlop={6}
                 style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 4,
                   minHeight: 36, paddingHorizontal: 14, borderRadius: 99,
                   backgroundColor: t.surface2,
                   opacity: pressed ? 0.6 : 1 }, style]}>
        <Text numberOfLines={1} style={{ flexShrink: 1, color: t.ink, fontSize: 13, fontWeight: "600" }}>
          {current ? current.name : ""}
        </Text>
        <Text style={{ color: t.ink3, fontSize: 11 }}>▾</Text>
      </Pressable>
      {open ? (
        <Sheet testID={sheetTestID || `${testID}-sheet`} title={title} onClose={() => setOpen(false)}>
          <List>
            {options.map((o) => (
              <Row key={o.id} testID={`${prefix}${o.id}`}
                   onPress={() => { onPick(o.id); setOpen(false); }}>
                <RowText title={o.name} bold={false} />
                {o.note !== undefined ? <Muted>{String(o.note)}</Muted> : null}
                <Tick on={o.id === (current && current.id)} />
              </Row>
            ))}
          </List>
        </Sheet>
      ) : null}
    </>
  );
}

/* A section's heading: one style, used everywhere a screen groups things
   under a label (it was retyped inline two dozen times). */
/* `gap` opens the space above a section that follows another — one value,
   on the grid, where sixteen call sites wrote `marginTop: 18`. */
export const SECTION_GAP = 20;
export function SectionLabel({ children, style, testID, gap }) {
  const t = useTheme();
  return (
    <Text testID={testID} accessibilityRole="header"
          style={[styles.sectionLabel, { color: t.ink3 }, gap ? { marginTop: SECTION_GAP } : null, style]}>{children}</Text>
  );
}

/* The two heading levels a reference page uses, and only these two (the
   owner, 2026-10-09: "make the demarcation of the sections more clear…
   inconsistency in font size, color, etc. stick with maybe two header
   fonts/formats"). A section — Verbs, Sentences, Grammar — is `Heading`:
   ink, bold, a rule under it, an optional count. What sits inside one — a
   group of words, a rule's name — is `Subheading`: brand, small capitals. */
export function Heading({ children, count, testID, style }) {
  const t = useTheme();
  return (
    <View testID={testID} style={[{ flexDirection: "row", alignItems: "baseline", gap: 8, paddingBottom: 6,
                                    borderBottomWidth: 2, borderBottomColor: t.line }, style]}>
      <Text accessibilityRole="header" style={{ color: t.ink, fontSize: 19, fontWeight: "700" }}>{children}</Text>
      {count === undefined || count === null ? null : <Muted>{String(count)}</Muted>}
    </View>
  );
}
export function Subheading({ children, testID, style }) {
  const t = useTheme();
  return (
    <Text testID={testID} accessibilityRole="header"
          style={[{ color: t.brand, fontSize: 13, fontWeight: "700", marginBottom: 2 }, style]}>{children}</Text>
  );
}

/* A tile: an activity as a button, two across (Practice, 2026-11-18). Its
   icon in the family colour, the name, and one word under it saying what
   kind of thing it is — a label, not an explanation (rule 20.7). Pressed into
   its edge like every other control (`Lift`), so a grid of them reads as
   things to do rather than as cards. */
export function Tile({ icon, tone, title, caption, onPress, testID, style }) {
  const t = useTheme();
  return (
    <Lift testID={testID} onPress={onPress} fill={t.surface} edge={t.surface3} border={t.lineSoft} bw={1}
          r={radius.lg} style={[{ flexBasis: "47%", flexGrow: 1 }, style]} label={title}>
      <View style={{ padding: 14, gap: 10, minHeight: caption ? 112 : 96 }}>
        <Thumb id={icon} tone={tone} />
        <View>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}
                style={[{ color: t.ink, fontSize: type.body, fontWeight: "600" }, capsStyle()]}>{title}</Text>
          {caption ? <Muted numberOfLines={1} style={{ marginTop: 1 }}>{caption}</Muted> : null}
        </View>
      </View>
    </Lift>
  );
}
export function TileGrid({ children, testID, style }) {
  return (
    <View testID={testID} style={[{ flexDirection: "row", flexWrap: "wrap", gap: space.gap }, style]}>{children}</View>
  );
}

/* A chip in a row of choices, lit when chosen. One size for every screen, and
   that size is a thumb's: three screens had their own at 34, 36 and 40 px. */
export function Chip({ on, label, onPress, testID }) {
  const t = useTheme();
  return (
    <Pressable onPress={onPress} testID={testID} accessibilityRole="button"
               accessibilityState={{ selected: !!on }}
               style={{ borderWidth: 1, borderColor: on ? (look.bare ? t.brandBg : t.brand) : t.surface2,
                        backgroundColor: on ? t.brandBg : t.surface2, borderRadius: 99,
                        paddingHorizontal: 14, paddingVertical: 10, minHeight: 44,
                        justifyContent: "center" }}>
      <Text selectable={false} style={{ color: on ? t.brandInk : t.ink, fontSize: 14, fontWeight: "600" }}>{label}</Text>
    </Pressable>
  );
}

/* A small boxed action on a card — Drills, More, Low priority (the owner,
   2026-11-06: "the more and drills button should be more clearly indicated
   as buttons"). They were ghost buttons: grey words with nothing round them,
   which on a card full of grey words read as more text. A tinted fill and a
   hairline make each one a control; 36 drawn, 44 to the finger (rule 20.12).
   `on` marks a state the action has set. */
/* `tint`: the card's own two ways on, Drills and More (the owner, 2026-12-10:
   "make the drill/more buttons more clearly buttons. Right now they just look
   awkwardly placed"). Grey boxes in the corner of a card of grey text still
   read as labels; these are capsules in the accent's tint, the label in the
   accent's ink, with a mark that says what a press does — `icon` before the
   label (an activity mark, core/icons.js), `go` a chevron after it. */
export function ActionChip({ label, onPress, testID, on, accessibilityLabel, tint, icon, go }) {
  const t = useTheme();
  const lit = on || tint;
  const ink = lit ? t.brandInk : t.ink;
  return (
    <Pressable onPress={onPress} testID={testID} hitSlop={4}
               accessibilityRole="button" accessibilityLabel={accessibilityLabel}
               accessibilityState={on === undefined ? undefined : { selected: !!on }}
               style={({ pressed }) => ({ minHeight: tint ? 38 : 36, paddingHorizontal: tint ? 14 : 12,
                 flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6,
                 borderRadius: tint ? 19 : radius.sm, borderWidth: 1,
                 borderColor: on ? (look.bare ? t.brandBg : t.brand) : tint ? t.brandBg : t.surface3,
                 backgroundColor: lit ? t.brandBg : t.surface3, opacity: pressed ? 0.6 : 1 })}>
      {icon ? (
        <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={ink} strokeWidth={2.1}
             strokeLinecap="round" strokeLinejoin="round"><Path d={iconFor(icon)} /></Svg>
      ) : null}
      <Text selectable={false} style={{ color: ink, fontSize: 14, fontWeight: tint ? "700" : "600" }}>
        {label}
      </Text>
      {go ? (
        <Svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke={ink} strokeWidth={2.4}
             strokeLinecap="round" strokeLinejoin="round"><Path d="M9 5l7 7-7 7" /></Svg>
      ) : null}
    </Pressable>
  );
}

/* Copy a piece of text to the clipboard, with the usual two-sheets mark. A
   press turns the mark into a tick for a moment, which is the only feedback a
   copy needs (the owner, 2026-10-13: Translate wants "a standalone button for
   it as well, using the typical symbol"). */
const COPIED_MS = 1500;
export function CopyButton({ text, size = 36, label = "Copy", testID = "copy-button" }) {
  const t = useTheme();
  const [done, setDone] = useState(false);
  const timer = useRef(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const copy = async () => {
    if (!text) return;
    try { await Clipboard.setStringAsync(String(text)); } catch { return; }
    setDone(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setDone(false), COPIED_MS);
  };
  const glyph = Math.round(size / 2);
  return (
    <IconButton testID={testID} label={label} state={{ checked: done }} onPress={copy} size={size}
                fill={done ? t.goodBg : undefined}>
      <Svg width={glyph} height={glyph} viewBox="0 0 24 24" fill="none" stroke={done ? t.good : t.ink2}
           strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        {done ? <Path d="M5 12.5l4.5 4.5L19 7.5" />
          : <><Path d="M9 9h10v11H9z" /><Path d="M5 15V4h10" /></>}
      </Svg>
    </IconButton>
  );
}

/* A number the learner sets, with a minus, the value, and a plus.
 *
 * `Choice` handed out a fixed set of chips — 5, 10, 15, 25 — which is a menu
 * pretending to be a number: the answer a learner wants is often between two
 * of them and always invisible at a glance. The owner, 2026-09-22: *"make the
 * 'new words per day' setting a box that takes numerical input and maybe some
 * plus and minus signs instead of just 5 10 15."*
 *
 * The box is typed into as well as stepped. A half-typed value is kept as
 * text, not pushed through `Number` on every keystroke — clearing the field to
 * retype it would otherwise commit a 0 and, in the caller that owns this, deal
 * a session with no new cards. It commits on blur and on every step, clamped
 * to [min, max] so neither route can produce a value the caller must defend
 * against. */
export function Stepper({ value, onChange, min = 0, max = 999, step = 1, testID, label, style }) {
  const t = useTheme();
  const [text, setText] = useState(null);           // non-null only while typing
  const clamp = (n) => Math.max(min, Math.min(max, n));
  const set = (n) => { setText(null); onChange(clamp(n)); };
  const commit = () => {
    const n = parseInt(String(text).replace(/[^0-9]/g, ""), 10);
    set(Number.isFinite(n) ? n : value);
  };
  const btn = (mark, to, name) => (
    <Pressable
      testID={testID ? `${testID}-${name}` : undefined}
      accessibilityRole="button"
      accessibilityLabel={`${name === "minus" ? "Fewer" : "More"}${label ? ", " + label : ""}`}
      accessibilityState={{ disabled: to === value }}
      onPress={to === value ? undefined : () => set(to)}
      hitSlop={6}
      style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center",
               borderRadius: radius.md,
               backgroundColor: to === value ? t.surface : t.surface2 }}
    >
      <Text style={{ color: to === value ? t.ink3 : t.ink, fontSize: 22, fontWeight: "600",
                     lineHeight: 26 }}>{mark}</Text>
    </Pressable>
  );
  /* The targets are clamped before they are handed to the buttons, so a button
     that cannot move the number says so (`to === value`) rather than looking
     live and doing nothing. */
  return (
    <View testID={testID} style={[{ flexDirection: "row", alignItems: "center", gap: 8 }, style]}>
      {btn("−", clamp(value - step), "minus")}
      <TextInput
        testID={testID ? `${testID}-value` : undefined}
        value={text === null ? String(value) : text}
        onChangeText={(s) => {
          /* A whole number commits as it is typed: pressing the sheet's Done
             with the keyboard still up unmounts this before any blur arrives,
             and the typed value was lost (the review, 2026-10-01). An empty
             box commits nothing — that is the half-typed case above. */
          setText(s);
          const n = parseInt(String(s).replace(/[^0-9]/g, ""), 10);
          if (Number.isFinite(n) && n >= min && n <= max) onChange(n);
        }}
        onBlur={commit}
        onSubmitEditing={commit}
        keyboardType="number-pad"
        returnKeyType="done"
        accessibilityLabel={label}
        style={{ minWidth: 72, textAlign: "center", color: t.ink, fontSize: 17, fontWeight: "600",
                 backgroundColor: look.bare ? t.surface2 : t.surface, borderColor: look.bare ? t.surface2 : t.line, borderWidth: 1,
                 borderRadius: radius.md, paddingVertical: 10, paddingHorizontal: 12 }}
      />
      {btn("+", clamp(value + step), "plus")}
    </View>
  );
}

/* Two or three tabs at the top of a screen, one lit: a segmented control in a
   track, the chosen segment raised on the surface (Practice: Drills · Grammar,
   the owner, 2026-11-19). Not a route: the screen keeps the choice.

   Slim, and the label never squeezed (the owner, 2026-11-28, of Immerse's
   three: "really janky as buttons/tabs… recommended looks barely squeezed in
   there"): a 44 track with a 38 segment in it, a 14 pt label on one line that
   shrinks before it would touch its segment's edge. At body size
   "Recommended" filled a third of a phone edge to edge. */
export function SegmentTabs({ options, value, onPick, testID }) {
  const t = useTheme();
  return (
    <View testID={testID} accessibilityRole="tablist"
          style={{ flexDirection: "row", backgroundColor: t.surface2, borderRadius: radius.md, padding: 3 }}>
      {options.map((o) => {
        const on = o.id === value;
        return (
          <Pressable key={o.id} testID={testID ? `${testID}-${o.id}` : undefined} accessibilityRole="tab"
                     accessibilityState={{ selected: on }} onPress={() => onPick(o.id)}
                     hitSlop={{ top: 3, bottom: 3 }}
                     style={{ flex: 1, minHeight: 38, alignItems: "center", justifyContent: "center",
                              paddingHorizontal: 8,
                              borderRadius: radius.md - 3, backgroundColor: on ? t.surface : "transparent" }}>
            <Text selectable={false} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}
                  style={[{ color: on ? t.ink : t.ink3, fontSize: 14, fontWeight: on ? "600" : "500" },
                          look.caps ? { textTransform: "uppercase", letterSpacing: 0.8, fontWeight: "600" } : null]}>
              {o.name}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/* **An options sheet is a list of categories, each opening its own choices**
 * (the owner, 2026-11-19: *"All of our options menus are ugly… a more
 * standard form where the user selects the category they want to customize
 * and then a submenu pops out with the options. Similar to an Excel filter"*).
 *
 * `OptionRow` is one category: its name, what it is set to (`value`, quiet,
 * on the right) and a chevron; pressing it opens `PickSheet` over the options
 * with the choices ticked. The sheet's state lives *in the row*, not in the
 * options sheet above it — RN's Modal in the test renderer does not redraw
 * its children when the component owning it changes state (§30be), and a
 * sheet over a sheet is exactly that.
 *
 *   options   [{ id, name, sub? }]
 *   value     the chosen id, or an array of ids with `multi`
 *   minOne    with `multi`, the last tick cannot be removed (§30ac's rule)
 *   onPick    the new id, or the new array with `multi`
 *   children  instead of options: the row opens a sheet holding whatever is
 *             given (a Stepper, a list of its own)
 */
export function OptionRow({ title, value, valueText, options, multi, minOne, onPick, testID, children, sheetTitle,
                            last, at, sub }) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const chosen = multi ? (Array.isArray(value) ? value : []) : [value];
  const shown = valueText !== undefined ? valueText
    : (options || []).filter((o) => chosen.includes(o.id)).map((o) => o.name).join(", ");
  const toggle = (id) => {
    if (!multi) { onPick(id); setOpen(false); return; }
    if (chosen.includes(id)) { if (minOne && chosen.length === 1) return; onPick(chosen.filter((x) => x !== id)); }
    else onPick((options || []).map((o) => o.id).filter((x) => x === id || chosen.includes(x)));
  };
  return (
    <>
      <Row testID={testID} onPress={() => setOpen(true)} last={last} at={at}>
        <RowText title={title} sub={sub} bold={false} />
        <Text testID={testID ? `${testID}-value` : undefined} numberOfLines={1}
              style={{ color: t.ink3, fontSize: type.body, maxWidth: "50%" }}>{shown}</Text>
        <Text style={{ color: t.ink3, fontSize: 18, marginLeft: 2 }}>›</Text>
      </Row>
      {open ? (
        <PickSheet testID={testID ? `${testID}-sheet` : undefined} title={sheetTitle || title}
                   options={options} chosen={chosen} multi={multi} onToggle={toggle}
                   onClose={() => setOpen(false)} optionPrefix={testID ? `${testID}-opt-` : "opt-"}>
          {children}
        </PickSheet>
      ) : null}
    </>
  );
}

/* The choices of one category, as a sheet: a tick per option; a single
   choice closes on the pick, several stay open until Done. */
export function PickSheet({ title, options, chosen = [], multi, onToggle, onClose, testID, optionPrefix = "opt-",
                            children }) {
  return (
    <Sheet testID={testID} title={title} onClose={onClose}
           footer={<Btn block kind="pri" label="Done" style={{ marginTop: 8 }} onPress={onClose}
                        testID={testID ? `${testID}-done` : undefined} />}>
      {children}
      {options && options.length ? (
        <List>
          {options.map((o) => (
            <Row key={o.id} testID={`${optionPrefix}${o.id}`} onPress={() => onToggle(o.id)}>
              <Tick on={chosen.includes(o.id)} />
              <RowText title={o.name} sub={o.sub} bold={false} />
              {o.note !== undefined ? <Muted>{String(o.note)}</Muted> : null}
            </Row>
          ))}
        </List>
      ) : null}
    </Sheet>
  );
}

/* A row of chips, one lit. */
export function Choice({ options, value, onPick, testID, style }) {
  return (
    <View testID={testID} style={[{ flexDirection: "row", flexWrap: "wrap", gap: 6 }, style]}>
      {options.map((o) => (
        <Chip key={o.id} on={o.id === value} label={o.name} onPress={() => onPick(o.id)} />
      ))}
    </View>
  );
}

/* A search box with a way to clear it on every platform — TextInput's own clear
   button is iOS-only. */
/* `voice` puts a small grey microphone in the bar (the owner, 2026-09-29):
   one press listens, and what is said becomes the query as it is said. Its
   value is the languages to hear — the dictionary takes Russian or English. */
export function SearchField({ value, onChangeText, placeholder, label, testID, style, autoFocus, voice,
                             voiceLang, onVoiceLang }) {
  const t = useTheme();
  const [note, setNote] = useState(null);
  /* Which language the microphone listens in, when it could hear either.
     Android's own switching between the two was tried first and leaned to
     English (the owner, 2026-09-29: *"the voice button for the search module
     seems to prioritize English"*), so the learner says which, once, and it is
     remembered (`onVoiceLang`). */
  const choose = Array.isArray(voice) && voice.length > 1;
  const [lang, setLang] = useState(voiceLang || (voice && voice[0]));
  useEffect(() => { if (voiceLang) setLang(voiceLang); }, [voiceLang]);
  const flip = () => {
    const next = voice[(voice.indexOf(lang) + 1) % voice.length];
    setLang(next);
    if (onVoiceLang) onVoiceLang(next);
  };
  const right = (voice ? 44 : 0) + (choose ? 40 : 0) + (value ? 40 : 0);
  return (
    <View style={style}>
    <View style={{ flexDirection: "row", alignItems: "center" }}>
      <TextInput
        testID={testID}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={t.ink3}
        autoCorrect={false}
        autoCapitalize="none"
        autoFocus={autoFocus}
        returnKeyType="search"
        accessibilityLabel={label}
        style={{ flex: 1, backgroundColor: t.surface, borderColor: look.bare ? t.surface : t.line, borderWidth: 1,
                 borderRadius: look.bare ? radius.lg : radius.md, paddingHorizontal: look.bare ? 18 : 14, paddingVertical: 12,
                 paddingRight: 14 + right, fontSize: 16, color: t.ink }}
      />
      {value ? (
        <Pressable onPress={() => onChangeText("")} hitSlop={10} accessibilityRole="button"
                   accessibilityLabel="Clear" testID={testID ? testID + "-clear" : undefined}
                   style={{ position: "absolute", right: (voice ? 46 : 6) + (choose ? 40 : 0), width: 36, height: 36, borderRadius: 18,
                            alignItems: "center", justifyContent: "center" }}>
          <Text style={{ color: t.ink3, fontSize: 16 }}>✕</Text>
        </Pressable>
      ) : null}
      {choose ? (
        <Pressable testID={testID ? testID + "-lang" : "search-lang"} onPress={flip} hitSlop={6}
                   accessibilityRole="button" accessibilityLabel={`Listen in ${lang === voice[0] ? "Russian" : "English"}`}
                   style={{ position: "absolute", right: 46, width: 36, height: 36, borderRadius: 18,
                            alignItems: "center", justifyContent: "center" }}>
          <Text style={{ color: t.ink3, fontSize: 12, fontWeight: "700" }}>
            {lang === voice[0] ? "RU" : "EN"}
          </Text>
        </Pressable>
      ) : null}
      {voice ? (
        <View style={{ position: "absolute", right: 4 }}>
          <MicButton testID={testID ? testID + "-mic" : "search-mic"} langs={choose ? [lang] : voice}
                     onLive={(s) => { if (s) onChangeText(s); }} onText={onChangeText}
                     onNote={(text, action) => setNote(text ? { text, action } : null)} />
        </View>
      ) : null}
    </View>
    <MicNote note={note} testID={testID ? testID + "-note" : undefined} />
    </View>
  );
}

/* The line under a field that carries a microphone: what the microphone said
   (`{ text, action }` from MicButton's `onNote`) and, when there is something
   the learner can do about it — fetch the Russian model — that as a link. */
export function MicNote({ note, testID, style }) {
  const t = useTheme();
  if (!note || !note.text) return null;
  return (
    <View testID={testID} style={[{ flexDirection: "row", alignItems: "center", gap: 10, marginTop: 6 }, style]}>
      <Text style={{ color: t.ink3, fontSize: 13, flexShrink: 1 }}>{note.text}</Text>
      {note.action ? (
        <Text onPress={note.action.run} accessibilityRole="button" suppressHighlighting
              testID={testID ? testID + "-action" : undefined}
              style={{ color: t.brand, fontSize: 13, fontWeight: "700", paddingVertical: 8 }}>
          {note.action.label}
        </Text>
      ) : null}
    </View>
  );
}

/* A section that folds: its name and a chevron, the body a tap away. The
   word entry's tables, its examples and its videos all use it (2026-09-29),
   so the three open and close alike and the entry reads top to bottom as a
   list of what it holds rather than all of it at once. `open` is where it
   starts; after that it is the learner's. */
export function Fold({ title, open: start = false, testID, children, style }) {
  const t = useTheme();
  const [open, setOpen] = useState(!!start);
  return (
    <View style={style}>
      <Pressable testID={testID ? `${testID}-toggle` : undefined} onPress={() => setOpen(!open)}
                 accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={title}
                 style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", minHeight: 44,
                                            opacity: pressed ? 0.6 : 1 })}>
        <Text style={{ flex: 1, color: t.ink, fontSize: 16, fontWeight: "700" }}>{title}</Text>
        <Text style={{ color: t.ink3, fontSize: 16 }}>{open ? "▾" : "▸"}</Text>
      </Pressable>
      {open ? children : null}
    </View>
  );
}

export function Tick({ on, size = 26 }) {
  const t = useTheme();
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, borderWidth: 2,
                   borderColor: on ? t.good : t.line,
                   backgroundColor: on ? t.goodBg : "transparent",
                   alignItems: "center", justifyContent: "center" }}>
      {on ? (
        <Svg width={size * 0.55} height={size * 0.55} viewBox="0 0 24 24" fill="none" stroke={t.good}
             strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
          <Path d="m5 13 4 4 10-10" />
        </Svg>
      ) : null}
    </View>
  );
}

/* `testID` is passed through deliberately: a component that silently drops one
   is §30m's `Card` bug, and it leaves the thing untestable with nothing
   failing to say so. */
export function Pill({ children, tone, testID }) {
  const t = useTheme();
  /* `irregular`: ink on the surface inside an amber edge — the colour is
     the stroke, which is how `warn` is audited, never the text. */
  const c = tone === "good" ? { bg: t.goodBg, fg: t.good }
          : tone === "brand" ? { bg: t.brandBg, fg: t.brandInk }
          : tone === "bad" ? { bg: t.badBg, fg: t.bad }
          : tone === "irregular" ? { bg: t.surface, fg: t.ink, edge: t.warn }
          : { bg: t.surface2, fg: t.ink2 };
  return (
    <View testID={testID} style={{ backgroundColor: c.bg, borderRadius: 99,
                   borderWidth: c.edge ? 1.5 : 0, borderColor: c.edge,
                   paddingHorizontal: 8, paddingVertical: c.edge ? 1.5 : 3 }}>
      <Text style={{ color: c.fg, fontSize: 11, fontWeight: "600" }}>{children}</Text>
    </View>
  );
}

/* A small shaded box naming one grammatical fact (the owner, 2026-10-04:
   "a small colored/shaded box sort of like how you have for the rules…
   like a little flag. That will distinguish it from the definition").
   `form` tone is about the form met — its case, number, person, tense — and
   takes the brand tint; plain is about the word itself — its class, gender,
   aspect — so the two read apart at a glance. */
/* `onPress` makes a flag the way into its detail (a Bubble, usually); it
   then carries a dotted underline, since a control that looks like a label
   is a control nobody presses. `tone="irregular"` is the amber stroke. */
export function Flag({ children, tone, testID, onPress, label }) {
  const t = useTheme();
  const form = tone === "form";
  const odd = tone === "irregular";
  const box = { backgroundColor: form ? t.brandBg : odd ? t.surface : t.surface2, borderRadius: radius.sm,
                borderWidth: odd ? 2 : look.bare ? 0 : 1, borderColor: form ? t.brandDim : odd ? t.warn : t.line,
                paddingHorizontal: 8, paddingVertical: 3 };
  const text = (
    <Text style={{ color: form ? t.brandInk : odd ? t.ink : t.ink2, fontSize: 12, fontWeight: "700",
                   textDecorationLine: onPress ? "underline" : "none", textDecorationStyle: "dotted" }}>
      {children}
    </Text>
  );
  if (!onPress) return <View testID={testID} style={box}>{text}</View>;
  return (
    <Pressable testID={testID} onPress={onPress} hitSlop={6} accessibilityRole="button"
               accessibilityLabel={label || (typeof children === "string" ? `${children}, details` : undefined)}
               style={({ pressed }) => [box, { opacity: pressed ? 0.6 : 1 }]}>
      {text}
    </Pressable>
  );
}

/* `animate` fills to the new value rather than jumping to it — pass it wherever
   the bar tracks discrete steps, which is the only place the movement means
   anything. It is opt-in because the video passage drives its bar from a
   position poll four times a second (Passage.js), and a 380 ms ease on top of
   that would lag behind the video instead of following it. */
export function Bar({ value, animate = false }) {
  const t = useTheme();
  const width = useFill(Math.min(1, Math.max(0, value || 0)));
  const fill = { height: "100%", backgroundColor: t.good };
  return (
    <View style={{ height: 8, borderRadius: 4, backgroundColor: t.surface2, overflow: "hidden" }}>
      {animate
        ? <Animated.View style={[fill, { width }]} />
        : <View style={[fill, { width: `${Math.round(value * 100)}%` }]} />}
    </View>
  );
}

/* The same icon paths the web app draws, rendered through react-native-svg. */
export function UnitIcon({ id, size = 22, color, weight = 1.6 }) {
  const t = useTheme();
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none"
         stroke={color || t.ink3} strokeWidth={weight}
         strokeLinecap="round" strokeLinejoin="round">
      <Path d={iconFor(id)} />
    </Svg>
  );
}

/* The tile at the head of a row.
 *
 * `n` alone is a numbered step; `id` alone is a subject. **Not both.** A unit's
 * six lessons all belong to the same unit, so drawing its icon six times down
 * the screen and hanging a different number off each one meant six identical
 * pictures and one small digit doing all the work — decoration with a fact
 * stuck to it (§25: every visible element must earn its place). Where a row is
 * one of a numbered sequence the number is the whole tile, at a size worth
 * reading. */
/* `tone` colours the tile by what family the row belongs to — Listening,
 * Speaking, Grammar. Practice was ten rows of identical grey glyph on identical
 * grey tile, which is most of why the owner read the app as generated
 * (2026-09-17): nothing on the screen was a different colour from anything
 * else, so nothing was more important than anything else and the icons marked
 * nothing.
 *
 * The hues are the four the palette already carries, so they are contrast-
 * audited and match the web app by construction (§24, §31) — no new token, no
 * value picked by eye. `bad` is deliberately not one of them: red means wrong,
 * everywhere else in the app.
 *
 * Absent, the tile is the neutral it always was, so every existing call site is
 * unchanged. */
const TONES = { brand: "brand", good: "good", info: "info" };

export function Thumb({ id, done, locked, n, tone }) {
  const t = useTheme();
  const numbered = n !== undefined && !locked;
  const key = TONES[tone];
  const hue = done ? t.good : key ? t[key] : t.ink3;
  const face = done ? t.goodBg : key && !locked ? t[`${key}Bg`] : t.surface2;
  return (
    <View style={{ width: 44, height: 44, borderRadius: radius.md, alignItems: "center",
                   justifyContent: "center",
                   backgroundColor: face,
                   borderWidth: done ? 2 : 0, borderColor: t.good }}>
      {locked ? (
        <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={t.ink3}
             strokeWidth={1.8}>
          <Path d="M5 11h14v9H5zM8 11V8a4 4 0 0 1 8 0v3" />
        </Svg>
      ) : numbered ? (
        <Text style={{ fontSize: 17, fontWeight: "700", color: done ? t.good : t.ink2 }}>
          {n}
        </Text>
      ) : (
        <UnitIcon id={id} color={hue} />
      )}
    </View>
  );
}

/* The same characters the web app draws, from the same source. SvgXml renders the
   shared markup directly rather than each platform keeping its own copy of the art.
   `avatarOf` resolves an id from before the DiceBear faces to a face of its own. */
export function Avatar({ id, size = 44 }) {
  const a = avatarOf(id);
  /* The story's characters (docs/cast.md) are drawn from the cast art, so the
     Teddy in the picker is the Teddy in the lessons. The SVG stays for every
     other face, and for the frozen web app. */
  const rid = AV[id] ? id : AV[AV_LEGACY[id]] ? AV_LEGACY[id] : AV_IDS[0];
  const face = CAST_FACES[rid];
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2,
                   backgroundColor: a.bg, overflow: "hidden" }}>
      {face ? (
        <Image testID={`face-${rid}`} source={face} style={{ width: size, height: size }} />
      ) : <SvgXml
        width={size}
        height={size}
        xml={`<svg viewBox="${a.vb}" xmlns="http://www.w3.org/2000/svg">${a.svg}</svg>`}
      />}
    </View>
  );
}

export { AV, AV_IDS };

/* One turn of a conversation drawn as a message (the owner, 2026-10-14: *"like
   a text conversation with the user's avatar and Teddy's avatar with little
   chat bubbles (like SMS)"*). The speaker's face sits at the foot of the bubble
   and the bubble's near corner is cut to a tail; the learner is on the right
   in the brand tint, the character on the left on the surface. `below` is what
   belongs to the turn but is not what was said — the tutor's aside, the
   feedback on a learner's turn — and hangs under the bubble, in line with it
   and not with the face. Both conversation screens draw their turns through
   this, so a tutor's bubble and a scene's cannot drift apart. */
export const CHAT_FACE = 32;
export function ChatTurn({ side = "left", avatar, children, below, testID, width = "84%" }) {
  const t = useTheme();
  const right = side === "right";
  const bubble = right
    ? { backgroundColor: t.brandBg, borderColor: look.bare ? t.brandBg : t.brand, borderBottomRightRadius: 4 }
    : { backgroundColor: t.surface, borderColor: look.bare ? t.surface : t.line, borderBottomLeftRadius: 4 };
  const indent = right ? { marginRight: CHAT_FACE + 8 } : { marginLeft: CHAT_FACE + 8 };
  return (
    <View testID={testID} style={{ alignItems: right ? "flex-end" : "flex-start", marginBottom: 12 }}>
      <View style={{ flexDirection: right ? "row-reverse" : "row", alignItems: "flex-end", gap: 8, maxWidth: width }}>
        <View testID={testID ? `${testID}-face` : undefined}><Avatar id={avatar} size={CHAT_FACE} /></View>
        <View style={[{ flexShrink: 1, borderWidth: 1, borderRadius: radius.lg,
                        paddingHorizontal: 14, paddingVertical: 10 }, bubble]}>
          {children}
        </View>
      </View>
      {below ? <View style={[{ maxWidth: width }, indent]}>{below}</View> : null}
    </View>
  );
}

/* Teddy is typing: a bubble of three dots, one lit at a time, where his reply
   will land (the owner, 2026-11-10: *"while Teddy is typing, you see the
   little chat bubble style ellipses"*). A stepped timer rather than an
   `Animated.loop`, which restarts itself forever against jest.setup's settled
   animations (§30cq); still under reduced motion. */
const TYPING_MS = 380;
export function TypingTurn({ avatar, testID }) {
  const t = useTheme();
  const [lit, setLit] = useState(0);
  useEffect(() => {
    if (motionOff()) return undefined;
    const id = setInterval(() => setLit((k) => (k + 1) % 3), TYPING_MS);
    return () => clearInterval(id);
  }, []);
  return (
    <ChatTurn testID={testID} side="left" avatar={avatar}>
      <View accessibilityLabel="Typing" style={{ flexDirection: "row", gap: 5, paddingVertical: 4, paddingHorizontal: 2 }}>
        {[0, 1, 2].map((k) => (
          <View key={k} style={{ width: 8, height: 8, borderRadius: 4,
                                 backgroundColor: k === lit ? t.ink2 : t.line }} />
        ))}
      </View>
    </ChatTurn>
  );
}

/* A speaker that stays live when the collection has a real recording, whether or not
   the device has a Russian voice. */
/* A recording plays whatever the device can do. Without one, the button is live only
   if the device really can speak Russian — otherwise it would substitute another
   language, and offering a control that produces wrong audio is worse than offering
   none. Same rule as the web app. `disabled` is withheld from Pressable deliberately
   (see Btn): passing it makes React 19 tests drop presses. */
/* Whether this phone can speak Russian, kept current as voices load. One hook
   for every control that falls back to the device voice, so a table of forms
   and the speaker above it cannot disagree about whether there is a voice. */
export function useRussianVoice() {
  const [voice, setVoice] = useState(hasRussianVoice());
  useEffect(() => {
    let alive = true;
    probeVoices().then(() => { if (alive) setVoice(hasRussianVoice()); });
    const off = onVoicesChanged(() => { if (alive) setVoice(hasRussianVoice()); });
    return () => { alive = false; off(); };
  }, []);
  return voice;
}

/* `speak` replaces the playing with a voice the caller owns — a Talk turn
   replayed in the character's voice it first spoke in (the review,
   2026-09-30: replayed through `say`, Gena changed voice on a second press).
   It is always the device voice, so the button says so. */
/* `recordedOnly`: draw nothing when there is no recording (the owner,
   2026-10-04, choosing it for the dictionary: every sound there is a
   recording, never the phone's voice, which reads a word outside the units). */
export function Speaker({ text, size = 40, device = false, speak, recorded = false, recordedOnly = false }) {
  const t = useTheme();
  /* With `device` the recording is deliberately not used, so the button must
     not claim one: `real` decides the label and the testID, and "Hear it"
     over a device voice would be §27's lie in the other direction. A `speak`
     of the caller's own plays whatever the caller plays, so it is a recording
     only when the caller says so (`recorded`: a conversation line played from
     its bought track). */
  const real = recorded || (hasRealAudio(text) && !device && !speak);
  const voice = useRussianVoice();
  // A stream that failed with no voice to fall back on: the button says so
  // for a few seconds instead of doing nothing (audio.js onAudioFailure).
  const [down, setDown] = useState(false);
  useEffect(() => {
    let alive = true;
    let timer = null;
    const offFail = onAudioFailure((what) => {
      if (!alive || what !== text) return;
      setDown(true);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { if (alive) setDown(false); }, 4000);
    });
    return () => { alive = false; offFail(); if (timer) clearTimeout(timer); };
  }, [text]);
  const live = real || voice;
  // After every hook, so a speaker whose text gains or loses a recording keeps its hooks.
  if (recordedOnly && !real) return null;
  return (
    <View style={{ alignItems: "center" }}>
    <Pressable
      testID={real ? "speaker-real" : live ? "speaker-tts" : "speaker-silent"}
      accessibilityRole="button"
      accessibilityState={{ disabled: !live }}
      accessibilityLabel={real ? "Hear it"
        : live ? "Hear it (device voice)"
        : "No recording, and this device has no Russian voice"}
      onPress={live ? () => (speak ? speak() : say(text, { device })) : undefined}
      hitSlop={8}
      style={({ pressed }) => ({
        width: size, height: size, borderRadius: size / 2,
        // One look whatever the source (the owner, 2026-10-03: a speaker is a
        // speaker); the label still says when the phone's voice is reading.
        // A filled tint, not a ring (2026-11-18): the ring read as an empty circle.
        backgroundColor: t.brandBg, alignItems: "center",
        justifyContent: "center",
        opacity: !live ? 0.35 : pressed ? 0.6 : 1,
      })}
    >
      <Svg width={18} height={18} viewBox="0 0 24 24" fill="none"
           stroke={t.brandInk} strokeWidth={2}
           strokeLinecap="round" strokeLinejoin="round">
        <Path d="M11 5 6 9H3v6h3l5 4z" />
        <Path d="M15.5 8.5a5 5 0 0 1 0 7" />
      </Svg>
    </Pressable>
    {down ? (
      <Text testID="speaker-down" style={{ color: t.ink3, fontSize: 10, marginTop: 2 }}>No audio right now</Text>
    ) : null}
    </View>
  );
}

/* The familiarity ring's colour at a score: red at nothing, amber halfway,
   green at 100 — `bad`, `warn`, `good`, mixed in RGB between neighbours, so
   every anchor is a token the audit has seen (§24). A stroke, never text. */
export function familiarityColor(score, t) {
  const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const mix = (a, b, k) => "#" + hex(a).map((v, i) => Math.round(v + (hex(b)[i] - v) * k)
    .toString(16).padStart(2, "0")).join("").toUpperCase();
  const s = Math.max(0, Math.min(100, score));
  return s < 50 ? mix(t.bad, t.warn, s / 50) : mix(t.warn, t.good, (s - 50) / 50);
}

/* A word's familiarity (core/scheduler.js `familiarity`) as a ring with the
   number inside — a gauge, read at a glance, rather than a figure the learner
   has to find a scale for. The number is `ink` on the surface; only the arc
   takes the colour. On the flashcard at 34, on the dictionary entry larger. */
/* `text` and `label` let another 0–100 gauge share the drawing (Stats'
   retention), so the app has one ring rather than two that drift apart. */
export function Familiarity({ score, size = 34, text, label, testID = "familiarity" }) {
  const t = useTheme();
  if (score === null || score === undefined) return null;
  const w = size > 60 ? 7 : size > 40 ? 5 : 3.5, r = (size - w) / 2, c = 2 * Math.PI * r;
  const color = familiarityColor(score, t);
  return (
    <View testID={testID} accessibilityLabel={label || `Familiarity ${score} of 100`}
          style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <Svg width={size} height={size} style={{ position: "absolute" }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={t.surface3} strokeWidth={w} fill="none" />
        <Circle testID="familiarity-arc" cx={size / 2} cy={size / 2} r={r} stroke={color}
                strokeWidth={w} fill="none" strokeLinecap="round"
                strokeDasharray={`${c} ${c}`} strokeDashoffset={c * (1 - score / 100)}
                rotation={-90} originX={size / 2} originY={size / 2} />
      </Svg>
      <Text testID="familiarity-score"
            style={{ color: t.ink, fontSize: size > 60 ? 19 : size > 40 ? 15 : 11, fontWeight: "700" }}>
        {text === undefined ? score : text}
      </Text>
    </View>
  );
}

/* A gloss laid out as a dictionary would: the sense groups OpenRussian separates
   with semicolons as numbered lines, each with its synonyms — «стол» is
   "1. table, desk, board  2. diet, cooking, cuisine  3. department, section",
   not one run of nine words. One group stays a single line, unnumbered. */
export function senseGroups(e) {
  return String(e || "").split(/\s*;\s*/).map((s) => s.trim()).filter(Boolean);
}

/* `max` caps the list and says how many were left. A dictionary entry wants all
   of them; a teaching card does not — «в» is glossed "in; at; into; to; for; on;
   within", which is seven near-synonyms rather than seven senses, and numbering
   them down a vocabulary card turned a preposition into a wall of text. The
   entry is where the rest live, and the count says plainly that there are more
   rather than quietly dropping them. */
/* A dictionary entry's senses: numbered, labelled, with an example under the
 * ones that have one (§30q).
 *
 * `senses` is `[{ g, t?, x? }]` — gloss, labels, examples — from Wiktionary, and
 * is what the app shows whenever it has it. `Senses` below stays for the words
 * it does not cover (2% of the curriculum) and for a deck card, where all there
 * is is a translation.
 *
 * Left-aligned always. A numbered list centred on the screen is not a list, and
 * that is how the glosses used to read on a card.
 */
/* How long an example may be before a *card* declines to show it.
 *
 * A dictionary entry may quote; a flashcard may not. Wiktionary illustrates
 * common words with literature — the owner met the back of «вы» carrying
 * twenty-five words of War and Peace (ROADMAP 13.34). The ingest now refuses
 * anything it would have had to truncate, and 391 of the 3,714 that remain are
 * still over fifteen words: real examples, fine in an entry, wrong on a card
 * you are trying to answer in three seconds.
 *
 * Twelve words, from the distribution: the median example is 4 and three
 * quarters are inside 10, so this keeps almost all of them and excludes the
 * quotations. */
export const BRIEF_EXAMPLE_WORDS = 12;
const isBrief = (x) => String((x && x.ru) || "").trim().split(/\s+/).length <= BRIEF_EXAMPLE_WORDS;

/* `brief` is a card rather than an entry: one example per sense at most, and
   only a short one. The entry passes nothing and shows everything. */
/* `plain` is the glance (the word sheet): meanings only — no examples and no
   "+N more", because the sheet's More button is where the rest are. */
/* `mark` is the word itself, whose forms the examples draw out (words.js). */
export function SenseList({ senses, size = 15, style, max, brief, plain, testID, mark }) {
  const t = useTheme();
  const canSelect = useSelectable();
  if (!senses || !senses.length) return null;
  const shown = max && senses.length > max ? senses.slice(0, max) : senses;
  const rest = plain ? 0 : senses.length - shown.length;
  const many = senses.length > 1;
  const examplesOf = (s) => {
    if (plain) return [];
    const xs = s.x || [];
    return brief ? xs.filter(isBrief).slice(0, 1) : xs;
  };
  return (
    <View testID={testID || "sense-list"} style={[{ alignSelf: "stretch", gap: 10 }, style]}>
      {/* Every sense alike, numbered from the commonest: the order is the
          ranking (the owner, 2026-11-27: "the sub definitions being smaller
          and greyed out presents a bit confusingly. Just number them from
          most common to least common"). Until then the first was set apart
          in a heavier ink and the rest greyed (2026-09-16), which read as two
          kinds of meaning rather than one list. */}
      {shown.map((s, k) => (
        <View key={k} style={{ flexDirection: "row", gap: 8 }}>
          {many ? (
            <Text style={{ color: t.brandInk, fontSize: size, fontWeight: "700",
                           minWidth: 16, lineHeight: size + 6 }}>
              {k + 1}
            </Text>
          ) : null}
          <View style={{ flex: 1 }}>
            <Text testID={k === 0 ? "sense-primary" : undefined} selectable={canSelect}
                  style={{ color: t.ink, fontSize: size, fontWeight: "500", lineHeight: size + 6 }}>
              {/* The labels read as part of the sentence, in italics, the way a
                  dictionary sets them — not as chips, which would make every
                  entry a row of badges (§25). */}
              {s.t && s.t.length ? (
                <Text style={{ color: t.ink3, fontStyle: "italic" }}>{s.t.join(", ") + " "}</Text>
              ) : null}
              {s.g}
            </Text>
            {examplesOf(s).map((x, n) => (
              /* With a speaker, as every other example in the app has (the
                 owner, 2026-10-01: "on the detailed cards, we don't have audio
                 recordings of the answer sentences"); the clips are bought
                 for every curriculum word's examples (build_word_audio.mjs). */
              <View key={n} testID="sense-example"
                    style={{ marginTop: 5, paddingLeft: 10, borderLeftWidth: 2,
                             borderLeftColor: t.lineSoft, flexDirection: "row",
                             alignItems: "center", gap: 8 }}>
                <View style={{ flex: 1 }}>
                  {/* Word-linked like every other Russian sentence in the app
                      (the owner, 2026-10-03: "in example sentences on cards…
                      the words are not clickable"). Read at render, so the
                      circular import with words.js resolves. */}
                  <Linked text={x.ru} size={size - 1} mark={mark} />
                  <Text selectable={canSelect} style={{ color: t.ink3, fontSize: size - 2 }}>{x.en}</Text>
                </View>
                <Speaker text={x.ru} size={32} recordedOnly />
              </View>
            ))}
          </View>
        </View>
      ))}
      {rest ? (
        <Text testID="senses-more" style={{ color: t.ink3, fontSize: size - 2 }}>
          {`+${rest} more`}
        </Text>
      ) : null}
    </View>
  );
}

export function Senses({ e, size = 15, align = "center", style, max, plain }) {
  const t = useTheme();
  const canSelect = useSelectable();
  const groups = senseGroups(e);
  if (!groups.length) return null;
  const shown = max && groups.length > max ? groups.slice(0, max) : groups;
  const rest = plain ? 0 : groups.length - shown.length;
  return (
    <View testID="senses" style={[{ marginTop: 10, alignSelf: "stretch", gap: 3 }, style]}>
      {/* Drawn as `SenseList` draws them — every meaning alike, numbered —
          for the 2 % of words with no Wiktionary entry and for a deck card,
          where a translation is all there is. One rule, both renderers. */}
      {shown.map((g, k) => (
        <Text key={k} testID={k === 0 ? "sense-primary" : undefined} selectable={canSelect}
              style={{ color: t.ink, fontSize: size, textAlign: align, fontWeight: "500", lineHeight: size + 6 }}>
          {groups.length > 1 ? `${k + 1}. ${g}` : g}
        </Text>
      ))}
      {rest ? (
        <Text testID="senses-more"
              style={{ color: t.ink3, fontSize: size - 2, textAlign: align, marginTop: 1 }}>
          {`+${rest} more`}
        </Text>
      ) : null}
    </View>
  );
}

/* `numberOfLines` is passed through deliberately: seven call sites hand it over
   to clamp a long caption or title, and dropping it (as this did) let a mined
   caption run to five lines on a flashcard. Same class as the testID drops. */
export function Muted({ children, size = 13, style, testID, numberOfLines, selectable }) {
  const t = useTheme();
  return (
    <Text testID={testID} numberOfLines={numberOfLines} selectable={selectable}
          style={[{ color: t.ink3, fontSize: size }, style]}>
      {children}
    </Text>
  );
}

/* A header that says where you are: what this screen is, and what it belongs to.
   "Lesson 3" over "Around Town" beats a bar that just reads "Lesson" — the same
   generic-naming problem as the units had, one level up. */
/* Night's header draws the title large on a line of its own, under the tools
   (headermenu.js NightHeader); the same HeaderTitle every screen hands it
   reads this to know. */
export const HeaderLarge = React.createContext(false);
export function HeaderTitle({ title, sub }) {
  const t = useChrome();
  // true: a title on a line of its own (30); "row": on the tools' line, which
  // carries four of them since 2026-12-03 (Ask, Report, Home, More), so 20.
  const large = React.useContext(HeaderLarge);
  const size = large === "row" ? 20 : large ? 30 : 17;
  return (
    <View style={{ alignItems: look.bare ? "flex-start" : "center", justifyContent: "center" }}>
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={large ? 0.7 : 0.8}
            style={[{ color: t.ink, fontSize: size, fontWeight: large ? "700" : "600",
                     letterSpacing: large ? -0.4 : -0.2 }, capsStyle()]}>
        {title}
      </Text>
      {sub ? (
        <Text numberOfLines={1}
              style={{ color: t.ink3, fontSize: large ? 13 : 11, fontWeight: "500", marginTop: large ? 1 : 1 }}>
          {sub}
        </Text>
      ) : null}
    </View>
  );
}

export function Loading() {
  const t = useTheme();
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center",
                   backgroundColor: t.bg }}>
      <ActivityIndicator color={t.brand} />
    </View>
  );
}

const styles = StyleSheet.create({
  /* Small capitals, tracked: the grouped-list header every phone system uses,
     quiet enough to sit under the page title and never mistaken for a row. */
  sectionLabel: { fontSize: 12, fontWeight: "600", letterSpacing: 0.6, textTransform: "uppercase",
                  marginBottom: 8, marginLeft: 4 },
});
