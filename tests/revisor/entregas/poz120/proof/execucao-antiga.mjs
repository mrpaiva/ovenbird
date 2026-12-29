import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readInstructions } from '../src/roles.ts';
import { record } from './textos.mjs';

const PARTS = ['Para todos', 'Ao continuar', 'Depois de uma resposta recusada', 'Quando a conversa se perdeu', 'Ao revisar o plano', 'Quando não há plano', 'Quando a mudança é grande demais'];
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'execucao-antiga-'));
fs.writeFileSync(path.join(dir, 'comum.md'), PARTS.map((title) => `# ${title}\n\nx\n`).join('\n'));
fs.writeFileSync(path.join(dir, 'implementer.md'), 'antigo\n');
let seen;
try {
  readInstructions(dir, 'implementer');
  seen = 'aceitou';
} catch (error) {
  // O caso pede o erro: é a recusa das instruções guardadas.
  seen = error.message;
}
fs.rmSync(dir, { recursive: true, force: true });
record(seen);
