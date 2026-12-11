// Optional server-side RPM estimates for representative long videos.
const RPM_URL = 'https://prod.dashboard.nexlev.io/api/external/videos/rpm';
const MAX_PROBES = 4;
const MIN_SECONDS = 180;

export async function estimateVideoRpm(references, key, fetchData = fetch) {
  const values = {};
  if (!key) return values;
  const attempted = new Set();
  for (const reference of references) {
    const { id, videoId } = reference;
    if (!/^UC[\w-]{22}$/.test(id) || !/^[\w-]{11}$/.test(videoId) || attempted.has(id)) continue;
    if (attempted.size >= MAX_PROBES) break;
    attempted.add(id);
    const url = new URL(RPM_URL);
    url.searchParams.set('videoId', videoId);
    try {
      const response = await fetchData(url, {
        headers: { Authorization: 'Bearer ' + key, Accept: 'application/json' },
        signal: AbortSignal.timeout(10000),
      });
      if ([401, 403, 429].includes(response.status)) break;
      if (!response.ok) continue;
      const data = await response.json();
      const value = data.prediction?.rpm;
      if (data.success !== true || data.videoId !== videoId || !(data.video?.lengthSec >= MIN_SECONDS) ||
          typeof value !== 'number' || !Number.isFinite(value) || value <= 0) continue;
      values[id] = { value, videoId, kind: 'nexlev_video', date: new Date().toISOString() };
    } catch {
      // Do not write API payloads or credentials to a public Actions log.
    }
  }
  return values;
}

