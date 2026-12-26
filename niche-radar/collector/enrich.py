"""Add Russian niche notes to Niche Radar channels with Gemini.

For each channel without notes, Gemini watches the first 2 minutes of the top
video (when the API accepts the YouTube URL) and reads the channel metadata,
then returns a Russian niche description like a human curator would write.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import re
import sys
import threading
import time
import urllib.error
import urllib.request
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait
from typing import Any

MODEL = os.environ.get("GEMINI_MODEL", "gemini-3.8-flash")
BASE = os.environ.get("GEMINI_API_BASE", "https://generativelanguage.googleapis.com/v1beta")
API = BASE + "/models/{model}:generateContent"
TIMEOUT = float(os.environ.get("GEMINI_TIMEOUT", "180"))
RETRY_WAITS = tuple(float(x) for x in os.environ.get("GEMINI_RETRY_WAITS", "15,45").split(","))
RETRY_CODES = (429, 500, 503, 504)
FALLBACKS: list[str] = []
RETIRED: set[str] = set()
MODEL_LOCK = threading.Lock()
SKIP_MODELS = ("lite", "image", "tts", "live", "audio", "embedding", "robotics", "computer")
EXTRA = ("own_product", "affiliate", "sponsors", "membership", "merch", "none")
STYLES = (
    "stock_footage", "maps_graphics", "ai_images", "2d_animation", "3d_animation", "ai_video", "highlights",
    "illustrations", "photos_stock", "ai_illustrations", "talking_head", "screencast_slides", "stickman", "code_generated",
)
DIFFICULTY_RU = {"low": "Низкая", "medium": "Средняя", "high": "Высокая"}
NICHES = {
    key: value["ru_name"]
    for key, value in json.load(
        open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "rpm_baseline.json"), encoding="utf-8")
    )["niches"].items()
}
RPM = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "rpm_baseline.json"), encoding="utf-8"))["niches"]
SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "fits": {"type": "BOOLEAN"},
        "reject_reason": {"type": "STRING"},
        "niche_ru": {"type": "STRING"},
        "niche_key": {"type": "STRING", "enum": list(NICHES)},
        "notes_ru": {"type": "STRING"},
        "production_ru": {"type": "STRING"},
        "subniche_ru": {"type": "STRING"},
        "uses_ai": {"type": "STRING", "enum": ["with", "without", "mix"]},
        "difficulty": {"type": "STRING", "enum": ["low", "medium", "high"]},
        "extra_monetization": {"type": "ARRAY", "items": {"type": "STRING", "enum": list(EXTRA)}},
        "has_ai_avatar": {"type": "BOOLEAN"},
        "is_faceless": {"type": "BOOLEAN"},
        "production_styles": {"type": "ARRAY", "items": {"type": "STRING", "enum": list(STYLES)}},
        "production_mix": {"type": "ARRAY", "items": {"type": "OBJECT", "properties": {
            "style": {"type": "STRING", "enum": list(STYLES)}, "share": {"type": "INTEGER"}}, "required": ["style", "share"]}},
        "categories": {"type": "ARRAY", "items": {"type": "STRING"}},
    },
    "required": ["is_faceless", "has_ai_avatar", "fits", "niche_key", "niche_ru", "notes_ru", "production_ru", "subniche_ru", "uses_ai", "difficulty", "extra_monetization"],
}
PROMPT = """Ты куратор каталога YouTube-ниш для русскоязычных авторов фейслес-каналов.
Опиши нишу канала по-русски, конкретно, без воды и общих фраз.

Сначала проверь канал. fits: true, только если это канал с оригинальным контентом в понятной нише,
формат которого можно повторить (фейслес или с ведущим). fits: false — музыка, перезаливы целых чужих
фильмов и сериалов, детский контент, стримы и игры без ниши, личные влоги, новости-агрегаторы, спам, канал не на заявленную тему.
Нарезки ТВ-шоу и передач с закадровым разбором (например, лучшие находки Antiques Roadshow) — подходят:
это формат, который можно повторить, ставь стиль highlights.
reject_reason — одно короткое предложение, почему не подходит (пусто, если подходит).
niche_ru — ниша 1–3 слова: «История», «Военное дело», «Финансы», «Ювелирка», «Животные», «Психология» и т. п.
niche_key — ключ ниши из списка, самый точный по реальным роликам: {niche_keys}.
Военные темы — military, а не history; новые изобретения и техника — tech; авиация — aviation;
компании и деловые решения — business; Marvel/DC — comics.
real_estate подходит, если рынок жилья, цены, продажи, аренда или обзоры объектов — повторяющаяся основная тема.
Дома, особняки и наследство как место действия или реквизит сюжета сами по себе не подтверждают real_estate.
Постановочные и вымышленные мелодрамы, романы и рассказы про герцогов, вынужденные браки и наследство —
pov_stories, даже если повествование в третьем лице. В subniche_ru укажи тип истории и её основной конфликт.
Выбирай нишу по повторяющейся теме разных роликов и описанию канала. История христианства, Библия и богословие относятся к religion.
Если заголовки и описание дают слишком мало тематических сведений или конфликтуют, выбери other. Категория поискового запроса не является доказательством.

notes_ru — 2–4 предложения: о чём ролики (с конкретными примерами тем из названий),
1–2 шаблона заголовков в виде «[Событие]: [интригующий вопрос]», язык, длина роликов в минутах,
есть ли лицо в кадре, частота выхода, дополнительная монетизация из описания (книги, курсы,
партнёрки, спонсоры) — если есть.
production_ru — 1–2 предложения: метод производства с примерными долями
(например: «анимированные карты (~50%), архивная хроника (~40%), фото (~10%), закадровый голос, без ИИ»)
и сложность. Если видео приложено — опирайся на то, что видишь в кадре.
subniche_ru — узкая подниша 2–6 слов, например «Военная история и снаряжение»,
«Пенсия и переезд в Техас», «Дешёвая земля и фермы».
uses_ai: with — ИИ-картинки/видео/голос заметны, mix — частично, without — нет.
difficulty: насколько трудно повторить формат одному автору.
extra_monetization: только то, что явно видно в описании; иначе ["none"].
is_faceless: true только если по видеоряду видно, что в кадре нет ведущего, в том числе цифрового. Архивные лица героев не являются ведущими. При сомнении false.
has_ai_avatar: true, если в кадре ИИ-аватар/цифровой ведущий.
production_styles: 1–3 основных стиля видеоряда, от главного к второстепенному.
code_generated («производство кодом») — КАЖДЫЙ кадр нарисован программой (HTML canvas / Three.js / Remotion / Manim),
как в Razgon Animation Studio: озвучка → сцены из векторных фигур → покадровый рендер. Признаки (нужно 3+ сразу):
- весь видеоряд — чистая векторная 2D/простая 3D-графика: идеально ровные линии и заливки, без фото, стоков, видеофутажа
  и без «нейросетевых» артефактов (поплывшие руки, мутные детали, разный стиль кадров);
- персонажи собраны из геометрии и повторяются один в один: чёрные стикмены (круг-голова, линии-конечности),
  дудл-человечки с большой головой, flat-vector человечки с точками-глазами, кантриболы, планеты/предметы с глазами;
- анимация механически плавная: постоянный медленный дрейф камеры, параллакс слоёв, пружинящие появления,
  одинаковые переходы между сценами, движение по ключам, а не покадровая рисовка;
- много программной графики: анимированные карты (страны заливаются цветом, стрелки, счётчики лет/населения),
  графики и диаграммы, растущие числа, кинетический текст, инфокарточки, таймлайны;
- кадры шаблонные: одни и те же сеты (комната, улица, кафе) и герои переходят из ролика в ролик с новыми надписями;
- часто: виньетка, зерно, «киношные» полосы сверху/снизу, свечение, сгенерированная музыка.
Не ставь code_generated, если видео — нарезка стоков/фото, ИИ-картинки с наездом камеры (это ai_illustrations),
говорящая голова, запись экрана или рисованная от руки покадровая анимация с живой неровной линией.
Вместе с code_generated укажи и сам вид картинки (например stickman или 2d_animation).
production_mix: из чего состоит видеоряд в процентах (сумма 100): каждый способ производства с долей от 10%,
например ai_images 50, stock_footage 30, maps_graphics 20. Смотри весь ролик и названия других роликов: если ИИ, стоки
и графика смешаны — перечисли все. Если способ один — один элемент со share 100.
categories: 2–4 коротких английских категории, например ["history", "Documentary", "Military"].

Данные канала:
{data}"""


def _fmt_minutes(seconds: int) -> str:
    return f"{round(seconds / 60)} мин" if seconds else "?"


def channel_data(channel: dict[str, Any]) -> str:
    videos = channel.get("videos") or []
    recent = sorted(videos, key=lambda v: v.get("published_at") or "", reverse=True)
    popular = sorted(videos, key=lambda v: v.get("views") or 0, reverse=True)
    sample = {v.get("id") or v.get("title"): v for v in recent[:10] + popular[:10]}
    lines = [
        f"Название: {channel.get('title', '')}",
        f"Язык: {channel.get('language', '')}; страна: {channel.get('country') or '—'}",
        f"Подписчики: {channel.get('subs', 0)}; просмотры: {channel.get('total_views', 0)}; видео: {channel.get('videos_count', 0)}",
        f"Описание: {(channel.get('description') or '')[:1500]}",
        "Ролики (просмотры, длина, дата, название):",
    ]
    lines += [
        f"- {v.get('views', 0)} | {_fmt_minutes(v.get('duration_sec') or 0)} | {(v.get('published_at') or '')[:10]} | {v.get('title_original') or v.get('title', '')}"
        for v in sample.values()
    ]
    return "\n".join(lines)


def top_video(channel: dict[str, Any]) -> dict[str, Any] | None:
    videos = [v for v in channel.get("videos") or [] if v.get("id")]
    return max(videos, key=lambda v: v.get("views") or 0) if videos else None


def request_body(channel: dict[str, Any], *, watch: bool) -> dict[str, Any]:
    parts: list[dict[str, Any]] = []
    video = top_video(channel) if watch else None
    if video:
        parts.append({
            "fileData": {"fileUri": f"https://www.youtube.com/watch?v={video['id']}"},
            "videoMetadata": {"startOffset": "0s", "endOffset": "120s"},
        })
    parts.append({"text": PROMPT.format(data=channel_data(channel), niche_keys="; ".join(f"{k} — {v}" for k, v in NICHES.items()))})
    config: dict[str, Any] = {"responseMimeType": "application/json", "responseSchema": SCHEMA, "temperature": 0.4}
    if video:
        config["mediaResolution"] = "MEDIA_RESOLUTION_LOW"
    return {"contents": [{"parts": parts}], "generationConfig": config}


def pick_model(names: list[str], preferred: str = MODEL) -> str | None:
    """Pick the preferred model if available, else the newest stable Gemini flash model."""
    short = [n.split("/")[-1] for n in names]
    if preferred in short:
        return preferred
    flash = [n for n in short if "gemini" in n and "flash" in n and not any(s in n for s in SKIP_MODELS)]
    if not flash:
        return None
    version = lambda n: float((re.search(r"gemini-(\d+(?:\.\d+)?)", n) or [0, 0])[1])
    stable = [n for n in flash if "preview" not in n and "exp" not in n] or flash
    return sorted(stable, key=lambda n: (version(n), "latest" not in n, -len(n)), reverse=True)[0]


def flash_candidates(names: list[str]) -> list[str]:
    """All usable flash models, newest first, for fallback when one is overloaded."""
    left, out = list(names), []
    while True:
        best = pick_model(left, "")
        if not best:
            return out
        out.append(best)
        left = [n for n in left if n.split("/")[-1] != best]


def switch_model(error_body: str) -> bool:
    """Follow the API's 'no longer available ... use models/X' hint once per model."""
    global MODEL
    hint = re.search(r"use models/([\w.-]+)", error_body)
    if "no longer available" not in error_body or not hint or hint.group(1) == MODEL or hint.group(1) in RETIRED:
        return False
    print(f"[enrich] model {MODEL} retired, switching to {hint.group(1)}", file=sys.stderr)
    RETIRED.add(MODEL)
    MODEL = hint.group(1)
    return True


def list_models(key: str) -> list[str]:
    request = urllib.request.Request(BASE + "/models?pageSize=1000", headers={"x-goog-api-key": key})
    with urllib.request.urlopen(request, timeout=60) as response:
        payload = json.load(response)
    return [
        m.get("name", "") for m in payload.get("models", [])
        if "generateContent" in (m.get("supportedGenerationMethods") or [])
    ]


def call_gemini(body: dict[str, Any], key: str, *, model: str, timeout: float) -> dict[str, Any]:
    request = urllib.request.Request(
        API.format(model=model),
        data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json", "x-goog-api-key": key},
    )
    with urllib.request.urlopen(request, timeout=timeout) as response:
        payload = json.load(response)
    text = "".join(
        part.get("text", "")
        for part in payload.get("candidates", [{}])[0].get("content", {}).get("parts", [])
    )
    return json.loads(text)


def apply(channel: dict[str, Any], result: dict[str, Any], *, watched: dict[str, Any] | None, now: dt.datetime) -> None:
    extra = [x for x in result.get("extra_monetization") or [] if x in EXTRA and x != "none"]
    stamp = f"{now:%d.%m}"
    source = (
        f"Классифицировано {stamp} (Gemini): просмотр 2 мин ролика «{watched.get('title', '')}»."
        if watched else f"Классифицировано {stamp} (Gemini) по названиям и описанию канала."
    )
    channel["notes_ru"] = "\n\n".join(
        x.strip() for x in (result.get("notes_ru"), result.get("production_ru"), source) if x and x.strip()
    )
    channel["production_methods_ru"] = (result.get("production_ru") or "").strip()
    channel["subniche_ru"] = (result.get("subniche_ru") or "").strip() or channel.get("subniche_ru")
    mode = result.get("uses_ai")
    if mode in ("with", "without", "mix"):
        channel["uses_ai_mode"] = mode
        channel["uses_ai"] = mode != "without"
    if result.get("difficulty") in DIFFICULTY_RU:
        channel["difficulty"] = result["difficulty"]
        channel["difficulty_ru"] = DIFFICULTY_RU[result["difficulty"]]
    channel["extra_monetization"] = extra
    styles = [x for x in result.get("production_styles") or [] if x in STYLES]
    if styles:
        channel["production_styles"] = styles
        channel["production_style"] = styles[0]
    mix = [
        {"style": x.get("style"), "share": int(x.get("share") or 0)}
        for x in result.get("production_mix") or [] if x.get("style") in STYLES and int(x.get("share") or 0) > 0
    ]
    if mix:
        channel["production_mix"] = sorted(mix, key=lambda x: -x["share"])
    categories = [str(x).strip() for x in result.get("categories") or [] if str(x).strip()][:4]
    if categories:
        channel["categories"] = categories
    if isinstance(result.get("has_ai_avatar"), bool):
        channel["has_ai_avatar"] = result["has_ai_avatar"]
    channel["is_faceless"] = bool(watched and result.get("is_faceless") is True and not result.get("has_ai_avatar") and "talking_head" not in styles)
    channel["notes_source"] = "gemini+video" if watched else "gemini"
    channel["verified"] = bool(result.get("fits"))
    channel["reject_reason"] = "" if channel["verified"] else (result.get("reject_reason") or "").strip()
    if (result.get("niche_ru") or "").strip():
        channel["niche_ai_ru"] = result["niche_ru"].strip()
    key = result.get("niche_key")
    channel["topic_audit_version"] = TOPIC_AUDIT_VERSION
    channel["topic_audited_at"] = now.date().isoformat()
    if key not in NICHES or key == "other":
        channel.pop("niche_ai", None)
        channel.pop("niche_ai_ru", None)
    if key in NICHES and key != "other":
        channel["niche_ai"] = key
        channel["niche"], channel["niche_ru"] = key, NICHES[key]
        # The cluster key is built from the niche in collect.py, so overwriting the niche
        # here used to leave `cluster` pointing at the old query-derived niche. The site
        # counts rivals and reads the entry verdict off that key, so a channel could land
        # alone in a bucket that no longer matched it and show "Конкуренты (0)".
        channel["cluster"] = cluster_key(channel)
        if channel.get("rpm_source") == "baseline" and channel.get("region"):
            rates = RPM[key]
            channel["rpm"] = float(rates.get(channel["region"], rates["other"]))
            channel["monthly_income_est"] = round((channel.get("monthly_views_est") or 0) / 1000 * channel["rpm"], 2)
    channel["enriched_at"] = now.date().isoformat()


class GeminiError(Exception):
    def __init__(self, code: int, body: str):
        super().__init__(f"HTTP {code}: {body[:300]}")
        self.code, self.body = code, body


class EnrichmentStopped(Exception):
    pass


class RequestGate:
    """Share Gemini pacing, cooldown and the run deadline across workers."""

    def __init__(self, interval: float, deadline: float):
        self.interval = interval
        self.deadline = deadline
        self._next_request = 0.0
        self._cooldown = 0.0
        self._lock = threading.Lock()
        self.stopped = threading.Event()

    def check(self) -> None:
        if self.stopped.is_set() or time.monotonic() >= self.deadline:
            raise EnrichmentStopped

    def wait(self, seconds: float) -> None:
        self.stopped.wait(max(0, min(seconds, self.deadline - time.monotonic())))
        self.check()

    def reserve(self) -> float:
        while True:
            with self._lock:
                self.check()
                now = time.monotonic()
                delay = max(self._next_request, self._cooldown) - now
                if delay <= 0:
                    self._next_request = now + self.interval
                    return max(0.1, min(TIMEOUT, self.deadline - now))
            self.wait(delay)

    def back_off(self, seconds: float) -> None:
        with self._lock:
            self._cooldown = max(self._cooldown, time.monotonic() + seconds)


def is_quota_error(code: int, body: str) -> bool:
    """Identify quota errors that will not recover after a short cooldown."""
    if code != 429:
        return False
    text = (body or "").lower()
    if any(token in text for token in ("perday", "per day", "daily limit", "daily quota", "spend cap")):
        return True
    if any(token in text for token in ("perminute", "per minute", "retrydelay", "retry in")):
        return False
    return "exceeded your current quota" in text


def rate_limit_delay(error: urllib.error.HTTPError, body: str) -> float:
    header = error.headers.get("Retry-After", "") if error.headers else ""
    hint = re.search(r'"retryDelay"\s*:\s*"([\d.]+)s"', body)
    durations = [float(value) for value in (header, hint[1] if hint else "") if re.fullmatch(r"\d+(?:\.\d+)?", value)]
    return max(durations, default=0)


def attempt(call, body: dict[str, Any], key: str, *, gate: RequestGate | None = None) -> dict[str, Any]:
    """Retry temporary Gemini errors with backoff and coordinate rate limits."""
    for pause in RETRY_WAITS + (None,):
        if gate:
            gate.check()
        try:
            return call(body, key)
        except urllib.error.HTTPError as error:
            text = error.read().decode("utf-8", "replace")
            exhausted = is_quota_error(error.code, text)
            if error.code == 429:
                if exhausted and gate:
                    gate.stopped.set()
                if not exhausted:
                    delay = max(pause or 0, rate_limit_delay(error, text))
                    if gate:
                        gate.back_off(max(15, delay))
                    if pause is not None:
                        pause = delay
            if error.code not in RETRY_CODES or pause is None or exhausted:
                raise GeminiError(error.code, text) from None
        except OSError as error:
            if pause is None:
                raise GeminiError(0, str(error)) from None
        if gate:
            gate.wait(pause)
        else:
            time.sleep(pause)
    raise GeminiError(0, "no attempts")


def next_model() -> bool:
    global MODEL
    while FALLBACKS:
        candidate = FALLBACKS.pop(0)
        if candidate != MODEL and candidate not in RETIRED:
            print(f"[enrich] model {MODEL} unavailable, switching to {candidate}", file=sys.stderr)
            MODEL = candidate
            return True
    return False


def enrich(
    channel: dict[str, Any], key: str, now: dt.datetime, call=None, *, gate: RequestGate | None = None
) -> bool:
    for watch in (True, False):
        video = top_video(channel) if watch else None
        if watch and not video:
            continue
        body = request_body(channel, watch=watch)
        tried = set()
        while True:
            with MODEL_LOCK:
                model = MODEL
            if model in tried:
                break
            tried.add(model)

            def generate(request_body, api_key):
                timeout = gate.reserve() if gate else TIMEOUT
                return call_gemini(request_body, api_key, model=model, timeout=timeout)

            try:
                result = attempt(call or generate, body, key, gate=gate)
                updated = dict(channel)
                apply(updated, result, watched=video, now=now)
            except EnrichmentStopped:
                return False
            except GeminiError as error:
                if is_quota_error(error.code, error.body) or error.code == 429:
                    return False
                if error.code in (404, 500, 503, 504) or "no longer available" in error.body:
                    with MODEL_LOCK:
                        if MODEL != model or switch_model(error.body) or next_model():
                            continue
                print(f"[enrich] {channel.get('id')} watch={watch}: HTTP {error.code}", file=sys.stderr)
                break
            except (ValueError, KeyError, IndexError, TypeError, AttributeError) as error:
                print(f"[enrich] {channel.get('id')} watch={watch}: invalid response ({type(error).__name__})", file=sys.stderr)
                break
            channel.clear()
            channel.update(updated)
            return True
    return False


def cluster_key(channel: dict[str, Any]) -> str:
    """Same formula as collect.cluster_key — kept here so enrich has no import cycle."""
    return f"{channel.get('niche', '')}|{channel.get('style_group', '')}|{channel.get('language', '')}"


def rebuild_clusters(data: dict[str, Any], now: dt.datetime) -> None:
    """Recompute cluster keys and the clusters map after niches changed.

    Enrichment moves channels between niches, which changes both the key each channel
    points at and the membership of every bucket. Without this the `clusters` map keeps
    counting channels that have since moved, so group sizes and entry verdicts drift.
    """
    channels = data.get("channels") or []
    for channel in channels:
        channel["cluster"] = cluster_key(channel)
    try:
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        import collect  # noqa: PLC0415 - optional, only needed when rebuilding
    except ImportError as error:  # pragma: no cover - collector always ships together
        print(f"[enrich] cluster rebuild skipped: {error}", file=sys.stderr)
        return
    labels = collect._load_json(
        os.path.join(os.path.dirname(os.path.abspath(__file__)), "labels.json"), {}
    )
    clusters = collect.entry_scores(channels, now=now, labels=labels)
    collect._decorate_channels(channels, clusters)
    data["clusters"] = clusters


def save(path: str, data: dict[str, Any]) -> None:
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as handle:
        json.dump(data, handle, ensure_ascii=False, indent=2)
        handle.write("\n")
    os.replace(tmp, path)


TOPIC_AUDIT_VERSION = 2


def competitor_counts(channels: list[dict[str, Any]]) -> dict[str, int]:
    """Same-language competitors in the same niche — mirrors `compSameLang` on the site.

    Only used to decide where Gemini's budget is worth spending, so it stays the narrow
    count rather than the niche-wide headline. It reads `niche_ai` first because that is
    the niche enrichment settled on; using the raw `niche` compared channels against
    buckets they had already been moved out of.
    """
    groups: dict[tuple[str, str], int] = {}

    def key(channel: dict[str, Any]) -> tuple[str, str]:
        niche = channel.get("niche_ai") or channel.get("niche") or ""
        languages = channel.get("languages") or [channel.get("language") or "en"]
        return (niche, str(languages[0] or "en").split("-")[0])

    for channel in channels:
        groups[key(channel)] = groups.get(key(channel), 0) + 1
    return {c.get("id"): groups[key(c)] - 1 for c in channels}


def enrich_batch(batch, *, key, now, workers, gate, checkpoint) -> int:
    """Apply results on the main thread and keep at most one task per worker in flight."""
    pending = iter(batch)
    active = {}
    done = failures = saved = 0
    saved_at = time.monotonic()

    def refill(pool):
        while len(active) < workers and failures < 8:
            try:
                gate.check()
                channel = next(pending)
            except (StopIteration, EnrichmentStopped):
                break
            copy = dict(channel)
            active[pool.submit(enrich, copy, key, now, gate=gate)] = (channel, copy)

    with ThreadPoolExecutor(max_workers=workers) as pool:
        refill(pool)
        while active:
            ready, _ = wait(active, return_when=FIRST_COMPLETED)
            for future in ready:
                channel, updated = active.pop(future)
                if future.result():
                    channel.clear()
                    channel.update(updated)
                    done += 1
                    failures = 0
                    print(f"[enrich] {channel.get('title')}: {channel.get('subniche_ru')}", file=sys.stderr)
                elif not gate.stopped.is_set():
                    failures += 1
            if done > saved and (done - saved >= 50 or time.monotonic() - saved_at >= 120):
                checkpoint()
                saved, saved_at = done, time.monotonic()
            refill(pool)

    if gate.stopped.is_set():
        print("[enrich] stopping: daily or billing quota exhausted", file=sys.stderr)
    elif time.monotonic() >= gate.deadline:
        print("[enrich] stopping: run time budget reached", file=sys.stderr)
    elif failures >= 8:
        print("[enrich] stopping: at least 8 consecutive failures", file=sys.stderr)
    return done


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", default=os.path.join(os.path.dirname(__file__), "..", "data", "channels.json"))
    parser.add_argument("--limit", type=int, default=100, help="channels per run (0 for all pending)")
    parser.add_argument("--pause", type=float, default=7.0, help="minimum seconds between API requests")
    parser.add_argument("--workers", type=int, default=1)
    parser.add_argument("--max-minutes", type=float, default=0, help="time budget (0 for no time limit)")
    args = parser.parse_args(argv)
    if args.limit < 0 or args.workers < 1 or args.pause < 0 or args.max_minutes < 0:
        parser.error("limit, pause and max-minutes must be non-negative; workers must be positive")
    key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not key:
        print("[enrich] GEMINI_API_KEY is not set - skipping", file=sys.stderr)
        return 0
    with open(args.data, encoding="utf-8") as handle:
        data = json.load(handle)
    deadline = time.monotonic() + args.max_minutes * 60 if args.max_minutes else float("inf")
    gate = RequestGate(args.pause, deadline)
    global MODEL
    try:
        names = list_models(key)
        MODEL = pick_model(names) or MODEL
        FALLBACKS[:] = [n for n in flash_candidates(names) if n != MODEL]
    except (urllib.error.URLError, ValueError) as error:
        print(f"[enrich] could not list models: {error}", file=sys.stderr)
    print(f"[enrich] model: {MODEL}", file=sys.stderr)
    todo = [
        c for c in data.get("channels", [])
        if c.get("videos") and c.get("topic_audit_version") != TOPIC_AUDIT_VERSION
    ]
    todo.sort(key=lambda c: (bool(c.get("enriched_at")), bool(c.get("stale")), -(c.get("score") or 0)))
    now = dt.datetime.now(dt.timezone.utc)
    batch = todo[: args.limit] if args.limit else todo

    def checkpoint():
        rebuild_clusters(data, now)
        save(args.data, data)

    try:
        done = enrich_batch(batch, key=key, now=now, workers=args.workers, gate=gate, checkpoint=checkpoint)
    finally:
        if batch:
            checkpoint()
    print(f"[enrich] enriched {done}/{len(batch)} channels with {MODEL}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
