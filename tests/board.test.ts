import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { board, type Card, type Column, columnOf, type Seen } from '../src/board.ts';
import type { Flow, Step } from '../src/flow.ts';
import type { Compared, EventBody } from '../src/journal.ts';
import type { RunState } from '../src/state.ts';
import { accepted, defect, noCase, refused, run } from './reviews.ts';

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
  assert.deepEqual(quadro.cards, [{ run: 'aaaaa1', project: KEY, title: 'T aaaaa1', column: 'code', line: 'Planejando a mudança.' }]);
  assert.deepEqual(quadro.projects, [{ key: KEY, name: 'loja', cancelled: 0, old: 0 }]);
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
  assert.deepEqual(quadro.projects, [{ key: KEY, name: 'loja', cancelled: 1, old: 0 }], 'o projeto da cancelada aparece mesmo sem cartão');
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
  assert.deepEqual(quadro.cards.map(({ run, column }) => [run, column]), [['aaaaa2', 'code'], ['aaaaa1', 'you']], 'a ordem da tela põe code antes de you');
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
  assert.deepEqual(quadro.projects, [{ key: 'unknown', name: 'projeto desconhecido', cancelled: 0, old: 0 }]);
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

// Entregas. O `ended` cai no minuto 2, 00:02 do dia 1; as avaliações vêm depois, e o `seq` 3 é a primeira delas.
const DELIVERED: EventBody = { type: 'ended', state: 'delivered' };
const CANCELLED: EventBody = { type: 'ended', state: 'cancelled' };
const delivered = (id: string, ...after: EventBody[]): Seen => seenOf(id, from('plan'), [DELIVERED, ...after]);
const acceptedWith = (compared: Compared): EventBody => ({ type: 'reviewed', result: 'accepted', text: '', compared });
const SHOWN = '2026-01-02T00:00:00.000Z';
const SEVEN_DAYS = '2026-01-08T00:02:00.000Z';
const THIRTY_DAYS = '2026-01-31T00:02:00.000Z';
const OTHER = { name: 'blog', repository: '/srv/blog' };
const THIRD = { name: 'tres', repository: '/srv/tres' };

/** O texto da avaliação do primeiro cartão, mostrado no dia seguinte à entrega. */
const reviewOf = (seen: Seen): string | undefined => board([seen], SHOWN).cards[0]!.review;

test('quadro, critério 5: uma entrega aceita aparece em 7 dias exatos, e sai 1 ms depois, contada em old', () => {
  const seen = delivered('aaaaa1', accepted(3));
  assert.deepEqual(board([seen], SEVEN_DAYS).cards.map(({ run }) => run), ['aaaaa1']);
  const later = board([seen], '2026-01-08T00:02:00.001Z');
  assert.deepEqual(later.cards, []);
  assert.deepEqual(later.projects, [{ key: KEY, name: 'loja', cancelled: 0, old: 1 }]);
});

test('quadro, critério 5: uma entrega aceita há 6 dias e 23 h aparece, e uma de 7 dias e 1 h não', () => {
  const recent = delivered('aaaaa1', accepted(3));
  assert.deepEqual(board([recent], '2026-01-08T00:01:59.999Z').cards.map(({ run }) => run), ['aaaaa1']);
  assert.deepEqual(board([recent], '2026-01-08T01:02:00.000Z').cards, [], 'sete dias e uma hora: já é antiga');
});

test('quadro, critério 5: 30 dias depois, ficam a sem avaliação, a recusa e o defeito sem caso, e o com dois itens e só um caso', () => {
  const quadro = board([
    delivered('aaaaa1'),
    delivered('aaaaa2', refused(3)),
    delivered('aaaaa3', accepted(3), defect(4)),
    delivered('aaaaa4', refused(3), noCase(3, 4)),
    delivered('aaaaa5', accepted(3), defect(4), noCase(4, 5)),
    delivered('aaaaa6', accepted(3), defect(4), defect(5, 'outro'), noCase(4, 6)),
  ], THIRTY_DAYS);
  assert.deepEqual(quadro.cards.map(({ run }) => run), ['aaaaa1', 'aaaaa2', 'aaaaa3', 'aaaaa6']);
  assert.equal(quadro.projects[0]!.old, 2, 'a recusa com caso e o defeito com caso saem');
});

test('quadro, critério 5: exemplo sem avaliação segue os 7 dias, e não traz review', () => {
  const exemplo = patch(delivered('aaaaa1'), { project: 'exemplo-a' });
  const quadro = board([exemplo], SEVEN_DAYS);
  assert.deepEqual(quadro.cards, [{ run: 'aaaaa1', project: KEY, title: 'T aaaaa1', column: 'delivered' }]);
  assert.equal('review' in quadro.cards[0]!, false);
  const later = board([exemplo], '2026-01-08T00:02:00.001Z');
  assert.deepEqual(later.cards, []);
  assert.equal(later.projects[0]!.old, 1);
});

test('quadro, critério 5: os textos da avaliação, cada um no seu caso', () => {
  assert.equal(reviewOf(delivered('aaaaa1')), 'Falta avaliar');
  assert.equal(reviewOf(delivered('aaaaa1', accepted(3))), '✓ Aceita');
  assert.equal(reviewOf(delivered('aaaaa1', acceptedWith({ problem: 'x' }))), '✓ Aceita', 'sem arquivos comparados, não é ajuste');
  assert.equal(reviewOf(delivered('aaaaa1', acceptedWith({ files: [] }))), '✓ Aceita');
  assert.equal(reviewOf(delivered('aaaaa1', acceptedWith({ files: ['README.md'] }))), '✓ Aceita', 'documentação não é ajuste');
  assert.equal(reviewOf(delivered('aaaaa1', acceptedWith({ files: ['a.txt'] }))), 'Aceita com ajuste');
  assert.equal(reviewOf(delivered('aaaaa1', acceptedWith({ files: ['a.txt'] }), defect(4))), 'Aceita, com defeito depois');
  assert.equal(reviewOf(delivered('aaaaa1', accepted(3), defect(4))), 'Aceita, com defeito depois');
  assert.equal(reviewOf(delivered('aaaaa1', refused(3))), 'Recusada');
});

test('quadro, critério 5: um cartão fora de delivered não tem a chave review', () => {
  const quadro = board([seenOf('aaaaa1', from('plan'), [BASE, started('plan')])], SHOWN);
  assert.equal('review' in quadro.cards[0]!, false);
});

test('quadro, critério 5: uma avaliação que não dá para entender vai a you, e não derruba os outros cartões', () => {
  const strange = delivered('aaaaa1', acceptedWith({ files: [1] } as unknown as Compared));
  const quadro = board([strange, delivered('aaaaa2')], SHOWN);
  assert.deepEqual(quadro.cards.map(({ run, column }) => [run, column]), [['aaaaa1', 'you'], ['aaaaa2', 'delivered']]);
  assert.equal(quadro.cards[1]!.review, 'Falta avaliar');
});

test('quadro, critério 5: uma execução de cada coluna sai na ordem da tela, mesmo com a entrada fora da ordem', () => {
  const quadro = board([
    delivered('aaaaa6'),
    seenOf('aaaaa5', from('approve'), [{ type: 'asked', step: 'approve', question: 'q', options: [] }]),
    seenOf('aaaaa4', from('deliver'), [BASE, started('deliver')]),
    seenOf('aaaaa3', from('plan'), [BASE, started('plan')]),
    seenOf('aaaaa2', from('write_proof'), [BASE, started('write_proof')]),
    seenOf('aaaaa1', from('ask_tester')),
  ], AT);
  assert.deepEqual(quadro.cards.map(({ run, column }) => [run, column]), [
    ['aaaaa1', 'queue'],
    ['aaaaa2', 'proof'],
    ['aaaaa3', 'code'],
    ['aaaaa4', 'check'],
    ['aaaaa5', 'you'],
    ['aaaaa6', 'delivered'],
  ]);
});

test('quadro, critério 5: entregas, a entregue por último primeiro, e no empate, pelo identificador', () => {
  const quadro = board([
    patch(delivered('aaaaa1'), { endedAt: '2026-01-01T10:00:00.000Z' }),
    patch(delivered('aaaaa3'), { endedAt: '2026-01-01T11:00:00.000Z' }),
    patch(delivered('aaaaa2'), { endedAt: '2026-01-01T11:00:00.000Z' }),
  ], AT);
  assert.deepEqual(quadro.cards.map(({ run }) => run), ['aaaaa2', 'aaaaa3', 'aaaaa1']);
});

test('quadro, critério 5: em Sua vez, a espera mais antiga primeiro, contada do último evento; ilegíveis e estados desconhecidos no fim', () => {
  const asked = (id: string, lastAt: string, createdAt: string): Seen =>
    patch(seenOf(id, from('approve'), [{ type: 'asked', step: 'approve', question: 'q', options: [] }]), { lastAt, createdAt });
  const weird = patch(seenOf('aaaaa4', from('plan'), [BASE, started('plan')]), {
    status: 'weird' as unknown as RunState['status'],
    lastAt: '2026-01-01T01:00:00.000Z',
  });
  const quadro = board([
    { run: 'aaaaa9', title: 'T aaaaa9', hasEvidence: false },
    weird,
    asked('aaaaa2', '2026-01-01T11:00:00.000Z', '2026-01-01T01:00:00.000Z'),
    asked('aaaaa3', '2026-01-01T11:00:00.000Z', '2026-01-01T01:00:00.000Z'),
    asked('aaaaa1', '2026-01-01T10:00:00.000Z', '2026-01-01T05:00:00.000Z'),
  ], AT);
  assert.deepEqual(quadro.cards.map(({ run, column }) => [run, column]), [
    ['aaaaa1', 'you'],
    ['aaaaa2', 'you'],
    ['aaaaa3', 'you'],
    ['aaaaa4', 'you'],
    ['aaaaa9', 'you'],
  ]);
});

test('quadro, critério 5: nas outras colunas, a criada primeiro em cima, e no empate, pelo identificador', () => {
  const made = (id: string, createdAt: string, lastAt: string): Seen =>
    patch(seenOf(id, from('plan'), [BASE, started('plan')]), { createdAt, lastAt });
  const quadro = board([
    made('aaaaa3', '2026-01-01T03:00:00.000Z', '2026-01-01T01:00:00.000Z'),
    made('aaaaa4', '2026-01-01T02:00:00.000Z', '2026-01-01T05:00:00.000Z'),
    made('aaaaa2', '2026-01-01T02:00:00.000Z', '2026-01-01T09:00:00.000Z'),
    patch(seenOf('aaaaa1', from('ask_tester')), { createdAt: '2026-01-01T04:00:00.000Z' }),
  ], AT);
  assert.deepEqual(quadro.cards.map(({ run }) => run), ['aaaaa1', 'aaaaa2', 'aaaaa4', 'aaaaa3']);
});

test('quadro, critério 6: cada projeto conta as suas entregas antigas e canceladas; um sem nada fora sai com 0 e 0', () => {
  const quadro = board([
    seenOf('aaaaa1', from('plan'), [DELIVERED, accepted(3)]),
    seenOf('aaaaa2', from('plan'), [DELIVERED, accepted(3)]),
    seenOf('aaaaa3', from('plan'), [CANCELLED]),
    seenOf('aaaaa4', from('plan'), [CANCELLED], { project: OTHER }),
    seenOf('aaaaa5', from('plan'), [CANCELLED], { project: OTHER }),
    seenOf('aaaaa6', from('plan'), [BASE, started('plan')], { project: THIRD }),
  ], THIRTY_DAYS);
  assert.deepEqual(quadro.projects.map(({ name, cancelled, old }) => [name, cancelled, old]), [
    ['loja', 1, 2],
    ['blog', 2, 0],
    ['tres', 0, 0],
  ]);
  assert.deepEqual(quadro.cards.map(({ run }) => run), ['aaaaa6']);
});

test('quadro, critério 6: um projeto que só tem entrega antiga, e outro que só tem cancelada, aparecem sem cartão', () => {
  const quadro = board([
    seenOf('aaaaa1', from('plan'), [DELIVERED, accepted(3)], { project: OTHER }),
    seenOf('aaaaa2', from('plan'), [CANCELLED], { project: THIRD }),
  ], THIRTY_DAYS);
  assert.deepEqual(quadro.cards, []);
  assert.deepEqual(quadro.projects.map(({ name, cancelled, old }) => [name, cancelled, old]), [
    ['blog', 0, 1],
    ['tres', 1, 0],
  ]);
});

test('quadro, critério 6: cartões, entregas antigas e canceladas somam o número de execuções da entrada, cinco', () => {
  const quadro = board([
    seenOf('aaaaa1', from('plan'), [BASE, started('plan')]),
    { run: 'aaaaa2', title: 'T aaaaa2', hasEvidence: false },
    delivered('aaaaa3'),
    patch(delivered('aaaaa4', accepted(3)), { endedAt: '2025-12-01T00:00:00.000Z' }),
    seenOf('aaaaa5', from('plan'), [CANCELLED]),
  ], SHOWN);
  assert.equal(quadro.cards.length, 3);
  assert.equal(quadro.projects.reduce((sum, { old }) => sum + old, 0), 1);
  assert.equal(quadro.projects.reduce((sum, { cancelled }) => sum + cancelled, 0), 1);
  assert.equal(quadro.cards.length + quadro.projects.reduce((sum, { cancelled, old }) => sum + cancelled + old, 0), 5);
});

test('quadro, critério 5: em Sua vez, a execução que falhou entra na ordem pela hora da falha, junto das perguntas', () => {
  // O estado sai dos eventos, e só a hora do último é trocada.
  const failed = seenOf('aaaaa1', from('plan'), [BASE, started('plan'), { type: 'failed', step: 'plan', reason: 'x', detail: 'y' }]);
  const question = seenOf('aaaaa2', from('approve'), [{ type: 'asked', step: 'approve', question: 'q', options: [] }]);
  const order = (failedAt: string): string[] => board([
    patch(question, { lastAt: '2026-01-01T10:00:00.000Z' }), patch(failed, { lastAt: failedAt }),
  ], AT).cards.map(({ run }) => run);
  assert.deepEqual(order('2026-01-01T09:00:00.000Z'), ['aaaaa1', 'aaaaa2']);
  assert.deepEqual(order('2026-01-01T11:00:00.000Z'), ['aaaaa2', 'aaaaa1']);
});

const WAITING: EventBody = { type: 'waiting_on', step: 'write_proof', by: 'ticket', reason: 'after: aaaaa3', on: [{ run: 'aaaaa3' }] };
const QUEUED_AGENT: EventBody = { type: 'queued', step: 'plan', slot: 'agent' };

test('quadro, critério 4: uma fila de vaga com machine.json inválido vai a you, e sem o problema segue em queue', () => {
  const agent = seenOf('aaaaa1', from('plan'), [BASE, QUEUED_AGENT]);
  const proof = seenOf('aaaaa2', from('prove_old'), [BASE, { type: 'queued', step: 'prove_old', slot: 'proof' }]);
  for (const seen of [agent, proof]) {
    assert.equal(columnOf({ ...seen, hasBadMachine: true }), 'you', `${seen.run}: a fila presa vai a you`);
    assert.equal(columnOf({ ...seen, hasBadMachine: false }), 'queue', `${seen.run}: sem o problema, a fila segue`);
    assert.equal(columnOf(seen), 'queue', `${seen.run}: sem o campo, a fila segue`);
  }
});

test('quadro, critério 4: um plan já começado e fora da fila continua em code, mesmo com machine.json inválido', () => {
  const running = seenOf('aaaaa1', from('plan'), [BASE, started('plan')], { hasBadMachine: true });
  assert.equal(columnOf(running), 'code');
});

test('quadro, critério 4: esperar outra execução sem dependência presa segue em queue, e com uma presa vai a you', () => {
  const waiting = seenOf('aaaaa4', from('write_proof'), [WAITING]);
  assert.equal(columnOf({ ...waiting, awaited: [null] }), 'queue', 'a outra anda sozinha');
  assert.equal(columnOf({ ...waiting, awaited: [] }), 'queue', 'nada falta');
  assert.equal(columnOf({ ...waiting, awaited: [null, 'a execução aaaaa3 foi cancelada'] }), 'you', 'uma presa é da pessoa');
});

test('quadro, critério 4: em Sua vez, a fila presa e a dependência presa entram na ordem pela entrada, e sem a chave counted', () => {
  const asked = (id: string, lastAt: string): Seen =>
    patch(seenOf(id, from('approve'), [{ type: 'asked', step: 'approve', question: 'q', options: [] }]), { lastAt });
  const queue = patch(seenOf('aaaaa2', from('plan'), [BASE, QUEUED_AGENT], { hasBadMachine: true }), { lastAt: '2026-01-01T10:00:00.000Z' });
  const dependency = patch(seenOf('aaaaa3', from('write_proof'), [WAITING], { awaited: ['a execução aaaaa9 foi cancelada'] }), {
    lastAt: '2026-01-01T11:00:00.000Z',
  });
  const quadro = board([asked('aaaaa4', '2026-01-01T12:00:00.000Z'), dependency, asked('aaaaa1', '2026-01-01T09:00:00.000Z'), queue], AT);
  assert.deepEqual(quadro.cards.map(({ run, column }) => [run, column]), [
    ['aaaaa1', 'you'],
    ['aaaaa2', 'you'],
    ['aaaaa3', 'you'],
    ['aaaaa4', 'you'],
  ]);
  assert.ok(quadro.cards.every((card) => !('counted' in card)), 'nenhum desses cartões tem counted');
});

test('quadro, critério 7: sem fluxo nem estado, com condutor vivo, o cartão tem counted igual a false; sem condutor, não tem a chave', () => {
  const card = (isConducted?: boolean): Card => {
    const seen: Seen = { run: 'aaaaa1', title: 'T aaaaa1', project: PROJECT, hasEvidence: false, ...(isConducted === undefined ? {} : { isConducted }) };
    return board([seen], AT).cards[0]!;
  };
  assert.equal(card(true).counted, false);
  assert.equal(card(true).column, 'you');
  assert.equal('counted' in card(false), false, 'sem condutor, a execução conta como parada');
  assert.equal('counted' in card(undefined), false, 'sem o campo, a chave não existe');
});

test('quadro, critério 7: estado desconhecido com condutor vivo vai a you, sem counted, e fica depois de uma pergunta mais nova', () => {
  const weird = {
    ...patch(seenOf('aaaaa1', from('plan'), [BASE, started('plan')]), { status: 'weird' as unknown as RunState['status'], lastAt: '2026-01-01T01:00:00.000Z' }),
    isConducted: true,
  };
  const question = patch(seenOf('aaaaa2', from('approve'), [{ type: 'asked', step: 'approve', question: 'q', options: [] }]), {
    lastAt: '2026-01-01T11:00:00.000Z',
  });
  const quadro = board([weird, question], AT);
  assert.deepEqual(quadro.cards.map(({ run, column }) => [run, column]), [['aaaaa2', 'you'], ['aaaaa1', 'you']]);
  assert.equal('counted' in quadro.cards[1]!, false, 'a execução lida não tem counted');
});

test('quadro, critério 7: vaga desconhecida com machine.json inválido fica no fim de you, e sem counted', () => {
  const gpu = { type: 'queued', step: 'plan', slot: 'gpu' } as unknown as EventBody;
  const unknown = seenOf('aaaaa1', from('plan'), [BASE, started('plan'), gpu], { hasBadMachine: true });
  const quadro = board([unknown, patch(seenOf('aaaaa2', from('approve'), [{ type: 'asked', step: 'approve', question: 'q', options: [] }]), { lastAt: '2026-01-01T11:00:00.000Z' })], AT);
  assert.deepEqual(quadro.cards.map(({ run, column }) => [run, column]), [['aaaaa2', 'you'], ['aaaaa1', 'you']]);
  assert.ok(quadro.cards.every((card) => !('counted' in card)));
});

test('quadro, critério 7: a ilegível viva fica no fim da coluna you, e as outras execuções continuam no quadro', () => {
  const broken: Seen = { run: 'aaaaa1', title: 'T aaaaa1', project: PROJECT, hasEvidence: false, isConducted: true };
  const question = patch(seenOf('aaaaa2', from('approve'), [{ type: 'asked', step: 'approve', question: 'q', options: [] }]), {
    lastAt: '2026-01-01T11:00:00.000Z',
  });
  const quadro = board([broken, question, seenOf('aaaaa3', from('plan'), [BASE, started('plan')])], AT);
  assert.deepEqual(quadro.cards.map(({ run, column, counted }) => [run, column, counted ?? null]), [
    ['aaaaa3', 'code', null],
    ['aaaaa2', 'you', null],
    ['aaaaa1', 'you', false],
  ]);
});

// Critério 23: a frase do cartão. Cada teste põe a execução num passo e diz, por extenso, a frase que ela tem.
const frase = (seen: Seen): string | undefined => board([seen], AT).cards[0]!.line;
const ev = (body: object): EventBody => body as EventBody;
/** Os dados de uma prova que já ficou pronta, como o testador a grava. */
const PROOF_READY = ev({ type: 'step_finished', step: 'write_proof', verdict: 'proof_ready', data: { proof: { number: 1 } } });
/** Uma tentativa do implementador que já passou pela prova e pelo plano, de volta ao plano pronto para a próxima. */
const SECOND_TRY_READY: EventBody[] = [
  BASE,
  started('implement'),
  finished('implement', 'done'),
  started('prove'),
  finished('prove', 'failed'),
  started('plan'),
  finished('plan', 'planned'),
];
const WITH_EVIDENCE = { hasEvidence: true };

test('quadro, critério 23: testes do projeto antes de começar, com o próximo passo write_proof, plan ou implement ainda não começado', () => {
  for (const step of ['write_proof', 'plan', 'implement']) {
    const seen = seenOf('aaaaa1', from(step));
    assert.deepEqual([columnOf(seen), frase(seen)], ['proof', 'Rodando os testes do projeto antes de começar.'], step);
  }
});

test('quadro, critério 23: testes do projeto na base nova, quando o estado guarda um before', () => {
  const seen = patch(seenOf('aaaaa1', from('plan')), { before: { step: 'deliver', base: 'x', tree: 'y', copied: false } });
  assert.equal(frase(seen), 'Rodando os testes do projeto na base nova.');
});

test('quadro, critério 23: write_proof na primeira vez diz que ainda não existe código novo', () => {
  assert.equal(frase(seenOf('aaaaa1', from('write_proof'), [started('write_proof')])), 'Escrevendo a prova. Ainda não existe código novo.');
});

test('quadro, critério 23: write_proof de novo depois de uma prova, com a prova que ficou pronta e um prove_old quebrado', () => {
  const again = seenOf('aaaaa2', from('write_proof'), [
    started('write_proof'),
    PROOF_READY,
    finished('prove_old', 'broken_proof'),
    started('write_proof'),
  ]);
  assert.equal(frase(again), 'Escrevendo a prova de novo.');
});

test('quadro, critério 23: write_proof de novo depois de uma tentativa sem prova', () => {
  const again = seenOf('aaaaa3', from('write_proof'), [
    started('implement'),
    finished('implement', 'contradiction'),
    ev({ type: 'answered', step: 'ask_work', verdict: 'redo_proof', text: '' }),
    started('write_proof'),
  ]);
  assert.equal(frase(again), 'Escrevendo a prova de novo.');
});

test('quadro, critério 23: uma nova versão do ticket aprovada zera a prova, e volta à primeira frase', () => {
  const approved = ev({ type: 'answered', step: 'approve', verdict: 'approved', text: '' });
  const before = [approved, started('write_proof'), PROOF_READY, finished('prove_old', 'broken_proof'), started('write_proof')];
  const changed: EventBody[] = [
    ev({ type: 'answered', step: 'approve', verdict: 'change_ticket', text: '', ticket: { version: 2, sha256: 'y', found: {} } }),
    approved,
    started('write_proof'),
  ];
  assert.equal(frase(seenOf('aaaaa1', from('approve'), before, {}, TICKET)), 'Escrevendo a prova de novo.', 'sem a aprovação nova, a prova já existe');
  assert.equal(frase(seenOf('aaaaa1', from('approve'), [...before, ...changed], {}, TICKET)), 'Escrevendo a prova. Ainda não existe código novo.');
});

test('quadro, critério 23: prove_old, prove e deliver dizem o que fazem, com e sem tentativa', () => {
  assert.equal(frase(seenOf('aaaaa1', from('prove_old'), [BASE, started('prove_old')])), 'Rodando a prova no código de hoje.');
  assert.equal(frase(seenOf('aaaaa2', from('prove'), [BASE, started('prove')])), 'Rodando a prova na mudança.');
  assert.equal(frase(seenOf('aaaaa3', from('prove'), [BASE, started('implement'), finished('implement', 'done'), started('prove')])), 'Rodando a prova na 1ª tentativa.');
  assert.equal(frase(seenOf('aaaaa4', from('deliver'))), 'Criando a branch da entrega.');
});

test('quadro, critério 23: o revisor relê a mudança sem tentativa, e a 1ª tentativa com ela', () => {
  assert.equal(frase(seenOf('aaaaa1', from('review'), [BASE, started('review')])), 'O revisor relê a mudança.');
  assert.equal(frase(seenOf('aaaaa2', from('review'), [BASE, started('implement'), finished('implement', 'done'), started('prove'), finished('prove', 'passed'), started('review')])), 'O revisor relê a 1ª tentativa.');
});

test('quadro, critério 23: implementador antes de começar, rodando e como último trabalho diz a mesma tentativa, na 1ª e na 2ª', () => {
  assert.equal(frase(seenOf('aaaaa1', from('implement'), [BASE], WITH_EVIDENCE)), 'Escrevendo a 1ª tentativa.', 'antes de começar');
  assert.equal(frase(seenOf('aaaaa2', from('implement'), [BASE, started('implement')])), 'Escrevendo a 1ª tentativa.', 'rodando');
  assert.equal(frase(seenOf('aaaaa3', from('implement'), [BASE, started('implement'), finished('implement', 'contradiction')])), 'Escrevendo a 1ª tentativa.', 'último trabalho');
  assert.equal(frase(seenOf('aaaaa4', from('implement'), SECOND_TRY_READY, WITH_EVIDENCE)), 'Escrevendo a 2ª tentativa.', 'antes de começar, na 2ª');
  assert.equal(frase(seenOf('aaaaa5', from('implement'), [...SECOND_TRY_READY, started('implement')])), 'Escrevendo a 2ª tentativa.', 'rodando, na 2ª');
  assert.equal(frase(seenOf('aaaaa6', from('implement'), [...SECOND_TRY_READY, started('implement'), finished('implement', 'contradiction')])), 'Escrevendo a 2ª tentativa.', 'último trabalho, na 2ª');
});

test('quadro, critério 23: plan com 0 tentativas planeja a mudança, e com 1 refaz o plano para a 2ª', () => {
  assert.equal(frase(seenOf('aaaaa1', from('plan'), [BASE, started('plan')])), 'Planejando a mudança.');
  assert.equal(frase(seenOf('aaaaa2', from('plan'), [BASE, started('implement'), finished('implement', 'blocked')], WITH_EVIDENCE)), 'Refazendo o plano para a 2ª tentativa.');
});

test('quadro, critério 23: script comum diz o nome do passo, e um nome com quebra de linha sai numa linha só', () => {
  assert.equal(frase(seenOf('aaaaa1', LINT_ONLY, [started('lint')])), 'Rodando o passo lint.');
  const broken: Flow = { version: 1, flow: 'x', start: 'lint\nduplo', steps: { 'lint\nduplo': { kind: 'script', command: ['true'], next: { done: 'delivered' } } } };
  assert.equal(frase(seenOf('aaaaa2', broken)), 'Rodando o passo lint duplo.');
});

test('quadro, critério 23: próximo passo de pessoa e fim do fluxo dizem o último trabalho, e sem trabalho dizem Começando.', () => {
  const planned = seenOf('aaaaa1', from('plan'), [started('plan'), finished('plan', 'planned')]);
  assert.deepEqual([columnOf(patch(planned, { current: 'delivered' })), frase(patch(planned, { current: 'delivered' }))], ['code', 'Planejando a mudança.']);
  assert.deepEqual([columnOf(patch(seenOf('aaaaa2', from('approve')), { current: 'delivered' })), frase(patch(seenOf('aaaaa2', from('approve')), { current: 'delivered' }))], ['queue', 'Começando.']);
  assert.equal(frase(seenOf('aaaaa3', from('ask_tester'))), 'Começando.');
});

test('quadro, critério 23: fila de vaga de agente e de prova, com a posição quando deu para saber, e sem ela quando não', () => {
  assert.equal(frase(seenOf('aaaaa1', from('plan'), [BASE, started('plan'), QUEUED_AGENT], { position: 2 })), 'Espera vaga de agente, 2ª na fila.');
  assert.equal(frase(seenOf('aaaaa2', from('plan'), [BASE, started('plan'), QUEUED_AGENT])), 'Espera vaga de agente.');
  const proof = [BASE, { type: 'queued', step: 'prove_old', slot: 'proof' } as EventBody];
  assert.equal(frase(seenOf('aaaaa3', from('prove_old'), proof, { position: 2 })), 'Espera vaga de prova, 2ª na fila.');
  assert.equal(frase(seenOf('aaaaa4', from('prove_old'), proof)), 'Espera vaga de prova.');
});

test('quadro, critério 23: espera de outra execução diz o título da primeira que falta', () => {
  const waitingSeen = seenOf('aaaaa4', from('write_proof'), [WAITING]);
  assert.equal(frase({ ...waitingSeen, awaited: [null], awaitedTitle: 'T aaaaa3' }), 'Espera a execução T aaaaa3.');
  assert.equal(frase({ ...waitingSeen, awaited: [null], awaitedTitle: 'Cupom\nno\u202echeckout' }), 'Espera a execução Cupom no<U+202E>checkout.', 'uma linha só, e a direção do texto aparece pelo código');
});

test('quadro, critério 23: espera de mais de uma diz ` e mais N`, e com uma só não diz nada a mais', () => {
  const waitingSeen = seenOf('aaaaa4', from('write_proof'), [WAITING]);
  assert.equal(frase({ ...waitingSeen, awaited: [null, null], awaitedTitle: 'T aaaaa3' }), 'Espera a execução T aaaaa3 e mais 1.');
  assert.equal(frase({ ...waitingSeen, awaited: [null, null, null], awaitedTitle: 'T aaaaa3' }), 'Espera a execução T aaaaa3 e mais 2.');
});

test('quadro, critério 23: sem nenhuma que falte, ou sem execução na primeira, a espera diz Espera outra execução.', () => {
  const waitingSeen = seenOf('aaaaa4', from('write_proof'), [WAITING]);
  assert.equal(frase({ ...waitingSeen, awaited: [], awaitedTitle: 'T aaaaa3' }), 'Espera outra execução.');
  assert.equal(frase({ ...waitingSeen, awaited: [null] }), 'Espera outra execução.', 'sem título, o identificador não aparece');
  assert.equal(frase({ ...waitingSeen, awaited: undefined }), 'Espera outra execução.');
});

test('quadro, critério 23: a chave line falta em delivered, em pergunta, em falha, em ilegível, em fila presa e em espera presa', () => {
  const cards: Card[] = board([
    seenOf('aaaaa1', from('plan'), [{ type: 'ended', state: 'delivered' }]),
    seenOf('aaaaa2', from('approve'), [{ type: 'asked', step: 'approve', question: 'q', options: [] }]),
    seenOf('aaaaa3', from('plan'), [BASE, started('plan'), { type: 'failed', step: 'plan', reason: 'x', detail: 'y' }]),
    { run: 'aaaaa4', title: 'T aaaaa4', hasEvidence: false },
    seenOf('aaaaa5', from('plan'), [BASE, started('plan'), QUEUED_AGENT], { hasBadMachine: true }),
  ], AT).cards;
  assert.equal(cards.length, 5);
  for (const card of cards) assert.equal('line' in card, false, card.run);
  const stuck = { ...seenOf('aaaaa7', from('write_proof'), [WAITING]), awaited: [null, 'a execução aaaaa9 foi cancelada'] };
  assert.equal('line' in board([stuck], AT).cards[0]!, false);
});
