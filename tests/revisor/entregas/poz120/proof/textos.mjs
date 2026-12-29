// Monta os textos dos papéis como o Ovenbird monta, com um ticket que não cita nenhuma das frases procuradas.
import fs from 'node:fs';
import path from 'node:path';
import { readerPrompt, writerPrompt } from '../src/draft.ts';
import { writePrompt } from '../src/prompt.ts';
import { readInstructions, readRole } from '../src/roles.ts';

export const WORKERS = ['tester', 'planner', 'implementer', 'reviewer'];
export const TITLE = '# Testes do projeto que rodam na caixa';
export const LIMITS = 'A caixa dos comandos não tem internet, não deixa abrir outra caixa e não guarda /tmp de um comando para o outro.';

const ROLES = path.join(import.meta.dirname, '..', 'roles');
const issue = { name: 'Issue #1', title: 'Soma errada', text: 'A soma de 1 e 2 dá 4.', closed: false, comments: [], dropped: 0 };

export function workerText(worker, checks) {
  return writePrompt(readInstructions(ROLES, worker), {
    worker, lost: false, ticket: '# Soma errada\n\nA soma de 1 e 2 dá 4.\n', answers: [], rules: ['AGENTS.md'], checks,
  });
}

export const writerText = () => writerPrompt(readRole('writer'), { issue, talk: [], habits: ['- AGENTS.md'], protects: [] });
export const readerText = () => readerPrompt(readRole('reader'), issue, [], '# Soma errada\n\nA soma de 1 e 2 dá 4.\n');

/** As linhas da seção dos testes, até a próxima seção, ou `undefined` se o texto não a tem. */
export function testLines(text) {
  const lines = text.split('\n');
  const start = lines.indexOf(TITLE);
  if (start === -1) return undefined;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith('# '));
  return end === -1 ? rest : rest.slice(0, end);
}

export const count = (text, phrase) => text.split(phrase).length - 1;
export const record = (value) => fs.writeFileSync('/out/observed', `${value}\n`);
