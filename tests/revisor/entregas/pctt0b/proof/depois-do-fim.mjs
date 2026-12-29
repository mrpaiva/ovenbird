import fs from 'node:fs';
import { startProgress } from '../src/progress.ts';
import { fake } from './terminal.mjs';

const seen = fake();
const progress = startProgress(seen.out, seen.now);
progress.tick();
progress.end();
progress.stage('lendo a issue');
progress.end();
progress.end();
progress.tick();
fs.writeFileSync('/out/observed', seen.shown());
process.exit(0);
