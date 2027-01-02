import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Flow } from '../src/run/flow.ts';
import type { EventBody, RunEvent } from '../src/run/journal.ts';
import { type Action, computeState, nextAction, type RunState } from '../src/run/state.ts';
import { currentState } from '../src/run/store.ts';
import { flow, person, script } from './world.ts';

type Reply = string | { verdict: string; failure?: string };

/** Conduz um fluxo sem abrir processo: `replies` dá as respostas de cada passo, em ordem. */
class Drive {
  readonly events: RunEvent[] = [];
  readonly flow: Flow;

  constructor(value: object) {
    this.flow = value as Flow;
    this.add({ type: 'run_created', project: 'p', flow: 'f' });
  }

  add(body: EventBody): void {
    this.events.push({ v: 1, seq: this.events.length + 1, at: '2026-12-23T21:40:00.000Z', ...body });
  }

  next(): Action {
    return nextAction(this.flow, computeState(this.flow, this.events));
  }

  /** Executa o próximo passo, que precisa ser `step`. */
  step(step: string, reply: Reply): void {
    const action = this.next();
    assert.equal(action.do === 'end' ? action.state : action.step, step);
    assert.equal(action.do, 'run');
    if (action.do !== 'run') return;
    this.add({ type: 'step_started', step, visit: action.visit, interrupted: action.interrupted });
    this.add({ type: 'step_finished', step, ...(typeof reply === 'string' ? { verdict: reply } : reply) });
  }

  answer(step: string, verdict: string): void {
    this.asks(step);
    this.add({ type: 'asked', step, question: '?', options: [] });
    this.add({ type: 'answered', step, verdict, text: '' });
  }

  asks(step: string): void {
    assert.deepEqual(this.next(), { do: 'ask', step });
  }
}

const failure = (id: string) => ({ verdict: 'failed', failure: id });
const build = (limits: { implement?: number; prove?: number; same?: number }) =>
  flow('implement', {
    implement: script('i', { done: 'prove', exhausted: 'ask' }, limits.implement ? { max_visits: limits.implement } : {}),
    prove: script('p', { passed: 'delivered', failed: 'implement', repeated: 'ask', exhausted: 'ask' }, {
      ...(limits.same ? { max_same_failure: limits.same } : {}),
      ...(limits.prove ? { max_visits: limits.prove } : {}),
    }),
    ask: person({ continue: 'implement', cancel: 'cancelled' }),
  });

test('30: só é interrupted quando nada mudou entre duas leituras', () => {
  const at = (status: string, lastSeq: number) => ({ status, lastSeq }) as RunState;
  const read = (steps: [boolean, RunState][]) => {
    let i = 0;
    return currentState(() => steps[i]![0], () => steps[i++]![1]);
  };
  // O condutor terminou entre a consulta da trava e a leitura dos eventos.
  assert.equal(read([[false, at('delivered', 9)]]).status, 'delivered');
  // Alguém respondeu entre as duas: a trava já tem dono na segunda leitura.
  assert.equal(read([[false, at('running', 5)], [true, at('running', 5)]]).status, 'running');
  // Respondeu e já andou: a primeira leitura não prova nada.
  assert.equal(read([[false, at('running', 5)], [false, at('running', 7)], [true, at('running', 7)]]).status, 'running');
  assert.equal(read([[false, at('running', 5)], [false, at('running', 5)]]).reason, 'interrupted');
});

test('15: max_visits 3 roda três vezes, e a quarta chegada segue exhausted', () => {
  const drive = new Drive(build({ implement: 3 }));
  for (const n of [1, 2, 3]) {
    assert.deepEqual(drive.next(), { do: 'run', step: 'implement', visit: n, interrupted: false });
    drive.step('implement', 'done');
    drive.step('prove', failure(`case-${n}`));
  }
  drive.asks('ask');
});

test('15: exhausted que leva a outro passo esgotado segue adiante', () => {
  const drive = new Drive(flow('a', {
    a: script('a', { go: 'b', exhausted: 'b' }, { max_visits: 1 }),
    b: script('b', { back: 'a', exhausted: 'ask' }, { max_visits: 1 }),
    ask: person({ stop: 'cancelled' }),
  }));
  drive.step('a', 'go');
  drive.step('b', 'back');
  drive.asks('ask');
});

test('16: a mesma falha pela segunda vez seguida segue repeated', () => {
  const drive = new Drive(build({ same: 2 }));
  drive.step('implement', 'done');
  drive.step('prove', failure('case-2'));
  drive.step('implement', 'done');
  drive.step('prove', failure('case-2'));
  drive.asks('ask');
});

test('16: falhas alternadas não contam como repetidas', () => {
  const drive = new Drive(build({ same: 2 }));
  for (const id of ['case-2', 'case-5', 'case-2']) {
    drive.step('implement', 'done');
    drive.step('prove', failure(id));
  }
  assert.equal(drive.next().do, 'run');
});

test('16: falha sem o campo failure nunca conta, e interrompe a sequência', () => {
  const drive = new Drive(build({ same: 2 }));
  for (const reply of ['failed', 'failed', 'failed', failure('x'), 'failed', failure('x')] as Reply[]) {
    drive.step('implement', 'done');
    drive.step('prove', reply);
  }
  assert.equal(drive.next().do, 'run');
});

test('16: o mesmo failure com outro veredito não é a mesma falha', () => {
  const drive = new Drive(flow('p', {
    p: script('p', { failed: 'p', flaky: 'p', ok: 'delivered', repeated: 'cancelled' }, { max_same_failure: 2 }),
  }));
  drive.step('p', failure('x'));
  drive.step('p', { verdict: 'flaky', failure: 'x' });
  assert.equal(drive.next().do, 'run');
  drive.step('p', { verdict: 'flaky', failure: 'x' });
  assert.deepEqual(drive.next(), { do: 'end', state: 'cancelled' });
});

test('16: com limite 1, a primeira falha já segue repeated', () => {
  const drive = new Drive(build({ same: 1 }));
  drive.step('implement', 'done');
  drive.step('prove', failure('x'));
  drive.asks('ask');
});

test('17: a resposta dá uma execução extra a todo passo esgotado, e só uma', () => {
  const drive = new Drive(build({ implement: 3, prove: 3 }));
  for (const n of [1, 2, 3]) {
    drive.step('implement', 'done');
    drive.step('prove', failure(`case-${n}`));
  }
  for (const n of [4, 5]) {
    drive.answer('ask', 'continue');
    assert.deepEqual(drive.next(), { do: 'run', step: 'implement', visit: n, interrupted: false });
    drive.step('implement', 'done');
    assert.deepEqual(drive.next(), { do: 'run', step: 'prove', visit: n, interrupted: false });
    drive.step('prove', failure(`case-${n}`));
    drive.asks('ask');
  }
});

test('17: passo que não está esgotado não ganha execução extra', () => {
  // `prove` pergunta na primeira falha repetida, quando `implement` ainda tem uma execução das três.
  const drive = new Drive(build({ implement: 3, same: 2 }));
  for (let i = 0; i < 2; i++) {
    drive.step('implement', 'done');
    drive.step('prove', failure('x'));
  }
  drive.answer('ask', 'continue');
  drive.step('implement', 'done');
  drive.step('prove', failure('y'));
  drive.asks('ask'); // Três execuções, sem extra: a quarta chegada esgota.
});

test('17: a resposta não zera a contagem de falhas iguais', () => {
  const drive = new Drive(build({ same: 2 }));
  for (let i = 0; i < 2; i++) {
    drive.step('implement', 'done');
    drive.step('prove', failure('case-2'));
  }
  drive.answer('ask', 'continue');
  drive.step('implement', 'done');
  drive.step('prove', failure('case-2'));
  drive.asks('ask');
});
