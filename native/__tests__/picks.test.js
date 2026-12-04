/* Immerse → Other plays in the app (the owner, 2026-12-04: "embed anything you
 * can in the app and have the same interactive learning interface that we use
 * for videos"; and "If it's not a link to a live movie, cartoon that can be
 * embedded in the app, i dont want it in there"). Immerse.js pickTarget is the
 * one rule; core/media.js holds only what plays here. */
import { MEDIA } from "@core/media";
import { pickTarget } from "../src/screens/Immerse";
import { videoById } from "../src/data";

const all = MEDIA.flatMap((g) => g.items.map((x) => ({ g, x })));

it("lists only videos that play in the app, and not «Брат», which has its own tab", () => {
  expect(all.length).toBeGreaterThan(0);
  for (const { x } of all) expect(x.yt).toMatch(/^[\w-]{11}$/);
  expect(all.some(({ x }) => x.ru === "Брат")).toBe(false);
  expect(MEDIA.map((g) => g.id)).toEqual(["films", "cartoons", "series", "music"]);
});

it("every card opens in the app: the library's summary where it has captions, else the player", () => {
  for (const { g, x } of all) {
    const to = pickTarget(g, x);
    if (videoById(x.yt)) expect(to).toEqual({ route: "VideoSummary", params: { videoId: x.yt } });
    else expect(to.route).toBe("NewsVideo");
  }
  const g = { id: "music" };
  const x = { ru: "Песня", en: "A song", by: "Кто-то", year: 1990, yt: "AAAAAAAAAAA" };
  expect(pickTarget(g, x)).toEqual({ route: "NewsVideo",
    params: { item: { videoId: "AAAAAAAAAAA", title: "Песня", en: "A song", name: "Кто-то · 1990" } } });
});