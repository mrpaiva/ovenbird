import fs from 'node:fs';
import { fixLines } from '../src/draft.ts';

const file = `/${'a'.repeat(99)}`;
const lines = fixLines([{ fix: Array(30).fill('tudo').join(' '), passes: `veja ${file} fim`, changed: Array(14).fill('ação').join(' ') }])
  // Uma quebra dentro de um item também é uma linha na tela.
  .join('\n').split('\n');
const longest = Math.max(0, ...lines.filter((line) => !line.includes(file)).map((line) => [...line].length));
const alone = lines.filter((line) => line.includes(file) && line.trim() === file).length;
const badIndent = lines.filter((line) => line !== '').slice(1).filter((line) => !/^ {3}(?! )/.test(line)).length;
const count = (word) => lines.join('\n').split(word).length - 1;
fs.writeFileSync('/out/observed', [longest, alone, badIndent, count('tudo'), count('ação')].join(' '));
