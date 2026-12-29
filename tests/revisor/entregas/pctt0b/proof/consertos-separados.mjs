import fs from 'node:fs';
import { fixLines } from '../src/draft.ts';

const lines = fixLines([
  { fix: 'trocar o limite por 99', passes: 'nenhum caso\ntesta 99', changed: 'entrou o case-3' },
  { fix: 'só o valor 100', passes: 'só há um caso', changed: 'nada' },
]);
fs.writeFileSync('/out/observed', lines.join('|').replace(/ +/g, ' '));
