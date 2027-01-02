import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { emptyStream, readLine } from '../src/agent/claude.ts';
import type { Flow } from '../src/run/flow.ts';
import type { RunEvent } from '../src/run/journal.ts';
import { chooseTalk, type Piece, talkInQuestion } from '../src/agent/planner-talk.ts';
import { computeState, countStall, nextAction, type RunState, stalledTree, visitsLeft } from '../src/run/state.ts';
import { measureTimes } from '../src/run/times.ts';
import { AgentWorld, agent, agentSteps, EDIT, flag } from './agents.ts';
import { flow, person, script } from './world.ts';

// Os testes de função montam fluxos e eventos à mão. Os de processo abrem a caixa e o Claude de mentira: não rodam dentro
// da caixa do Ovenbird. Fora dela, rodam com `npm run limitado -- node --test tests/stalled-retry.test.ts`.

const START = Date.UTC(2027, 0, 1, 12);
/** Uma hora depois do começo: longe o bastante de qualquer escrita para a conversa do planejador valer. */
const NOW = START + 3_600_000;

/** O `run_created` e os eventos em volta, numerados e datados um segundo depois do outro. Um corpo com `at` mantém a data dele. */
function logFrom(created: object, bodies: (object | object[])[]): RunEvent[] {
  return [created, ...bodies.flat()].map((body, i) => ({ v: 1, seq: i + 1, at: new Date(START + i * 1000).toISOString(), ...body }) as unknown as RunEvent);
}
const RUN = { type: 'run_created', project: 'p', flow: 'f' };
const log = (...bodies: (object | object[])[]): RunEvent[] => logFrom(RUN, bodies);
/** A data de um segundo do começo, em ISO. */
const at = (seconds: number): string => new Date(START + seconds * 1000).toISOString();

const usage = { usd: 1, seconds: 1, models: ['m'], session_usd: 1, cycles: 0 };

/** Um passo de implementador: a visita `n` começa numa conversa e com a árvore dada. */
const starts = (n: number, session = `s${n}`, tree = 't1'): object => ({ type: 'step_started', step: 'implement', visit: n, interrupted: false, session, tree });
const stall = (reason: string, step = 'implement'): object => ({ type: 'failed', step, reason, detail: 'x' });
const finishes = (verdict: string, step = 'implement'): object => ({ type: 'step_finished', step, verdict, data: {} });
const resumes = (reason: string, step = 'implement'): object => ({ type: 'resumed', step, reason });
const answers = (): object[] => [
  { type: 'asked', step: 'ask', question: 'Como seguir?', options: ['continue', 'cancel'] },
  { type: 'answered', step: 'ask', verdict: 'continue', text: '' },
];

/** O fluxo de um implementador. O esgotado vai para a pergunta, e a resposta `continue` volta ao passo. */
const implementFlow = (maxVisits: number): Flow => ({
  version: 1, flow: 'f', start: 'implement',
  steps: {
    implement: { kind: 'agent', role: 'implementer', max_visits: maxVisits, next: { done: 'delivered', no_change: 'implement', blocked: 'cancelled', contradiction: 'cancelled', exhausted: 'ask' } },
    ask: { kind: 'person', question: 'Como seguir?', next: { continue: 'implement', cancel: 'cancelled' } },
  },
} as unknown as Flow);

/** O planejador, e o implementador que volta a ele quando bloqueado. */
const plannerFlow = (implementVisits = 9): Flow => ({
  version: 1, flow: 'f', start: 'plan',
  steps: {
    plan: { kind: 'agent', role: 'planner', max_visits: 9, next: { planned: 'implement', exhausted: 'ask' } },
    implement: { kind: 'agent', role: 'implementer', max_visits: implementVisits, next: { done: 'delivered', blocked: 'plan', exhausted: 'ask' } },
    ask: { kind: 'person', question: 'Como seguir?', next: { continue: 'plan', cancel: 'cancelled' } },
  },
} as unknown as Flow);

/** O que a planejador faz, com a mesma forma de `plannerFlow`. */
const thinks = (n: number, session: string): object => ({ type: 'step_started', step: 'plan', visit: n, interrupted: false, session, tree: `t${n}` });
const PLAN = { revision: 1, reason: 'r', files: ['src/a.ts'], steps: ['mudar'], avoid: [], reuse: { project: 'nada', platform: 'nada', dependencies: 'nada' } };
const plans = (): object => ({ type: 'step_finished', step: 'plan', verdict: 'planned', data: { plan: PLAN }, usage });
const planStalls = (): object => ({ type: 'failed', step: 'plan', reason: 'agent_idle', detail: 'x', usage });
const planPauses = (reason: string): object => ({ type: 'paused', step: 'plan', reason, detail: 'x', usage });
const codeStarts = (n: number): object => ({ type: 'step_started', step: 'implement', visit: n, interrupted: false, session: `i${n}`, tree: 't9' });
/** A visita `n` do implementador responde `blocked`: a execução volta ao plano. */
const backToPlan = (n: number): object[] => [codeStarts(n), { type: 'step_finished', step: 'implement', verdict: 'blocked', data: { stop: { tried: ['x'] } }, usage }];
const codeStalls = (n: number): object[] => [codeStarts(n), { type: 'failed', step: 'implement', reason: 'agent_idle', detail: 'x', usage }];

/** Um trecho de conversa que o modelo já falou, gravado há um minuto. */
const LINES = [
  '{"type":"assistant","message":{"model":"m","content":[],"usage":{"input_tokens":1000,"output_tokens":1,"cache_creation_input_tokens":99,"cache_read_input_tokens":400,"cache_creation":{"ephemeral_5m_input_tokens":0,"ephemeral_1h_input_tokens":99}}}}',
  '{"type":"result","subtype":"success","is_error":false,"total_cost_usd":1,"modelUsage":{"m":{"contextWindow":1000000}}}',
];
function piece(wroteAt: number): Piece {
  const stream = emptyStream();
  for (const line of LINES) readLine(stream, line);
  return { stream, wroteAt };
}
/** Como o planejador decide a próxima visita: `[como, conversa]`, com `null` quando abre outra. */
function talkOf(...bodies: (object | object[])[]): [string, string | null] {
  const state = computeState(plannerFlow(), log(...bodies));
  const session = talkInQuestion(state);
  const pieces = (session === undefined ? [] : state.talks.get(session) ?? []).map(() => piece(NOW - 60_000));
  const talk = chooseTalk({ state, now: NOW, saved: true, pieces });
  return [talk.how, talk.how === 'new' ? null : talk.session];
}

test('issue 114, parte 2, critério 1: a primeira travada, com cada motivo, segue sozinha na visita 2, numa conversa nova, sem parar', () => {
  const flow = implementFlow(2);
  const seen = ['agent_idle', 'agent_endless'].map((reason) => {
    const state = computeState(flow, log(starts(1), stall(reason)));
    return [state.status, state.reason ?? null, state.limited, state.session ?? null, nextAction(flow, state)];
  });
  assert.deepEqual(seen, [
    ['running', null, false, null, { do: 'run', step: 'implement', visit: 2, interrupted: false }],
    ['running', null, false, null, { do: 'run', step: 'implement', visit: 2, interrupted: false }],
  ]);
});

test('issue 114, parte 2, critério 1: na última visita, a primeira travada vai para a pergunta de esgotado, com a tentativa sem resultado', () => {
  const state = computeState(implementFlow(1), log(starts(1), stall('agent_endless')));
  assert.deepEqual([state.status, state.current, state.limited, state.limit, state.attempts], ['running', 'ask', true, { step: 'implement', verdict: 'exhausted' }, [{ step: 'implement' }]]);
});

test('issue 114, parte 2, critério 1: no planejador, a travada não continua a conversa que travou nem a de antes, e a nova segue numa pausa', () => {
  const before = [thinks(1, 's1'), plans(), backToPlan(1)];
  const seen = [
    talkOf(...before),
    talkOf(...before, thinks(2, 's1'), planStalls()),
    talkOf(...before, thinks(2, 's2'), planStalls()),
    talkOf(...before, thinks(2, 's1'), planStalls(), thinks(3, 's3'), planPauses('cost_limit'), resumes('cost_limit', 'plan')),
    talkOf(...before, thinks(2, 's1'), planStalls(), thinks(3, 's3'), plans()),
    talkOf(...before, thinks(2, 's1'), planStalls(), thinks(3, 's3'), planStalls(), resumes('agent_idle', 'plan')),
  ];
  assert.deepEqual(seen, [["continue", "s1"], ["new", null], ["new", null], ["go_on", "s3"], ["continue", "s3"], ["new", null]]);
});

test('issue 114, parte 2, critério 1: a `tree` da travada do implementador vale até o resultado dele, e sobrevive ao resto', () => {
  const flow = plannerFlow(1);
  const first = [thinks(1, 's1'), plans(), ...codeStalls(1), ...answers()];
  const seen = [
    // A resposta da pessoa, e depois o planejador que volta a planejar.
    stalledTree(computeState(flow, log(first, thinks(2, 's2'), plans())), 'implement'),
    // A travada do planejador, no meio, não apaga a árvore do implementador.
    stalledTree(computeState(flow, log(first, thinks(2, 's2'), planStalls(), thinks(3, 's3'), plans())), 'implement'),
    // O resultado do implementador acaba com ela.
    stalledTree(computeState(flow, log(first, thinks(2, 's2'), plans(), ...backToPlan(2))), 'implement') ?? null,
    stalledTree(computeState(flow, log(thinks(1, 's1'), plans())), 'implement') ?? null,
  ];
  assert.deepEqual(seen, ['t9', 't9', null, null]);
});

test('issue 114, parte 2, critério 1: a `tree` sobrevive a `resume`, e a travada do planejador fica sem árvore e ainda conta como travada', () => {
  const resumed = computeState(implementFlow(2), log(starts(1, 's1', 't7'), stall('agent_idle'), starts(2, 's2', 't7'), stall('agent_endless'), resumes('agent_endless')));
  assert.equal(stalledTree(resumed, 'implement'), 't7');
  assert.equal(resumed.unfinished.has('implement'), true);
  const planner = computeState(plannerFlow(), log(thinks(1, 's1'), planStalls()));
  assert.equal(planner.unfinished.has('plan'), true);
  assert.equal(stalledTree(planner, 'plan'), undefined, 'o planejador não muda o código, então não tem árvore');
  assert.equal(stalledTree(computeState(plannerFlow(), log(thinks(1, 's1'), planStalls(), thinks(2, 's2'), plans())), 'plan'), undefined);
  assert.equal(computeState(plannerFlow(), log(thinks(1, 's1'), planStalls(), thinks(2, 's2'), plans())).unfinished.has('plan'), false, 'o resultado do planejador acaba com a travada dele');
});

test('issue 114, parte 2, critério 1: a `tree` some com a troca de base e com um resultado do implementador', () => {
  const created = { ...RUN, base: 'b1' };
  const moved = computeState(implementFlow(2), logFrom(created, [starts(1, 's1', 't5'), stall('agent_idle'), { type: 'wait_over', step: 'implement', how: 'ready', on: [], base: 'b2', found: {} }]));
  assert.equal(stalledTree(moved, 'implement'), undefined);
  assert.equal(moved.base, 'b2');
  const same = computeState(implementFlow(2), logFrom(created, [starts(1, 's1', 't5'), stall('agent_idle'), { type: 'wait_over', step: 'implement', how: 'ready', on: [], base: 'b1', found: {} }]));
  assert.equal(stalledTree(same, 'implement'), 't5', 'a mesma base não apaga nada');
});

test('issue 114, parte 2, critério 1: uma nova prova abandonada não traz de volta a conversa de antes da travada do planejador', () => {
  const reproving = flow('plan', {
    plan: agent('planner', { planned: 'write_proof', exhausted: 'ask' }),
    write_proof: agent('tester', { proof_ready: 'prove', exhausted: 'ask' }),
    prove: script('new', { passed: 'deliver', failed: 'ask' }, { prove: 'new' }),
    deliver: script('deliver', { done: 'delivered', base_changed: 'plan', conflict: 'ask' }, { deliver: 'branch' }),
    ask: person({ continue: 'plan', cancel: 'cancelled' }),
  }) as unknown as Flow;
  const created = { type: 'run_created', project: 'p', flow: 'f', base: 'b0' };
  // Entregue na base b0 com a prova 1 e a conversa s1 do planejador; depois, reaberta, com uma nova prova que é abandonada.
  const delivered = [
    thinks(1, 's1'), plans(),
    { type: 'step_started', step: 'write_proof', visit: 1, interrupted: false, tree: 'T1' },
    { type: 'step_finished', step: 'write_proof', verdict: 'proof_ready', data: { proof: { number: 1, files: [] } } },
    { type: 'step_started', step: 'prove', visit: 1, interrupted: false, tree: 'T1' },
    { type: 'step_finished', step: 'prove', verdict: 'passed', data: {} },
    { type: 'step_started', step: 'deliver', visit: 1, interrupted: false, tree: 'T1' },
    { type: 'step_finished', step: 'deliver', verdict: 'done', data: { delivery: { branch: 'fix/x', commit: 'c1', base: 'b0', from: 'refs/heads/main', attention: [] } } },
    { type: 'ended', state: 'delivered' },
    { type: 'reopened', step: 'deliver', base: 'b1', tree: 'T2' },
  ];
  const abandoned = (...between: object[]): RunState => computeState(reproving, logFrom(created, [...delivered, ...between, { type: 'ended', state: 'cancelled' }]));
  // Controle: sem travada, a marca não existe. Com a travada do planejador dentro da nova prova, ela sobrevive ao abandono.
  assert.equal(abandoned().replied?.stalled, undefined);
  const stalledState = abandoned(thinks(2, 's2'), planStalls());
  assert.deepEqual([stalledState.replied?.session, stalledState.replied?.stalled], ['s1', true]);
  const session = talkInQuestion(stalledState);
  const pieces = (session === undefined ? [] : stalledState.talks.get(session) ?? []).map(() => piece(NOW - 60_000));
  assert.equal(chooseTalk({ state: stalledState, now: NOW, saved: true, pieces }).how, 'new', 'a conversa de antes da travada não volta');
});

test('issue 114, parte 2, critério 2: duas travadas seguidas, em qualquer combinação dos motivos, param em failed com o motivo da segunda', () => {
  const reasons = ['agent_idle', 'agent_endless'];
  const seen = [2, 9].flatMap((maxVisits) => reasons.flatMap((first) => reasons.map((second) => {
    const state = computeState(implementFlow(maxVisits), log(starts(1), stall(first), starts(2), stall(second)));
    return [maxVisits, state.status, state.reason, state.started, state.current];
  })));
  assert.deepEqual(seen, [
    [2, 'failed', 'agent_idle', true, 'implement'], [2, 'failed', 'agent_endless', true, 'implement'], [2, 'failed', 'agent_idle', true, 'implement'], [2, 'failed', 'agent_endless', true, 'implement'],
    [9, 'failed', 'agent_idle', true, 'implement'], [9, 'failed', 'agent_endless', true, 'implement'], [9, 'failed', 'agent_idle', true, 'implement'], [9, 'failed', 'agent_endless', true, 'implement'],
  ]);
});

test('issue 114, parte 2, critério 2: um resultado do passo, uma resposta da pessoa e uma espera de agente zeram a conta', () => {
  // Resultado do mesmo passo: a travada seguinte é a primeira.
  const result = computeState(implementFlow(9), log(starts(1), stall('agent_idle'), starts(2), finishes('no_change'), starts(3), stall('agent_idle')));
  assert.deepEqual([result.status, result.reason ?? null], ['running', null]);
  // Resposta da pessoa, depois de a última visita ter travado.
  const answer = computeState(implementFlow(1), log(starts(1), stall('agent_idle'), ...answers(), starts(2), stall('agent_idle')));
  assert.deepEqual([answer.status, answer.reason ?? null], ['running', null]);
  // Espera que um agente aponta, no meio: a visita volta e a conta recomeça.
  const waiting = computeState(implementFlow(9), log(starts(1), stall('agent_idle'), starts(2), { type: 'waiting_on', step: 'implement', by: 'implementer', reason: 'x', on: [], usage }, starts(2), stall('agent_endless')));
  assert.deepEqual([waiting.status, waiting.reason ?? null], ['running', null]);
  // Um resultado de outro passo zera a conta do passo travado, e a conta é sempre de um passo.
  assert.equal(countStall({ step: 'implement', count: 1 }, finishes('planned', 'plan') as unknown as RunEvent), undefined);
});

test('issue 114, parte 2, critério 2: uma pausa, uma queda do condutor e uma falha de cópia não zeram a conta', () => {
  const paused = computeState(implementFlow(9), log(starts(1), stall('agent_idle'), starts(2), { type: 'paused', step: 'implement', reason: 'cost_limit', detail: 'x', usage }, resumes('cost_limit'), stall('agent_idle')));
  assert.deepEqual([paused.status, paused.reason], ['failed', 'agent_idle']);
  const dropped = computeState(implementFlow(9), log(starts(1), stall('agent_idle'), resumes('interrupted'), starts(2), stall('agent_endless')));
  assert.deepEqual([dropped.status, dropped.reason], ['failed', 'agent_endless']);
  const copy = computeState(implementFlow(9), log(starts(1), stall('agent_idle'), starts(2), stall('copy_broken'), resumes('copy_broken'), starts(3), stall('agent_idle')));
  assert.deepEqual([copy.status, copy.reason], ['failed', 'agent_idle']);
});

test('issue 114, parte 2, critério 2: as travadas de dois passos diferentes não somam duas, mesmo quando um leva ao outro', () => {
  const mixed = {
    version: 1, flow: 'f', start: 'implement',
    steps: {
      implement: { kind: 'agent', role: 'implementer', max_visits: 1, next: { done: 'delivered', blocked: 'cancelled', exhausted: 'plan' } },
      plan: { kind: 'agent', role: 'planner', max_visits: 9, next: { planned: 'implement', exhausted: 'ask' } },
      ask: { kind: 'person', question: 'Como seguir?', next: { continue: 'plan', cancel: 'cancelled' } },
    },
  } as unknown as Flow;
  const state = computeState(mixed, log(starts(1), stall('agent_idle'), thinks(1, 'p1'), stall('agent_endless', 'plan')));
  assert.deepEqual([state.status, state.current, state.reason ?? null], ['running', 'plan', null]);
});

test('issue 114, parte 2, critério 3: `resumed` abre visita e conversa novas, com a conta zerada, e libera uma visita quando as do passo acabaram', () => {
  const flow = implementFlow(2);
  const state = computeState(flow, log(starts(1), stall('agent_idle'), starts(2), stall('agent_endless'), resumes('agent_endless')));
  assert.deepEqual([state.status, visitsLeft(flow, state, 'implement')], ['running', 1]);
  assert.deepEqual(nextAction(flow, state), { do: 'run', step: 'implement', visit: 3, interrupted: false });
  assert.equal(state.session, undefined);
});

test('issue 114, parte 2, critério 3: com visitas que ainda sobram, `resumed` não dá outra', () => {
  const flow = implementFlow(3);
  const state = computeState(flow, log(starts(1), stall('agent_idle'), starts(2), stall('agent_endless'), resumes('agent_endless')));
  assert.deepEqual([visitsLeft(flow, state, 'implement'), nextAction(flow, state)], [1, { do: 'run', step: 'implement', visit: 3, interrupted: false }]);
});

test('issue 114, parte 2, critério 3: depois de `resumed`, uma travada é a primeira de novo, e não para a execução', () => {
  const flow = implementFlow(2);
  const state = computeState(flow, log(starts(1), stall('agent_idle'), starts(2), stall('agent_endless'), resumes('agent_endless'), starts(3), stall('agent_idle')));
  assert.deepEqual([state.status, state.current, state.limited], ['running', 'ask', true]);
});

test('issue 114, parte 2, critério 3: um registro antigo, retomado depois da última travada, continua no passo e não na pergunta', () => {
  // Antes desta mudança, a travada na última visita parava a execução; o `resumed` e a visita interrompida vêm depois dela.
  const flow = implementFlow(1);
  const old = [starts(1, 's1'), stall('agent_idle'), resumes('agent_idle'), { type: 'step_started', step: 'implement', visit: 1, interrupted: true, session: 's1', tree: 't1' }];
  const state = computeState(flow, log(old));
  assert.deepEqual([state.current, nextAction(flow, state)], ['implement', { do: 'run', step: 'implement', visit: 2, interrupted: true }]);
  assert.equal(state.session, 's1');
});

test('issue 114, parte 2, critério 4: `agent_broken`, `invalid_verdict` e `agent_unavailable` param na primeira, e `resumed` volta à mesma visita e conversa', () => {
  const flow = implementFlow(2);
  const seen = ['agent_broken', 'invalid_verdict', 'agent_unavailable'].map((reason) => {
    const failed = computeState(flow, log(starts(1, 's1'), stall(reason)));
    const resumed = computeState(flow, log(starts(1, 's1'), stall(reason), resumes(reason)));
    return [failed.status, failed.reason, nextAction(flow, resumed)];
  });
  assert.deepEqual(seen, [
    ['failed', 'agent_broken', { do: 'run', step: 'implement', visit: 1, interrupted: true }],
    ['failed', 'invalid_verdict', { do: 'run', step: 'implement', visit: 1, interrupted: true }],
    ['failed', 'agent_unavailable', { do: 'run', step: 'implement', visit: 1, interrupted: true }],
  ]);
});

test('issue 114, parte 2, critério 4: no tempo por etapa, depois da primeira travada é do passo; depois da segunda, é de espera', () => {
  const flow = implementFlow(9);
  const times = measureTimes(flow, log(starts(1), stall('agent_idle'), starts(2), stall('agent_endless'), resumes('agent_endless'), starts(3), finishes('done')));
  const implement = times.stages.find(({ name }) => name === 'implement');
  assert.deepEqual([times.waiting, implement?.seconds], [1, 6]);
});

test('issue 114, parte 2, critério 4: uma queda logo depois da primeira travada conta para o passo até `died_at`, e para a espera daí em diante', () => {
  const flow = implementFlow(9);
  const events = log(
    starts(1),
    stall('agent_idle'),
    { at: at(8), type: 'resumed', step: 'implement', reason: 'interrupted', died_at: at(4) },
    { at: at(9), ...starts(2) },
    { at: at(10), ...finishes('done') },
  );
  const times = measureTimes(flow, events);
  assert.deepEqual([times.waiting, times.stages.find(({ name }) => name === 'implement')?.seconds], [4, 6]);
});

test('issue 114, parte 2, critério 1: outro ticket aprovado apaga a `tree` e o aviso da travada', () => {
  const flow = {
    version: 1, flow: 'f', start: 'approve',
    steps: {
      approve: { kind: 'person', question: 'Aprova?', approves: 'ticket', next: { approved: 'implement', change_ticket: 'approve', cancel: 'cancelled' } },
      implement: { kind: 'agent', role: 'implementer', max_visits: 1, next: { done: 'delivered', exhausted: 'ask' } },
      ask: { kind: 'person', question: 'Como seguir?', next: { continue: 'implement', change_ticket: 'approve', cancel: 'cancelled' } },
    },
  } as unknown as Flow;
  const ticket = (version: number): object => ({ version, source: 't.md', sha256: String(version), title: 't' });
  const before = [
    { type: 'asked', step: 'approve', question: 'Aprova?', options: [] },
    { type: 'answered', step: 'approve', verdict: 'approved', text: '' },
    starts(1), stall('agent_idle'),
    { type: 'asked', step: 'ask', question: 'Como seguir?', options: [] },
  ];
  const created = { ...RUN, ticket: ticket(1) };
  assert.equal(stalledTree(computeState(flow, logFrom(created, before)), 'implement'), 't1');
  const state = computeState(flow, logFrom(created, [
    before,
    { type: 'answered', step: 'ask', verdict: 'change_ticket', text: '', ticket: ticket(2) },
    { type: 'asked', step: 'approve', question: 'Aprova?', options: [] },
    { type: 'answered', step: 'approve', verdict: 'approved', text: '' },
  ]));
  assert.deepEqual([state.current, state.unfinished.size], ['implement', 0]);
});

test('issue 114, parte 2, critério 1: a recusa de antes não passa para a conversa nova', () => {
  const refusal = (...bodies: (object | object[])[]): unknown[] => {
    const { rejected, untold } = computeState(implementFlow(2), log(starts(1), stall('invalid_verdict'), resumes('invalid_verdict'), ...bodies));
    return [rejected, untold];
  };
  const again = { ...starts(1), interrupted: true };
  assert.deepEqual(refusal(), ['x', undefined]);
  assert.deepEqual(refusal(again), [undefined, 'x']);
  assert.deepEqual(refusal(again, stall('agent_idle')), [undefined, undefined]);
});

test('issue 114, parte 2, critério 2: quem chegou por um limite e travou continua a dizer o limite, também depois de `resumed`', () => {
  const flow = {
    version: 1, flow: 'f', start: 'implement',
    steps: {
      implement: { kind: 'agent', role: 'implementer', max_visits: 1, next: { done: 'delivered', no_change: 'implement', exhausted: 'review' } },
      review: { kind: 'agent', role: 'reviewer', max_visits: 9, next: { clean: 'delivered', defect: 'ask', exhausted: 'ask' } },
      ask: { kind: 'person', question: 'Como seguir?', next: { continue: 'implement', cancel: 'cancelled' } },
    },
  } as unknown as Flow;
  const reviews = (n: number): object => ({ type: 'step_started', step: 'review', visit: n, interrupted: false, session: `r${n}`, tree: 't2' });
  const defect = { type: 'step_finished', step: 'review', verdict: 'defect', data: { review: { number: 1, findings: [], notes: [], guards: [] } } };
  const asked = { type: 'asked', step: 'ask', question: 'Como seguir?', options: [] };
  const stopOf = (...between: (object | object[])[]): unknown => computeState(flow, log(starts(1), finishes('no_change'), ...between, defect, asked)).stops.at(-1);
  const plain = stopOf(reviews(1));
  assert.deepEqual(plain, { step: 'implement', verdict: 'exhausted' });
  assert.deepEqual(stopOf(reviews(1), stall('agent_idle', 'review'), reviews(2)), plain);
  assert.deepEqual(stopOf(reviews(1), stall('agent_idle', 'review'), reviews(2), stall('agent_idle', 'review'), resumes('agent_idle', 'review'), reviews(3)), plain);
});

test('issue 114, parte 2, critério 3: num registro antigo, `resumed` na última visita volta ao passo sem falar de limite', () => {
  const state = computeState(implementFlow(1), log(starts(1), stall('agent_idle'), resumes('agent_idle')));
  assert.deepEqual([state.current, state.limited], ['implement', false]);
});

test('issue 114, parte 2, critério 4: num registro antigo, o tempo parado até `resumed` é de espera', () => {
  // Antes desta mudança, a primeira travada já parava a execução: as dez horas até o `resumed` são da pessoa.
  const times = measureTimes(implementFlow(9), log(
    starts(1), stall('agent_idle'), { at: at(36_002), ...resumes('agent_idle') },
    { at: at(36_003), ...starts(1), interrupted: true }, { at: at(36_004), ...finishes('done') },
  ));
  assert.deepEqual([times.waiting, times.stages.find(({ name }) => name === 'implement')?.seconds], [36_000, 4]);
});

// Os testes abaixo abrem a caixa, com o Claude de mentira. Dentro da caixa do Ovenbird não rodam: o `bwrap` não abre outro dentro dela.

/** Um roteiro que edita, gasta e trava com 401 usos de ferramenta. */
const STALLS_ON_USES = `${EDIT} spend(0.2); for (let i = 0; i < 401; i++) used('Read'); await sleep(60000);`;

test('issue 114, parte 2, critério 1, processo: a primeira visita edita e trava; a segunda vê a mesma árvore, em outra conversa, e entrega', async (t: TestContext) => {
  const world = new AgentWorld(t, {
    script: {
      implementer: [STALLS_ON_USES, `if (resumed) process.exit(9); answer('done', { summary: 'troquei a cor' });`],
    },
  });
  const id = await world.approved();
  assert.equal((await world.settled(id)).state, 'delivered');
  const calls = world.calls(id, 'implementer');
  assert.equal(calls.length, 2);
  assert.equal(flag(calls[1]!, '--resume'), undefined, 'a segunda abre outra conversa');
  assert.notEqual(flag(calls[1]!, '--session-id'), flag(calls[0]!, '--session-id'));
  assert.match(calls[1]!.prompt, /em uma conversa que se perdeu/);
  const started = world.events(id).filter((event) => event.type === 'step_started' && event.step === 'implement') as Record<string, any>[];
  assert.deepEqual(started.map((event) => [event.visit, event.interrupted]), [[1, false], [2, false]]);
  assert.equal(started[0]!.tree, started[1]!.tree, 'a segunda parte da árvore que a primeira travou');
  const finished = world.events(id).find((event) => event.type === 'step_finished' && event.step === 'implement') as Record<string, any>;
  assert.equal(finished.verdict, 'done', 'a mudança da primeira conta, e não é no_change');
  assert.match(world.delivered(id, 'src/color.ts'), /#0af/);
});

test('issue 114, parte 2, critério 1, processo: o planejador que travou abre outra conversa, com o aviso, e o implementador que volta a ele segue', async (t: TestContext) => {
  const world = new AgentWorld(t, {
    script: {
      // A conversa só continua se o modelo falou e o gasto foi dito: por isso os dois planos falam e gastam.
      planner: [`speak('um'); spend(1); plan();`, `for (let i = 0; i < 401; i++) used('Read'); await sleep(60000);`, `speak('tres'); spend(1); plan();`],
      implementer: [`${EDIT} answer('blocked', { summary: 'falta um plano', stop: { tried: ['x'] } });`, `fs.writeFileSync('src/color.ts', 'export const formatColor = () => "#0bf";\\n'); answer('done', { summary: 'outra cor' });`],
    },
  });
  const id = await world.approved();
  assert.equal((await world.settled(id)).state, 'delivered');
  const [first, second, third] = world.calls(id, 'planner');
  assert.equal(flag(second!, '--resume'), flag(first!, '--session-id'), 'a segunda continua a conversa do planejador');
  assert.equal(flag(third!, '--resume'), undefined, 'a terceira abre outra conversa');
  assert.notEqual(flag(third!, '--session-id'), flag(second!, '--session-id'));
  assert.match(third!.prompt, /em uma conversa que se perdeu/);
});

test('issue 114, parte 2, critério 3, processo: duas travadas param em failed; `resume` abre visita e conversa novas, e a terceira responde done', async (t: TestContext) => {
  const world = new AgentWorld(t, {
    script: {
      implementer: [STALLS_ON_USES, `for (let i = 0; i < 401; i++) used('Read'); await sleep(60000);`, `if (resumed) process.exit(9); answer('done', { summary: 'troquei a cor' });`],
    },
  });
  const id = await world.approved();
  const stopped = await world.settled(id);
  assert.equal(stopped.state, 'failed');
  const status = world.cli('status', id);
  assert.match(status.out, /failed \(agent_endless\)/);
  assert.match(status.out, /log do passo:/);
  assert.equal(world.cli('resume', id).code, 0);
  assert.equal((await world.settled(id)).state, 'delivered');
  const calls = world.calls(id, 'implementer');
  assert.equal(calls.length, 3);
  assert.ok(calls.every((call) => flag(call, '--resume') === undefined));
  const finished = world.events(id).find((event) => event.type === 'step_finished' && event.step === 'implement') as Record<string, any>;
  assert.equal(finished.verdict, 'done');
});

test('issue 114, parte 2, critério 1, processo: com uma visita só, a travada vai para a pergunta, e depois de `continue` a visita seguinte responde done', async (t: TestContext) => {
  const world = new AgentWorld(t, {
    steps: agentSteps({ implement: { kind: 'agent', role: 'implementer', max_visits: 1, next: { done: 'prove', contradiction: 'ask', blocked: 'plan', no_change: 'plan', exhausted: 'ask' } } }),
    script: { implementer: [STALLS_ON_USES, `answer('done', { summary: 'troquei a cor' });`] },
  });
  const id = await world.approved();
  await world.settled(id);
  assert.match(world.cli('status', id).out, /interrompido/);
  assert.equal(world.cli('answer', id, 'continue').code, 0);
  assert.equal((await world.settled(id)).state, 'delivered');
  const finished = world.events(id).find((event) => event.type === 'step_finished' && event.step === 'implement') as Record<string, any>;
  assert.equal(finished.verdict, 'done');
});
