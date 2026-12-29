import { writeFileSync } from 'node:fs';
import { suggestionLine, suggestPath } from '../src/short-path.ts';

/** A linha da sugestão para um ticket sem risco, com esses arquivos previstos. */
export const line = (files, cases = 2) => suggestionLine(suggestPath(
  { scope: { files, risk: [] }, cases, title: 'A tela some', criteria: ['a tela aparece'], changes: 'A tela aparece.' },
  files.map((file) => ({ file, erases: false })),
));
export const observe = (lines) => writeFileSync('/out/observed', lines.join('\n'));
