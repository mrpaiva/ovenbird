// O README mostra o fluxo, um ticket e as colunas da janela. Estes testes falham quando o produto muda e ele fica para trás.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { lanesOf } from '../app/src/page/view.ts';
import { board, columnOf } from '../src/board.ts';
import type { Flow } from '../src/flow.ts';
import type { EventBody } from '../src/journal.ts';
import { readTicket } from '../src/ticket.ts';
import { run } from './reviews.ts';

const ROOT = path.dirname(import.meta.dirname);
const README = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
const FLOW = JSON.parse(fs.readFileSync(path.join(ROOT, 'examples/entrega/flow/flow.json'), 'utf8')) as Flow;
/** Os passos do caminho comum: a aprovação e tudo o que não é pergunta. */
const STEPS = Object.entries(FLOW.steps).filter(([name, { kind }]) => name === FLOW.start || kind !== 'person').map(([name]) => name);

/** O nome da coluna em que a janela põe uma execução que está neste passo. */
function columnName(step: string): string {
  const now: EventBody = step === FLOW.start
    ? { type: 'asked', step, question: 'q', options: [] }
    : { type: 'step_started', step, visit: 1, interrupted: false };
  const { state } = run('aaaaa1', { ...FLOW, start: step }, 1, [{ type: 'baseline', checks: [], evidence: 'x' }, now]);
  const column = columnOf({ run: 'aaaaa1', title: 'T', flow: FLOW, state, hasEvidence: true });
  return lanesOf(board([], '2026-01-01T12:00:00.000Z')).find((lane) => lane.column === column)!.name;
}

test('README: a tabela do fluxo traz os passos do exemplo, na ordem, cada um na coluna em que a janela o mostra', () => {
  const rows = [...README.matchAll(/^\| `(\w+)` \| .+ \| (.+) \|$/gm)].map(([, step, column]) => [step, column]);
  assert.deepEqual(rows, STEPS.map((step) => [step, columnName(step)]));
});

test('README: o diagrama traz os passos do exemplo, e cada seta entre dois deles existe no fluxo', () => {
  const diagram = /```mermaid\n([^]*?)```/.exec(README)![1]!;
  const arrows = [...diagram.matchAll(/^ +(\w+)\S* (?:-->|-\. .+ \.->) (\w+)/gm)].map(([, from, to]) => [from!, to!] as const).filter(([from, to]) => STEPS.includes(from) && STEPS.includes(to));
  assert.deepEqual([...new Set(arrows.flat())].sort(), STEPS.toSorted());
  for (const [from, to] of arrows) assert.ok(Object.values(FLOW.steps[from]!.next).includes(to), `${from} não leva a ${to}`);
});

test('README: o ticket de exemplo é um ticket que o Ovenbird aceita', () => {
  const text = /```markdown\n(# [^]*?)```/.exec(README)![1]!;
  const { errors, promiseErrors, scopeErrors, afterErrors, ticket } = readTicket(text);
  assert.deepEqual([errors, promiseErrors, scopeErrors, afterErrors], [[], [], [], []]);
  assert.equal(ticket.cases.length, 2);
});
