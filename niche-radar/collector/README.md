# Niche Radar collector

The collector uses the YouTube Data API to find young channels and writes the
static site's data file. The catalogue and collection share the country and
language pairs in [markets.json](markets.json). A channel's primary language
uses the dominant declared audio language when available. The country is the
channel profile setting.

## Run locally

From the repository root:

```sh
export YOUTUBE_API_KEY="your-key"
python niche-radar/collector/collect.py --out niche-radar/data/channels.json
```

Use `--max-queries N` to limit a run, or `--dry-run` to write an empty,
network-free output. Multiple comma-separated API keys may be supplied for
quota rotation.

Queries rotate their start position daily so the search budget samples the
whole seed list over time. `--max-queries` is applied after that rotation.

## Browser search

**Поиск на YouTube** accepts a topic, language, country, and publication period.
Each search checks up to 50 results, using the declared audio language (falling
back to the declared video language) and the country from the channel profile.
The results summarize public video views and channel statistics. The user
provides a YouTube Data API key, which stays in browser storage.

**Обновить каналы** searches around titles that already performed and also
explores new topics using seed queries. The niche, language, and country filters
limit the run. **Мои находки** shows the channels discovered in this browser.

## Opportunity discovery

**Перспективные ниши** uses young channels with recent hits and repeated topics,
plus seven starting hypotheses informed by the December case studies. It
measures one language, declared channel country and production format per
hypothesis, with up to two searches from titles found in the first round. It
compares growth and the median of comparable young channels and counts first
entries and repeated headlines over the last seven days.

A recommendation requires a complete reading less than seven days old, an entry
index of 65, no more than five new channels and no more than four channels
reusing similar headlines in the sampled week, and median RPM of at least $4
from two distinct direct competitors. Category RPM is displayed as a benchmark.
Channel RPM comes from labelled NexLev estimates or provided YouTube Studio
readings. A user can add evidence for matched channels locally in the browser.

The existing entry-index job spends one of its discovery slots on a subniche and
writes its latest readings under `opportunities` in `data/entry-index.json`.
No additional browser credentials are required to read those published
snapshots. Manual refresh uses the user's YouTube Data API key. The optional
`NEXLEV_API_KEY` repository secret enables scheduled RPM checks for up to four
representative long videos from different direct competitors, and only for a
subniche that already meets the growth and competition gates. This uses the
[NexLev video RPM endpoint](https://docs.nexlev.io/docs/api/video-content#get-rpm).
Without the secret, channel estimates already in the catalogue and locally
entered evidence remain available.

## Competition

Catalogue competitors share the query channel's niche and primary language.
They must have a country from the supported list for that language.

A YouTube competition reading searches popular titles, verifies each video's
language and its channel's country, and then counts overlapping titles and
rival channels. The channel detail panel can run this check on demand.
Scheduled checks can also be run manually:

```sh
export YOUTUBE_API_KEY="your-key"
python niche-radar/collector/competition.py --data niche-radar/data/channels.json --budget 2000
```

Use `--channel UC...` for a specific channel or `--dry-run` to print query
plans. Only readings tagged with the supported market and verified language
are shown. A search with zero verified videos leaves competition unknown.

## Entry index

The entry index is specific to a subtopic, language, channel profile country
and production format. A fresh report checks three distinct queries including
recent uploads, then checks publication histories and uses channels with at
least two distinct titles in the subtopic. Unknown format and unmeasurable
newcomers reduce coverage. Partial searches show their coverage with no new
score. The catalogue shows the most recent complete reading for seven days.

The first version allocates 65 points to the share of comparable newcomers
with sustained traction, 20 to the median of channel medians and 15 to weekly
entrant pressure. Traction means at least three comparable public uploads
aged 7–30 days, a median of at least 1,000 views and at least 2× the public
subscriber count. The score needs five measurable newcomers and 70% coverage.
Two examples from the public Razgon broadcast check direction. The case with
3 of 5 growing and five entrants stays above the case with 4 of 16 growing and
three entrants across the full range of the unknown demand component. The
weights are a starting point. Publicly featured channels are useful search
seeds and have selection bias.

Run `node niche-radar/collector/entry-index.mjs` with the collection project's
YouTube Data API key to refresh up to two manually labelled references and
one recent discovery or previously scored channel.
The daily workflow runs the same code as the browser report and publishes to
`data/entry-index.json`. The score is labelled as Niche Radar analytics.
The collection project should have the [YouTube analytics amendment](https://developers.google.com/youtube/terms/derived-metrics-policy)
in place for scheduled derived metrics.

Run the browser-side tests without an API key:

```sh
node niche-radar/tests/test-live.mjs
node niche-radar/tests/test-catalogue.mjs
```

## Seed from NexLev

To seed the site from `/home/ubuntu/nexlev_raw.json` without making API calls:

```sh
python niche-radar/collector/seed_from_nexlev.py --out niche-radar/data/channels.json
```

The script filters young channels, reuses the collector's classification,
metrics, scoring, and merge logic, and preserves existing channel dates.

## GitHub Actions secret

In the repository, open **Settings → Secrets and variables → Actions**, choose
**New repository secret**, name it `YOUTUBE_API_KEY`, and paste the YouTube API
key as its value. The daily workflow reads that secret without exposing it in
logs.

## Quota notes

The collector accounts for a search as 100 internal points and caps discovery
at 75 searches. Enrichment uses a separate 1,500-request budget. Google applies
the API project's quota. A comma-separated key list rotates when a key receives
a `quotaExceeded` response.
