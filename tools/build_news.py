#!/usr/bin/env python3
"""Transcripts for the newest news videos, served to the app from the dl host.

    python tools/build_news.py [--per 2] [--dry-run] [--no-upload]

A library video's transcript is built ahead of time and shipped in the app. A
news video is an hour old, so the same thing is done here on a schedule and
*served*: for each video source in core/news.js (the one list of outlets), the
newest `--per` videos get their Russian auto-captions (harvest_videos.captions,
the yt-dlp route the library uses), are cut into lines exactly as a library
video's are (build_site.video_transcripts), and each line is read into English
(build_transcript_en's prompt and checks). The result goes to the dl Worker's
KV as `news:<videoId>` and the list of ids as `news:index`; the Worker serves
them at /news/<id>.json and /news/index.json, and the app's news player shows
the transcript under the picture when there is one (NewsVideo.js).

Re-runnable: a video already published is skipped. Run it every few hours for
the list to stay current (native/tools/news_task.ps1 registers that).

Needs ANTHROPIC_API_KEY for the English and CLOUDFLARE_API_TOKEN for the
upload; neither is ever printed. YouTube limits how many videos one address
may ask about, so `--per` is small on purpose.
"""
import argparse
import json
import os
import re
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))

import harvest_videos  # noqa: E402
import build_transcript_en as EN  # noqa: E402
from build_site import video_transcripts  # noqa: E402

WORK = ROOT / "data" / "_work" / "news"
INDEX = WORK / "index.json"
KEEP = 40                     # videos kept on the host
TTL = 21 * 86400              # a news video's transcript is of no use for long
MAX_MINUTES = 40              # a two-hour stream is not a news item
UA = "Mozilla/5.0"


def video_sources():
    """[(id, url)] of the video feeds, read out of core/news.js so the tool and
    the app cannot list different outlets."""
    src = (ROOT / "core" / "news.js").read_text(encoding="utf-8")
    out = []
    for m in re.finditer(r'\{ id: "([^"]+)"[^}]*video: true[^}]*url: "([^"]+)"', src):
        out.append((m.group(1), m.group(2)))
    return out


def newest(url, per):
    """The newest `per` videos of a channel feed: [(id, title, published)]."""
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=20) as r:
        xml = r.read().decode("utf-8", errors="replace")
    out = []
    for entry in re.findall(r"<entry>[\s\S]*?</entry>", xml):
        vid = re.search(r"<yt:videoId>([^<]+)</yt:videoId>", entry)
        title = re.search(r"<title>([^<]*)</title>", entry)
        when = re.search(r"<published>([^<]+)</published>", entry)
        if vid:
            out.append((vid.group(1), title.group(1) if title else "", when.group(1) if when else ""))
    return out[:per]


def english(api_key, vid, lines):
    """One English string per line, "" where a run would not come back clean."""
    out = [""] * len(lines)
    k = 0
    while k < len(lines):
        run = lines[k:k + EN.RUN]
        context = lines[max(0, k - EN.CONTEXT):k]
        got = None
        for _ in range(2):
            items, _usage = EN.ask(api_key, context, run)
            got = EN.checked(items, len(run))
            if got:
                break
        if got:
            for n, text in got.items():
                out[k + n - 1] = text
        k += len(run)
    return out


def kv_put(key, path, ttl=None):
    args = ["npx", "wrangler", "kv", "key", "put", key, "--path", str(path), "--binding", "FILES",
            "--remote", "--config", str(ROOT / "tools" / "dl" / "wrangler.toml")]
    if ttl:
        args += ["--ttl", str(ttl)]
    r = subprocess.run(" ".join(f'"{a}"' if " " in a else a for a in args), shell=True, capture_output=True, text=True, encoding="utf-8", errors="replace")
    return r.returncode == 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--per", type=int, default=2, help="newest videos a source")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--no-upload", action="store_true")
    args = ap.parse_args()

    WORK.mkdir(parents=True, exist_ok=True)
    index = json.loads(INDEX.read_text(encoding="utf-8")) if INDEX.exists() else []
    have = {x["id"] for x in index}
    api_key = os.environ.get("ANTHROPIC_API_KEY")
    if not api_key and not args.dry_run:
        sys.exit("ANTHROPIC_API_KEY is not set")

    made = skipped = failed = 0
    for source, url in video_sources():
        try:
            videos = newest(url, args.per)
        except OSError as e:
            print(f"  {source}: feed failed ({type(e).__name__})")
            failed += 1
            continue
        for vid, title, when in videos:
            if vid in have:
                skipped += 1
                continue
            if args.dry_run:
                print(f"  {source}: would fetch {vid}  {title[:60]}")
                continue
            got = harvest_videos.captions(vid, 2.0)
            if got == "none":
                print(f"  {source}: {vid} has no Russian captions yet")
                failed += 1
                continue
            lines = video_transcripts([vid]).get(vid) or []
            if len(lines) < 5:
                failed += 1
                continue
            if lines[-1][0] > MAX_MINUTES * 60000:
                print(f"  {source}: {vid} is over {MAX_MINUTES} minutes, left out")
                index.append({"id": vid, "at": int(time.time()), "skip": True})
                have.add(vid)
                continue
            en = english(api_key, vid, lines)
            out = WORK / f"{vid}.json"
            out.write_text(json.dumps({"id": vid, "source": source, "title": title, "published": when,
                                       "lines": lines, "en": en}, ensure_ascii=False, separators=(",", ":")),
                           encoding="utf-8")
            if not args.no_upload and not kv_put(f"news:{vid}", out, TTL):
                print(f"  {source}: {vid} could not be uploaded")
                failed += 1
                continue
            index.append({"id": vid, "at": int(time.time())})
            have.add(vid)
            made += 1
            filled = sum(1 for x in en if x)
            print(f"  {source}: {vid}  {len(lines)} lines, {filled} in English  {title[:50]}")

    index = index[-KEEP * 3:]
    INDEX.write_text(json.dumps(index), encoding="utf-8")
    if not args.dry_run and not args.no_upload:
        listed = WORK / "served-index.json"
        listed.write_text(json.dumps([x["id"] for x in index if not x.get("skip")][-KEEP:]), encoding="utf-8")
        if not kv_put("news:index", listed):
            print("  the index could not be uploaded")
            failed += 1
    print(f"news transcripts: {made} made, {skipped} already there, {failed} failed")
    return 1 if failed and not made and not skipped else 0


if __name__ == "__main__":
    sys.exit(main())
