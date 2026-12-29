import fs from 'node:fs';
import { startProgress } from '../src/progress.ts';
import { fake } from './terminal.mjs';

let writes = 0;
for (const extra of [{ isTTY: false }, {}]) {
  const seen = fake(extra);
  const progress = startProgress(seen.out, seen.now);
  progress.stage('escrevendo o ticket');
  seen.ms += 1000;
  progress.tick();
  seen.ms += 69_000;
  progress.stage('segunda leitura');
  seen.ms += 5000;
  progress.end();
  writes += seen.writes;
}
fs.writeFileSync('/out/observed', String(writes));
process.exit(0);
