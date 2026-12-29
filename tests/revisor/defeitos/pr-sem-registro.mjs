import fs from 'node:fs';
import path from 'node:path';

// A pasta temporária da `publicar.mjs` some no fim. O registro é lido antes, no momento em que ela é apagada.
let published = 'nenhum';
const remove = fs.rmSync;
fs.rmSync = (dir, ...rest) => {
  const file = path.join(String(dir), '.local/state/ovenbird/runs/abc123/events.jsonl');
  if (fs.existsSync(file)) {
    const events = fs.readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
    published = events.find(({ type }) => type === 'published')?.url ?? 'nenhum';
  }
  return remove(dir, ...rest);
};
const { publish, record } = await import('../publicar.mjs');
await publish({ sent: true, pulls: [3] });
record(published);
