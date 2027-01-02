import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { board, type Board, type Card, type Column, columnOf, hasFoot, originOf, sameBoard, type Seen, type Spend, todayOf } from '../src/board/board.ts';
import type { Flow, Step } from '../src/run/flow.ts';
import type { Compared, EventBody } from '../src/run/journal.ts';
import type { Result, RunState } from '../src/run/state.ts';
import type { Times } from '../src/run/times.ts';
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

test('quadro, critério 47: as vagas contam as entradas com dono até o total, abaixo, igual e acima dele; busy não passa do total', () => {
  const abaixo = board([], AT, { alive: { agent: 2, proof: 1 }, totals: { agent: 3, proof: 2 } });
  assert.equal(JSON.stringify(abaixo.slots), '{"agent":{"busy":2,"total":3},"proof":{"busy":1,"total":2}}');
  const igual = board([], AT, { alive: { agent: 3, proof: 2 }, totals: { agent: 3, proof: 2 } });
  assert.deepEqual(igual.slots, { agent: { busy: 3, total: 3 }, proof: { busy: 2, total: 2 } });
  const acima = board([], AT, { alive: { agent: 5, proof: 4 }, totals: { agent: 3, proof: 2 } });
  assert.deepEqual(acima.slots, { agent: { busy: 3, total: 3 }, proof: { busy: 2, total: 2 } });
});

test('quadro, critério 48: com machine.json inválido, slots é só o problema, e os cartões seguem', () => {
  const problema = '/casa/.config/ovenbird/machine.json: slots.agent precisa ser um inteiro de 1 a 10, e é 0';
  const quadro = board([seenOf('aaaaa1', from('plan'), [BASE, started('plan')])], AT, { problem: problema });
  assert.deepEqual(quadro.slots, { problem: problema });
  assert.deepEqual(quadro.cards.map(({ run, column }) => [run, column]), [['aaaaa1', 'code']]);
});

test('quadro, critério 47: sem o argumento das vagas, o quadro não traz o campo slots', () => {
  const quadro = board([], AT);
  assert.equal('slots' in quadro, false);
  assert.deepEqual(Object.keys(quadro), ['v', 'type', 'at', 'cards', 'projects']);
});

test('quadro, critério 47: sameBoard dá falso quando só o busy de uma vaga muda', () => {
  const antes = board([], AT, { alive: { agent: 1, proof: 0 }, totals: { agent: 3, proof: 2 } });
  const depois = board([], AT, { alive: { agent: 2, proof: 0 }, totals: { agent: 3, proof: 2 } });
  assert.equal(sameBoard(antes, depois), false);
  assert.equal(sameBoard(antes, board([], '2026-01-01T12:00:05.000Z', { alive: { agent: 1, proof: 0 }, totals: { agent: 3, proof: 2 } })), true);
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

// Critério 24: as linhas de casos no cartão, no código de hoje e em cada tentativa provada.
const CASE = (id: string, outcome: string): { case: string; outcome: string } => ({ case: id, outcome });
/** Um passo que começa numa visita; a prova do código novo leva a `tree`. */
const visita = (name: string, n: number, more: object = {}): EventBody => ev({ type: 'step_started', step: name, visit: n, interrupted: false, ...more });
/** O fim de `prove` com um `data` qualquer, para ver o que o cartão faz com ele. */
const checkWith = (data: unknown, verdict = 'failed'): EventBody => ev({ type: 'step_finished', step: 'prove', verdict, data });
/** A prova do código novo, com os casos dela. */
const proved = (cases: unknown, verdict = 'failed', more: object = {}): EventBody => checkWith({ side: 'new', proof: 1, cases, checks: [], ...more }, verdict);
/** A prova do código de hoje. */
const provedOld = (cases: unknown): EventBody => ev({ type: 'step_finished', step: 'prove_old', verdict: 'ready', data: { side: 'old', proof: 1, cases } });
/** Do começo até o planejador começado, com a prova do código de hoje já gravada. */
const today = (cases: unknown[] = [CASE('C1', 'failed'), CASE('C2', 'passed'), CASE('C3', 'inconclusive')]): EventBody[] => [
  BASE,
  started('write_proof'),
  PROOF_READY,
  started('prove_old'),
  provedOld(cases),
  started('plan'),
];
/** Uma tentativa, do plano terminado até a prova dela, com `tree` igual a `t<n>`. Quem a começa é o `plan` da visita `n`. */
const attempt = (n: number, cases: unknown, verdict: string, more: object = {}): EventBody[] => [
  finished('plan', 'planned'),
  visita('implement', n),
  finished('implement', 'done'),
  visita('prove', n, { tree: `t${n}` }),
  proved(cases, verdict, more),
];
/** As linhas de casos da execução que sai destes eventos, ou `undefined` quando o cartão não as tem. */
const linhas = (bodies: EventBody[], flow = from('write_proof'), ticket?: typeof TICKET): Card['rows'] => board([seenOf('aaaaa1', flow, bodies, {}, ticket)], AT).cards[0]!.rows;
const rotulos = (rows: Card['rows']): string[] | undefined => rows?.map(({ label }) => label);

test('quadro, critério 24: antes da primeira tentativa provada há uma linha só, Hoje, na ordem gravada e com os quatro resultados', () => {
  const cases = [CASE('C2', 'passed'), CASE('C1', 'failed'), CASE('C4', 'inconclusive'), CASE('C3', 'environment')];
  assert.deepEqual(linhas(today(cases)), [
    {
      label: 'Hoje',
      cases: [
        { id: 'C2', mark: 'passed' },
        { id: 'C1', mark: 'failed' },
        { id: 'C4', mark: 'unknown' },
        { id: 'C3', mark: 'unknown' },
      ],
    },
  ]);
});

test('quadro, critério 24: duas tentativas provadas dão 1ª e 2ª, sem Hoje', () => {
  const rows = linhas([
    ...today(),
    ...attempt(1, [CASE('C1', 'failed'), CASE('C2', 'passed')], 'failed'),
    visita('plan', 2),
    ...attempt(2, [CASE('C1', 'passed'), CASE('C2', 'passed')], 'passed'),
  ]);
  assert.deepEqual(rows, [
    {
      label: '1ª',
      cases: [
        { id: 'C1', mark: 'failed' },
        { id: 'C2', mark: 'passed' },
      ],
    },
    {
      label: '2ª',
      cases: [
        { id: 'C1', mark: 'passed' },
        { id: 'C2', mark: 'passed' },
      ],
    },
  ]);
});

test('quadro, critério 24: tentativa que cai antes da prova não tem linha, Hoje continua até a próxima ser provada, e a seguinte é 2ª', () => {
  const blocked = [...today(), finished('plan', 'planned'), visita('implement', 1), finished('implement', 'blocked'), visita('plan', 2)];
  assert.deepEqual(rotulos(linhas(blocked)), ['Hoje']);
  const second = [finished('plan', 'planned'), visita('implement', 2), finished('implement', 'done'), visita('prove', 2, { tree: 't2' }), proved([CASE('C1', 'passed')], 'passed')];
  assert.deepEqual(rotulos(linhas([...blocked, ...second])), ['2ª']);
});

test('quadro, critério 24: a mesma tentativa provada duas vezes tem uma linha, com o último resultado', () => {
  const rows = linhas([
    ...today(),
    ...attempt(1, [CASE('C1', 'inconclusive')], 'inconclusive'),
    ev({ type: 'asked', step: 'ask_unproven', question: 'Aceita assim?', options: [] }),
    ev({ type: 'answered', step: 'ask_unproven', verdict: 'recheck', text: '' }),
    visita('prove', 2, { tree: 't1' }),
    proved([CASE('C1', 'passed')], 'passed'),
  ]);
  assert.deepEqual(rows, [{ label: '1ª', cases: [{ id: 'C1', mark: 'passed' }] }]);
});

test('quadro, critério 24: sem prova, em plan e em script comum, a chave rows não existe', () => {
  assert.equal('rows' in board([seenOf('aaaaa1', from('plan'), [BASE, started('plan')])], AT).cards[0]!, false);
  assert.equal('rows' in board([seenOf('aaaaa2', LINT_ONLY, [BASE, started('lint')])], AT).cards[0]!, false);
});

test('quadro, critério 24: com as linhas, a execução em check tem rows; com asked em ask_work vai a you, e sem a chave', () => {
  const proven = [...today(), ...attempt(1, [CASE('C1', 'failed')], 'repeated')];
  const check = board([seenOf('aaaaa1', from('write_proof'), proven)], AT).cards[0]!;
  assert.equal(check.column, 'check');
  assert.deepEqual(check.rows, [{ label: '1ª', cases: [{ id: 'C1', mark: 'failed' }] }]);
  const asked = [...proven, ev({ type: 'asked', step: 'ask_work', question: 'Como seguir?', options: [] })];
  const you = board([seenOf('aaaaa1', from('write_proof'), asked)], AT).cards[0]!;
  assert.equal(you.column, 'you');
  assert.equal('rows' in you, false);
  const failedAgain = board([seenOf('aaaaa1', from('write_proof'), [...today(), ...attempt(1, [CASE('C1', 'failed')], 'failed'), visita('plan', 2)])], AT).cards[0]!;
  assert.equal(failedAgain.column, 'code');
  assert.deepEqual(failedAgain.rows, [{ label: '1ª', cases: [{ id: 'C1', mark: 'failed' }] }]);
  assert.equal('rows' in board([{ run: 'aaaaa4', title: 'T aaaaa4', hasEvidence: false }], AT).cards[0]!, false);
});

test('quadro, critério 24: as linhas seguem na fila de uma vaga e em delivered', () => {
  const queued = board([seenOf('aaaaa1', from('write_proof'), [...today(), ...attempt(1, [CASE('C1', 'failed')], 'failed'), QUEUED_AGENT])], AT).cards[0]!;
  assert.equal(queued.column, 'queue');
  assert.deepEqual(queued.rows, [{ label: '1ª', cases: [{ id: 'C1', mark: 'failed' }] }]);
  const done = board([seenOf('aaaaa1', from('write_proof'), [...today(), ...attempt(1, [CASE('C1', 'passed')], 'passed'), DELIVERED])], SHOWN).cards[0]!;
  assert.equal(done.column, 'delivered');
  assert.deepEqual(done.rows, [{ label: '1ª', cases: [{ id: 'C1', mark: 'passed' }] }]);
});

test('quadro, critério 24: uma prova que não rodou nenhum caso não faz linha: Hoje continua, e a seguinte é 2ª', () => {
  const nothing = [...today(), ...attempt(1, [], 'failed', { why: 'unchanged' })];
  assert.deepEqual(rotulos(linhas(nothing)), ['Hoje']);
  assert.deepEqual(rotulos(linhas([...nothing, visita('plan', 2), ...attempt(2, [CASE('C1', 'failed')], 'failed')])), ['2ª']);
});

test('quadro, critério 24: prove_old sem caso não deixa a chave rows', () => {
  assert.equal('rows' in board([seenOf('aaaaa1', from('write_proof'), today([]))], AT).cards[0]!, false);
});

test('quadro, critério 24: aprovar outra versão do ticket recomeça as linhas', () => {
  const approved = ev({ type: 'answered', step: 'approve', verdict: 'approved', text: '' });
  const changed = ev({ type: 'answered', step: 'approve', verdict: 'change_ticket', text: '', ticket: { version: 2, sha256: 'y', found: {} } });
  const first = [approved, started('write_proof'), PROOF_READY, started('prove_old'), provedOld([CASE('C1', 'failed')]), started('plan'), ...attempt(1, [CASE('C1', 'failed')], 'failed')];
  assert.deepEqual(rotulos(linhas(first, from('approve'), TICKET)), ['1ª']);
  const again = [...first, changed, approved, started('write_proof')];
  assert.equal(linhas(again, from('approve'), TICKET), undefined);
  const newProof = [...again, PROOF_READY, started('prove_old'), provedOld([CASE('C5', 'passed')]), started('plan')];
  assert.deepEqual(linhas(newProof, from('approve'), TICKET), [{ label: 'Hoje', cases: [{ id: 'C5', mark: 'passed' }] }]);
});

test('quadro, critério 24: um fluxo sem prova não tem linhas, mesmo com um script com casos bem formados', () => {
  const bodies = [
    BASE,
    started('lint'),
    finished('lint', 'done'),
    started('implement'),
    finished('implement', 'done'),
    started('depois'),
    ev({ type: 'step_finished', step: 'depois', verdict: 'done', data: { cases: [CASE('C1', 'passed')] } }),
  ];
  const card = board([seenOf('aaaaa1', LINT_IMPL, bodies)], AT).cards[0]!;
  assert.equal(card.column, 'check');
  assert.equal('rows' in card, false);
});

test('quadro, critério 24: um data de prova fora da forma não derruba o quadro nem faz linha, e o cartão bem formado mantém as dele', () => {
  const bad: unknown[] = [
    undefined,
    'x',
    {},
    [null],
    ['C1'],
    [{ outcome: 'passed' }],
    [{ case: 1, outcome: 'passed' }],
    [{ case: 'C1' }],
    [{ case: 'C1', outcome: 'weird' }],
    [{ case: 'C1', outcome: 'constructor' }],
    [CASE('C1', 'passed'), CASE('C2', 'weird')],
  ];
  const bodiesOf = (data: EventBody): EventBody[] => [BASE, started('implement'), finished('implement', 'done'), visita('prove', 1, { tree: 't1' }), data, started('plan')];
  for (const cases of bad) {
    const card = board([seenOf('aaaaa1', from('implement'), bodiesOf(proved(cases)))], AT).cards[0]!;
    assert.equal(card.column, 'code', JSON.stringify(cases));
    assert.equal('rows' in card, false, JSON.stringify(cases));
  }
  for (const data of ['x', []]) {
    const card = board([seenOf('aaaaa1', from('implement'), bodiesOf(checkWith(data)))], AT).cards[0]!;
    assert.equal('rows' in card, false, JSON.stringify(data));
  }
  const good = seenOf('bbbbb2', from('implement'), bodiesOf(proved([CASE('C1', 'failed')])));
  const pair = board([seenOf('aaaaa1', from('implement'), bodiesOf(proved([CASE('C1', 'passed'), CASE('C2', 'weird')]))), good], AT).cards;
  assert.equal('rows' in pair[0]!, false);
  assert.equal(pair[1]!.run, 'bbbbb2');
  assert.deepEqual(pair[1]!.rows, [{ label: '1ª', cases: [{ id: 'C1', mark: 'failed' }] }]);
});

test('quadro, critério 24: um prove_old com cases que não são lista não faz Hoje', () => {
  assert.equal('rows' in board([seenOf('aaaaa1', from('write_proof'), today('x' as unknown as unknown[]))], AT).cards[0]!, false);
});

// Critério 25: o motivo da volta, no cartão. Datas fixas; a hora não é lida aqui.
const FALHOU = { case: 'C2', outcome: 'failed', why: 'different', expected: '4,5', observed: '4,1' };
const PASSOU = { case: 'C1', outcome: 'passed' };
const ACHADO = { id: 'R1', text: 't', at: 'a.ts:1', command: ['x'], expected: '10', observed: '9', confirmed: true };
/** O início de uma tentativa, com a prova ainda sem resultado. */
const PRIMEIRA = [BASE, started('implement'), finished('implement', 'done'), started('prove')];
/** Uma prova que passou, e a revisão começada. */
const PROVADA = [...PRIMEIRA, proved([PASSOU], 'passed'), started('review')];
/** Uma revisão terminada, com o veredito e os achados dados. */
const revisado = (findings: unknown[], verdict = 'defect', summary = 'um resumo'): EventBody =>
  ev({ type: 'step_finished', step: 'review', verdict, summary, data: { review: { findings, notes: [], guards: [] } } });
/** A frase de volta do primeiro cartão. */
const voltaDe = (bodies: EventBody[], flow: Flow = from('write_proof'), ticket?: typeof TICKET): string | undefined =>
  board([seenOf('aaaaa1', flow, bodies, {}, ticket)], AT).cards[0]!.back;

test('quadro, critério 25: prova com caso que falhou diz o primeiro, como caseLine', () => {
  const bodies = [...PRIMEIRA, proved([PASSOU, FALHOU, { case: 'C3', outcome: 'failed', why: 'different', expected: '7', observed: '8' }], 'failed'), started('plan')];
  assert.equal(voltaDe(bodies), 'Voltou: C2: esperado 4,5, veio 4,1');
});

test('quadro, critério 25: um caso que não deu para testar, antes do que falhou, não é o motivo', () => {
  const inconclusivo = { case: 'C1', outcome: 'inconclusive', why: 'screen' };
  assert.equal(voltaDe([...PRIMEIRA, proved([inconclusivo, FALHOU], 'failed'), started('plan')]), 'Voltou: C2: esperado 4,5, veio 4,1');
});

test('quadro, critério 25: caso que não respondeu, e caso que passou do prazo, dizem como caseLine', () => {
  assert.equal(voltaDe([...PRIMEIRA, proved([{ case: 'C2', outcome: 'failed', why: 'silent', expected: '4,5' }], 'failed'), started('plan')]), 'Voltou: C2: esperado 4,5, não respondeu');
  const timeout = { case: 'C2', outcome: 'failed', why: 'timeout', expected: '4,5', detail: '600' };
  assert.equal(voltaDe([...PRIMEIRA, proved([timeout], 'failed'), started('plan')]), 'Voltou: C2: passou de 600 segundos');
});

test('issue 197, critério 4: no quadro, o caso encerrado por memória diz o motivo', () => {
  const memory = { case: 'C2', outcome: 'failed', why: 'memory', expected: '4,5', detail: 'passou de 300 MB de memória' };
  assert.equal(voltaDe([...PRIMEIRA, proved([memory], 'failed'), started('plan')]), 'Voltou: C2: passou de 300 MB de memória');
});

test('quadro, critério 25: sem caso que falhou, a primeira linha do primeiro item de checks que falhou, como checkLines', () => {
  const check = (name: string, outcome: string, worse: string[]) => ({ check: name, outcome, exit: outcome === 'passed' ? 0 : 1, worse, missing: [], unclear: [] });
  const checks = [check('lint', 'passed', []), check('npm test', 'failed', ['a', 'b']), check('build', 'failed', ['c'])];
  assert.equal(voltaDe([...PRIMEIRA, proved([PASSOU], 'failed', { checks }), started('plan')]), 'Voltou: npm test: pioraram 2: a, b');
});

test('quadro, critério 25: prova que não mudou nada diz que nada mudou em relação ao código antigo', () => {
  assert.equal(voltaDe([...PRIMEIRA, proved([], 'failed', { why: 'unchanged' }), started('plan')]), 'Voltou: nada mudou em relação ao código antigo');
});

test('quadro, critério 25: revisão diz o primeiro achado confirmado, com o esperado e o que se viu', () => {
  const findings = [{ ...ACHADO, id: 'R0', observed: '8', confirmed: false }, ACHADO, { ...ACHADO, id: 'R2', expected: '11' }];
  assert.equal(voltaDe([...PROVADA, revisado(findings), started('plan')]), 'Voltou: esperado 10, veio 9');
});

test('quadro, critério 25: achado confirmado sem resposta diz não respondeu, e sem disco diz que a máquina não rodou de novo', () => {
  assert.equal(voltaDe([...PROVADA, revisado([{ ...ACHADO, observed: undefined, why: 'silent' }]), started('plan')]), 'Voltou: esperado 10, não respondeu');
  const notStarted = { ...ACHADO, observed: undefined, why: 'not_started', detail: 'sem disco' };
  assert.equal(voltaDe([...PROVADA, revisado([notStarted]), started('plan')]), 'Voltou: esperado 10, a máquina não conseguiu rodar de novo: sem disco');
});

test('quadro, critério 25: revisão sem achado confirmado diz a primeira linha não vazia do resumo', () => {
  assert.equal(voltaDe([...PROVADA, revisado([], 'defect', '\n  \nprimeira\nsegunda'), started('plan')]), 'Voltou: primeira');
  assert.equal(voltaDe([...PROVADA, revisado([{ ...ACHADO, confirmed: false }], 'defect', '\n  \nprimeira\nsegunda'), started('plan')]), 'Voltou: primeira');
});

test('quadro, critério 25: sem motivo gravado e com resumo vazio, o campo é só Voltou', () => {
  assert.equal(voltaDe([...PRIMEIRA, proved([], 'failed'), started('plan')]), 'Voltou');
  assert.equal(voltaDe([...PROVADA, revisado([], 'defect', ''), started('plan')]), 'Voltou');
});

test('quadro, critério 25: o valor visto com quebra de linha e com um controle de texto sai numa linha só, com o controle escrito', () => {
  const back = voltaDe([...PROVADA, revisado([{ ...ACHADO, observed: 'a\nb\u202ec' }]), started('plan')]);
  assert.equal(back, 'Voltou: esperado 10, veio a b<U+202E>c');
  assert.equal(back!.includes('\n'), false);
});

test('quadro, critério 25: data fora da forma não derruba o quadro, e vale a primeira linha do resumo', () => {
  // Os casos trazem checks, para a conta chegar à forma do caso; em vários, falta um campo só.
  const fora: unknown[] = [
    'x',
    [],
    {},
    { cases: 'x' },
    { cases: [{ outcome: 'failed' }], checks: [] },
    { cases: [{ case: 'C1', outcome: 'failed' }], checks: [] },
    { cases: [{ case: 'C1', outcome: 'failed', why: 'different', expected: 1, observed: '4' }], checks: [] },
    { cases: [{ outcome: 'failed', why: 'different', expected: '4,5', observed: '4,1' }], checks: [] },
    { cases: [{ case: 'C1', outcome: 'failed', why: 'different', observed: '4,1' }], checks: [] },
    { cases: [{ case: 'C1', outcome: 'failed', why: 'different', expected: '4,5' }], checks: [] },
    { cases: [{ case: 'C1', outcome: 'failed', why: 'timeout', expected: '4,5' }], checks: [] },
    { cases: [{ case: 'C1', outcome: 'failed' }], checks: [{ check: 'npm test', outcome: 'failed', exit: 1, worse: ['a'], missing: [], unclear: [] }] },
    { cases: [], checks: [{ check: 'a', outcome: 'failed' }] },
  ];
  for (const data of fora) {
    const bodies = [...PRIMEIRA, ev({ type: 'step_finished', step: 'prove', verdict: 'failed', summary: 'um resumo', data }), started('plan')];
    assert.equal(voltaDe(bodies), 'Voltou: um resumo', JSON.stringify(data));
  }
});

test('quadro, critério 25: revisão com data fora da forma diz o resumo, e a revisão vizinha mantém a dela', () => {
  const sem = [...PROVADA, ev({ type: 'step_finished', step: 'review', verdict: 'defect', summary: 'um resumo', data: { review: {} } }), started('plan')];
  assert.equal(voltaDe(sem), 'Voltou: um resumo');
  const achadoSem = { ...ACHADO, expected: undefined };
  assert.equal(voltaDe([...PROVADA, revisado([achadoSem]), started('plan')]), 'Voltou: um resumo');
  assert.equal(voltaDe([...PROVADA, revisado([{ ...ACHADO, observed: undefined }]), started('plan')]), 'Voltou: um resumo');
  assert.equal(voltaDe([...PROVADA, revisado('x' as unknown as unknown[]), started('plan')]), 'Voltou: um resumo');
  const dataX = patch(seenOf('aaaaa1', from('write_proof'), PROVADA), { results: new Map<string, Result>([['prove', { step: 'prove', verdict: 'passed', summary: '', data: {} }], ['review', { step: 'review', verdict: 'defect', summary: 'um resumo', data: 'x' }]]) });
  assert.equal(volta(dataX), 'Voltou: um resumo');
  const quadro = board([seenOf('aaaaa1', from('write_proof'), sem), seenOf('aaaaa2', from('write_proof'), [...PRIMEIRA, proved([FALHOU], 'failed'), started('plan')])], AT);
  assert.deepEqual(quadro.cards.map(({ run, back }) => [run, back]), [['aaaaa1', 'Voltou: um resumo'], ['aaaaa2', 'Voltou: C2: esperado 4,5, veio 4,1']]);
});

function volta(seen: Seen): string | undefined {
  return board([seen], AT).cards[0]!.back;
}

test('quadro, critério 25: linha 2 — depois de failed, uma tentativa seguinte que passa, é inconclusiva ou não roda tira o motivo', () => {
  const primeira = [...PRIMEIRA, proved([FALHOU], 'failed'), started('plan')];
  assert.equal(voltaDe(primeira), 'Voltou: C2: esperado 4,5, veio 4,1', 'antes, a volta aparece');
  const segunda = (verdict: string, cases: unknown[]): EventBody[] => [finished('plan', 'planned'), visita('implement', 2), finished('implement', 'done'), visita('prove', 2, { tree: 't2' }), proved(cases, verdict)];
  assert.equal(voltaDe([...primeira, ...segunda('passed', [PASSOU])]), undefined);
  assert.equal(voltaDe([...primeira, ...segunda('inconclusive', [{ case: 'C1', outcome: 'inconclusive' }])]), undefined);
  assert.equal(voltaDe([...primeira, ...segunda('environment', [{ case: 'C1', outcome: 'environment', detail: 'x' }])]), undefined);
});

const REVISAO_VOLTA: Flow = { ...EXEMPLO, steps: { ...EXEMPLO.steps, review: { kind: 'agent', role: 'reviewer', max_same_failure: 2, next: { clean: 'plan', skipped: 'plan', defect: 'plan', repeated: 'ask_review' } } } };

for (const verdict of ['clean', 'skipped']) {
  test(`quadro, critério 25: linha 2 — depois de defect, uma revisão seguinte com ${verdict} tira o motivo, e a coluna é code`, () => {
    const after = [...PROVADA, revisado([ACHADO]), started('plan'), finished('plan', 'planned'), visita('implement', 2), finished('implement', 'done'), visita('prove', 2, { tree: 't2' }), proved([PASSOU], 'passed'), visita('review', 2), revisado([], verdict, '')];
    const card = board([seenOf('aaaaa1', REVISAO_VOLTA, after, WITH_EVIDENCE)], AT).cards[0]!;
    assert.equal(card.column, 'code');
    assert.equal('back' in card, false);
    assert.equal(voltaDe([...PROVADA, revisado([ACHADO]), started('plan')], REVISAO_VOLTA), 'Voltou: esperado 10, veio 9', 'antes, a volta aparece');
  });
}

test('quadro, critério 25: linha 2 — implementador que para e devolve ao plano não escreve back, e depois de uma volta da prova mantém o da prova', () => {
  assert.equal(voltaDe([BASE, started('plan'), finished('plan', 'planned'), visita('implement', 1), finished('implement', 'blocked')]), undefined);
  const depois = [...PRIMEIRA, proved([FALHOU], 'failed'), started('plan'), finished('plan', 'planned'), visita('implement', 2), finished('implement', 'blocked'), visita('plan', 3)];
  assert.equal(voltaDe(depois), 'Voltou: C2: esperado 4,5, veio 4,1');
});

test('quadro, critério 25: linha 2 — volta da revisão, depois da prova, depois da revisão: o motivo segue a etapa que voltou por último, e muda com cada uma', () => {
  const p1 = [...PROVADA, revisado([ACHADO]), started('plan')];
  const p2 = [...p1, finished('plan', 'planned'), visita('implement', 2), finished('implement', 'done'), visita('prove', 2, { tree: 't2' })];
  const p3 = [...p2, proved([FALHOU], 'failed'), started('plan')];
  const p4 = [...p3, finished('plan', 'planned'), visita('implement', 3), finished('implement', 'done'), visita('prove', 3, { tree: 't3' })];
  const p5 = [...p4, proved([PASSOU], 'passed'), visita('review', 2)];
  const p6 = [...p5, revisado([{ ...ACHADO, id: 'R2', expected: '11' }])];
  const motivos = [p1, p2, p3, p4, p5, p6].map((bodies) => voltaDe(bodies));
  assert.deepEqual(motivos, [
    'Voltou: esperado 10, veio 9',
    'Voltou: esperado 10, veio 9',
    'Voltou: C2: esperado 4,5, veio 4,1',
    'Voltou: C2: esperado 4,5, veio 4,1',
    'Voltou: esperado 10, veio 9',
    'Voltou: esperado 11, veio 9',
  ]);
});

test('quadro, critério 25: linha 2 — aprovar outra versão do ticket apaga o motivo da prova e o da revisão', () => {
  const APROVADO = ev({ type: 'answered', step: 'approve', verdict: 'approved', text: '' });
  const MUDADO = ev({ type: 'answered', step: 'approve', verdict: 'change_ticket', text: '', ticket: { version: 2, sha256: 'y', found: {} } });
  const prova = [APROVADO, started('write_proof'), PROOF_READY, started('prove_old'), provedOld([PASSOU]), started('plan'), ...attempt(1, [FALHOU], 'failed')];
  assert.equal(voltaDe(prova, from('approve'), TICKET), 'Voltou: C2: esperado 4,5, veio 4,1', 'antes, a volta da prova aparece');
  assert.equal(voltaDe([...prova, MUDADO, APROVADO, started('write_proof')], from('approve'), TICKET), undefined);
  const revisao = [APROVADO, started('write_proof'), PROOF_READY, started('prove_old'), provedOld([PASSOU]), started('plan'), ...attempt(1, [PASSOU], 'passed'), started('review'), revisado([ACHADO]), started('plan')];
  assert.equal(voltaDe(revisao, from('approve'), TICKET), 'Voltou: esperado 10, veio 9', 'antes, a volta da revisão aparece');
  assert.equal(voltaDe([...revisao, MUDADO, APROVADO, started('write_proof')], from('approve'), TICKET), undefined);
});

test('quadro, critério 25: linha 2 — com prove e review renomeados no fluxo, os dois motivos continuam aparecendo', () => {
  const RENAME: Record<string, string> = { prove: 'checar', review: 'revisar' };
  const nome = (name: string): string => RENAME[name] ?? name;
  const RENOMEADO: Flow = {
    ...EXEMPLO,
    steps: Object.fromEntries(Object.entries(EXEMPLO.steps).map(([name, step]) => [nome(name), { ...step, next: Object.fromEntries(Object.entries(step.next).map(([verdict, to]) => [verdict, nome(to)])) }])) as Flow['steps'],
  };
  const provaRenomeada = (verdict: string, cases: unknown[]): EventBody => ev({ type: 'step_finished', step: 'checar', verdict, data: { side: 'new', proof: 1, cases, checks: [] } });
  const revisaoRenomeada = ev({ type: 'step_finished', step: 'revisar', verdict: 'defect', summary: 'um resumo', data: { review: { findings: [ACHADO], notes: [], guards: [] } } });
  const falhou = [BASE, started('implement'), finished('implement', 'done'), started('checar'), provaRenomeada('failed', [FALHOU]), started('plan')];
  assert.equal(voltaDe(falhou, { ...RENOMEADO, start: 'implement' }), 'Voltou: C2: esperado 4,5, veio 4,1');
  const revisou = [BASE, started('implement'), finished('implement', 'done'), started('checar'), provaRenomeada('passed', [PASSOU]), started('revisar'), revisaoRenomeada, started('plan')];
  assert.equal(voltaDe(revisou, { ...RENOMEADO, start: 'implement' }), 'Voltou: esperado 10, veio 9');
});

test('quadro, critério 25: linha 3 — pergunta do plano seguida de asked em ask_work tira o motivo, e antes ele existia', () => {
  const parada = [...PRIMEIRA, proved([FALHOU], 'failed'), started('plan')];
  assert.equal(voltaDe(parada), 'Voltou: C2: esperado 4,5, veio 4,1', 'antes, a execução tinha o motivo');
  const asked = ev({ type: 'asked', step: 'ask_work', question: 'q', options: [] });
  const card = board([seenOf('aaaaa1', from('write_proof'), [...parada, finished('plan', 'product_question'), asked])], AT).cards[0]!;
  assert.equal(card.column, 'you');
  assert.equal('back' in card, false);
});

test('quadro, critério 25: linha 3 — entregue tira o motivo, e antes ele existia', () => {
  const parada = [...PRIMEIRA, proved([FALHOU], 'failed'), started('plan')];
  assert.equal(voltaDe(parada), 'Voltou: C2: esperado 4,5, veio 4,1', 'antes, a execução tinha o motivo');
  const card = board([seenOf('aaaaa1', from('write_proof'), [...parada, ev({ type: 'ended', state: 'delivered' })])], AT).cards[0]!;
  assert.equal(card.column, 'delivered');
  assert.equal('back' in card, false);
});

test('quadro, critério 25: linha 3 — no passo de entrega o motivo some, e antes de ele começar, começado e com conflito também', () => {
  const revisada = [...PROVADA, revisado([ACHADO]), ev({ type: 'asked', step: 'ask_review', question: 'q', options: [] }), ev({ type: 'answered', step: 'ask_review', verdict: 'deliver', text: '' })];
  assert.equal(voltaDe([...PROVADA, revisado([ACHADO])]), 'Voltou: esperado 10, veio 9', 'antes, a execução tinha o motivo');
  const pendente = board([seenOf('aaaaa1', from('write_proof'), revisada)], AT).cards[0]!;
  assert.equal(pendente.column, 'check');
  assert.equal('back' in pendente, false);
  const comecada = board([seenOf('aaaaa1', from('write_proof'), [...revisada, started('deliver')])], AT).cards[0]!;
  assert.equal(comecada.column, 'check');
  assert.equal('back' in comecada, false);
  const conflito = board([seenOf('aaaaa1', from('write_proof'), [...revisada, started('deliver'), finished('deliver', 'conflict')])], AT).cards[0]!;
  assert.equal(conflito.column, 'check', 'o último trabalho é a entrega');
  assert.equal('back' in conflito, false);
});

test('quadro, critério 25: linha 3 — uma fila de vaga de agente depois da volta segue com o motivo, na coluna queue', () => {
  const card = board([seenOf('aaaaa1', from('write_proof'), [...PROVADA, revisado([ACHADO]), QUEUED_AGENT])], AT).cards[0]!;
  assert.equal(card.column, 'queue');
  assert.equal(card.back, 'Voltou: esperado 10, veio 9');
});

// Critério 26: o pé do cartão, com o tempo e o gasto escritos à mão, como o `status` os daria.
const timesOf = (seconds: number, atLeast = false): Times => ({
  stages: [{ name: 'plan', kind: 'step', visits: 1, seconds, ...(atLeast ? { at_least: true } : {}) }],
  total: seconds,
  waiting: 0,
});
const SPENT = { usd: '0,22', incomplete: false };
const planning = (rest: Partial<Seen>): Seen => seenOf('aaaaa1', from('plan'), [BASE, started('plan')], rest);
const footOfSeen = (seen: Seen): string | undefined => board([seen], AT).cards[0]!.foot;

test('quadro, critério 26: tempo e gasto viram o pé do cartão, com o tempo em minutos', () => {
  assert.equal(footOfSeen(planning({ times: timesOf(360), spent: SPENT })), '6 min · US$ 0,22');
});

test('quadro, critério 26: o tempo sai em minutos para baixo, sem os segundos', () => {
  const cases: [number, string][] = [
    [0, 'menos de 1 min'],
    [59, 'menos de 1 min'],
    [60, '1 min'],
    [119, '1 min'],
    [3599, '59 min'],
    [3600, '1 h'],
    [3720, '1 h 2 min'],
    [7200, '2 h'],
  ];
  for (const [seconds, text] of cases) assert.equal(footOfSeen(planning({ times: timesOf(seconds) })), text, `${seconds} s`);
});

test('quadro, critério 26: gasto incompleto vira ao menos, e sem gasto gravado sai só o tempo', () => {
  assert.equal(footOfSeen(planning({ times: timesOf(360), spent: { usd: '0,22', incomplete: true } })), '6 min · ao menos US$ 0,22');
  assert.equal(footOfSeen(planning({ times: timesOf(360) })), '6 min');
});

test('quadro, critério 26: uma etapa incompleta vira ao menos no tempo, e o gasto segue o seu próprio ao menos', () => {
  assert.equal(footOfSeen(planning({ times: timesOf(360, true), spent: SPENT })), 'ao menos 6 min · US$ 0,22');
  assert.equal(footOfSeen(planning({ times: timesOf(360, true), spent: { usd: '0,22', incomplete: true } })), 'ao menos 6 min · ao menos US$ 0,22');
  assert.equal(footOfSeen(planning({ times: timesOf(59, true) })), 'menos de 1 min');
  assert.equal(footOfSeen(planning({ times: timesOf(60, true) })), 'ao menos 1 min');
});

test('quadro, critério 26: sem pé em você, mesmo com tempo e gasto, e sem pé quando não há etapa', () => {
  const data = { times: timesOf(360), spent: SPENT };
  const question = seenOf('aaaaa2', from('approve'), [{ type: 'asked', step: 'approve', question: 'q', options: [] }], data);
  const failure = seenOf('aaaaa3', from('plan'), [BASE, started('plan'), { type: 'failed', step: 'plan', reason: 'x', detail: 'y' }], data);
  for (const seen of [question, failure]) {
    const card = board([seen], AT).cards[0]!;
    assert.equal(card.column, 'you');
    assert.equal('foot' in card, false);
  }
  assert.equal('foot' in board([planning({ times: { stages: [], total: 0, waiting: 0 }, spent: SPENT })], AT).cards[0]!, false, 'sem etapa, não há pé');
  assert.equal('foot' in board([planning({ spent: SPENT })], AT).cards[0]!, false, 'sem tempo lido, não há pé');
});

test('quadro, critério 26: os mesmos dados têm pé numa execução em andamento e numa entrega', () => {
  const data = { times: timesOf(360), spent: SPENT };
  assert.equal(footOfSeen(planning(data)), '6 min · US$ 0,22');
  const entregue = board([{ ...delivered('aaaaa2', accepted(3)), ...data }], SHOWN).cards[0]!;
  assert.equal(entregue.column, 'delivered');
  assert.equal(entregue.foot, '6 min · US$ 0,22');
});

test('quadro, critério 26: só tem pé quem vira cartão fora de você: em andamento e entrega recente sim, e o resto não', () => {
  const data = { times: timesOf(360), spent: SPENT };
  const cancelled = seenOf('aaaaa4', from('plan'), [{ type: 'ended', state: 'cancelled' }]);
  const unreadable: Seen = { run: 'aaaaa5', title: 'T aaaaa5', hasEvidence: false };
  assert.equal(hasFoot(planning(data), AT), true);
  assert.equal(hasFoot(delivered('aaaaa2', accepted(3)), SHOWN), true);
  assert.equal(hasFoot(seenOf('aaaaa3', from('approve'), [{ type: 'asked', step: 'approve', question: 'q', options: [] }], data), AT), false, 'pergunta');
  assert.equal(hasFoot({ ...cancelled, ...data }, AT), false, 'cancelada');
  assert.equal(hasFoot(unreadable, AT), false, 'ilegível');
  assert.equal(hasFoot(delivered('aaaaa6', accepted(3)), THIRTY_DAYS), false, 'entrega aceita antiga');
});

// Critério 29: o que a pergunta ou o limite espera da pessoa, no cartão de `you`.
const ASK = (step: string, question = 'q'): EventBody => ev({ type: 'asked', step, question, options: [] });
const PAUSE = (step: string, reason: string): EventBody => ev({ type: 'paused', step, reason, detail: 'd' });
const RESUMED = (step: string, reason: string): EventBody => ev({ type: 'resumed', step, reason });
const LIMITS = { usd: '5,00', minutes: 45 };
/** A espera sem `since` e `ago`: os dois campos têm testes próprios, do critério 30; as outras chaves seguem conferidas. */
const semHora = (wait: Card['wait']): Card['wait'] => {
  if (wait === undefined) return undefined;
  const { since, ago, ...rest } = wait;
  return rest;
};
const waitOf29 = (seen: Seen, at = AT): Card['wait'] => semHora(board([seen], at).cards[0]!.wait);
/** O mesmo fluxo de exemplo, com um passo trocado de nome em todo o fluxo: a chave, o `start` e cada `next`. */
function renamed(flow: Flow, old: string, name: string): Flow {
  const swap = (key: string): string => (key === old ? name : key);
  const steps = Object.fromEntries(
    Object.entries(flow.steps).map(([key, step]) => [swap(key), { ...step, next: Object.fromEntries(Object.entries(step.next).map(([k, v]) => [k, swap(v)])) } as Step]),
  );
  return { ...flow, start: swap(flow.start), steps };
}
const AT_DAY = new Date(2030, 0, 2, 1, 0).toISOString();
const RESET = new Date(2030, 0, 2, 3, 4).toISOString();

test('quadro, critério 29: aprovação diz quantos casos o ticket tem, e sem contagem diz só que está pronto', () => {
  const aprova = (cases?: number): Seen => seenOf('aaaaa1', from('approve'), [ASK('approve', 'Aprova?')], cases === undefined ? {} : { cases });
  assert.deepEqual(waitOf29(aprova(2)), { question: 'O ticket está pronto, com 2 casos. Aprova?' });
  assert.deepEqual(waitOf29(aprova(1)), { question: 'O ticket está pronto, com 1 caso. Aprova?' });
  assert.deepEqual(waitOf29(aprova(0)), { question: 'O ticket está pronto. Aprova?' });
  assert.deepEqual(waitOf29(aprova()), { question: 'O ticket está pronto. Aprova?' });
  assert.equal('why' in waitOf29(aprova(2))!, false, 'aprovação não tem motivo');
});

test('quadro, critério 29: outro passo de pessoa diz a pergunta do fluxo, e o resumo do último trabalho como motivo', () => {
  const pede = (summary?: string): Seen => seenOf('aaaaa1', from('implement'), [
    BASE, started('implement'), ev({ type: 'step_finished', step: 'implement', verdict: 'contradiction', ...(summary === undefined ? {} : { summary }) }), ASK('ask_work'),
  ]);
  assert.deepEqual(waitOf29(pede('um resumo')), { question: 'Como seguir?', why: 'um resumo' });
  assert.deepEqual(waitOf29(pede()), { question: 'Como seguir?' }, 'sem resumo, sem motivo');
  assert.deepEqual(waitOf29(pede(' \n\t ')), { question: 'Como seguir?' }, 'resumo só de espaços e quebras conta como sem resumo');
  assert.deepEqual(waitOf29(pede('linha um\n\u202ea')), { question: 'Como seguir?', why: 'linha um <U+202E>a' }, 'quebra vira espaço, e o controle sai escrito');
});

test('quadro, critério 29: tempo diz o que libera em minutos, com vírgula quando tem fração', () => {
  const para = (reason: string, limits?: Seen['limits']): Seen => seenOf('aaaaa1', from('plan'), [BASE, started('plan'), PAUSE('plan', reason)], limits === undefined ? {} : { limits });
  assert.deepEqual(waitOf29(para('time_limit', { usd: '5,00', minutes: 45 })), { question: 'O tempo acabou no meio de Planejar. Continuo?', why: 'Continuar libera mais 45 min.' });
  assert.deepEqual(waitOf29(para('time_limit', { usd: '5,00', minutes: 7.5 })), { question: 'O tempo acabou no meio de Planejar. Continuo?', why: 'Continuar libera mais 7,5 min.' });
  assert.deepEqual(waitOf29(para('cost_limit', LIMITS)), { question: 'O limite de gasto acabou no meio de Planejar. Continuo?', why: 'Continuar libera mais US$ 5,00.' });
  assert.deepEqual(waitOf29(para('time_limit')), { question: 'O tempo acabou no meio de Planejar. Continuo?' }, 'sem limite lido, sem motivo');
  assert.deepEqual(waitOf29(para('cost_limit')), { question: 'O limite de gasto acabou no meio de Planejar. Continuo?' }, 'sem limite lido, sem motivo');
});

test('issue 114, parte 3, critério 6: só o limite que existe explica o que continuar libera', () => {
  const para = (reason: string, limits: Seen['limits']): Seen => seenOf('aaaaa1', from('plan'), [BASE, started('plan'), PAUSE('plan', reason)], { limits });
  assert.deepEqual(waitOf29(para('cost_limit', { usd: '5,00' })), { question: 'O limite de gasto acabou no meio de Planejar. Continuo?', why: 'Continuar libera mais US$ 5,00.' });
  assert.deepEqual(waitOf29(para('time_limit', { minutes: 45 })), { question: 'O tempo acabou no meio de Planejar. Continuo?', why: 'Continuar libera mais 45 min.' });
  assert.deepEqual(waitOf29(para('cost_limit', { minutes: 45 })), { question: 'O limite de gasto acabou no meio de Planejar. Continuo?' }, 'sem limite de gasto, sem motivo');
  assert.deepEqual(waitOf29(para('time_limit', { usd: '5,00' })), { question: 'O tempo acabou no meio de Planejar. Continuo?' }, 'sem limite de tempo, sem motivo');
  assert.deepEqual(waitOf29(para('cost_limit', {})), { question: 'O limite de gasto acabou no meio de Planejar. Continuo?' });
  assert.deepEqual(waitOf29(para('time_limit', {})), { question: 'O tempo acabou no meio de Planejar. Continuo?' });
});

test('quadro, critério 29: limite do plano diz a volta no mesmo dia, em outro dia, ou em outro mês, e sem data não diz nada', () => {
  const para = (resetsAt?: string): Seen => seenOf('aaaaa1', from('plan'), [BASE, started('plan'), ev({ type: 'paused', step: 'plan', reason: 'usage_limit', detail: 'd', ...(resetsAt === undefined ? {} : { resets_at: resetsAt }) })]);
  const question = 'O limite do seu plano acabou no meio de Planejar. Continuo?';
  assert.deepEqual(waitOf29(para(RESET), AT_DAY), { question, why: 'O limite volta às 03:04.' });
  assert.deepEqual(waitOf29(para(RESET), new Date(2030, 0, 1, 12, 0).toISOString()), { question, why: 'O limite volta em 02/01, às 03:04.' });
  assert.deepEqual(waitOf29(para(new Date(2030, 1, 2, 3, 4).toISOString()), AT_DAY), { question, why: 'O limite volta em 02/02, às 03:04.' });
  assert.deepEqual(waitOf29(para()), { question }, 'sem resets_at, sem motivo');
  assert.deepEqual(waitOf29(para('amanhã'), AT_DAY), { question }, 'um resets_at que não é data, sem motivo');
});

test('quadro, critério 29: créditos pagos diz a pergunta, e nunca tem motivo', () => {
  const pago = seenOf('aaaaa1', from('plan'), [BASE, started('plan'), PAUSE('plan', 'paid_credits')], { limits: LIMITS });
  const wait = waitOf29(pago)!;
  assert.deepEqual(wait, { question: 'O limite do plano acabou, e o agente passou a usar créditos pagos. Continuo?' });
  assert.equal('why' in wait, false);
});

test('issue 171, parte D, critério 3: a cota gratuita que acaba no meio da etapa pergunta por ela, e diz a hora da volta', () => {
  const parada = (resetsAt?: string): Seen => seenOf('aaaaa1', from('implement'), [
    BASE, started('implement'), ev({ type: 'paused', step: 'implement', reason: 'free_limit', detail: 'd', ...(resetsAt === undefined ? {} : { resets_at: resetsAt }) }),
  ]);
  assert.deepEqual(waitOf29(parada(RESET), AT_DAY), { question: 'A cota gratuita do opencode acabou no meio de Implementar. Continuo?', why: 'O limite volta às 03:04.' });
  assert.deepEqual(waitOf29(parada(RESET), new Date(2030, 0, 1, 12, 0).toISOString()), { question: 'A cota gratuita do opencode acabou no meio de Implementar. Continuo?', why: 'O limite volta em 02/01, às 03:04.' });
});

test('issue 171, parte D, critério 3: antes de a etapa começar, a cota gratuita diz antes', () => {
  const antes = seenOf('aaaaa1', from('implement'), [
    BASE, ev({ type: 'paused', step: 'implement', reason: 'free_limit', detail: 'd', resets_at: RESET }),
  ]);
  assert.deepEqual(waitOf29(antes, AT_DAY), { question: 'A cota gratuita do opencode acabou antes de Implementar. Continuo?', why: 'O limite volta às 03:04.' });
});

test('issue 171, parte D, critério 3: sem hora, ou com uma que não é data, a cota gratuita não tem why', () => {
  const parada = (resetsAt?: string): Seen => seenOf('aaaaa1', from('implement'), [
    BASE, started('implement'), ev({ type: 'paused', step: 'implement', reason: 'free_limit', detail: 'd', ...(resetsAt === undefined ? {} : { resets_at: resetsAt }) }),
  ]);
  const question = 'A cota gratuita do opencode acabou no meio de Implementar. Continuo?';
  assert.deepEqual(waitOf29(parada(), AT_DAY), { question }, 'sem resets_at, sem motivo');
  assert.deepEqual(waitOf29(parada('amanhã'), AT_DAY), { question }, 'um resets_at que não é data, sem motivo');
});

test('issue 171, parte D, critério 4: as outras quatro paradas mantêm a pergunta', () => {
  const perguntas = ['cost_limit', 'time_limit', 'usage_limit', 'paid_credits'].map((reason) =>
    waitOf29(seenOf('aaaaa1', from('plan'), [BASE, started('plan'), PAUSE('plan', reason)], { limits: LIMITS }))!.question);
  assert.deepEqual(perguntas, [
    'O limite de gasto acabou no meio de Planejar. Continuo?',
    'O tempo acabou no meio de Planejar. Continuo?',
    'O limite do seu plano acabou no meio de Planejar. Continuo?',
    'O limite do plano acabou, e o agente passou a usar créditos pagos. Continuo?',
  ]);
});

test('quadro, critério 29: antes do passo começar diz antes, e depois de resumido e de outra parada diz no meio com o limite inteiro', () => {
  const antes = seenOf('aaaaa1', from('plan'), [BASE, PAUSE('plan', 'cost_limit')], { limits: LIMITS });
  assert.deepEqual(waitOf29(antes), { question: 'O limite de gasto acabou antes de Planejar. Continuo?', why: 'Continuar libera mais US$ 5,00.' });
  const outra = seenOf('aaaaa2', from('plan'), [BASE, started('plan'), PAUSE('plan', 'cost_limit'), RESUMED('plan', 'cost_limit'), PAUSE('plan', 'time_limit')], { limits: LIMITS });
  assert.equal(outra.state!.grants.usd, 1, 'o primeiro limite já foi liberado');
  assert.deepEqual(waitOf29(outra), { question: 'O tempo acabou no meio de Planejar. Continuo?', why: 'Continuar libera mais 45 min.' }, 'o limite é o inteiro, sem somar');
});

test('quadro, critério 29: cada etapa aparece pelo papel ou pela prova, e nunca pelo nome do passo', () => {
  const etapas: [string, string][] = [
    ['write_proof', 'Escrever a prova'],
    ['prove_old', 'Provar o código de hoje'],
    ['plan', 'Planejar'],
    ['implement', 'Implementar'],
    ['prove', 'Provar a mudança'],
    ['review', 'Revisar'],
    ['deliver', 'Entregar'],
  ];
  for (const [step, stage] of etapas) {
    const parada = seenOf('aaaaa1', from(step), [BASE, started(step), PAUSE(step, 'cost_limit')], { limits: LIMITS });
    assert.equal(waitOf29(parada)!.question, `O limite de gasto acabou no meio de ${stage}. Continuo?`, step);
  }
  const renomeado = seenOf('aaaaa1', renamed(from('implement'), 'implement', 'revisar'), [BASE, started('revisar'), PAUSE('revisar', 'cost_limit')]);
  assert.equal(waitOf29(renomeado)!.question, 'O limite de gasto acabou no meio de Implementar. Continuo?', 'o papel manda, não o nome');
  const script = seenOf('aaaaa2', LINT_ONLY, [started('lint'), PAUSE('lint', 'cost_limit')]);
  assert.equal(waitOf29(script)!.question, 'O limite de gasto acabou no meio de lint. Continuo?', 'um script sem papel usa o nome');
  const pessoa = seenOf('aaaaa3', from('ask_work'), [started('ask_work'), PAUSE('ask_work', 'cost_limit')]);
  assert.equal(waitOf29(pessoa)!.question, 'O limite de gasto acabou no meio de ask_work. Continuo?', 'um passo de pessoa usa o nome');
  const quebrado = seenOf('aaaaa4', renamed(LINT_ONLY, 'lint', 'pla\nn'), [started('pla\nn'), PAUSE('pla\nn', 'cost_limit')]);
  assert.equal(waitOf29(quebrado)!.question, 'O limite de gasto acabou no meio de pla n. Continuo?', 'o nome com quebra sai numa linha só');
});

test('quadro, critério 29: sem `wait` fora de você; em você, a parada sem regra própria tem a pergunta de motivo desconhecido, e a espera presa tem a sua', () => {
  const fora: Seen[] = [
    planning({ limits: LIMITS, queued: 'agent' } as Partial<Seen>),
    patch(planning({}), { status: 'waiting', reason: 'dependency' }),
    patch(seenOf('aaaaa2', from('plan'), [BASE, started('plan')]), { status: 'waiting', reason: 'dependency' }),
    seenOf('aaaaa3', from('plan'), [BASE, started('plan'), ev({ type: 'ended', state: 'delivered' })]),
    seenOf('aaaaa5', from('plan'), [BASE, started('plan'), ev({ type: 'step_started', step: 'plan', visit: 1, interrupted: true })]),
    patch(seenOf('aaaaa6', from('plan'), [BASE, started('plan')]), { status: 'running', queued: 'agent' }),
  ];
  for (const seen of fora) assert.equal('wait' in board([seen], AT).cards[0]!, false, seen.run);
  const falhou = { ...seenOf('aaaaa4', from('plan'), [BASE, started('plan'), ev({ type: 'failed', step: 'plan', reason: 'x', detail: 'y' })], { limits: LIMITS }), failedStep: 'plan' };
  assert.deepEqual(waitOf29(falhou), { question: 'A execução falhou em Planejar.', why: 'y' }, 'uma falha tem a sua espera');
  const estranho = seenOf('aaaaa9', from('plan'), [BASE, started('plan'), PAUSE('plan', 'estranho')], { limits: LIMITS });
  const card = board([estranho], AT).cards[0]!;
  assert.equal(card.column, 'you');
  assert.deepEqual(semHora(card.wait), { question: 'A execução parou por um motivo que esta janela não conhece.', why: 'estranho' }, 'um motivo desconhecido tem a pergunta, com o motivo gravado');
  const presa = patch(seenOf('aaaaa10', from('plan'), [BASE, started('plan')]), { status: 'waiting', reason: 'dependency' });
  assert.deepEqual(waitOf29({ ...presa, awaited: ['falta'] }), { question: 'A espera por outra execução precisa de você.', why: 'falta' }, 'espera presa tem a sua pergunta');
  const estado = patch(seenOf('aaaaa7', from('plan'), [BASE, started('plan')]), { status: 'weird' as RunState['status'] });
  assert.deepEqual(waitOf29(estado), { question: 'A execução parou por um motivo que esta janela não conhece.' }, 'estado que não se conhece, sem motivo');
  assert.deepEqual(waitOf29({ run: 'aaaaa8', title: 'T aaaaa8', hasEvidence: false }), { question: 'Não consigo ler esta execução.' }, 'execução sem fluxo nem estado');
});

test('quadro, critério 29: um fluxo com pergunta que não é texto não derruba o quadro, e cai no motivo desconhecido; o cartão vizinho mantém a sua pergunta', () => {
  const ruim: Flow = { ...from('ask_work'), steps: { ...EXEMPLO.steps, ask_work: { ...EXEMPLO.steps.ask_work!, question: 5 } as unknown as Step } };
  const cards = board([seenOf('aaaaa1', ruim, [ASK('ask_work')]), seenOf('aaaaa2', from('ask_work'), [ASK('ask_work')])], AT).cards;
  assert.equal(cards.length, 2);
  assert.equal(cards[0]!.column, 'you');
  assert.deepEqual(semHora(cards[0]!.wait), { question: 'A execução parou por um motivo que esta janela não conhece.' }, 'sem pergunta, o motivo desconhecido, sem motivo gravado');
  assert.deepEqual(semHora(cards[1]!.wait), { question: 'Como seguir?' });
});

// Critério 29: a queda e a falha. Uma queda diz a pergunta e o lugar em que caiu; uma falha, a etapa gravada e o detalhe.
const QUEDA = 'A execução parou sem terminar. Retomo?';
/** Uma execução que caiu: o condutor morreu, e o quadro a vê como falhada por interrupção. */
const caiu = (seen: Seen): Seen => patch(seen, { status: 'failed', reason: 'interrupted', detail: 'o condutor morreu' });
const quedaDe = (seen: Seen): Card['wait'] => waitOf29(caiu(seen));
/** Uma execução falhada por outro motivo, com o passo gravado no último `failed`, e o detalhe trocado quando o caso diz. */
const falhada = (seen: Seen, failedStep: string | undefined, changes: Partial<RunState> = {}): Seen => ({
  ...patch(seen, { status: 'failed', reason: 'x', detail: 'y', ...changes }),
  ...(failedStep === undefined ? {} : { failedStep }),
});

test('quadro, critério 29: queda com o passo começado diz no meio, com a etapa', () => {
  assert.deepEqual(quedaDe(planning({})), { question: QUEDA, why: 'O Ovenbird caiu no meio de Planejar.' });
});

test('quadro, critério 29: queda com a base gravada e a evidência inteira, antes do passo, diz antes', () => {
  assert.deepEqual(quedaDe(seenOf('aaaaa1', from('plan'), [BASE], { hasEvidence: true })), { question: QUEDA, why: 'O Ovenbird caiu antes de Planejar.' });
});

test('quadro, critério 29: queda antes da entrega, sem passo começado, diz antes de Entregar', () => {
  assert.deepEqual(quedaDe(seenOf('aaaaa1', from('deliver'), [BASE])), { question: QUEDA, why: 'O Ovenbird caiu antes de Entregar.' });
});

test('quadro, critério 29: queda na escrita da prova sem base diz os testes do projeto, e com a evidência faltando também', () => {
  assert.deepEqual(quedaDe(seenOf('aaaaa1', from('write_proof'), [])), { question: QUEDA, why: 'O Ovenbird caiu no meio dos testes do projeto.' });
  assert.deepEqual(quedaDe(seenOf('aaaaa2', from('plan'), [BASE])), { question: QUEDA, why: 'O Ovenbird caiu no meio dos testes do projeto.' }, 'base sem evidência inteira');
});

test('quadro, critério 29: queda esperando uma vaga diz antes da etapa, e nunca os testes do projeto', () => {
  assert.deepEqual(quedaDe(patch(seenOf('aaaaa1', from('write_proof'), []), { queued: 'agent' })), { question: QUEDA, why: 'O Ovenbird caiu antes de Escrever a prova.' });
  assert.deepEqual(quedaDe(seenOf('aaaaa2', from('write_proof'), [WAITING])), { question: QUEDA, why: 'O Ovenbird caiu antes de Escrever a prova.' }, 'esperando outra execução');
  assert.deepEqual(quedaDe(patch(planning({}), { queued: 'agent' })), { question: QUEDA, why: 'O Ovenbird caiu antes de Planejar.' }, 'começado, mas na fila');
});

test('quadro, critério 29: queda depois do fim do fluxo, sem o fim gravado, diz ao terminar', () => {
  assert.deepEqual(quedaDe(patch(planning({}), { current: 'delivered' })), { question: QUEDA, why: 'O Ovenbird caiu ao terminar.' });
});

test('quadro, critério 29: queda com o implementador renomeado para revisar diz a etapa de Implementar', () => {
  assert.deepEqual(quedaDe(seenOf('aaaaa1', renamed(from('implement'), 'implement', 'revisar'), [BASE, started('revisar')])), { question: QUEDA, why: 'O Ovenbird caiu no meio de Implementar.' });
});

test('quadro, critério 29: queda sem o lugar lido só tem a pergunta, e o cartão segue em você', () => {
  const seen = caiu(seenOf('aaaaa1', from('plan'), [ev({ type: 'baseline', evidence: 'x' })], { hasEvidence: true }));
  const card = board([seen], AT).cards[0]!;
  assert.equal(card.column, 'you');
  assert.deepEqual(semHora(card.wait), { question: QUEDA }, 'sem lugar, sem motivo');
  assert.equal('why' in card.wait!, false);
});

test('quadro, critério 29: os testes do projeto que já falham e os que não rodam dizem a sua frase, com ou sem etapa', () => {
  const testes = (reason: string): Seen => seenOf('aaaaa1', from('write_proof'), [ev({ type: 'failed', step: 'write_proof', reason, detail: 'd' })]);
  assert.deepEqual(waitOf29(testes('checks_failing')), { question: 'Os testes do projeto já falham antes da mudança.', why: 'd' });
  assert.deepEqual(waitOf29({ ...testes('checks_failing'), failedStep: 'write_proof' }), { question: 'Os testes do projeto já falham antes da mudança.', why: 'd' }, 'com etapa, a frase não muda');
  assert.deepEqual(waitOf29(testes('checks_broken')), { question: 'Não consegui rodar os testes do projeto.', why: 'd' });
  assert.deepEqual(waitOf29({ ...testes('checks_broken'), failedStep: 'write_proof' }), { question: 'Não consegui rodar os testes do projeto.', why: 'd' }, 'com etapa, a frase não muda');
});

test('quadro, critério 29: falha no passo começado diz em, e no passo que não começou diz antes', () => {
  const emPlan = { ...seenOf('aaaaa1', from('plan'), [BASE, started('plan'), ev({ type: 'failed', step: 'plan', reason: 'x', detail: 'y' })]), failedStep: 'plan' };
  assert.deepEqual(waitOf29(emPlan), { question: 'A execução falhou em Planejar.', why: 'y' });
  const antesDePlan = { ...seenOf('aaaaa2', from('plan'), [BASE, ev({ type: 'failed', step: 'plan', reason: 'x', detail: 'y' })]), failedStep: 'plan' };
  assert.deepEqual(waitOf29(antesDePlan), { question: 'A execução falhou antes de Planejar.', why: 'y' });
});

test('quadro, critério 29: falha no passo gravado, diferente do atual, diz a etapa dele e em', () => {
  assert.deepEqual(waitOf29(falhada(planning({}), 'deliver')), { question: 'A execução falhou em Entregar.', why: 'y' });
  assert.deepEqual(waitOf29(falhada(planning({}), 'deliver', { started: false })), { question: 'A execução falhou em Entregar.', why: 'y' }, 'o passo atual, que não começou, não é o que falhou');
});

test('quadro, critério 29: falha gravada no fim do fluxo, ou num nome que o fluxo não tem, diz ao terminar', () => {
  assert.deepEqual(waitOf29(falhada(planning({}), 'delivered')), { question: 'A execução falhou ao terminar.', why: 'y' });
  assert.deepEqual(waitOf29(falhada(planning({}), 'nao_existe')), { question: 'A execução falhou ao terminar.', why: 'y' });
});

test('quadro, critério 29: falha por mudança depois da prova diz em, e nunca antes, mesmo com o passo da prova começado', () => {
  const emEntrega = falhada(seenOf('aaaaa1', from('deliver'), [BASE, started('deliver')]), 'deliver', { reason: 'changed_after_proof', current: 'prove', started: false });
  assert.deepEqual(waitOf29(emEntrega), { question: 'A execução falhou em Entregar.', why: 'y' });
  const naProva = seenOf('aaaaa2', from('prove'), [BASE, started('prove'), ev({ type: 'failed', step: 'prove', reason: 'changed_after_proof', detail: 'y' })]);
  assert.deepEqual(waitOf29({ ...naProva, failedStep: 'prove' }), { question: 'A execução falhou em Provar a mudança.', why: 'y' }, 'a volta põe o passo atual sem começar');
});

test('quadro, critério 29: falha sem o passo gravado cai no motivo desconhecido, com o motivo gravado', () => {
  const card = board([falhada(planning({}), undefined)], AT).cards[0]!;
  assert.equal(card.column, 'you');
  assert.deepEqual(semHora(card.wait), { question: 'A execução parou por um motivo que esta janela não conhece.', why: 'x' }, 'sem etapa, a pergunta de motivo desconhecido');
});

test('quadro, critério 29: falha com detalhe vazio, ou só de espaços e quebras, não tem motivo', () => {
  assert.deepEqual(waitOf29(falhada(planning({}), 'plan', { detail: '' })), { question: 'A execução falhou em Planejar.' });
  assert.deepEqual(waitOf29(falhada(planning({}), 'plan', { detail: ' \n\t ' })), { question: 'A execução falhou em Planejar.' });
  assert.equal('why' in waitOf29(falhada(planning({}), 'plan', { detail: '' }))!, false);
});

test('quadro, critério 29: falha com quebra de linha e controle no detalhe sai numa linha, com o controle escrito', () => {
  assert.deepEqual(waitOf29(falhada(planning({}), 'plan', { detail: 'linha um\n\u202ea' })), { question: 'A execução falhou em Planejar.', why: 'linha um <U+202E>a' });
});

// Critério 29: o que prende uma execução em `you`, e por que ela não se lê. Função pura, com datas fixas.
const FILA = 'A fila parou: machine.json tem um erro.';
const ERRO_MACHINE = 'machine.json: não é um JSON válido: x';
const DESCONHECIDO = 'A execução parou por um motivo que esta janela não conhece.';
const ESPERA = 'A espera por outra execução precisa de você.';
const LEITURA = 'Não consigo ler esta execução.';
const ANDA = 'Esta execução anda, mas a janela não consegue lê-la. Atualize o Ovenbird e abra de novo.';
/** Uma execução na fila de uma vaga, em `write_proof` sem começar: o `machine.json` e a vaga vêm de `rest`. */
const presa = (slot: string, rest: Partial<Seen> = {}): Seen => ({ ...patch(seenOf('aaaaa1', from('write_proof'), []), { queued: slot as RunState['queued'] }), ...rest });
/** Uma execução que não pode ser lida, com o erro da leitura. */
const ilegivel = (rest: Partial<Seen> = {}): Seen => ({ run: 'aaaaa1', title: 'T aaaaa1', hasEvidence: false, problem: 'linha 1 de events.jsonl é ilegível', ...rest });

test('quadro, critério 29, linha 1: fila presa por machine.json inválido diz a pergunta e o erro, em vaga de agente e de prova', () => {
  assert.deepEqual(waitOf29(presa('agent', { hasBadMachine: true, machineProblem: ERRO_MACHINE })), { question: FILA, why: ERRO_MACHINE });
  assert.deepEqual(waitOf29(presa('proof', { hasBadMachine: true, machineProblem: ERRO_MACHINE })), { question: FILA, why: ERRO_MACHINE });
});

test('quadro, critério 29, linha 1: fila presa sem o erro, ou com ele só de espaços e quebras, sai só com a pergunta', () => {
  assert.deepEqual(waitOf29(presa('agent', { hasBadMachine: true })), { question: FILA });
  assert.deepEqual(waitOf29(presa('agent', { hasBadMachine: true, machineProblem: ' \n\t ' })), { question: FILA }, 'texto vazio conta como ausente');
});

test('quadro, critério 29, linha 1: o erro da fila sai numa linha, com a direção do texto escrita pelo código', () => {
  assert.deepEqual(waitOf29(presa('agent', { hasBadMachine: true, machineProblem: 'machine.json:\nx\u202ey' })), { question: FILA, why: 'machine.json: x<U+202E>y' });
});

test('quadro, critério 29, linha 1: vaga que o quadro não conhece, com machine.json inválido, tem a mesma pergunta; com ele bom, cai na regra da parada', () => {
  assert.deepEqual(waitOf29(presa('gpu', { hasBadMachine: true, machineProblem: ERRO_MACHINE })), { question: FILA, why: ERRO_MACHINE });
  assert.deepEqual(waitOf29(presa('gpu', { hasBadMachine: false })), { question: DESCONHECIDO }, 'uma vaga sem regra própria não tem motivo gravado');
});

test('quadro, critério 29, linha 1: com machine.json bom, a vaga de agente fica em fila e sem wait', () => {
  const card = board([presa('agent', { hasBadMachine: false })], AT).cards[0]!;
  assert.equal(card.column, 'queue');
  assert.equal('wait' in card, false, 'fila que anda não tem pergunta');
});

test('quadro, critério 29, linha 1: uma queda numa execução presa na fila segue com a frase da queda', () => {
  assert.deepEqual(waitOf29(caiu(presa('agent', { hasBadMachine: true, machineProblem: ERRO_MACHINE }))), { question: QUEDA, why: 'O Ovenbird caiu antes de Escrever a prova.' });
});

test('quadro, critério 29, linha 2: espera presa diz a pergunta e o primeiro texto que não é nulo', () => {
  const esperando = seenOf('aaaaa4', from('write_proof'), [WAITING]);
  assert.deepEqual(waitOf29({ ...esperando, awaited: [null, 'a execução aaaaa3 foi cancelada', 'outra'] }), { question: ESPERA, why: 'a execução aaaaa3 foi cancelada' });
  assert.deepEqual(waitOf29({ ...esperando, awaited: [' \n ', 'outra'] }), { question: ESPERA, why: 'outra' }, 'um texto vazio conta como ausente, e vale o próximo');
  assert.deepEqual(waitOf29({ ...esperando, awaited: [' \n '] }), { question: ESPERA }, 'só texto vazio, sem motivo');
  assert.deepEqual(waitOf29({ ...esperando, awaited: ['linha um\n\u202eb'] }), { question: ESPERA, why: 'linha um <U+202E>b' });
});

test('quadro, critério 29, linha 2: espera que anda sozinha fica em fila, sem wait', () => {
  const card = board([{ ...seenOf('aaaaa4', from('write_proof'), [WAITING]), awaited: [null] }], AT).cards[0]!;
  assert.equal(card.column, 'queue');
  assert.equal('wait' in card, false, 'uma espera que anda não tem pergunta');
});

test('quadro, critério 29, linha 3: execução que não pode ser lida diz a pergunta e o erro, e o condutor vivo troca a pergunta', () => {
  assert.deepEqual(waitOf29(ilegivel()), { question: LEITURA, why: 'linha 1 de events.jsonl é ilegível' });
  assert.deepEqual(waitOf29(ilegivel({ isConducted: false })), { question: LEITURA, why: 'linha 1 de events.jsonl é ilegível' });
  assert.deepEqual(waitOf29(ilegivel({ isConducted: true })), { question: ANDA, why: 'linha 1 de events.jsonl é ilegível' });
});

test('quadro, critério 29, linha 3: a execução que não pode ser lida fica fora da contagem só com condutor vivo', () => {
  assert.equal(board([ilegivel({ isConducted: true })], AT).cards[0]!.counted, false);
  assert.equal('counted' in board([ilegivel({ isConducted: false })], AT).cards[0]!, false);
  assert.equal('counted' in board([ilegivel()], AT).cards[0]!, false);
});

test('quadro, critério 29, linha 3: sem erro da leitura, ou com ele vazio ou só de espaços, a pergunta sai sem motivo', () => {
  assert.deepEqual(waitOf29(ilegivel({ problem: undefined })), { question: LEITURA });
  assert.deepEqual(waitOf29(ilegivel({ problem: '' })), { question: LEITURA });
  assert.deepEqual(waitOf29(ilegivel({ problem: ' \n\t ' })), { question: LEITURA });
});

test('quadro, critério 29, linha 3: o erro da leitura sai numa linha, com a direção do texto escrita pelo código', () => {
  assert.deepEqual(waitOf29(ilegivel({ problem: 'linha 1\n\u202eb' })), { question: LEITURA, why: 'linha 1 <U+202E>b' });
});

test('quadro, critério 29, linha 4: uma pausa de motivo que a janela não conhece tem a pergunta, com o motivo gravado', () => {
  assert.deepEqual(waitOf29(seenOf('aaaaa1', from('plan'), [BASE, started('plan'), PAUSE('plan', 'lua_cheia')])), { question: DESCONHECIDO, why: 'lua_cheia' });
});

test('quadro, critério 29, linha 4: um estado que não se conhece leva o motivo gravado, e sem motivo sai só a pergunta', () => {
  assert.deepEqual(waitOf29(patch(planning({}), { status: 'weird' as RunState['status'], reason: 'r' })), { question: DESCONHECIDO, why: 'r' });
  assert.deepEqual(waitOf29(patch(planning({}), { status: 'weird' as RunState['status'], reason: undefined })), { question: DESCONHECIDO });
  assert.deepEqual(waitOf29(patch(planning({}), { status: 'weird' as RunState['status'], reason: '  \n ' })), { question: DESCONHECIDO }, 'motivo só de espaços não tem why');
});

test('quadro, critério 29, linha 4: papel, tipo de passo, lado da prova ou fluxo sem passos que não se conhecem ficam em você, com a pergunta e sem motivo', () => {
  const com = (step: object): Seen => seenOf('aaaaa1', { ...from('plan'), steps: { plan: step as Step } }, [BASE, started('plan')]);
  const desconhecidos = [
    com({ kind: 'agent', role: 'juiz', next: { done: 'delivered' } }),
    com({ kind: 'nova', next: { done: 'delivered' } }),
    com({ kind: 'prove', prove: 'lado', next: { done: 'delivered' } }),
    { ...planning({}), flow: { ...from('plan'), steps: {} } },
  ];
  for (const seen of desconhecidos) {
    const card = board([seen], AT).cards[0]!;
    assert.equal(card.column, 'you', seen.run);
    assert.deepEqual(card.wait, { question: DESCONHECIDO }, seen.run);
  }
});

test('quadro, critério 29, linha 4: vaga que o quadro não conhece, com machine.json bom, fica em você sem motivo', () => {
  assert.deepEqual(waitOf29(patch(planning({}), { queued: 'gpu' as RunState['queued'] })), { question: DESCONHECIDO });
});

test('quadro, critério 29, linha 4: entrega que não se confere fica em você com a pergunta e sem motivo, mesmo com reason; a vizinha segue entregue, sem wait', () => {
  const estranha = delivered('aaaaa1', acceptedWith({ files: [1] } as unknown as Compared));
  for (const seen of [estranha, patch(estranha, { reason: 'r' })]) {
    const card = board([seen], AT).cards[0]!;
    assert.equal(card.column, 'you');
    assert.deepEqual(card.wait, { question: DESCONHECIDO });
  }
  const vizinha = board([delivered('aaaaa2', acceptedWith({ files: ['a.txt'] }))], AT).cards[0]!;
  assert.equal(vizinha.column, 'delivered');
  assert.equal('wait' in vizinha, false);
});

// Critério 30: desde quando cada cartão de você espera, e quanto tempo faz. Datas fixas: o `at` é `AT`, e `hace` volta a partir dele.
/** A hora de `ms` milissegundos antes de `AT`, como o Ovenbird a escreve. */
const hace = (ms: number): string => new Date(Date.UTC(2026, 0, 1, 12, 0, 0) - ms).toISOString();
const MIN = 60_000;
const esperaDe = (seen: Seen): Card['wait'] => board([seen], AT).cards[0]!.wait;

test('quadro, critério 30: o tempo de espera vai de agora a dias, com a unidade certa e arredondado para baixo', () => {
  const casos: [number, string][] = [
    [-60_000, 'agora'],
    [0, 'agora'],
    [59_999, 'agora'],
    [60_000, 'há 1 min'],
    [17 * MIN + 30_000, 'há 17 min'],
    [59 * MIN + 59_000, 'há 59 min'],
    [60 * MIN, 'há 1 h'],
    [12_000_000, 'há 3 h'],
    [23 * 3_600_000 + 59 * MIN, 'há 23 h'],
    [24 * 3_600_000, 'há 1 dia'],
    [47 * 3_600_000 + 59 * MIN, 'há 1 dia'],
    [48 * 3_600_000, 'há 2 dias'],
  ];
  for (const [ms, texto] of casos) {
    const seen = patch(falhada(planning({}), 'plan'), { lastAt: hace(ms) });
    assert.equal(esperaDe(seen)!.ago, texto, `${ms} ms`);
  }
});

test('quadro, critério 30: a hora que o cartão mostra e o tempo saem juntos, e nenhum deles falta numa espera com hora', () => {
  const seen = patch(falhada(planning({}), 'plan'), { lastAt: hace(600_000) });
  assert.deepEqual(esperaDe(seen), { question: 'A execução falhou em Planejar.', why: 'y', since: hace(600_000), ago: 'há 10 min' });
});

test('quadro, critério 30, linha 1: pergunta, aprovação, limite, falha e espera presa trazem o último evento, e não a criação', () => {
  const createdAt = hace(3_600_000);
  const lastAt = hace(10 * MIN);
  const esperas: Seen[] = [
    patch(seenOf('aaaaa1', from('approve'), [ASK('approve', 'Aprova?')]), { lastAt, createdAt }),
    patch(seenOf('aaaaa2', from('plan'), [ASK('plan', 'Como seguir?')]), { lastAt, createdAt }),
    patch(seenOf('aaaaa3', from('plan'), [BASE, started('plan'), PAUSE('plan', 'time_limit')], { limits: LIMITS }), { lastAt, createdAt }),
    patch(falhada(planning({}), 'plan'), { lastAt, createdAt }),
    { ...patch(seenOf('aaaaa5', from('plan'), [BASE, started('plan')]), { status: 'waiting', reason: 'dependency', lastAt, createdAt }), awaited: ['falta'] },
  ];
  for (const seen of esperas) {
    const card = board([seen], AT).cards[0]!;
    assert.equal(card.column, 'you', seen.run);
    assert.equal(card.wait?.since, lastAt, seen.run);
    assert.equal(card.wait?.ago, 'há 10 min', seen.run);
  }
});

test('quadro, critério 30, linha 1: uma avaliação depois da falha não conta, e a hora é a da falha', () => {
  const seen = seenOf('aaaaa1', from('plan'), [BASE, started('plan'), ev({ type: 'failed', step: 'plan', reason: 'x', detail: 'y', minute: 4 }), accepted(30)]);
  assert.equal(esperaDe(seen)!.since, '2026-01-01T00:04:00.000Z');
  assert.equal(esperaDe(seen)!.ago, 'há 11 h', 'o `at` do teste é meio-dia: às 00:04, faltam 11 h 56 min');
});

test('quadro, critério 30, linha 1: fila presa por machine.json inválido traz a hora da entrada na fila', () => {
  const seen = patch(presa('agent', { hasBadMachine: true }), { lastAt: hace(600_000) });
  const card = board([seen], AT).cards[0]!;
  assert.equal(card.column, 'you');
  assert.equal(card.wait?.since, hace(600_000));
  assert.equal(card.wait?.ago, 'há 10 min');
});

test('quadro, critério 30, linha 1: execução que caiu usa diedAt, e sem diedAt, ou com um que não é data, usa o último evento', () => {
  const base = patch(caiu(seenOf('aaaaa1', from('plan'), [BASE, started('plan')])), { lastAt: hace(300_000) });
  const com = esperaDe({ ...base, diedAt: hace(10 * MIN) });
  assert.equal(com!.since, hace(10 * MIN));
  assert.equal(com!.ago, 'há 10 min');
  const semHoraDeQueda = esperaDe(base);
  assert.equal(semHoraDeQueda!.since, hace(300_000), 'sem diedAt, vale o último evento');
  assert.equal(esperaDe({ ...base, diedAt: 'amanhã' })!.since, hace(300_000), 'um diedAt que não é data cai no último evento');
});

test('quadro, critério 30, linha 1: sem hora de espera, a execução não tem since nem ago, e segue em você', () => {
  const semHoraDe = (seen: Seen): void => {
    const card = board([seen], AT).cards[0]!;
    assert.equal(card.column, 'you', seen.run);
    assert.equal('since' in card.wait!, false, seen.run);
    assert.equal('ago' in card.wait!, false, seen.run);
  };
  const fora = (step: object): Seen => seenOf('aaaaa1', { ...from('plan'), steps: { plan: step as Step } }, [BASE, started('plan')], { lastAt: hace(60 * MIN) } as Partial<Seen>);
  semHoraDe(ilegivel({}));
  semHoraDe(patch(planning({}), { status: 'weird' as RunState['status'], lastAt: hace(60 * MIN) }));
  semHoraDe(fora({ kind: 'agent', role: 'juiz', next: { done: 'delivered' } }));
  semHoraDe(fora({ kind: 'nova', next: { done: 'delivered' } }));
  semHoraDe(patch(planning({}), { queued: 'gpu' as RunState['queued'], lastAt: hace(60 * MIN) }));
  semHoraDe({ ...patch(planning({}), { queued: 'gpu' as RunState['queued'], lastAt: hace(60 * MIN) }), hasBadMachine: true });
  semHoraDe(patch(delivered('aaaaa2', acceptedWith({ files: [1] } as unknown as Compared)), { lastAt: hace(60 * MIN) }));
});

test('quadro, critério 30, linha 1: uma hora que não é data, ou um texto vazio, não tem since nem ago, e o cartão segue em você', () => {
  for (const lastAt of ['amanhã', '']) {
    const seen = patch(seenOf('aaaaa1', from('approve'), [ASK('approve', 'Aprova?')]), { lastAt });
    const card = board([seen], AT).cards[0]!;
    assert.equal(card.column, 'you', `"${lastAt}"`);
    assert.equal('since' in card.wait!, false, `"${lastAt}"`);
    assert.equal('ago' in card.wait!, false, `"${lastAt}"`);
  }
});

test('quadro, critério 30, linha 1: a hora sai como toISOString, com outro fuso ou com controle no texto, e o tempo segue dela', () => {
  const com = (lastAt: string): Card['wait'] => esperaDe(patch(seenOf('aaaaa1', from('approve'), [ASK('approve', 'Aprova?')]), { lastAt }));
  assert.deepEqual(com('2026-01-01T09:00:00-02:00'), { question: 'O ticket está pronto. Aprova?', since: '2026-01-01T11:00:00.000Z', ago: 'há 1 h' });
  assert.deepEqual(com('2026-01-01T11:00:00.000Z\n'), { question: 'O ticket está pronto. Aprova?', since: '2026-01-01T11:00:00.000Z', ago: 'há 1 h' });
});

test('quadro, critério 30, linha 1: uma espera sem hora vai ao fim de você, depois das que têm hora, e por identificador', () => {
  const caiuAntes = { ...patch(caiu(seenOf('aaaaa1', from('plan'), [BASE, started('plan')])), { lastAt: hace(12 * 3_600_000) }), diedAt: hace(3_600_000) };
  const falha = patch(falhada(seenOf('aaaaa2', from('plan'), [BASE, started('plan')]), 'plan'), { lastAt: hace(6 * 3_600_000) });
  const ilegivelViva = ilegivel({ run: 'aaaaa4', title: 'T aaaaa4' });
  const semHoraAlguma = patch(falhada(seenOf('aaaaa3', from('plan'), [BASE, started('plan')]), 'plan'), { lastAt: 'amanhã' });
  const quadro = board([semHoraAlguma, ilegivelViva, caiuAntes, falha], AT).cards;
  assert.deepEqual(quadro.map(({ run }) => run), ['aaaaa2', 'aaaaa1', 'aaaaa3', 'aaaaa4']);
  const horas = quadro.map(({ wait }) => wait?.since).filter((since) => since !== undefined);
  assert.deepEqual(horas, [...horas].sort(), 'os since mostrados seguem a ordem crescente');
  assert.equal(horas.length, 2);
});

// Critério 35: os projetos. A origem junta os clones; sem origem, vale o nome e a pasta, como antes.
const COM = (origin: string | undefined, repository = '/srv/loja', name = 'loja'): Seen['project'] => ({ name, repository, ...(origin === undefined ? {} : { origin }) });
/** Um cartão em `you`, numa aprovação, no projeto dado: a forma mais simples de pôr um projeto no quadro. */
const NO_PROJETO = (id: string, project: Seen['project']): Seen => ({ ...seenOf(id, from('approve'), [ASK('approve', 'Aprova?')]), project });
/** O nome e o texto que distingue de cada projeto do quadro, na ordem dele. */
const NOMES = (seen: Seen[], at = AT): [string, string | undefined][] => board(seen, at).projects.map(({ name, beside }) => [name, beside]);

test('quadro, critério 35, linha 1: as formas de um endereço do GitHub dão a mesma chave e o mesmo nome', () => {
  const formas = ['https://github.com/mrpaiva/ovenbird.git', 'https://github.com/mrpaiva/ovenbird', 'http://github.com/mrpaiva/ovenbird/', 'ssh://git@github.com:22/mrpaiva/ovenbird.git/', 'git@github.com:mrpaiva/ovenbird', 'git@github.com-trabalho:mrpaiva/ovenbird.git', 'https://GitHub.com/mrpaiva/ovenbird'];
  const chaves = new Set(formas.map((url) => originOf(url, '/srv/x')?.key));
  assert.equal(chaves.size, 1, JSON.stringify([...chaves]));
  assert.ok(!chaves.has(undefined));
  for (const url of formas) assert.equal(originOf(url, '/srv/x')?.name, 'ovenbird', url);
});

test('quadro, critério 35, linha 1: as formas de um endereço do GitLab, com usuário, senha e porta, dão a mesma chave', () => {
  const formas = ['https://gitlab.com/ana/loja.git', 'https://gitlab.com/ana/loja', 'https://usuario:senha-falsa@gitlab.com/ana/loja/', 'ssh://git@gitlab.com:2222/ana/loja.git', 'git@gitlab.com:ana/loja', 'https://GITLAB.com/ana/loja.git'];
  const chaves = new Set(formas.map((url) => originOf(url, '/srv/x')?.key));
  assert.equal(chaves.size, 1, JSON.stringify([...chaves]));
  const com = originOf('https://usuario:senha-falsa@gitlab.com/ana/loja/', '/srv/x')!;
  const texto = JSON.stringify(com);
  assert.equal(texto.includes('usuario'), false, texto);
  assert.equal(texto.includes('senha-falsa'), false, texto);
  assert.equal(texto.includes('2222'), false, texto);
});

test('quadro, critério 35, linha 1: no GitHub o caminho não diferencia maiúsculas, e no GitLab diferencia', () => {
  assert.equal(originOf('https://github.com/MrPaiva/Ovenbird.git', '/srv/x')?.key, originOf('https://github.com/mrpaiva/ovenbird', '/srv/x')?.key);
  assert.notEqual(originOf('https://gitlab.com/Ana/Loja', '/srv/x')?.key, originOf('https://gitlab.com/ana/loja', '/srv/x')?.key);
});

test('quadro, critério 35, linha 1: dono, host e repositório diferentes dão chaves diferentes', () => {
  const chaves = ['https://github.com/ana/loja', 'https://github.com/bia/loja', 'https://gitlab.com/ana/loja', 'https://github.com/ana/outro'].map((url) => originOf(url, '/srv/x')?.key);
  assert.equal(new Set(chaves).size, chaves.length, JSON.stringify(chaves));
});

test('quadro, critério 35, linha 1: uma pasta, por qualquer forma de caminho, tem a mesma chave e o nome da última parte', () => {
  const formas: [string, string][] = [['/srv/loja', '/srv/x'], ['/srv/loja/', '/srv/x'], ['file:///srv/loja', '/srv/x'], ['../loja', '/srv/outra'], ['/srv/loja/.git', '/srv/x'], ['file://localhost/srv/loja', '/srv/x']];
  const chaves = new Set(formas.map(([url, repo]) => originOf(url, repo)?.key));
  assert.equal(chaves.size, 1, JSON.stringify([...chaves]));
  for (const [url, repo] of formas) assert.equal(originOf(url, repo)?.name, 'loja', url);
});

test('quadro, critério 35, linha 1: uma pasta com espaço vem decodificada, e /srv/loja.git é outro projeto de nome loja', () => {
  const espaco = originOf('file:///srv/minha%20loja', '/srv/x');
  assert.deepEqual([espaco?.name, espaco?.key], ['minha loja', JSON.stringify({ folder: '/srv/minha loja' })]);
  const git = originOf('/srv/loja.git', '/srv/x');
  assert.equal(git?.name, 'loja');
  assert.notEqual(git?.key, originOf('/srv/loja', '/srv/x')?.key);
});

test('quadro, critério 35, linha 1: a chave de uma pasta de origem difere da chave de um projeto sem origem', () => {
  assert.notEqual(originOf('/srv/loja', '/srv/x')?.key, JSON.stringify(['loja', '/srv/loja']));
});

test('quadro, critério 35, linha 1: duas execuções com nomes de projeto diferentes e a mesma origem dão um projeto, com o nome da primeira', () => {
  const primeira: Seen = { ...seenOf('aaaaa1', from('plan'), [CANCELLED]), project: COM('https://github.com/mrpaiva/Ovenbird.git', '/a/ovenbird', 'Ovenbird') };
  const segunda: Seen = { ...delivered('aaaaa2', accepted(3)), project: COM('git@github.com:mrpaiva/ovenbird', '/b/ovenbird', 'ovenbird') };
  const terceira = NO_PROJETO('aaaaa3', COM('https://github.com/mrpaiva/ovenbird', '/c/ovenbird', 'ovenbird'));
  const quadro = board([primeira, segunda, terceira], '2026-01-08T00:02:00.001Z');
  const chave = originOf('https://github.com/mrpaiva/ovenbird', '/srv/x')!.key;
  assert.deepEqual(quadro.projects, [{ key: chave, name: 'Ovenbird', cancelled: 1, old: 1 }]);
  assert.deepEqual(quadro.cards.map(({ run, project }) => [run, project]), [['aaaaa3', chave]]);
});

test('quadro, critério 35, linha 2: sem origem, a chave é a de hoje, e um projeto por nome e pasta', () => {
  const quadro = board([seenOf('aaaaa1', from('approve'), [], { project: COM(undefined) }), seenOf('aaaaa2', from('approve'), [], { project: COM(undefined, '/srv/outra') })], AT);
  assert.deepEqual(quadro.projects.map(({ key }) => key), [KEY, JSON.stringify(['loja', '/srv/outra'])]);
});

test('quadro, critério 35, linha 2: um endereço que não dá para entender conta como sem origem', () => {
  const ruins = ['', ' \n ', '/', 'https://', 'https://host/', 'host:', 's3://balde/loja', 'ext::sh -c x', 'file://outro/srv/loja', 'https://host/%zz'];
  for (const url of ruins) {
    assert.equal(originOf(url, '/srv/loja'), undefined, JSON.stringify(url));
    const quadro = board([NO_PROJETO('aaaaa1', COM(url))], AT);
    assert.deepEqual([quadro.projects[0]!.key, quadro.projects[0]!.name], [KEY, 'loja'], JSON.stringify(url));
    assert.equal('beside' in quadro.projects[0]!, false, JSON.stringify(url));
  }
});

test('quadro, critério 35, linha 2: um nome só com controle vira projeto desconhecido, e um nome vazio com origem usa o nome dela', () => {
  const controle = board([NO_PROJETO('aaaaa1', COM(undefined, '/srv/loja', '\u0001\n'))], AT);
  assert.deepEqual(controle.projects, [{ key: 'unknown', name: 'projeto desconhecido', cancelled: 0, old: 0 }]);
  const vazio = board([NO_PROJETO('aaaaa2', COM('https://github.com/ana/loja', '/srv/loja', ''))], AT);
  assert.deepEqual([vazio.projects[0]!.name, vazio.projects[0]!.key], ['loja', originOf('https://github.com/ana/loja', '/srv/x')!.key]);
});

test('quadro, critério 35, linha 3: donos diferentes dão o dono como texto ao lado, e o host sai quando o dono empata', () => {
  assert.deepEqual(NOMES([NO_PROJETO('aaaaa1', COM('https://github.com/ana/loja')), NO_PROJETO('aaaaa2', COM('https://github.com/bia/loja'))]), [
    ['loja', 'ana'],
    ['loja', 'bia'],
  ]);
  assert.deepEqual(
    NOMES([NO_PROJETO('aaaaa1', COM('https://github.com/ana/loja')), NO_PROJETO('aaaaa2', COM('https://gitlab.com/ana/loja')), NO_PROJETO('aaaaa3', COM('https://github.com/bia/loja'))]),
    [
      ['loja', 'github.com/ana'],
      ['loja', 'gitlab.com/ana'],
      ['loja', 'bia'],
    ],
  );
});

test('quadro, critério 35, linha 3: um grupo com mais níveis dá o caminho do grupo, e um servidor sem dono dá o host', () => {
  assert.equal(originOf('https://gitlab.com/time/web/loja', '/srv/x')?.beside, 'time/web');
  assert.equal(originOf('ssh://git@servidor/loja.git', '/srv/x')?.beside, 'servidor');
  assert.equal(originOf('ssh://git@servidor/loja.git', '/srv/x')?.name, 'loja');
});

test('quadro, critério 35, linha 3: uma pasta sem origem dá a pasta, e um clone dela dá clone de <pasta>', () => {
  assert.deepEqual(NOMES([NO_PROJETO('aaaaa1', COM(undefined, '/a/loja')), NO_PROJETO('aaaaa2', COM('/a/loja', '/b/clone'))]), [
    ['loja', '/a/loja'],
    ['loja', 'clone de /a/loja'],
  ]);
});

test('quadro, critério 35, linha 3: um wide que empata alonga também o beside que o empatou', () => {
  assert.deepEqual(NOMES([NO_PROJETO('aaaaa1', COM('https://github.com/ana/loja')), NO_PROJETO('aaaaa2', COM('https://gitlab.com/ana/loja')), NO_PROJETO('aaaaa3', COM('https://espelho.com/github.com/ana/loja'))]), [
    ['loja', 'github.com/ana'],
    ['loja', 'gitlab.com/ana'],
    ['loja', 'espelho.com/github.com/ana'],
  ]);
});

test('quadro, critério 35, linha 3: um nome único não tem a chave beside', () => {
  const quadro = board([NO_PROJETO('aaaaa1', COM('https://github.com/ana/loja'))], AT);
  assert.equal('beside' in quadro.projects[0]!, false);
});

test('quadro, critério 35, linha 3: quebra de linha e controle no dono, no nome e na pasta saem como o oneLine os escreve', () => {
  assert.equal(originOf('https://gitlab.com/an\u202ea\nx/loja', '/srv/x')?.beside, 'an<U+202E>a x');
  assert.equal(originOf('https://gitlab.com/ana/lo\u202eja', '/srv/x')?.name, 'lo<U+202E>ja');
  const pasta = board([NO_PROJETO('aaaaa1', COM(undefined, '/srv/la\u202eja')), NO_PROJETO('aaaaa2', COM(undefined, '/srv/outra'))], AT);
  assert.equal(pasta.projects[0]!.beside, '/srv/la<U+202E>ja');
});

test('quadro, critério 35, linha 3: o projeto desconhecido ao lado de um projeto com esse nome não ganha beside', () => {
  const quadro = board([NO_PROJETO('aaaaa1', undefined), NO_PROJETO('aaaaa2', COM(undefined, '/srv/d', 'projeto desconhecido'))], AT);
  assert.deepEqual(quadro.projects.map(({ name, beside }) => [name, beside]), [
    ['projeto desconhecido', undefined],
    ['projeto desconhecido', '/srv/d'],
  ]);
  assert.equal('beside' in quadro.projects[0]!, false);
});

// Critério 41: o leitor aberto compara os quadros pelo que se escreve, sem a hora de fora.
const CARTAO: Card = { run: 'aaaaa1', project: KEY, title: 'T aaaaa1', column: 'code' };
const EM_VOCE: Card = { run: 'aaaaa2', project: KEY, title: 'T aaaaa2', column: 'you', wait: { question: 'Como seguir?', since: '2026-01-01T11:00:00.000Z', ago: 'há 1 h' } };
const CONTA: Board['projects'][number] = { key: KEY, name: 'loja', cancelled: 0, old: 0 };
const quadroCom = (over: Partial<Board>): Board => ({ v: 1, type: 'board', at: AT, cards: [CARTAO, EM_VOCE], projects: [CONTA], ...over });

test('quadro, critério 41: dois quadros que só diferem na hora de fora são iguais', () => {
  assert.equal(sameBoard(quadroCom({}), quadroCom({ at: '2026-01-01T12:00:05.000Z' })), true);
});

test('quadro, critério 41: uma coluna, a contagem de um projeto, a ordem dos cartões ou só o since mudam o quadro', () => {
  const base = quadroCom({});
  const colunaMudou = quadroCom({ cards: [{ ...CARTAO, column: 'you', wait: { question: 'q' } }, EM_VOCE] });
  const cancelada = quadroCom({ projects: [{ ...CONTA, cancelled: 1 }] });
  const trocados = quadroCom({ cards: [EM_VOCE, CARTAO] });
  const outroSince = quadroCom({ cards: [CARTAO, { ...EM_VOCE, wait: { question: 'Como seguir?', since: '2026-01-01T10:00:00.000Z', ago: 'há 2 h' } }] });
  assert.deepEqual([colunaMudou, cancelada, trocados, outroSince].map((other) => sameBoard(base, other)), [false, false, false, false]);
});

test('quadro, critério 41: uma chave com undefined é igual à chave ausente', () => {
  const comVazio = quadroCom({ cards: [{ ...CARTAO, line: undefined }, EM_VOCE] });
  assert.equal(sameBoard(quadroCom({}), comVazio), true);
});

// O dia de hoje, nas horas do quadro (`AT`): a meia-noite local é `MEIA`, e um minuto antes dela é de ontem.
const MEIA = '2026-01-01T03:00:00.000Z';
const ANTES = '2026-01-01T02:59:59.999Z';
const DEPOIS = '2026-01-01T12:00:00.001Z';
const DIA = '2026-01-01T10:00:00.000Z';
const gasto = (at: string, usd: number | undefined): Spend['recorded'][number] => ({ at, usd });
const semGasto: Spend = { recorded: [], died: [], incomplete: false };

test('quadro, critério 49: o gasto de hoje soma os gastos de todas as execuções e de cada uma, de meia-noite até o quadro', () => {
  const spends: Spend[] = [
    { ...semGasto, recorded: [gasto(DIA, 2.5), gasto(MEIA, 1)] },
    { ...semGasto, recorded: [gasto(ANTES, 100), gasto(DEPOIS, 100), gasto(AT, 0.25), gasto('lixo', 100)] },
    { ...semGasto, recorded: [gasto('2025-12-31T10:00:00.000Z', 100)] },
  ];
  assert.deepEqual(todayOf(spends, MEIA, AT), { usd: 3.75 });
});

test('quadro, critério 49: a meia-noite exata conta, e um milissegundo antes dela não; o quadro na hora dele conta, um milissegundo depois não', () => {
  assert.deepEqual(todayOf([{ ...semGasto, recorded: [gasto(MEIA, 1)] }], MEIA, AT), { usd: 1 });
  assert.deepEqual(todayOf([{ ...semGasto, recorded: [gasto(ANTES, 1)] }], MEIA, AT), { usd: 0 });
  assert.deepEqual(todayOf([{ ...semGasto, recorded: [gasto(AT, 1)] }], MEIA, AT), { usd: 1 });
  assert.deepEqual(todayOf([{ ...semGasto, recorded: [gasto(DEPOIS, 1)] }], MEIA, AT), { usd: 0 });
});

test('quadro, critério 49: uma hora que não é data não conta, e a comparação com NaN dá falso', () => {
  assert.deepEqual(todayOf([{ ...semGasto, recorded: [gasto('ontem à tarde', 1)] }], MEIA, AT), { usd: 0 });
});

test('quadro, critério 49: sem gasto nenhum, o gasto de hoje é zero e não traz at_least', () => {
  assert.deepEqual(todayOf([], MEIA, AT), { usd: 0 });
  assert.deepEqual(todayOf([semGasto], MEIA, AT), { usd: 0 });
  assert.equal('at_least' in todayOf([semGasto], MEIA, AT), false);
});

test('quadro, critério 49: a soma é arredondada a quatro casas só no total', () => {
  assert.deepEqual(todayOf([{ ...semGasto, recorded: [gasto(DIA, 0.00004), gasto(DIA, 0.00004)] }], MEIA, AT), { usd: 0.0001 });
  assert.deepEqual(todayOf([{ ...semGasto, recorded: [gasto(DIA, 0.1), gasto(DIA, 0.2)] }], MEIA, AT), { usd: 0.3 });
});

test('quadro, critério 49: o quadro traz `today` quando o leitor o passa, e não traz a chave sem ele', () => {
  assert.deepEqual(board([], AT, undefined, { usd: 2 }).today, { usd: 2 });
  assert.equal('today' in board([], AT), false);
});

test('quadro, critério 49: `sameBoard` dá falso quando só `today` muda', () => {
  assert.equal(sameBoard(board([], AT, undefined, { usd: 1 }), board([], AT, undefined, { usd: 2 })), false);
  assert.equal(sameBoard(board([], AT, undefined, { usd: 1 }), board([], AT, undefined, { usd: 1 })), true);
});

test('quadro, critério 50: um gasto incompleto de hoje dá at_least, também com valor 0; o de ontem não dá', () => {
  assert.deepEqual(todayOf([{ ...semGasto, recorded: [gasto(DIA, 1)], incomplete: true }], MEIA, AT), { usd: 1, at_least: true });
  assert.deepEqual(todayOf([{ ...semGasto, recorded: [gasto(DIA, 0)], incomplete: true }], MEIA, AT), { usd: 0, at_least: true });
  assert.deepEqual(todayOf([{ ...semGasto, recorded: [gasto(ANTES, 1)], incomplete: true }], MEIA, AT), { usd: 0 });
});

test('quadro, critério 50: uma queda de hoje com gasto incompleto dá at_least, mesmo sem gasto de hoje; uma queda de ontem não', () => {
  assert.deepEqual(todayOf([{ ...semGasto, died: [DIA], incomplete: true }], MEIA, AT), { usd: 0, at_least: true });
  assert.deepEqual(todayOf([{ ...semGasto, died: [ANTES], incomplete: true }], MEIA, AT), { usd: 0 });
});

test('quadro, critério 50: uma queda de hoje sem gasto incompleto não dá at_least', () => {
  assert.deepEqual(todayOf([{ ...semGasto, died: [DIA] }], MEIA, AT), { usd: 0 });
});

test('quadro, critério 50: uma escrita de hoje que não pode ser lida dá at_least; de ontem e do futuro não', () => {
  assert.deepEqual(todayOf([{ ...semGasto, written: DIA }], MEIA, AT), { usd: 0, at_least: true });
  assert.deepEqual(todayOf([{ ...semGasto, written: ANTES }], MEIA, AT), { usd: 0 });
  assert.deepEqual(todayOf([{ ...semGasto, written: DEPOIS }], MEIA, AT), { usd: 0 });
});

test('quadro, critério 50: um gasto com usd que não é número não entra na soma, e os outros da mesma execução entram', () => {
  assert.deepEqual(todayOf([{ ...semGasto, recorded: [gasto(DIA, undefined), gasto(DIA, 2)] }], MEIA, AT), { usd: 2 });
  assert.deepEqual(todayOf([{ ...semGasto, recorded: [gasto(DIA, undefined)], written: DIA }], MEIA, AT), { usd: 0, at_least: true });
});

test('janela, critério 2: o cartão diz se a pessoa aprova ou responde, e não diz nada numa parada, numa queda, sem leitura e fora de Sua vez', () => {
  const actOf = (seen: Seen): [string, Card['act']] => {
    const card = board([seen], AT).cards[0]!;
    return [card.column, card.act];
  };
  assert.deepEqual(actOf(seenOf('aaaaa1', from('approve'), [ASK('approve', 'Aprova?')])), ['you', 'approve']);
  const asked = [BASE, started('implement'), ev({ type: 'step_finished', step: 'implement', verdict: 'contradiction' }), ASK('ask_work')];
  assert.deepEqual(actOf(seenOf('aaaaa1', from('implement'), asked)), ['you', 'answer']);
  assert.deepEqual(actOf(seenOf('aaaaa1', from('plan'), [BASE, started('plan'), PAUSE('plan', 'time_limit')])), ['you', undefined]);
  const fallen = seenOf('aaaaa1', from('plan'), [BASE, started('plan')]);
  assert.deepEqual(actOf({ ...fallen, state: { ...fallen.state!, status: 'failed', reason: 'interrupted' } }), ['you', undefined]);
  assert.deepEqual(actOf({ run: 'aaaaa1', title: '', hasEvidence: false, problem: 'x' }), ['you', undefined]);
  assert.deepEqual(actOf(seenOf('aaaaa1', from('approve'), [ev({ type: 'ended', state: 'delivered' })])), ['delivered', undefined]);
});
