import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { board, type Column, columnOf, type Seen } from '../src/board.ts';
import type { Flow, Step } from '../src/flow.ts';
import type { EventBody } from '../src/journal.ts';
import type { RunState } from '../src/state.ts';
import { run } from './reviews.ts';

// Datas fixas: a função do quadro recebe a hora por parâmetro, e este arquivo não lê relógio.
const AT = '2026-01-01T12:00:00.000Z';
const EXEMPLO = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'examples', 'entrega', 'flow', 'flow.json'), 'utf8')) as Flow;
const PROJECT = { name: 'loja', repository: '/srv/loja' };
const KEY = JSON.stringify(['loja', '/srv/loja']);
const BASE: EventBody = { type: 'baseline', checks: [], evidence: 'x' };
const FAIL = { check: 'npm test', junit: false, exit: 1, passed: 0, known: [], last: 'quebrou' };

const started = (step: string): EventBody => ({ type: 'step_started', step, visit: 1, interrupted: false });
const finished = (step: string, verdict: string): EventBody => ({ type: 'step_finished', step, verdict });
/** O mesmo fluxo de exemplo, começando em outro passo. */
const from = (start: string): Flow => ({ ...EXEMPLO, start });

/** Uma execução vista pelo quadro: o estado sai dos eventos, como no disco. */
function seenOf(id: string, flow: Flow, bodies: EventBody[] = [], rest: Partial<Seen> = {}, ticket?: { version: number; sha256: string; found: Record<string, string>; source: string }): Seen {
  const { state } = run(id, flow, 1, bodies, 'loja', '/srv/loja', ticket);
  return { run: id, title: `T ${id}`, project: PROJECT, flow, state, hasEvidence: false, ...rest };
}

/** Troca campos do estado de uma execução já vista. */
function patch(seen: Seen, changes: Partial<RunState>): Seen {
  return { ...seen, state: { ...seen.state!, ...changes } };
}

/** Um fluxo de script comum, sem prova e sem implementador. */
const LINT_ONLY: Flow = { version: 1, flow: 'x', start: 'lint', steps: { lint: { kind: 'script', command: ['true'], next: { done: 'delivered' } } } };

/** Um script antes e outro depois do implementador, sem aprovação. */
const LINT_IMPL: Flow = {
  version: 1,
  flow: 'x',
  start: 'lint',
  steps: {
    lint: { kind: 'script', command: ['true'], next: { done: 'implement' } },
    implement: { kind: 'agent', role: 'implementer', next: { done: 'depois' } },
    depois: { kind: 'script', command: ['true'], next: { done: 'delivered' } },
  },
};

/** O mesmo, com a aprovação do ticket no começo. */
const APPROVAL_IMPL: Flow = {
  ...LINT_IMPL,
  start: 'approve',
  steps: {
    approve: { kind: 'person', question: 'Aprova?', approves: 'ticket', next: { approved: 'lint', change_ticket: 'approve', cancel: 'cancelled' } },
    ...LINT_IMPL.steps,
  },
};

const TICKET = { version: 1, sha256: 'x', found: {}, source: 'ticket.md' };

test('quadro, critério 3: sem execução, as duas listas vêm vazias, e a hora sai como foi dada', () => {
  assert.deepEqual(board([], AT), { v: 1, type: 'board', at: AT, cards: [], projects: [] });
});

test('quadro, critério 3: a linha tem as chaves do quadro, e cada cartão tem run, project, title e column', () => {
  const quadro = board([seenOf('aaaaa1', from('plan'), [BASE, started('plan')])], AT);
  assert.deepEqual(Object.keys(quadro), ['v', 'type', 'at', 'cards', 'projects']);
  assert.deepEqual(quadro.cards, [{ run: 'aaaaa1', project: KEY, title: 'T aaaaa1', column: 'code' }]);
  assert.deepEqual(quadro.projects, [{ key: KEY, name: 'loja' }]);
});

const ROLE_CASES: [string, Column][] = [
  ['write_proof', 'proof'],
  ['prove_old', 'proof'],
  ['plan', 'code'],
  ['implement', 'code'],
  ['prove', 'check'],
  ['review', 'check'],
  ['deliver', 'check'],
];
for (const [step, column] of ROLE_CASES) {
  test(`quadro, critério 3: ${step} em andamento vai à coluna ${column}, pelo tipo e pelo papel`, () => {
    assert.equal(columnOf(seenOf('aaaaa1', from(step), [BASE, started(step)])), column);
  });
}

test('quadro, critério 3: o implementador vai a code pelo papel, mesmo que o passo se chame revisar', () => {
  const renamed: Flow = {
    ...EXEMPLO,
    start: 'revisar',
    steps: Object.fromEntries(Object.entries(EXEMPLO.steps).map(([name, step]) => [name === 'implement' ? 'revisar' : name, step])),
  };
  assert.equal(columnOf(seenOf('aaaaa1', renamed, [BASE, started('revisar')])), 'code');
});

test('quadro, critério 3: script comum sem implementador vai a check, antes e depois de começar', () => {
  assert.equal(columnOf(seenOf('aaaaa1', LINT_ONLY)), 'check');
  assert.equal(columnOf(seenOf('aaaaa2', LINT_ONLY, [started('lint')])), 'check');
});

test('quadro, critério 3: script comum antes do implementador vai a proof, e depois dele a check', () => {
  assert.equal(columnOf(seenOf('aaaaa1', LINT_IMPL)), 'proof');
  assert.equal(columnOf(seenOf('aaaaa2', LINT_IMPL, [started('lint')])), 'proof');
  const implemented = [started('lint'), finished('lint', 'done'), started('implement'), finished('implement', 'done')];
  assert.equal(columnOf(seenOf('aaaaa3', LINT_IMPL, implemented)), 'check', 'o próximo passo já vem depois do implementador');
  assert.equal(columnOf(seenOf('aaaaa4', LINT_IMPL, [...implemented, started('depois')])), 'check');
});

test('quadro, critério 3: uma nova aprovação do ticket zera as tentativas, e o script comum volta a proof', () => {
  const implemented = [
    { type: 'answered', step: 'approve', verdict: 'approved', text: '' } as EventBody,
    started('lint'), finished('lint', 'done'), started('implement'), finished('implement', 'done'),
  ];
  assert.equal(columnOf(seenOf('aaaaa1', APPROVAL_IMPL, implemented, {}, TICKET)), 'check');
  const changed: EventBody[] = [
    { type: 'answered', step: 'approve', verdict: 'change_ticket', text: '', ticket: { version: 2, sha256: 'y', found: {} } },
    { type: 'answered', step: 'approve', verdict: 'approved', text: '' },
  ];
  assert.equal(columnOf(seenOf('aaaaa1', APPROVAL_IMPL, [...implemented, ...changed], {}, TICKET)), 'proof');
});

test('quadro, critério 3: na fila de uma vaga de agente ou de prova a coluna é queue, também com o passo começado', () => {
  assert.equal(columnOf(seenOf('aaaaa1', from('plan'), [BASE, started('plan'), { type: 'queued', step: 'plan', slot: 'agent' }])), 'queue');
  assert.equal(columnOf(seenOf('aaaaa2', from('prove_old'), [BASE, { type: 'queued', step: 'prove_old', slot: 'proof' }])), 'queue');
});

test('quadro, critério 3: esperar outra execução é queue', () => {
  const waiting: EventBody = { type: 'waiting_on', step: 'write_proof', by: 'ticket', reason: 'after: aaaaa3', on: [{ run: 'aaaaa3' }] };
  assert.equal(columnOf(seenOf('aaaaa4', from('write_proof'), [waiting])), 'queue');
});

test('quadro, critério 3: próximo passo de pessoa com trabalho antes vai à coluna desse trabalho, e sem trabalho é queue', () => {
  const asked = seenOf('aaaaa1', from('write_proof'), [started('write_proof'), finished('write_proof', 'product_question')]);
  assert.equal(columnOf(asked), 'proof');
  assert.equal(columnOf(seenOf('aaaaa2', from('ask_tester'))), 'queue');
});

test('quadro, critério 3: fim do fluxo com trabalho antes vai à coluna desse trabalho, e sem trabalho é queue', () => {
  const planned = seenOf('aaaaa1', from('plan'), [started('plan'), finished('plan', 'planned')]);
  assert.equal(columnOf(patch(planned, { current: 'delivered' })), 'code');
  assert.equal(columnOf(patch(seenOf('aaaaa2', from('approve')), { current: 'delivered' })), 'queue');
});

test('quadro, critério 3: parada em pergunta, em limite e em falha vai a you', () => {
  assert.equal(columnOf(seenOf('aaaaa1', from('approve'), [{ type: 'asked', step: 'approve', question: 'q', options: [] }])), 'you');
  assert.equal(columnOf(patch(seenOf('aaaaa2', from('plan'), [BASE, started('plan')]), { status: 'waiting', reason: 'limit' })), 'you');
  assert.equal(columnOf(seenOf('aaaaa3', from('plan'), [BASE, started('plan'), { type: 'failed', step: 'plan', reason: 'x', detail: 'y' }])), 'you');
});

test('quadro, critério 3: entregue vai a delivered, e cancelada não vira cartão', () => {
  assert.equal(columnOf(seenOf('aaaaa1', from('plan'), [{ type: 'ended', state: 'delivered' }])), 'delivered');
  const quadro = board([seenOf('aaaaa2', from('plan'), [{ type: 'ended', state: 'cancelled' }])], AT);
  assert.deepEqual(quadro.cards, []);
  assert.deepEqual(quadro.projects, [{ key: KEY, name: 'loja' }], 'o projeto da cancelada aparece mesmo sem cartão');
});

test('quadro, critério 3: mesmo nome em pastas diferentes dá dois projetos, e mesmo nome e pasta dá um', () => {
  const other = seenOf('aaaaa2', from('plan'), [BASE, started('plan')], { project: { name: 'loja', repository: '/outra' } });
  const two = board([seenOf('aaaaa1', from('plan'), [BASE, started('plan')]), other], AT);
  assert.equal(two.projects.length, 2);
  const one = board([seenOf('aaaaa1', from('plan'), [BASE, started('plan')]), seenOf('aaaaa2', from('plan'), [BASE, started('plan')])], AT);
  assert.equal(one.projects.length, 1);
});

test('quadro, critério 3: testes do projeto sem o passo começado e sem base gravada vão a proof', () => {
  assert.equal(columnOf(seenOf('aaaaa1', from('plan'))), 'proof');
});

test('quadro, critério 3: testes do projeto com a base gravada, sem evidência, vão a proof', () => {
  assert.equal(columnOf(seenOf('aaaaa1', from('plan'), [BASE], { hasEvidence: false })), 'proof');
});

test('quadro, critério 3: item que falha inteiro, sem aviso e sem agente, vai a proof', () => {
  const failing = seenOf('aaaaa1', from('plan'), [{ type: 'baseline', checks: [FAIL], evidence: 'x' }], { hasEvidence: true });
  assert.equal(columnOf(failing), 'proof');
});

test('quadro, critério 3: o mesmo item com aviso dado, ou depois de um agente, vai à coluna do passo', () => {
  const failing = seenOf('aaaaa1', from('plan'), [{ type: 'baseline', checks: [FAIL], evidence: 'x' }], { hasEvidence: true });
  assert.equal(columnOf(patch(failing, { toldFailing: true })), 'code');
  assert.equal(columnOf(patch(failing, { visits: new Map([['write_proof', 1]]) })), 'code');
});

test('quadro, critério 3: próximo passo prove sem evidência vai a proof', () => {
  assert.equal(columnOf(seenOf('aaaaa1', from('prove'))), 'proof');
});

test('quadro, critério 3: próximo passo deliver, ou fluxo sem prova, vai à coluna do passo', () => {
  assert.equal(columnOf(seenOf('aaaaa1', from('deliver'), [], { hasEvidence: false })), 'check');
  assert.equal(columnOf(seenOf('aaaaa2', LINT_ONLY, [], { hasEvidence: false })), 'check');
});

test('quadro, critério 3: passo já começado sem evidência vai à coluna do passo', () => {
  assert.equal(columnOf(seenOf('aaaaa1', from('plan'), [started('plan')])), 'code');
});

test('quadro, critério 7: uma execução sem fluxo nem estado vai a you, e as outras continuam no quadro', () => {
  const broken: Seen = { run: 'aaaaa1', title: 'T aaaaa1', project: PROJECT, hasEvidence: false };
  const quadro = board([broken, seenOf('aaaaa2', from('plan'), [BASE, started('plan')])], AT);
  assert.deepEqual(quadro.cards.map(({ run, column }) => [run, column]), [['aaaaa1', 'you'], ['aaaaa2', 'code']]);
});

test('quadro, critério 7: sem título, o cartão mostra o identificador da execução', () => {
  const quadro = board([seenOf('aaaaa1', from('plan'), [BASE, started('plan')], { title: '' })], AT);
  assert.equal(quadro.cards[0]!.title, 'aaaaa1');
});

test('quadro, critério 7: sem project, o projeto é projeto desconhecido, uma vez para duas execuções', () => {
  const none = { project: undefined };
  const quadro = board([
    seenOf('aaaaa1', from('plan'), [BASE, started('plan')], none),
    seenOf('aaaaa2', from('plan'), [BASE, started('plan')], none),
  ], AT);
  assert.deepEqual(quadro.projects, [{ key: 'unknown', name: 'projeto desconhecido' }]);
  assert.deepEqual(quadro.cards.map(({ project }) => project), ['unknown', 'unknown']);
});

test('quadro, critério 7: estado desconhecido vai a you', () => {
  const seen = seenOf('aaaaa1', from('plan'), [BASE, started('plan')]);
  assert.equal(columnOf(patch(seen, { status: 'weird' as unknown as RunState['status'] })), 'you');
});

test('quadro, critério 7: papel desconhecido vai a you', () => {
  const flow: Flow = { ...EXEMPLO, start: 'juiz', steps: { ...EXEMPLO.steps, juiz: { kind: 'agent', role: 'juiz', next: { done: 'delivered' } } } };
  assert.equal(columnOf(seenOf('aaaaa1', flow, [BASE, started('juiz')])), 'you');
});

test('quadro, critério 7: tipo de passo desconhecido vai a you', () => {
  const weird = { kind: 'weird', next: { done: 'delivered' } } as unknown as Step;
  const flow: Flow = { ...EXEMPLO, start: 'weird', steps: { ...EXEMPLO.steps, weird } };
  assert.equal(columnOf(seenOf('aaaaa1', flow, [BASE, started('weird')])), 'you');
});

test('quadro, critério 7: lado da prova desconhecido vai a you', () => {
  const middle = { kind: 'script', prove: 'middle', next: { done: 'delivered' } } as unknown as Step;
  const flow: Flow = { ...EXEMPLO, start: 'middle', steps: { ...EXEMPLO.steps, middle } };
  assert.equal(columnOf(seenOf('aaaaa1', flow, [BASE, started('middle')])), 'you');
});

test('quadro, critério 7: vaga desconhecida vai a you', () => {
  const queued = { type: 'queued', step: 'plan', slot: 'gpu' } as unknown as EventBody;
  assert.equal(columnOf(seenOf('aaaaa1', from('plan'), [BASE, started('plan'), queued])), 'you');
});

test('quadro, critério 7: fluxo sem steps vai a you', () => {
  const seen = seenOf('aaaaa1', from('plan'), [BASE, started('plan')]);
  assert.equal(columnOf({ ...seen, flow: { ...EXEMPLO, steps: {} } }), 'you');
});
