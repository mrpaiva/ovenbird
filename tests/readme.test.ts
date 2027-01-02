// O README mostra o fluxo, um ticket, o relatório da entrega, as telas do terminal e as colunas da janela. Estes testes falham quando o produto muda e ele fica para trás.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { lanesOf } from '../app/src/page/view.ts';
import { board, columnOf } from '../src/board/board.ts';
import { deliveryText } from '../src/delivery/delivery.ts';
import type { Flow } from '../src/run/flow.ts';
import type { EventBody } from '../src/run/journal.ts';
import { readTicket } from '../src/ticket/ticket.ts';
import { DeliveryWorld } from './deliveries.ts';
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

/** As setas que o diagrama precisa ter: o caminho em que tudo dá certo e as duas voltas ao plano. */
function expectedArrows(): string[] {
  const right = ['approved', 'proof_ready', 'ready', 'planned', 'done', 'passed', 'clean'];
  const path = [FLOW.start];
  for (const verdict of right) path.push(FLOW.steps[path.at(-1)!]!.next[verdict]!);
  const ahead = path.slice(1).map((step, i) => `${path[i]} --> ${step}`);
  return ['ticket --> approve', ...ahead, `prove um caso falhou ${FLOW.steps.prove!.next.failed}`, `review achou um defeito ${FLOW.steps.review!.next.defect}`];
}

test('README: o diagrama tem as setas do exemplo, e nenhuma a mais', () => {
  const diagram = /```mermaid\n([^]*?)```/.exec(README)![1]!;
  // A seta entre os dois quadros liga o último passo de um ao primeiro do outro.
  const lines = diagram.split('\n').map((line) => line.trim().replace(/^antes --> depois$/, 'prove_old --> plan')).filter((line) => /--|\.->|==/.test(line));
  const arrows = lines.map((line) => {
    const found = /^(\w+)\S*(?: [^-]*)? (?:(-->)|-\. (.+) \.->) (\w+)(?:[[({].*)?$/.exec(line);
    assert.ok(found, `seta que o teste não entende: ${line}`);
    return `${found[1]} ${found[2] ?? found[3]} ${found[4]}`;
  });
  assert.deepEqual(arrows.toSorted(), expectedArrows().toSorted());
});

const markdown = (start: string): string => README.split('```markdown\n').find((part) => part.startsWith(start))!.split('```\n')[0]!;

test('README: o ticket de exemplo é um ticket que o Ovenbird aceita', () => {
  const { errors, promiseErrors, scopeErrors, afterErrors, others, ticket } = readTicket(markdown('# '));
  assert.deepEqual([errors, promiseErrors, scopeErrors, afterErrors, others], [[], [], [], [], []]);
  assert.equal(ticket.cases.length, 2);
});

test('README: o trecho do relatório é o que o Ovenbird escreve para esse ticket', () => {
  const { cases } = readTicket(markdown('# ')).ticket;
  const text = deliveryText({ title: 't', changes: 'm', check: 'c' }, {
    run: 'aaaaa1', cases, decisions: [], attempts: 1, reviewer: { state: 'clean', findings: [], notes: [], guards: [] },
    proof: {
      number: 1, side: 'new', verdict: 'passed', late: false, notices: [],
      checks: [{ check: 'testes', junit: true, outcome: 'passed', exit: 0, worse: [], missing: [], known: [], unclear: [], dropped: [], passed: 3 }],
      cases: [
        { case: 'case-1', outcome: 'passed', expected: '0', observed: '0', before: { case: 'case-1', outcome: 'failed', why: 'different', observed: '15' } },
        { case: 'case-2', outcome: 'passed', expected: '15', observed: '15', before: { case: 'case-2', outcome: 'passed', observed: '15' } },
      ],
    },
  }, { branch: 'b', commit: 'c'.repeat(40), base: 'b'.repeat(40), attention: [] });
  assert.ok(text.includes(`\n${markdown('## ')}\n## `), text);
});

test('README: as telas do terminal são as que o Ovenbird mostra para esse ticket', async (t) => {
  const world = new DeliveryWorld(t);
  for (const name of ['repo', 'flow']) fs.rmSync(world.path(name), { recursive: true });
  for (const name of ['repo', 'flow', 'claude.json']) fs.cpSync(path.join(ROOT, 'examples/entrega', name), world.path(name), { recursive: true });
  const project = JSON.parse(fs.readFileSync(path.join(ROOT, 'examples/entrega/project.json'), 'utf8')) as object;
  fs.writeFileSync(world.path('project.json'), JSON.stringify({ ...project, name: 'loja' }));
  fs.writeFileSync(world.path('ticket.md'), markdown('# '));
  world.git('init', '-q', '-b', 'main');
  world.git('config', 'user.name', 'Ana');
  world.git('config', 'user.email', 'ana@example.com');
  world.git('add', '.');
  world.git('commit', '-q', '-m', 'exemplo');
  const id = world.run();
  await world.settled(id);
  const screen = (...args: string[]): string => world.cli(...args).out.replaceAll(id, 'p20xza').replaceAll(world.path('ticket.md'), '~/.config/ovenbird/loja/tickets/25.md').replace(/há \d+ s/g, 'há 5 min');
  const shown = [...README.matchAll(/```text\n([^]*?)```/g)].map(([, text]) => text!);
  assert.equal(shown.length, 2);
  const [pending, status] = shown;
  assert.equal(`$ ovenbird pending\n${screen('pending')}`, pending);
  const seen = screen('status', id);
  assert.ok(seen.endsWith(`\n\n${status}`), seen);
});
