import { execFileSync } from 'node:child_process';
const directory = new URL('../', import.meta.url);
// The existing video reviewer can resolve an unknown style. Cap the extra work per run.
let reviewsLeft = process.env.GEMINI_API_KEY ? 6 : 0;
export function inspectFormats(rows) {
  const batch = rows.slice().sort((a, b) => (b.first_public_at || '').localeCompare(a.first_public_at || ''))
    .slice(0, reviewsLeft);
  if (!batch.length) return;
  reviewsLeft -= batch.length;
  try {
    const styles = JSON.parse(execFileSync('python', ['collector/review_formats.py'], {
      cwd: directory, input: JSON.stringify(batch), encoding: 'utf8', timeout: 125000,
      env: { PATH: process.env.PATH, GEMINI_API_KEY: process.env.GEMINI_API_KEY, PYTHONUTF8: '1' },
    }));
    for (const channel of batch) {
      if (!Object.hasOwn(styles, channel.id)) continue;
      channel.production_style = styles[channel.id];
      channel.formatFromVideo = true;
    }
  } catch {
    console.log('Video review unavailable. Unclassified channels remain outside the entry score.');
  }
}

