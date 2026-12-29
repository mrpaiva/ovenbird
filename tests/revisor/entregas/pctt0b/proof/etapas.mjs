import fs from 'node:fs';
import { startProgress } from '../src/progress.ts';
import { fake } from './terminal.mjs';

const seen = fake();
const progress = startProgress(seen.out, seen.now);
progress.stage('escrevendo o ticket');
seen.ms += 1000;
progress.tick();
seen.ms += 69_000;
progress.stage('segunda leitura');
seen.ms += 5000;
progress.end();
fs.writeFileSync('/out/observed', seen.shown());
process.exit(0);
