import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// O GitHub entrega a issue e falha nos comentários.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-'));
const issue = JSON.stringify({ title: 'Limite errado', body: 'Com 100 vem 15.', state: 'open', comments: 2 });
fs.writeFileSync(path.join(dir, 'gh'), `#!/bin/sh\ncase "$*" in\n*comments*) echo 'HTTP 502: Bad Gateway' >&2; exit 1 ;;\n*) echo '${issue}' ;;\nesac\n`, { mode: 0o755 });
process.env.PATH = `${dir}:${process.env.PATH}`;
const { readIssue } = await import('/work/src/issue.ts');
let seen;
try {
  readIssue({ key: '25', slug: 'dono/loja', number: 25 }, dir);
  seen = 'leu a issue sem os comentários';
} catch (error) {
  seen = error.message;
}
fs.writeFileSync('/out/observed', seen);
