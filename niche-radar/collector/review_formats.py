"""Review public competitor videos with the same model as catalogue enrichment."""
import datetime as dt
import json
import os
import re
import sys
import time

import enrich


def review(rows, key):
    gate = enrich.RequestGate(5, time.monotonic() + 110)
    styles = {}
    for channel in rows[:6]:
        video = enrich.top_video(channel)
        if not video or not re.fullmatch(r"[a-zA-Z0-9_-]{11}", video["id"]):
            continue
        if not enrich.enrich(channel, key, dt.datetime.now(dt.timezone.utc), gate=gate):
            break
        # Ignore the metadata-only fallback when the video itself was unavailable.
        if channel.get("notes_source") == "gemini+video" and channel.get("production_styles"):
            styles[channel["id"]] = channel["production_styles"][0]
    return styles


if __name__ == "__main__":
    print(json.dumps(review(json.load(sys.stdin), os.environ["GEMINI_API_KEY"])))
