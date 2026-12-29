import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const { shellWord } = await import('/work/src/errors.ts');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'notas-'));
for (const name of ['notas1', 'notas2']) fs.writeFileSync(path.join(dir, name), '');
// O que um programa recebe quando a pessoa cola o comando no terminal.
fs.writeFileSync('/out/observed', execFileSync('sh', ['-c', `printf '%s\\n' ${shellWord('notas*')}`], { cwd: dir, encoding: 'utf8' }).trim());
