#!/usr/bin/env python3
"""Collect young YouTube channels for the Niche Radar static site."""

from __future__ import annotations

import argparse
import datetime as dt
import json
import math
import statistics as stats
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter
from statistics import median
from typing import Any


BASE_DIR = os.path.dirname(os.path.abspath(__file__))
QUERIES_PATH = os.path.join(BASE_DIR, "queries.json")
RPM_PATH = os.path.join(BASE_DIR, "rpm_baseline.json")
CACHE_PATH = os.path.join(BASE_DIR, "nexlev_cache.json")
LABELS_PATH = os.path.join(BASE_DIR, "labels.json")
API_URL = "https://www.googleapis.com/youtube/v3"
SEARCH_LIMIT = 7500
DEFAULT_DISCOVERY_QUERIES = 36
SEARCH_WINDOW_DAYS = 120
ENRICHMENT_LIMIT = 1500
MAX_VIDEOS = 100
LANG_CHECKS_PER_RUN = 8
LANG_CHECKS_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "lang_checks.json")
MAX_SUBS = 300000
MAX_INACTIVE_DAYS = 120
DAILY_KEEP = 120
ENRICHED_KEYS = (
    "production_mix",
    "notes_ru", "subniche_ru", "extra_monetization", "enriched_at", "notes_source",
    "uses_ai", "uses_ai_mode", "difficulty", "difficulty_ru", "production_methods_ru",
    "is_faceless", "has_ai_avatar", "production_styles", "categories", "verified", "reject_reason", "niche_ai_ru", "niche_ai",
    "topic_audit_version", "topic_audited_at",
)

STYLE_KEYWORDS = {
    "stickman": ("stickman", "stick figure", "stick-figure", "stickly", "палочный"),
    "2d_animation": ("animated", "animation", "cartoon", "анимация", "мультфильм"),
    "ai_illustrations": (
        "illustrated",
        "ai art",
        "midjourney",
        "drawn",
        "ilustrado",
        "dibujado",
        "иллюстрации",
    ),
    "ai_video": ("ai generated", "ai video", "sora", "veo", "kling", "нейросеть"),
    "maps_graphics": ("map", "maps", "geography", "карта", "состояние", "state", "border"),
    "screencast_slides": ("tutorial", "how to", "screen", "excel", "code"),
    "talking_head": ("vlog", "my", "i tried", "я попробовал", "reaction"),
}
STYLE_RU = {
    "stickman": "Стикманы",
    "2d_animation": "2D-анимация",
    "ai_illustrations": "ИИ-иллюстрации",
    "ai_video": "ИИ-видео",
    "stock_footage": "Стоковый футаж",
    "maps_graphics": "Карты и графика",
    "screencast_slides": "Скринкаст/слайды",
    "talking_head": "С лицом",
    "mixed": "Смешанный",
}
DIFFICULTY = {
    "stock_footage": "low",
    "screencast_slides": "low",
    "ai_illustrations": "low",
    "maps_graphics": "medium",
    "stickman": "medium",
    "ai_video": "medium",
    "2d_animation": "high",
    "talking_head": "high",
}
DIFFICULTY_RU = {"low": "Низкая", "medium": "Средняя", "high": "Высокая"}


class QuotaExhausted(RuntimeError):
    """Raised when all configured API keys have exhausted their quota."""


def _log(message: str) -> None:
    print(message, file=sys.stderr)


def _load_json(path: str, default: Any) -> Any:
    try:
        with open(path, encoding="utf-8") as handle:
            return json.load(handle)
    except FileNotFoundError:
        return default


MARKETS = _load_json(os.path.join(BASE_DIR, "markets.json"), {})
MARKET_COUNTRIES = {country for countries in MARKETS.values() for country in countries}


def _load_cache() -> dict[str, Any]:
    if not os.path.exists(CACHE_PATH):
        with open(CACHE_PATH, "w", encoding="utf-8") as handle:
            json.dump({}, handle)
        return {}
    return _load_json(CACHE_PATH, {})


def _utc_now() -> dt.datetime:
    return dt.datetime.now(dt.timezone.utc)


def _iso_date(value: dt.datetime | None = None) -> str:
    return (value or _utc_now()).date().isoformat()


def _parse_time(value: str | None) -> dt.datetime | None:
    if not value:
        return None
    try:
        parsed = dt.datetime.fromisoformat(value.replace("Z", "+00:00"))
        return parsed.replace(tzinfo=dt.timezone.utc) if parsed.tzinfo is None else parsed
    except ValueError:
        return None


def _duration_seconds(value: str | None) -> int:
    if not value:
        return 0
    match = re.fullmatch(r"PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?", value)
    if not match:
        return 0
    hours, minutes, seconds = (int(part or 0) for part in match.groups())
    return hours * 3600 + minutes * 60 + seconds


def _clamp(value: float, low: float, high: float) -> float:
    return max(low, min(high, value))


def _number(value: Any, default: int = 0) -> int:
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def rotate_queries(queries: list[dict[str, Any]], now: dt.datetime) -> list[dict[str, Any]]:
    """Rotate the daily query start so the search budget covers all seeds."""
    if not queries:
        return []
    offset = (now.timetuple().tm_yday * 25) % len(queries)
    return queries[offset:] + queries[:offset]


SNOWBALL_PER_RUN = 30
_TITLE_NOISE = re.compile(r"[^\w\s']|\d+|_", re.UNICODE)


def title_query(title: str, words: int = 6) -> str:
    """Turn a hit video title into a short search query (no numbers, punctuation or emoji)."""
    tokens = [w.strip("'") for w in _TITLE_NOISE.sub(" ", title or "").lower().split()]
    return " ".join([w for w in tokens if len(w) > 1 or w in ("a", "i", "y", "e", "o")][:words])


def snowball_queries(
    channels: list[dict[str, Any]], now: dt.datetime, limit: int = SNOWBALL_PER_RUN
) -> list[dict[str, Any]]:
    """Queries from outlier titles of AI-verified channels: finds more channels of the same kind."""
    seen: set[str] = set()
    pool: list[dict[str, Any]] = []
    for channel in channels:
        if not channel.get("verified") or _number(channel.get("videos_count")) > MAX_VIDEOS:
            continue
        hits = sorted(channel.get("videos") or [], key=lambda v: -_number(v.get("views")))
        for video in [v for v in hits if v.get("is_outlier")][:2] or hits[:1]:
            text = title_query(video.get("title_original") or video.get("title", ""))
            if len(text.split()) >= 3 and text not in seen:
                seen.add(text)
                pool.append({
                    "text": text,
                    "niche": channel.get("niche", "other"),
                    "lang": channel_language(channel),
                    "snowball": True,
                })
    if not pool:
        return []
    offset = (now.timetuple().tm_yday * limit) % len(pool)
    return (pool[offset:] + pool[:offset])[:limit]


def follow_discoveries(snapshot, now, limit=4):
    """Look for recent publishers in independently mined, replicated topics."""
    stamp = _parse_time(snapshot.get("date"))
    if not stamp or not 0 <= (now - stamp).days < 7 or limit <= 0:
        return []
    choices = []
    for item in snapshot.get("items", []):
        if not item.get("mined") or not allowed_market(item.get("language"), item.get("country")):
            continue
        rows = item.get("sample", [])
        strong = sum(bool(row.get("strong")) for row in rows)
        if strong < 2 or not item.get("query"):
            continue
        result = snapshot.get("results", {}).get(item["id"], {})
        if (result.get("weeklyPressure") or 0) > 5 or result.get("cloneChannels", 0) > 4:
            continue
        choices.append(dict(text=item["query"], lang=item["language"], region=item["country"],
                            niche=item["niche"], order="date", duration="medium"))
    if not choices:
        return []
    offset = now.toordinal() % len(choices)
    return (choices[offset:] + choices[:offset])[:limit]


def tube_queries(feed, now, limit=6):
    """Rotate through recent hits of benchmark channels, keeping room for open discovery."""
    pool = {}
    for c in feed.get("channels", []):
        lang = language_code(c.get("language"))
        if lang not in MARKETS:
            continue
        videos = [v for v in c.get("videos", []) if not v.get("kids")
                  and _number(v.get("duration_sec")) > 180 and _parse_time(v.get("published_at"))]
        for v in sorted(videos, key=lambda x: -_number(x.get("views"))):
            if not 0 <= (now - _parse_time(v["published_at"])).days < 30:
                continue
            peers = [_number(o.get("views")) for o in videos if o["id"] != v["id"]
                     and (now - _parse_time(o["published_at"])).days >= 7]
            views = _number(v.get("views"))
            if not ((len(peers) >= 3 and views >= max(10000, 3 * stats.median(peers)))
                    or (views >= max(100000, 10 * _number(c.get("subs"))))):
                continue
            text = title_query(v.get("title", ""), 8)
            if len(text.split()) < 3:
                continue
            pool[text] = dict(text=text, lang=lang, niche=c.get("niche") or "other",
                              order="relevance", tube_seed=v["id"])
            break
    return rotate_queries(list(pool.values()), now)[:limit]


def cluster_key(channel: dict[str, Any]) -> str:
    return f"{channel.get('niche', '')}|{channel.get('style_group', '')}|{channel.get('language', '')}"


def entry_scores(
    channels: list[dict[str, Any]],
    *,
    now: dt.datetime,
    labels: dict[str, Any] | None = None,
) -> dict[str, dict[str, Any]]:
    groups: dict[str, list[dict[str, Any]]] = {}
    for channel in channels:
        if channel.get("stale") or channel.get("graduated"):
            continue
        groups.setdefault(cluster_key(channel), []).append(channel)
    labels_by_key = {
        f"{item.get('niche')}|{item.get('style_group')}|{item.get('language')}": item.get("label")
        for item in (labels or {}).get("niches", [])
    }
    result: dict[str, dict[str, Any]] = {}
    for key, group in groups.items():
        growing = [
            float(channel.get("avg_views_first_5") or channel.get("avg_views") or 0)
            for channel in group
        ]
        vpv = [float(channel.get("avg_views") or 0) for channel in group]
        vps = [
            float(channel.get("total_views") or 0) / max(_number(channel.get("subs")), 1)
            for channel in group
        ]
        added = [_parse_time(channel.get("added_at")) for channel in group]
        newcomers = sum(
            1 for date in added if date is not None and (now - date).total_seconds() <= 30 * 86400
        )
        share_growing = sum(value >= 20000 for value in growing) / len(group)
        median_vpv = float(median(vpv)) if vpv else 0
        median_vps = float(median(vps)) if vps else 0
        supply = 1 if 1 <= len(group) <= 5 else 0.5 if len(group) <= 8 else 0
        score_value = round(
            35 * share_growing
            + 25 * _clamp(math.log10(max(median_vpv, 1)) / 5.5, 0, 1)
            + 20 * _clamp(median_vps / 200, 0, 1)
            + 20 * supply
        )
        if len(group) > 8:
            verdict, verdict_ru = "crowded", "Переполнено"
        elif share_growing < 0.4 or median_vpv < 10000:
            verdict, verdict_ru = "unproven", "Спрос не доказан"
        elif len(group) <= 5 and newcomers <= 2:
            verdict, verdict_ru = "open", "Окно открыто"
        else:
            verdict, verdict_ru = "filling", "Заполняется"
        result[key] = {
            "n": len(group),
            "share_growing": round(share_growing, 3),
            "median_vpv": round(median_vpv, 2),
            "median_vps": round(median_vps, 2),
            "newcomers_30d": newcomers,
            "median_rpm": round(float(median([float(c.get("rpm") or 0) for c in group])), 2),
            "niche_ru": next((c.get("niche_ru") for c in group if c.get("niche_ru")), key.split("|")[0]),
            "style_group": group[0].get("style_group"),
            "language": group[0].get("language"),
            "channel_ids": [c.get("id") for c in group],
            "entry_score": max(0, min(100, score_value)),
            "verdict": verdict,
            "verdict_ru": verdict_ru,
            "label": labels_by_key.get(key),
        }
    return result


def _decorate_channels(channels: list[dict[str, Any]], clusters: dict[str, dict[str, Any]]) -> None:
    for channel in channels:
        key = cluster_key(channel)
        channel["cluster"] = key
        cluster = clusters.get(key)
        if cluster and not channel.get("stale") and not channel.get("graduated"):
            channel["entry_verdict"] = cluster["verdict"]
            channel["entry_verdict_ru"] = cluster["verdict_ru"]
            channel["entry_score"] = cluster["entry_score"]
        else:
            channel["entry_verdict"] = None
            channel["entry_verdict_ru"] = None
            channel["entry_score"] = None


def write_history(history_dir: str, output: dict[str, Any], now: dt.datetime) -> str:
    os.makedirs(history_dir, exist_ok=True)
    path = os.path.join(history_dir, f"{now.date().isoformat()}.json")
    history = {
        "generated_at": output.get("generated_at") or now.isoformat().replace("+00:00", "Z"),
        "channels": [
            {
                key: channel.get(key)
                for key in (
                    "id",
                    "subs",
                    "total_views",
                    "videos_count",
                    "score",
                    "cluster",
                    "is_monetized",
                    "monetization_forecast",
                )
            }
            for channel in output.get("channels", [])
        ],
        "clusters": {
            key: {
                field: cluster.get(field)
                for field in ("n", "share_growing", "median_vpv", "entry_score", "verdict")
            }
            for key, cluster in output.get("clusters", {}).items()
        },
    }
    _write_output(path, history)
    return path


def _api_item_video(item: dict[str, Any]) -> dict[str, Any]:
    snippet = item.get("snippet", {})
    statistics = item.get("statistics", {})
    details = item.get("contentDetails", {})
    localized = snippet.get("localized") or {}
    # Requests are made with hl=en, so `localized` holds the English metadata when the
    # channel publishes an English localization and `snippet.title` holds the channel's
    # own default-language text. A difference between the two means the video ships
    # several title languages, which is what multi-language channels look like.
    return {
        "id": item.get("id") if isinstance(item.get("id"), str) else item.get("id", {}).get("videoId"),
        "title": localized.get("title") or snippet.get("title", ""),
        "title_original": snippet.get("title", ""),
        "description": localized.get("description") or snippet.get("description", ""),
        "tags": snippet.get("tags", []),
        "thumbnail": snippet.get("thumbnails", {}).get("medium", {}).get(
            "url", snippet.get("thumbnails", {}).get("default", {}).get("url", "")
        ),
        "published_at": snippet.get("publishedAt"),
        "views": _number(statistics.get("viewCount")),
        "views_available": statistics.get("viewCount") is not None,
        "made_for_kids": bool(item.get("status", {}).get("madeForKids")),
        "duration_sec": _duration_seconds(details.get("duration")),
        "default_language": snippet.get("defaultLanguage") or snippet.get("defaultAudioLanguage"),
        "audio_language": snippet.get("defaultAudioLanguage"),
        "text_language": snippet.get("defaultLanguage"),
        "has_en_localization": bool(
            localized.get("title") and localized.get("title") != snippet.get("title")
        ),
    }


def _new_state(keys: list[str] | None = None) -> dict[str, Any]:
    configured = keys if keys is not None else os.environ.get("YOUTUBE_API_KEY", "").split(",")
    configured = [key.strip() for key in configured if key.strip()]
    return {
        "keys": configured,
        "key_index": 0,
        "quota_units_used": 0,
        "search_units": 0,
        "search_requests": 0,
        "enrichment_units": 0,
        "exhausted": False,
    }


def yt_get(
    resource: str,
    params: dict[str, Any],
    state: dict[str, Any],
    *,
    cost: int = 1,
    is_search: bool = False,
) -> dict[str, Any]:
    """GET a YouTube API resource, rotating keys after quota errors."""
    budget = SEARCH_LIMIT if is_search else ENRICHMENT_LIMIT
    used = state["search_units"] if is_search else state["enrichment_units"]
    if used + cost > budget:
        state["exhausted"] = True
        raise QuotaExhausted("quota budget exhausted")
    keys = state.get("keys", [])
    if not keys:
        raise RuntimeError("YOUTUBE_API_KEY is not configured")
    remaining_keys = len(keys)
    while remaining_keys:
        key_index = state["key_index"] % len(keys)
        key = keys[key_index]
        query = dict(params)
        query["key"] = key
        url = f"{API_URL}/{resource}?{urllib.parse.urlencode(query)}"
        if is_search:
            state["search_requests"] = state.get("search_requests", 0) + 1
        try:
            with urllib.request.urlopen(url, timeout=30) as response:
                result = json.load(response)
            state["quota_units_used"] += cost
            if is_search:
                state["search_units"] += cost
            else:
                state["enrichment_units"] += cost
            return result
        except urllib.error.HTTPError as error:
            body = error.read().decode("utf-8", errors="replace")
            try:
                reason = json.loads(body)["error"]["errors"][0].get("reason")
            except (KeyError, IndexError, TypeError, json.JSONDecodeError):
                reason = None
            if error.code in (403, 429) and reason in ("quotaExceeded", "rateLimitExceeded", "dailyLimitExceeded"):
                remaining_keys -= 1
                state["key_index"] = (key_index + 1) % len(keys)
                _log("YouTube API key quota exceeded; rotating key")
                continue
            _log(
                f"YouTube API {resource} failed: HTTP {error.code}"
                f" reason={reason or 'unknown'} body={body[:600]}"
            )
            raise
    state["exhausted"] = True
    raise QuotaExhausted("all YouTube API keys have exhausted quota")


def search(
    query: dict[str, Any],
    query_index: int,
    state: dict[str, Any],
    modifiers: list[str],
    *,
    now: dt.datetime | None = None,
) -> list[dict[str, Any]]:
    """Run the prescribed search passes and return raw search result items."""
    now = now or _utc_now()
    if not modifiers:
        modifiers = [""]
    published_after = (now - dt.timedelta(days=SEARCH_WINDOW_DAYS)).isoformat().replace("+00:00", "Z")
    duration = query.get("duration") or ("medium" if query_index % 2 == 0 else "long")
    passes = [(query["text"], query.get("order", "viewCount"), duration)]
    results = []
    for text, order, duration in passes:
        params = {
            "part": "snippet",
            "type": "video",
            "videoDuration": duration,
            "order": order,
            "publishedAfter": published_after,
            "maxResults": 25,
            "relevanceLanguage": query.get("lang", "en"),
            "q": text,
        }
        if query.get("region"):
            params["regionCode"] = query["region"]
        try:
            payload = yt_get("search", params, state, cost=100, is_search=True)
        except QuotaExhausted:
            raise
        results.extend(payload.get("items", []))
    return results


def _banner(channel: dict[str, Any]) -> str:
    url = ((channel.get("brandingSettings") or {}).get("image") or {}).get("bannerExternalUrl") or ""
    return f"{url}=w1280-fcrop64=1,00005a57ffffa5a8-k-c0xffffffff-no-nd-rj" if url else ""


def language_code(value: Any) -> str:
    code = re.split(r"[-_]", str(value or "").strip().lower(), maxsplit=1)[0]
    if code in {"nb", "nn"}:
        return "no"
    return code if re.fullmatch(r"[a-z]{2,3}", code) and code not in {"und", "mul", "zxx"} else ""


def channel_language(channel: dict[str, Any]) -> str:
    audio = language_code(channel.get("audio_language"))
    if audio or channel.get("language_source") == "query_fallback":
        return audio
    return language_code(channel.get("language"))


def allowed_market(language: str, country: str | None) -> bool:
    return country in MARKETS.get(language_code(language), [])


def search_video_id(item: dict[str, Any]) -> str | None:
    return (item.get("id") or {}).get("videoId")


def search_video_languages(items: list[dict[str, Any]], state: dict[str, Any]) -> dict[str, str]:
    ids = list(dict.fromkeys(vid for item in items if (vid := search_video_id(item))))
    languages: dict[str, str] = {}
    for start in range(0, len(ids), 50):
        data = yt_get("videos", {"part": "snippet", "id": ",".join(ids[start : start + 50])}, state, cost=1)
        for video in data.get("items", []):
            snippet = video.get("snippet") or {}
            language = language_code(snippet.get("defaultAudioLanguage")) or language_code(snippet.get("defaultLanguage"))
            if language:
                languages[video["id"]] = language
    return languages


def search_channel_countries(items: list[dict[str, Any]], state: dict[str, Any]) -> dict[str, str]:
    ids = list(dict.fromkeys(cid for item in items if (cid := item.get("snippet", {}).get("channelId"))))
    countries: dict[str, str] = {}
    for start in range(0, len(ids), 50):
        data = yt_get("channels", {"part": "snippet", "id": ",".join(ids[start : start + 50])}, state, cost=1)
        for channel in data.get("items", []):
            country = (channel.get("snippet") or {}).get("country")
            if country:
                countries[channel["id"]] = country
    return countries


def run_lang_checks(
    queries: list[dict[str, Any]],
    state: dict[str, Any],
    now: dt.datetime,
    *,
    path: str = LANG_CHECKS_PATH,
    per_run: int = LANG_CHECKS_PER_RUN,
) -> dict[str, Any]:
    """Count real YouTube channels per niche x language (top 50 videos of the last 90 days)."""
    checks = _load_json(path, {})
    pairs: dict[tuple[str, str], str] = {}
    for query in queries:
        language = language_code(query.get("lang", "en"))
        if language in MARKETS:
            pairs.setdefault((query.get("niche", "other"), language), query["text"])

    def last_checked(pair: tuple[str, str]) -> tuple[bool, bool, str]:
        check = checks.get(f"{pair[0]}|{pair[1]}") or {}
        return bool(check), bool(check.get("market_verified")), check.get("checked_at") or ""

    order = sorted(pairs, key=last_checked)
    after = (now - dt.timedelta(days=90)).isoformat().replace("+00:00", "Z")
    for niche, lang in order[:per_run]:
        regions = MARKETS[lang]
        region = regions[now.toordinal() % len(regions)]
        params = {
            "part": "snippet", "type": "video", "q": pairs[(niche, lang)], "relevanceLanguage": lang,
            "publishedAfter": after, "order": "viewCount", "maxResults": 50, "regionCode": region,
        }
        try:
            payload = yt_get("search", params, state, cost=100, is_search=True)
            raw = payload.get("items", [])
            languages = search_video_languages(raw, state)
            matching = [
                item for item in raw
                if languages.get(search_video_id(item)) == lang
                and state.get("channel_languages", {}).get(item.get("snippet", {}).get("channelId")) in (None, "", lang)
            ]
            countries = search_channel_countries(matching, state)
        except QuotaExhausted:
            break
        except urllib.error.HTTPError:
            continue
        items = [item for item in matching if allowed_market(lang, countries.get(item.get("snippet", {}).get("channelId")))]
        channels = {item.get("snippet", {}).get("channelId") for item in items} - {None}
        checks[f"{niche}|{lang}"] = {
            "channels": len(channels), "videos": len(items), "query": pairs[(niche, lang)],
            "language_verified": True, "market_verified": True, "language": lang, "region_code": region,
            "raw_videos": len(raw),
            "checked_at": now.date().isoformat(),
        }
    _write_output(path, checks)
    return checks


def eligible(statistics: dict[str, Any]) -> bool:
    """Include first uploads even when a channel has only a handful of subscribers."""
    videos = _number(statistics.get("videoCount"))
    subs = _number(statistics.get("subscriberCount"))
    return (
        1 <= videos <= MAX_VIDEOS
        and (200 <= subs <= MAX_SUBS or (videos <= 5 and "subscriberCount" in statistics and 0 <= subs < 200))
        and not statistics.get("hiddenSubscriberCount")
    )


def fetch_channels(channel_ids: list[str], state: dict[str, Any]) -> dict[str, dict[str, Any]]:
    channels: dict[str, dict[str, Any]] = {}
    for start in range(0, len(channel_ids), 50):
        payload = yt_get(
            "channels",
            {
                "part": "snippet,statistics,contentDetails,brandingSettings",
                "id": ",".join(channel_ids[start : start + 50]),
                "hl": "en",
            },
            state,
        )
        for item in payload.get("items", []):
            channels[item.get("id")] = item
    return channels


def fetch_videos(channel: dict[str, Any], state: dict[str, Any]) -> list[dict[str, Any]]:
    """Fetch at most the channel's first 30 uploads and normalize them."""
    uploads = channel.get("contentDetails", {}).get("relatedPlaylists", {}).get("uploads")
    if not uploads:
        return []
    payload = yt_get(
        "playlistItems",
        {"part": "contentDetails", "playlistId": uploads, "maxResults": 50},
        state,
    )
    ids = [
        item.get("contentDetails", {}).get("videoId")
        for item in payload.get("items", [])[:30]
        if item.get("contentDetails", {}).get("videoId")
    ]
    if not ids:
        return []
    videos: list[dict[str, Any]] = []
    for start in range(0, len(ids), 50):
        details = yt_get(
            "videos",
            {
                "part": "snippet,statistics,contentDetails,status",
                "id": ",".join(ids[start : start + 50]),
                "hl": "en",
            },
            state,
        )
        videos.extend(_api_item_video(item) for item in details.get("items", []))
    return videos


# Countries where an English localization means the channel is aimed at an English audience.
EN_MARKETS = {"US", "GB", "CA", "AU", "NZ", "IE"}


def _audience_language(
    audio_langs: list[str],
    text_langs: list[str],
    *,
    en_localized: int,
    video_count: int,
    country: str | None,
    fallback: str,
) -> dict[str, Any]:
    """Pick the language the channel actually sells to, not the first tag YouTube returned.

    Three things used to go wrong here:

    1. the old code took ``languages[0]`` — one mislabelled upload renamed the whole channel;
    2. ``defaultAudioLanguage`` is the *original* audio of a multi-language channel, so a
       channel dubbed into English for a US audience still read as its source language;
    3. metadata was requested without ``hl``, so YouTube answered in the channel's own
       default locale and the stored titles were in that language too.

    The fix: vote across all uploads, keep every language found, and when the channel ships
    an English localization to an English-speaking market, treat English as the audience
    language while remembering the rest in ``languages``.
    """

    def majority(values: list[str]) -> str | None:
        return Counter(values).most_common(1)[0][0] if values else None

    audio = majority(audio_langs)
    text = majority(text_langs)
    found: list[str] = []
    for value in audio_langs + text_langs:
        if value and value not in found:
            found.append(value)
    # A localization on at least half the uploads is a deliberate second language,
    # not a one-off experiment.
    ships_english = video_count > 0 and en_localized * 2 >= video_count
    if ships_english and "en" not in found:
        found.append("en")

    if ships_english and ((country or "").upper() in EN_MARKETS or audio == "en"):
        language, source = "en", "en_localization"
    elif audio:
        language, source = audio, "audio_majority"
    elif text:
        language, source = text, "text_majority"
    else:
        language, source = (fallback or "en").split("-")[0], "query_fallback"

    if language not in found:
        found.insert(0, language)
    return {
        "language": language,
        "languages": [language] + [value for value in found if value != language],
        "audio_language": audio,
        "is_multilang": len(found) > 1,
        "source": source,
    }


def classify(
    channel: dict[str, Any],
    videos: list[dict[str, Any]],
    query: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Classify a channel using weighted keyword hits and query fallback."""
    snippet = channel.get("snippet", {})
    text_parts = [
        str(channel.get("title", "")),
        str(channel.get("description", "")),
        str(snippet.get("title", "")),
        str(snippet.get("description", "")),
    ]
    video_parts: list[str] = []
    audio_langs: list[str] = []
    text_langs: list[str] = []
    en_localized = 0
    tags: list[str] = []
    for video in videos:
        if "snippet" in video:
            video = _api_item_video(video)
        video_parts.extend(
            [str(video.get("title", "")), str(video.get("description", ""))]
            + [str(tag) for tag in video.get("tags", [])]
        )
        if video.get("audio_language"):
            audio_langs.append(str(video["audio_language"]).split("-")[0])
        if video.get("text_language"):
            text_langs.append(str(video["text_language"]).split("-")[0])
        elif video.get("default_language"):
            text_langs.append(str(video["default_language"]).split("-")[0])
        if video.get("has_en_localization"):
            en_localized += 1
        tags.extend(str(tag) for tag in video.get("tags", []))
    lang_info = _audience_language(
        audio_langs,
        text_langs,
        en_localized=en_localized,
        video_count=len(videos),
        country=snippet.get("country") or channel.get("country"),
        fallback=(query or {}).get("lang", "en"),
    )
    scores: Counter[str] = Counter()
    for style, keywords in STYLE_KEYWORDS.items():
        for keyword in keywords:
            pattern = re.compile(r"(?<!\w)" + re.escape(keyword) + r"(?!\w)", re.IGNORECASE)
            scores[style] += 2 * sum(len(pattern.findall(text)) for text in text_parts)
            scores[style] += sum(len(pattern.findall(text)) for text in video_parts)
    style = scores.most_common(1)[0][0] if scores and scores.most_common(1)[0][1] else None
    if not style:
        style = (query or {}).get("style_hint") or "stock_footage"
    difficulty = DIFFICULTY.get(style, "medium")
    return {
        "production_style": style,
        "style_ru": STYLE_RU.get(style, "Смешанный"),
        "style_group": "ai" if style in {"stickman", "2d_animation", "ai_illustrations", "ai_video"} else "live",
        "uses_ai": style in {"stickman", "ai_illustrations", "ai_video"}
        or any(
            re.search(r"\bai\b", text, re.IGNORECASE) or "нейросет" in text.lower()
            for text in text_parts + video_parts
        ),
        "difficulty": difficulty,
        "difficulty_ru": DIFFICULTY_RU[difficulty],
        "solo_friendly": difficulty != "high",
        "language": lang_info["language"],
        "languages": lang_info["languages"],
        "audio_language": lang_info["audio_language"],
        "is_multilang": lang_info["is_multilang"],
        "language_source": lang_info["source"],
        "tags": sorted(set(tags)),
    }


def metrics(
    channel: dict[str, Any],
    videos: list[dict[str, Any]],
    *,
    now: dt.datetime | None = None,
    is_monetized: bool | None = None,
) -> dict[str, Any]:
    """Calculate channel metrics from normalized video records."""
    now = now or _utc_now()
    videos = [_api_item_video(video) if "snippet" in video else video for video in videos]
    long_videos = [video for video in videos if _number(video.get("duration_sec")) >= 90]
    long_videos.sort(key=lambda video: video.get("published_at") or "")
    views = [_number(video.get("views")) for video in long_videos]
    durations = [_number(video.get("duration_sec")) for video in long_videos]
    first_at = _parse_time(long_videos[0].get("published_at")) if long_videos else None
    age_days = max(1, (now - first_at).total_seconds() / 86400) if first_at else 1
    subs = _number(channel.get("statistics", {}).get("subscriberCount", channel.get("subs")))
    total_views = _number(
        channel.get("statistics", {}).get("viewCount", channel.get("total_views"))
    )
    avg_views = sum(views) / len(views) if views else 0
    avg_first = sum(views[:5]) / len(views[:5]) if views else 0
    median_views = median(views) if views else 0
    watch_hours = sum(
        view * (0.35 if duration > 600 else 0.45) * duration / 3600
        for view, duration in zip(views, durations)
    )
    subs_per_day = subs / age_days
    views_per_day = sum(views) / age_days
    watch_hours_per_day = watch_hours / age_days
    monthly_views_est = round(views_per_day * 30)
    days_subs = max(0, 1000 - subs) / max(subs_per_day, 0.5)
    days_hours = max(0, 4000 - watch_hours) / max(watch_hours_per_day, 0.5)
    days_monetization = max(days_subs, days_hours)
    outlier_threshold = 3 * median_views
    outliers = [
        video["id"]
        for video in long_videos
        if _number(video.get("views")) >= outlier_threshold and outlier_threshold > 0
    ][:5]
    if is_monetized:
        forecast = "уже"
    elif days_monetization <= 30:
        forecast = "≤30 дн."
    elif days_monetization <= 90:
        forecast = "≤90 дн."
    else:
        forecast = "неясно"
    return {
        "videos_count_long": len(long_videos),
        "first_video_at": long_videos[0].get("published_at") if long_videos else None,
        "channel_age_days": round(age_days, 1),
        "avg_views": round(avg_views, 2),
        "median_views": round(median_views, 2),
        "avg_views_first_5": round(avg_first, 2),
        "avg_duration_sec": round(sum(durations) / len(durations), 2) if durations else 0,
        "views_per_day": round(views_per_day, 2),
        "monthly_views_est": monthly_views_est,
        "subs_per_day": round(subs_per_day, 2),
        "watch_hours_est": round(watch_hours, 2),
        "days_to_monetization": round(0 if is_monetized else days_monetization, 2),
        "monetization_forecast": forecast,
        "outliers": outliers,
        "_long_videos": long_videos,
        "subs": subs,
        "total_views": total_views,
    }


def score(channel: dict[str, Any]) -> int:
    velocity = _clamp(math.log10(max(float(channel.get("avg_views_first_5", 0)), 1)) / 6, 0, 1)
    rpm_norm = _clamp(float(channel.get("rpm", 0)) / 15, 0, 1)
    mon = {"уже": 1, "≤30 дн.": 0.8, "≤90 дн.": 0.5, "неясно": 0.2}.get(
        channel.get("monetization_forecast"), 0.2
    )
    repl = {"low": 1, "medium": 0.6, "high": 0.2}.get(channel.get("difficulty"), 0.2)
    age = float(channel.get("channel_age_days", 0))
    fresh = 1 if age <= 90 else 0.7 if age <= 180 else 0.4
    return round(30 * velocity + 25 * rpm_norm + 20 * mon + 15 * repl + 10 * fresh)


def _region_data(
    niche: str,
    country: str | None,
    language: str,
    rpm_data: dict[str, Any],
    cache_entry: dict[str, Any] | None,
) -> tuple[float, str, str, str]:
    if cache_entry and cache_entry.get("rpm") is not None:
        country_top = cache_entry.get("country_top") or ""
        region = rpm_data["country_to_region"].get(country_top, country_top)
        region = region if region in rpm_data["region_ru"] else "other"
        return float(cache_entry["rpm"]), "nexlev", region, rpm_data["region_ru"].get(region, "Другое")
    region = rpm_data["country_to_region"].get(country or "")
    if not region:
        region = rpm_data["lang_to_region"].get(language.split("-")[0], "other")
    niche_data = rpm_data["niches"].get(niche, rpm_data["niches"]["other"])
    return float(niche_data.get(region, niche_data["other"])), "baseline", region, rpm_data["region_ru"].get(
        region, "Другое"
    )


def _channel_output(
    channel: dict[str, Any],
    videos: list[dict[str, Any]],
    query: dict[str, Any],
    rpm_data: dict[str, Any],
    cache: dict[str, Any],
    now: dt.datetime,
    *,
    force: bool = False,
) -> dict[str, Any] | None:
    statistics = channel.get("statistics", {})
    video_count = _number(statistics.get("videoCount"))
    if not force and not eligible(statistics):
        return None
    long_videos = [video for video in videos if _number(video.get("duration_sec")) >= 90]
    last = max((_parse_time(video.get("published_at")) for video in long_videos), default=None)
    if not last or (now - last).days > MAX_INACTIVE_DAYS:
        return None
    found_query = query
    classification = classify(channel, videos, query)
    cache_entry = cache.get(channel.get("id"), {})
    monetized = cache_entry.get("is_monetized") if "is_monetized" in cache_entry else None
    calculated = metrics(channel, videos, now=now, is_monetized=monetized)
    niche = query.get("niche", "other")
    rpm, rpm_source, region, region_ru = _region_data(
        niche, channel.get("snippet", {}).get("country"), classification["language"], rpm_data, cache_entry
    )
    monthly_income_est = round(calculated["monthly_views_est"] / 1000 * rpm, 2)
    result = {
        "id": channel.get("id"),
        "handle": channel.get("snippet", {}).get("customUrl", ""),
        # hl=en above means `localized` carries the English branding when the channel has
        # it; `snippet.title` is the channel's own default locale. Showing the localized
        # text keeps a channel that sells to the US from being displayed in its source
        # language, while `title_original` keeps what the channel calls itself.
        "title": (channel.get("snippet", {}).get("localized") or {}).get("title")
        or channel.get("snippet", {}).get("title", ""),
        "title_original": channel.get("snippet", {}).get("title", ""),
        "description": (channel.get("snippet", {}).get("localized") or {}).get("description")
        or channel.get("snippet", {}).get("description", ""),
        "thumbnail": channel.get("snippet", {}).get("thumbnails", {}).get("medium", {}).get("url", ""),
        "country": channel.get("snippet", {}).get("country"),
        "banner": _banner(channel),
        "language": classification["language"],
        "languages": classification.get("languages") or [classification["language"]],
        "audio_language": classification.get("audio_language"),
        "is_multilang": classification.get("is_multilang", False),
        "language_source": classification.get("language_source"),
        "niche": niche,
        "niche_ru": rpm_data["niches"].get(niche, rpm_data["niches"]["other"])["ru_name"],
        "tags": classification["tags"],
        **{key: classification[key] for key in (
            "production_style", "style_ru", "style_group", "uses_ai", "difficulty",
            "difficulty_ru", "solo_friendly",
        )},
        "subs": calculated["subs"],
        "total_views": calculated["total_views"],
        "videos_count": video_count,
        **{key: calculated[key] for key in (
            "videos_count_long", "first_video_at", "channel_age_days", "avg_views",
            "median_views", "avg_views_first_5", "avg_duration_sec", "views_per_day",
            "monthly_views_est", "subs_per_day", "watch_hours_est", "days_to_monetization",
            "monetization_forecast",
        )},
        "is_monetized": monetized,
        "rpm": rpm,
        "rpm_source": rpm_source,
        "monthly_income_est": monthly_income_est,
        "region": region,
        "region_ru": region_ru,
        "found_by_queries": [found_query.get("text")],
        **({"tube_seed": found_query["tube_seed"]} if found_query.get("tube_seed") else {}),
        "updated_at": _iso_date(now),
        "videos": [
            {
                "id": video.get("id"),
                "title": video.get("title", ""),
                **({"title_original": video["title_original"]} if video.get("title_original") and video["title_original"] != video.get("title") else {}),
                "thumbnail": video.get("thumbnail", ""),
                "views": _number(video.get("views")),
                **({"made_for_kids": True} if video.get("made_for_kids") else {}),
                **({"views_available": False} if video.get("views_available") is False else {}),
                **{key: video[key] for key in ("audio_language", "text_language") if video.get(key)},
                "published_at": video.get("published_at"),
                "duration_sec": _number(video.get("duration_sec")),
                "is_outlier": video.get("id") in calculated["outliers"],
            }
            for video in sorted(long_videos, key=lambda item: item.get("published_at") or "", reverse=True)
        ],
    }
    result["score"] = score(result)
    return result


def merge(
    previous: dict[str, Any] | list[dict[str, Any]],
    current: list[dict[str, Any]] | dict[str, Any],
    *,
    now: dt.datetime | None = None,
    keep_ids: set[str] | None = None,
) -> list[dict[str, Any]]:
    """Merge current channels with recent prior channels."""
    now = now or _utc_now()
    keep_ids = keep_ids or set()
    previous_channels = previous.get("channels", []) if isinstance(previous, dict) else previous
    current_channels = current.get("channels", []) if isinstance(current, dict) else current
    current_by_id = {channel["id"]: channel for channel in current_channels if channel.get("id")}
    merged: list[dict[str, Any]] = []
    for channel in current_channels:
        old = next((item for item in previous_channels if item.get("id") == channel.get("id")), None)
        if _number(channel.get("videos_count")) > MAX_VIDEOS and channel.get("id") not in keep_ids:
            added = _parse_time(old.get("added_at")) if old else None
            if not old or not added or (now - added).days >= 90:
                continue
        result = dict(channel)
        result["added_at"] = old.get("added_at") if old and old.get("added_at") else _iso_date(now)
        result["stale"] = False
        if old and old.get("enriched_at"):
            for key in ENRICHED_KEYS:
                if key in old:
                    result[key] = old[key]
        if old and old.get("country") == result.get("country") and channel_language(old) == channel_language(result):
            for key in ("competition", "competition_index", "competition_verdict", "competition_verdict_ru", "competition_attempted_at", "competition_audit_version"):
                if key in old:
                    result[key] = old[key]
        today = _iso_date(now)[:10]
        daily = [row for row in (old.get("daily") or [] if old else []) if row and row[0] != today]
        daily.append([today, _number(channel.get("subs")), _number(channel.get("total_views"))])
        result["daily"] = daily[-DAILY_KEEP:]
        result["graduated"] = _number(channel.get("videos_count")) > MAX_VIDEOS
        merged.append(result)
    for old in previous_channels:
        if old.get("id") in current_by_id:
            continue
        added = _parse_time(old.get("added_at"))
        if not added:
            added = now
        updated = _parse_time(old.get("updated_at")) or added
        age = (now - updated).days
        if age <= 60:
            result = dict(old)
            result["stale"] = True
            merged.append(result)
    return merged


def _write_output(path: str, payload: dict[str, Any]) -> None:
    parent = os.path.dirname(os.path.abspath(path))
    os.makedirs(parent, exist_ok=True)
    with open(path, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, indent=2)
        handle.write("\n")


def report_search_requests(state: dict[str, Any]) -> None:
    output = os.environ.get("GITHUB_OUTPUT")
    if output:
        with open(output, "a", encoding="utf-8") as handle:
            handle.write(f"search_requests={state['search_requests']}\n")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", default=os.path.join(BASE_DIR, "..", "data", "channels.json"))
    parser.add_argument("--max-queries", type=int)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--history-dir")
    args = parser.parse_args(argv)
    queries_data = _load_json(QUERIES_PATH, {"queries": [], "modifiers": []})
    previous = _load_json(args.out, {"generated_at": None, "channels": []})
    now = _utc_now()
    labels = _load_json(LABELS_PATH, {})
    history_dir = args.history_dir or os.path.join(os.path.dirname(os.path.abspath(args.out)), "history")
    _load_cache()
    if args.dry_run:
        channels = merge(previous, previous.get("channels", []), now=now)
        clusters = entry_scores(channels, now=now, labels=labels)
        _decorate_channels(channels, clusters)
        output = {
            "generated_at": None,
            "quota_units_used": 0,
            "queries_run": 0,
            "channels": channels,
            "clusters": clusters,
        }
        _write_output(args.out, output)
        write_history(history_dir, output, now)
        _log(f"Dry run: wrote {args.out}")
        return 0
    state = _new_state()
    state["channel_languages"] = {c["id"]: channel_language(c) for c in previous.get("channels", []) if c.get("id")}
    cache = _load_json(CACHE_PATH, {})
    rpm_data = _load_json(RPM_PATH, {})
    previous_markets = [c for c in previous.get("channels", []) if allowed_market(channel_language(c), c.get("country"))]
    seeds = [q for q in queries_data.get("queries", []) if language_code(q.get("lang")) in MARKETS]
    discovery = rotate_queries(seeds, now)
    related = snowball_queries(previous_markets, now)
    queries = []
    for index in range(max(len(discovery), len(related))):
        if index < len(discovery):
            queries.append({**discovery[index], "order": "date" if index % 2 == 0 else "viewCount"})
        if index < len(related):
            queries.append(related[index])
    limit = DEFAULT_DISCOVERY_QUERIES if args.max_queries is None else max(0, args.max_queries)
    feed = _load_json(os.path.join(BASE_DIR, "..", "data", "tube.json"), {})
    snapshot = _load_json(os.path.join(BASE_DIR, "..", "data", "discovery.json"), {})
    follow = follow_discoveries(snapshot, now, min(4, limit // 4))
    queries = (follow + tube_queries(feed, now, min(6, limit // 3)) + queries)[:limit]
    discovery_quota_exhausted = False
    candidates: dict[str, tuple[dict[str, Any], dict[str, Any]]] = {}
    forced_ids: set[str] = set()
    forced_roles: dict[str, str] = {}
    forced_channels: dict[str, dict[str, Any]] = {}
    queries_run = 0
    for index, query in enumerate(queries):
        language = language_code(query.get("lang"))
        regions = MARKETS.get(language)
        if not regions:
            continue
        query = {**query, "region": query.get("region") or regions[(now.toordinal() + index) % len(regions)]}
        try:
            items = search(query, index, state, queries_data.get("modifiers", []))
        except QuotaExhausted:
            _log(f"Search quota exhausted after {queries_run}/{len(queries)} queries; processing available candidates")
            discovery_quota_exhausted = True
            break
        queries_run += 1
        for item in items:
            channel_id = item.get("snippet", {}).get("channelId")
            if channel_id and channel_id not in candidates:
                candidates[channel_id] = (query, item)
        _log(f"Search {queries_run}/{len(queries)}: {query['text']} ({len(candidates)} channels)")
    label_niches = {item.get("niche"): item for item in labels.get("niches", [])}
    for labeled in labels.get("channels", []):
        niche = labeled.get("niche", "other")
        label_niche = label_niches.get(niche, {})
        query = {
            "text": f"label: {niche}",
            "niche": niche,
            "lang": label_niche.get("language", "en"),
        }
        channel_id = labeled.get("id")
        if channel_id:
            forced_ids.add(channel_id)
            forced_roles[channel_id] = labeled.get("role")
            candidates[channel_id] = (query, {})
            continue
        handle = str(labeled.get("handle", "")).lstrip("@")
        if not handle:
            continue
        try:
            payload = yt_get(
                "channels",
                {
                    "part": "snippet,statistics,contentDetails,brandingSettings",
                    "forHandle": handle,
                    "hl": "en",
                },
                state,
            )
        except QuotaExhausted:
            _log("Enrichment quota exhausted while resolving labeled channels")
            break
        for item in payload.get("items", []):
            resolved_id = item.get("id")
            if not resolved_id:
                continue
            forced_ids.add(resolved_id)
            forced_roles[resolved_id] = labeled.get("role")
            forced_channels[resolved_id] = item
            candidates[resolved_id] = (query, item)
    channels: dict[str, dict[str, Any]] = {}
    if candidates:
        try:
            regular_ids = sorted(
                (channel_id for channel_id in candidates if channel_id not in forced_channels),
                key=lambda channel_id: channel_id in state["channel_languages"],
            )
            channels = dict(forced_channels)
            if regular_ids:
                channels.update(fetch_channels(regular_ids, state))
        except QuotaExhausted:
            _log("Enrichment quota exhausted while fetching channel metadata")
    current: list[dict[str, Any]] = []
    for channel_id, channel in channels.items():
        statistics = channel.get("statistics", {})
        force = channel_id in forced_ids
        if not force and (channel.get("snippet") or {}).get("country") not in MARKET_COUNTRIES:
            continue
        if not force and not eligible(statistics):
            _log(f"Skipping ineligible channel {channel_id}")
            continue
        try:
            videos = fetch_videos(channel, state)
            query = candidates[channel_id][0]
            ai_niche = next((c.get("niche_ai") for c in previous.get("channels", []) if c.get("id") == channel_id), None)
            if ai_niche:
                query = {**query, "niche": ai_niche}
            result = _channel_output(channel, videos, query, rpm_data, cache, now, force=force)
            if result and (force or allowed_market(channel_language(result), result.get("country"))):
                if force:
                    result["labeled_role"] = forced_roles.get(channel_id)
                current.append(result)
        except QuotaExhausted:
            _log(f"Enrichment quota exhausted at channel {channel_id}; stopping channel fetch")
            break
        except Exception as error:  # a malformed channel must not stop the run
            _log(f"Skipping channel {channel_id}: {error}")
    if not discovery_quota_exhausted:
        run_lang_checks(queries_data.get("queries", []), state, now)
    added = sum(channel["id"] not in state["channel_languages"] for channel in current)
    _log(f"New channels added: {added}; discovery queries completed: {queries_run}/{len(queries)}")
    channels = merge(previous, current, now=now, keep_ids=forced_ids)
    clusters = entry_scores(channels, now=now, labels=labels)
    _decorate_channels(channels, clusters)
    output = {
        "generated_at": now.isoformat().replace("+00:00", "Z"),
        "quota_units_used": state["quota_units_used"],
        "queries_run": queries_run,
        "channels": channels,
        "clusters": clusters,
    }
    _write_output(args.out, output)
    write_history(history_dir, output, now)
    report_search_requests(state)
    _log(f"Wrote {len(output['channels'])} channels; quota units used: {state['quota_units_used']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
