import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emptyStream, readLine, windowOf, type Stream } from '../src/agent/claude.ts';
import type { Flow } from '../src/run/flow.ts';
import type { EventBody, RunEvent, Usage } from '../src/run/journal.ts';
import { chooseTalk, talkInQuestion, type Piece, type Talk } from '../src/agent/planner-talk.ts';
import { computeState, type RunState } from '../src/run/state.ts';

// Os limites da spec aparecem como números nos testes; a constante do código não entra aqui.

const NOW = Date.UTC(2026, 11, 30, 12);
const MILLION = 1_000_000;
const ago = (seconds: number): number => NOW - seconds * 1000;

const FLOW = {
  version: 1, flow: 'f', start: 'approve',
  steps: {
    approve: { kind: 'person', question: 'Como seguir?', approves: 'ticket', next: { approved: 'plan', approved_short: 'plan', change_ticket: 'approve', cancel: 'cancelled' } },
    plan: { kind: 'agent', role: 'planner', max_visits: 9, next: { planned: 'implement', product_question: 'ask', exhausted: 'ask' } },
    implement: { kind: 'agent', role: 'implementer', max_visits: 9, next: { done: 'delivered', blocked: 'plan', contradiction: 'ask', no_change: 'ask', exhausted: 'ask' } },
    ask: { kind: 'person', question: 'Como seguir?', next: { continue: 'plan', change_ticket: 'approve', cancel: 'cancelled' } },
  },
} as unknown as Flow;

// Um fluxo com prova: a de antes, a refeita por `base_changed`, e a entrega.
const PROVING = {
  version: 1, flow: 'f', start: 'write_proof',
  steps: {
    write_proof: { kind: 'agent', role: 'tester', max_visits: 9, next: { proof_ready: 'prove_old' } },
    prove_old: { kind: 'script', prove: 'old', next: { ready: 'plan', failed: 'ask' } },
    plan: { kind: 'agent', role: 'planner', max_visits: 9, next: { planned: 'implement', product_question: 'ask', exhausted: 'ask' } },
    implement: { kind: 'agent', role: 'implementer', max_visits: 9, next: { done: 'prove', blocked: 'plan', contradiction: 'ask', no_change: 'ask', exhausted: 'ask' } },
    prove: { kind: 'script', prove: 'new', next: { passed: 'deliver', failed: 'ask' } },
    deliver: { kind: 'script', deliver: 'branch', next: { done: 'delivered', base_changed: 'prove_old', conflict: 'ask' } },
    ask: { kind: 'person', question: 'Como seguir?', next: { continue: 'plan', cancel: 'cancelled' } },
  },
} as unknown as Flow;

const PLAN = { revision: 1, reason: 'r', files: ['src/a.ts'], steps: ['mudar'], avoid: [], reuse: { project: 'nada', platform: 'nada', dependencies: 'nada' } };
const usage = (session_usd: number): Usage => ({ usd: 1, seconds: 1, models: ['m'], session_usd, cycles: 0 });
const ticket = { version: 1, sha256: 'um', source: 'ticket.md', found: {} };

/** Os eventos, com um segundo entre eles, e a hora de `at` se a prova pede outra. */
function log(bodies: EventBody[], at?: string): RunEvent[] {
  return bodies.map((body, i) => ({ v: 1, seq: i + 1, at: at ?? new Date(NOW - (bodies.length - i) * 1000).toISOString(), ...body }) as RunEvent);
}
const stateOf = (bodies: EventBody[], at?: string, flow: Flow = FLOW): RunState => computeState(flow, log(bodies, at));
const decide = (state: RunState, pieces: (Piece | undefined)[], saved = true): Talk => chooseTalk({ state, now: NOW, saved, pieces });

const approved: EventBody[] = [
  { type: 'run_created', project: 'p', flow: 'f', base: 'aaa', ticket },
  { type: 'asked', step: 'approve', question: 'Como seguir?', options: ['approved', 'cancel'] },
  { type: 'answered', step: 'approve', verdict: 'approved', text: '' },
];
const thinks = (session: string, visit: number, tree: string, interrupted = false): EventBody[] => [{ type: 'step_started', step: 'plan', visit, interrupted, session, tree }];
const plans = (session_usd: number): EventBody[] => [{ type: 'step_finished', step: 'plan', verdict: 'planned', data: { plan: PLAN }, usage: usage(session_usd) }];
const question = (): EventBody[] => [{ type: 'step_finished', step: 'plan', verdict: 'product_question', data: { stop: { reason: 'missing', tried: ['li'] } }, usage: usage(1) }];
const answersAsk = (verdict: string): EventBody[] => [
  { type: 'asked', step: 'ask', question: 'Como seguir?', options: ['continue'] },
  { type: 'answered', step: 'ask', verdict, text: '' },
];
const stops = (session: string, visit: number): EventBody[] => [
  { type: 'step_started', step: 'implement', visit, interrupted: false, session, tree: 'x' },
  { type: 'step_finished', step: 'implement', verdict: 'blocked', data: { stop: { tried: ['tentei'] } }, usage: usage(1) },
];
const pauses = (session_usd: number): EventBody[] => [
  { type: 'paused', step: 'plan', reason: 'cost_limit', detail: 'limite', usage: usage(session_usd) },
  { type: 'resumed', step: 'plan', reason: 'cost_limit' },
];
const resumes = (reason: string): EventBody[] => [{ type: 'resumed', step: 'plan', reason }];

const SIMPLE: EventBody[] = [...approved, ...thinks('s1', 1, 't1'), ...plans(1), ...stops('i1', 1)];
const VISITING: EventBody[] = [...SIMPLE, ...thinks('s1', 2, 't2')];

/** Um trecho com estas linhas da saída, escrito `seconds` segundos antes de agora. */
function pieceOf(lines: object[], seconds: number): Piece {
  const stream: Stream = emptyStream();
  for (const line of lines) readLine(stream, JSON.stringify(line));
  return { stream, wroteAt: ago(seconds) };
}
function speech(size: number, { model = 'm', fiveMinutes = 0 }: { model?: string; fiveMinutes?: number } = {}): object {
  return {
    type: 'assistant',
    message: {
      model, content: [],
      usage: { input_tokens: 1000, output_tokens: 1, cache_creation_input_tokens: 99, cache_read_input_tokens: size - 1100, cache_creation: { ephemeral_5m_input_tokens: fiveMinutes, ephemeral_1h_input_tokens: 99 } },
    },
  };
}
const ending = (window: number, model = 'm'): object => ({ type: 'result', subtype: 'success', is_error: false, total_cost_usd: 1, modelUsage: { [model]: { contextWindow: window } } });
const bom = (size: number, window: number, seconds: number): Piece => pieceOf([speech(size), ending(window)], seconds);
const good = (seconds = 240): Piece => bom(1500, MILLION, seconds);
const mute = (): Piece => pieceOf([], 1);

// Critério 1: a decisão de continuar a conversa da última resposta do planejador.

test('issue 30, critério 1: depois de um blocked, a conversa do plano continua', () => {
  assert.deepEqual(decide(stateOf(SIMPLE), [good()]), { how: 'continue', session: 's1', counted: 1, trees: ['t1'] });
});

test('issue 30, critério 1: a terceira resposta do planejador continua a mesma conversa, com as três árvores', () => {
  const bodies = [...approved, ...thinks('s1', 1, 't1'), ...plans(1), ...stops('i1', 1), ...thinks('s1', 2, 't2'), ...plans(2), ...stops('i2', 2), ...thinks('s1', 3, 't3'), ...plans(3), ...stops('i3', 3)];
  assert.deepEqual(decide(stateOf(bodies), [good(), good(), good()]), { how: 'continue', session: 's1', counted: 3, trees: ['t1', 't2', 't3'] });
});

test('issue 30, critério 1: uma pergunta à pessoa também é resposta, e a conversa dela continua quando ela responde', () => {
  const bodies = [...approved, ...thinks('s1', 1, 't1'), ...question(), ...answersAsk('continue')];
  assert.deepEqual(decide(stateOf(bodies), [good()]), { how: 'continue', session: 's1', counted: 1, trees: ['t1'] });
});

test('issue 30, critério 1: se o planejador respondeu numa segunda conversa, é ela que continua', () => {
  const bodies = [...approved, ...thinks('s1', 1, 't1'), ...plans(1), ...stops('i1', 1), ...thinks('s2', 2, 't2'), ...plans(2), ...stops('i2', 2)];
  assert.deepEqual(decide(stateOf(bodies), [good()]), { how: 'continue', session: 's2', counted: 2, trees: ['t2'] });
});

test('issue 30, critério 1: a conversa do implementador nunca é a que continua', () => {
  const talk = decide(stateOf(SIMPLE), [good()]);
  assert.equal(talk.how, 'continue');
  assert.equal((talk as { session: string }).session, 's1');
});

test('issue 30, critério 1: as árvores saem na ordem, e t1, t2, t1 fica inteiro', () => {
  const bodies = [...approved, ...thinks('s1', 1, 't1'), ...plans(1), ...stops('i1', 1), ...thinks('s1', 2, 't2'), ...plans(2), ...stops('i2', 2), ...thinks('s1', 3, 't1'), ...plans(3), ...stops('i3', 3)];
  assert.deepEqual(decide(stateOf(bodies), [good(), good(), good()]), { how: 'continue', session: 's1', counted: 3, trees: ['t1', 't2', 't1'] });
});

test('issue 30, critério 1: uma árvore igual à anterior não se repete', () => {
  const bodies = [...approved, ...thinks('s1', 1, 't1'), ...plans(1), ...stops('i1', 1), ...thinks('s1', 2, 't1'), ...plans(2), ...stops('i2', 2), ...thinks('s1', 3, 't2'), ...plans(3), ...stops('i3', 3)];
  assert.deepEqual(decide(stateOf(bodies), [good(), good(), good()]), { how: 'continue', session: 's1', counted: 3, trees: ['t1', 't2'] });
});

// Critério 4: a conversa abre outra quando uma das linhas da tabela vale.

test('issue 30, critério 4: sem a conversa no disco, abre outra', () => {
  assert.deepEqual(decide(stateOf(SIMPLE), [good()], false), { how: 'new' });
});

test('issue 30, critério 4: falta a saída de um trecho da conversa, abre outra', () => {
  assert.deepEqual(decide(stateOf(VISITING), [good(), undefined]), { how: 'new' });
});

test('issue 30, critério 4: uma lista de trechos mais curta que a conversa abre outra', () => {
  assert.deepEqual(decide(stateOf(VISITING), [good()]), { how: 'new' });
});

test('issue 30, critério 4: 3299 s desde a última escrita continua', () => {
  assert.equal(decide(stateOf(SIMPLE), [good(3299)]).how, 'continue');
});

test('issue 30, critério 4: 3300 s desde a última escrita abre outra', () => {
  assert.deepEqual(decide(stateOf(SIMPLE), [good(3300)]), { how: 'new' });
});

test('issue 30, critério 4: a hora vem da última escrita na saída, e não da hora do evento', () => {
  const old = '2026-01-01T00:00:00.000Z';
  assert.equal(decide(stateOf(SIMPLE, old), [good(60)]).how, 'continue');
  assert.deepEqual(decide(stateOf(SIMPLE), [good(3300)]), { how: 'new' });
});

test('issue 30, critério 4: a última fala de modelo conta, e não um trecho mudo depois dela', () => {
  const bodies = [...approved, ...thinks('s1', 1, 't1'), ...plans(1), ...stops('i1', 1), ...thinks('s1', 2, 't2'), ...plans(2), ...stops('i2', 2)];
  assert.deepEqual(decide(stateOf(bodies), [good(3300), mute()]), { how: 'new' });
  assert.equal(decide(stateOf(bodies), [good(3299), mute()]).how, 'continue');
});

test('issue 30, critério 4: a última resposta escreveu no cache de 5 minutos, abre outra', () => {
  assert.deepEqual(decide(stateOf(SIMPLE), [pieceOf([speech(1500, { fiveMinutes: 1 }), ending(MILLION)], 240)]), { how: 'new' });
});

test('issue 30, critério 4: uma fala sem o uso que diz o tamanho abre outra', () => {
  const lines = [speech(1500), { type: 'assistant', message: { model: 'm', content: [] } }, ending(MILLION)];
  assert.deepEqual(decide(stateOf(SIMPLE), [pieceOf(lines, 240)]), { how: 'new' });
});

test('issue 30, critério 4: sem janela do modelo em nenhuma saída da conversa, abre outra', () => {
  assert.deepEqual(decide(stateOf(SIMPLE), [pieceOf([speech(1500)], 240)]), { how: 'new' });
});

test('issue 30, critério 4: a janela pode vir de outra saída da conversa', () => {
  const bodies = [...approved, ...thinks('s1', 1, 't1'), ...plans(1), ...stops('i1', 1), ...thinks('s1', 2, 't2'), ...plans(2), ...stops('i2', 2)];
  assert.deepEqual(decide(stateOf(bodies), [good(), pieceOf([speech(1500)], 60)]), { how: 'continue', session: 's1', counted: 2, trees: ['t1', 't2'] });
});

test('issue 30, critério 4: metade da janela de 1.000.000: 500.000 continua', () => {
  assert.equal(decide(stateOf(SIMPLE), [bom(500_000, MILLION, 240)]).how, 'continue');
});

test('issue 30, critério 4: metade da janela de 1.000.000: 500.001 abre outra', () => {
  assert.deepEqual(decide(stateOf(SIMPLE), [bom(500_001, MILLION, 240)]), { how: 'new' });
});

test('issue 30, critério 4: metade da janela de 200.000: 100.000 continua', () => {
  assert.equal(decide(stateOf(SIMPLE), [bom(100_000, 200_000, 240)]).how, 'continue');
});

test('issue 30, critério 4: metade da janela de 200.000: 100.001 abre outra', () => {
  assert.deepEqual(decide(stateOf(SIMPLE), [bom(100_001, 200_000, 240)]), { how: 'new' });
});

test('issue 30, critério 4: uma linha <synthetic> não conta como fala', () => {
  const lines = [speech(1500), speech(600_000, { model: '<synthetic>' }), ending(MILLION)];
  assert.equal(decide(stateOf(SIMPLE), [pieceOf(lines, 240)]).how, 'continue');
});

test('issue 30, critério 4: o nome da fala com data e a chave com [1m] são o mesmo modelo', () => {
  const lines = [speech(1500, { model: 'claude-opus-5-6-20260101' }), ending(MILLION, 'claude-opus-5-6[1m]')];
  assert.equal(decide(stateOf(SIMPLE), [pieceOf(lines, 240)]).how, 'continue');
  assert.equal(windowOf(pieceOf(lines, 240).stream, 'claude-opus-5-6-20260101'), MILLION);
});

test('issue 30, critério 4: a janela de outro modelo não vale para a fala', () => {
  const lines = [speech(1500, { model: 'claude-opus-5-6' }), ending(MILLION, 'claude-sonnet-5-6')];
  assert.deepEqual(decide(stateOf(SIMPLE), [pieceOf(lines, 240)]), { how: 'new' });
});

test('issue 30, critério 4: entre dois modelos com o mesmo começo, vale a janela do que falou, em qualquer ordem', () => {
  const sizes = { 'claude-opus-5': MILLION, 'claude-opus-5-6[1m]': 200_000 };
  const flipped = { 'claude-opus-5-6[1m]': 200_000, 'claude-opus-5': MILLION };
  for (const model of ['claude-opus-5-6', 'claude-opus-5-6-20260101']) {
    for (const windows of [sizes, flipped]) {
      const end = { type: 'result', subtype: 'success', is_error: false, total_cost_usd: 1, modelUsage: Object.fromEntries(Object.entries(windows).map(([name, contextWindow]) => [name, { contextWindow }])) };
      assert.equal(decide(stateOf(SIMPLE), [pieceOf([speech(100_000, { model }), end], 240)]).how, 'continue');
      assert.deepEqual(decide(stateOf(SIMPLE), [pieceOf([speech(100_001, { model }), end], 240)]), { how: 'new' });
    }
  }
});

test('issue 30, critério 4: se duas saídas da conversa dizem a janela, vale a mais nova', () => {
  const state = stateOf([...SIMPLE, ...thinks('s1', 2, 't2'), ...plans(2), ...stops('i2', 2)]);
  assert.deepEqual(decide(state, [bom(1500, MILLION, 240), bom(150_000, 200_000, 60)]), { how: 'new' });
  assert.equal(decide(state, [bom(1500, 200_000, 240), bom(150_000, MILLION, 60)]).how, 'continue');
});

test('issue 30, critério 4: um ticket trocado pela pessoa abre outra conversa', () => {
  const state = stateOf([
    ...approved, ...thinks('s1', 1, 't1'), ...question(), ...answersAsk('change_ticket'),
    { type: 'asked', step: 'approve', question: 'Como seguir?', options: ['approved'] },
    { type: 'answered', step: 'approve', verdict: 'change_ticket', text: '', ticket: { ...ticket, version: 2, sha256: 'dois' } },
    { type: 'asked', step: 'approve', question: 'Como seguir?', options: ['approved'] },
    { type: 'answered', step: 'approve', verdict: 'approved', text: '' },
  ]);
  assert.equal(state.current, 'plan');
  assert.deepEqual(decide(state, [good()]), { how: 'new' });
});

test('issue 30, critério 4: sem nenhuma fala, abre outra', () => {
  assert.deepEqual(decide(stateOf(SIMPLE), [pieceOf([ending(MILLION)], 240)]), { how: 'new' });
});

test('issue 30, critério 4: um trecho sem gasto dito, que não é desta visita, abre outra', () => {
  const bodies: EventBody[] = [
    ...approved, ...thinks('s1', 1, 't1'),
    { type: 'failed', step: 'plan', reason: 'agent_broken', detail: 'caiu' } as EventBody,
    { type: 'resumed', step: 'plan', reason: 'agent_broken' },
    ...thinks('s1', 1, 't1', true), ...plans(1), ...stops('i1', 1),
  ];
  assert.deepEqual(decide(stateOf(bodies), [good(), good()]), { how: 'new' });
});

test('issue 30, critério 4: uma espera apontada pelo planejador abre outra conversa', () => {
  const bodies: EventBody[] = [
    ...SIMPLE,
    { type: 'waiting_on', step: 'plan', by: 'planner', reason: 'espera', on: [{ run: 'aaaaaa' }], usage: usage(1) },
    { type: 'wait_over', step: 'plan', how: 'released', on: [{ run: 'aaaaaa' }], found: {} },
  ];
  assert.deepEqual(decide(stateOf(bodies), [good()]), { how: 'new' });
});

test('issue 30, critério 4: depois de uma resposta nova do planejador, a espera antiga não vale mais', () => {
  const bodies: EventBody[] = [
    ...SIMPLE,
    { type: 'waiting_on', step: 'plan', by: 'planner', reason: 'espera', on: [{ run: 'aaaaaa' }], usage: usage(1) },
    { type: 'wait_over', step: 'plan', how: 'released', on: [{ run: 'aaaaaa' }], found: {} },
    ...thinks('s1', 2, 't2'), ...plans(2), ...stops('i2', 2),
  ];
  assert.deepEqual(decide(stateOf(bodies), [good(), good(), good()]), { how: 'continue', session: 's1', counted: 2, trees: ['t1', 't2'] });
});

test('issue 30, critério 4: uma espera apontada pelo implementador, com a mesma base, não impede', () => {
  const bodies: EventBody[] = [
    ...SIMPLE,
    { type: 'step_started', step: 'implement', visit: 2, interrupted: false, session: 'i2', tree: 'x' },
    { type: 'waiting_on', step: 'implement', by: 'implementer', reason: 'espera', on: [{ run: 'aaaaaa' }], usage: usage(1) },
    { type: 'wait_over', step: 'implement', how: 'released', on: [{ run: 'aaaaaa' }], found: {} },
  ];
  assert.deepEqual(decide(stateOf(bodies), [good()]), { how: 'continue', session: 's1', counted: 1, trees: ['t1'] });
});

test('issue 30, critério 4: base, prova, caminho ou versão do ticket diferentes abrem outra conversa', () => {
  const state = stateOf(SIMPLE);
  assert.deepEqual(decide({ ...state, base: 'ccc' }, [good()]), { how: 'new' });
  assert.deepEqual(decide({ ...state, proof: { proof: { number: 2, cases: [], files: {} }, late: false, flaky: [] } }, [good()]), { how: 'new' });
  assert.deepEqual(decide({ ...state, ticket: { ...state.ticket!, version: 2 } }, [good()]), { how: 'new' });
});

test('issue 30, critério 4: um caminho curto que virou completo abre outra conversa', () => {
  const short = stateOf([...approved.slice(0, 2), { type: 'answered', step: 'approve', verdict: 'approved_short', text: '' }, ...thinks('s1', 1, 't1'), ...plans(1), ...stops('i1', 1)]);
  assert.equal(short.path, 'short');
  assert.equal(decide(short, [good()]).how, 'continue');
  assert.deepEqual(decide({ ...short, path: 'full' }, [good()]), { how: 'new' });
});

// Critério 5: resumir a conversa, ou tentar, abre outra.

test('issue 30, critério 5: uma conversa que o programa começou a resumir abre outra', () => {
  const lines = [speech(1500), { type: 'system', subtype: 'status', status: 'compacting' }, ending(MILLION)];
  assert.deepEqual(decide(stateOf(SIMPLE), [pieceOf(lines, 240)]), { how: 'new' });
});

test('issue 30, critério 5: uma conversa resumida, com o aviso de fim do resumo, abre outra', () => {
  const lines = [speech(1500), { type: 'system', subtype: 'compact_boundary' }, ending(MILLION)];
  assert.deepEqual(decide(stateOf(SIMPLE), [pieceOf(lines, 240)]), { how: 'new' });
});

test('issue 30, critério 5: um resumo no primeiro trecho abre outra, mesmo com o último bom', () => {
  const state = stateOf([...SIMPLE, ...thinks('s1', 2, 't2'), ...plans(2), ...stops('i2', 2)]);
  for (const event of [{ type: 'system', subtype: 'status', status: 'compacting' }, { type: 'system', subtype: 'compact_boundary' }]) {
    assert.deepEqual(decide(state, [pieceOf([speech(1500), event, ending(MILLION)], 240), good(60)]), { how: 'new' });
  }
});

test('issue 30, critério 5: um status sem o resumo, com status null, não conta', () => {
  const lines = [speech(1500), { type: 'system', subtype: 'status', status: null }, ending(MILLION)];
  assert.equal(decide(stateOf(SIMPLE), [pieceOf(lines, 240)]).how, 'continue');
});

// Critério 7: a visita interrompida e retomada.

const PAUSED = [...VISITING, ...pauses(2)];
const CRASHED = [...VISITING, ...resumes('interrupted')];
const CRASHED_AGAIN = [...CRASHED, ...thinks('s1', 2, 't2', true), ...plans(2), ...stops('i2', 2)];
const RETOMADA: [string, EventBody[], (Piece | undefined)[], Talk][] = [
  ['interrompida, com o trecho de 60 s que falou: segue de onde parou', PAUSED, [good(), bom(1500, MILLION, 60)], { how: 'go_on', session: 's1', counted: 2 }],
  ['interrompida, com um trecho mudo: a mesma conversa, com o texto de quem volta', PAUSED, [good(), mute()], { how: 'continue', session: 's1', counted: 2, trees: ['t1', 't2'] }],
  ['interrompida, com o trecho de 9.000 s e o de 3.299 s: segue de onde parou', PAUSED, [bom(1500, MILLION, 9000), bom(1500, MILLION, 3299)], { how: 'go_on', session: 's1', counted: 2 }],
  ['interrompida, com o trecho de 9.000 s e o de 3.300 s: abre outra', PAUSED, [bom(1500, MILLION, 9000), bom(1500, MILLION, 3300)], { how: 'new' }],
  ['interrompida, com o trecho de 3.300 s e um mudo: abre outra', PAUSED, [bom(1500, MILLION, 3300), mute()], { how: 'new' }],
  ['interrompida, com o trecho de 500.001 de 1.000.000: abre outra', PAUSED, [good(), bom(500_001, MILLION, 60)], { how: 'new' }],
  ['caiu e retomada, com o trecho que só tem a fala: segue de onde parou', CRASHED, [good(), pieceOf([speech(1500)], 60)], { how: 'go_on', session: 's1', counted: 1 }],
  ['caiu e voltou a responder na mesma visita: o trecho da queda sem gasto dito abre outra', CRASHED_AGAIN, [good(), good(), good()], { how: 'new' }],
  ['interrompida, com um trecho que só tem o fim: a mesma conversa', PAUSED, [good(), pieceOf([ending(MILLION)], 60)], { how: 'continue', session: 's1', counted: 2, trees: ['t1', 't2'] }],
];
for (const [name, bodies, pieces, expected] of RETOMADA) {
  test(`issue 30, critério 7: ${name}`, () => {
    assert.deepEqual(decide(stateOf(bodies), pieces), expected);
  });
}

test('issue 30, critério 7: falou, caiu, voltou muda e caiu de novo: a mesma visita segue de onde parou', () => {
  const state = stateOf([...CRASHED, ...thinks('s1', 2, 't2', true), ...resumes('interrupted')]);
  assert.deepEqual(decide(state, [good(), good(60), mute()]), { how: 'go_on', session: 's1', counted: 1 });
});

test('issue 30, critério 7: a conversa em questão é a da visita interrompida, ou a da última resposta', () => {
  assert.equal(talkInQuestion(stateOf(approved)), undefined);
  assert.equal(talkInQuestion(stateOf(SIMPLE)), 's1');
  assert.equal(talkInQuestion(stateOf([...SIMPLE, ...thinks('s5', 2, 't2'), ...pauses(1)])), 's5');
});

const SEM_RESPOSTA: [string, EventBody[], (Piece | undefined)[], boolean, Talk][] = [
  ['sem resposta ainda, com o trecho de 9.000 s: segue de onde parou', [...approved, ...thinks('s1', 1, 't1'), ...pauses(1)], [bom(900_000, MILLION, 9000)], true, { how: 'go_on', session: 's1', counted: 1 }],
  ['sem resposta ainda e a conversa não está no disco: abre outra', [...approved, ...thinks('s1', 1, 't1'), ...pauses(1)], [bom(900_000, MILLION, 9000)], false, { how: 'new' }],
  ['a conversa de uma visita que não é a respondida: segue de onde parou', [...SIMPLE, ...thinks('s5', 2, 't2'), ...pauses(1)], [bom(900_000, MILLION, 9000)], true, { how: 'go_on', session: 's5', counted: 1 }],
];
for (const [name, bodies, pieces, saved, expected] of SEM_RESPOSTA) {
  test(`issue 30, critério 7: ${name}`, () => {
    assert.deepEqual(decide(stateOf(bodies), pieces, saved), expected);
  });
}

// Critério 8: o gasto da conversa é o que a conversa já tem contado, e não uma soma de visitas.

test('issue 30, critério 8: o gasto já contado é o total da conversa, e não a soma das visitas', () => {
  const bodies = [...approved, ...thinks('s1', 1, 't1'), ...plans(3.1), ...stops('i1', 1), ...thinks('s1', 2, 't2'), ...plans(4.75), ...stops('i2', 2)];
  assert.deepEqual(decide(stateOf(bodies), [good(), good()]), { how: 'continue', session: 's1', counted: 4.75, trees: ['t1', 't2'] });
});

// Critério 9: a decisão sai só dos eventos e das saídas que já existem.

test('issue 30, critério 9: a decisão sai só dos eventos de hoje e das saídas guardadas', () => {
  assert.deepEqual(decide(stateOf(SIMPLE), [good()]), { how: 'continue', session: 's1', counted: 1, trees: ['t1'] });
});

// Critério 4, o que muda a base: startOver, goBack, reopen e giveUp.

const PROVED: EventBody[] = [
  { type: 'run_created', project: 'p', flow: 'f', base: 'aaa' },
  { type: 'step_started', step: 'write_proof', visit: 1, interrupted: false },
  { type: 'step_finished', step: 'write_proof', verdict: 'proof_ready', data: { proof: { number: 1 } } },
  { type: 'step_started', step: 'prove_old', visit: 1, interrupted: false },
  { type: 'step_finished', step: 'prove_old', verdict: 'ready', data: {} },
  { type: 'step_started', step: 'plan', visit: 1, interrupted: false, session: 's1', tree: 't1' },
  { type: 'step_finished', step: 'plan', verdict: 'planned', data: { plan: PLAN }, usage: usage(1) },
  { type: 'step_started', step: 'implement', visit: 1, interrupted: false, session: 'i1', tree: 't1' },
  { type: 'step_finished', step: 'implement', verdict: 'done', data: {}, usage: usage(1) },
  { type: 'step_started', step: 'prove', visit: 1, interrupted: false, tree: 'T1' },
  { type: 'step_finished', step: 'prove', verdict: 'passed', data: {} },
  { type: 'step_started', step: 'deliver', visit: 1, interrupted: false, tree: 'T1' },
  { type: 'step_finished', step: 'deliver', verdict: 'done', data: { delivery: { branch: 'fix/x', commit: 'c1', base: 'aaa', from: 'refs/heads/main', attention: [] } } },
  { type: 'ended', state: 'delivered' },
];
const TO_PROVE = PROVED.slice(0, 11);
const BASE_CHANGED: EventBody[] = [
  ...TO_PROVE,
  { type: 'step_started', step: 'deliver', visit: 1, interrupted: false, tree: 'T1' },
  { type: 'step_finished', step: 'deliver', verdict: 'base_changed', data: { base: 'bbb', tree: 'T2' } },
];
const REOPENED: EventBody[] = [{ type: 'reopened', step: 'deliver', base: 'bbb', tree: 'T2' }];
const BROKEN: EventBody[] = [
  { type: 'failed', step: 'deliver', reason: 'checks_broken', detail: 'os testes não rodam' },
  { type: 'resumed', step: 'deliver', reason: 'checks_broken' },
  { type: 'step_finished', step: 'deliver', verdict: 'conflict', data: {} },
  ...answersAsk('continue'),
];
const PROVING_PIECES = [good()];

test('issue 30, critério 4: startOver com base nova abre outra conversa', () => {
  const bodies: EventBody[] = [
    ...PROVED.slice(0, 7),
    { type: 'step_started', step: 'implement', visit: 1, interrupted: false, session: 'i1', tree: 't1' },
    { type: 'waiting_on', step: 'implement', by: 'implementer', reason: 'espera', on: [], usage: usage(1) },
    { type: 'wait_over', step: 'implement', how: 'ready', on: [], found: {}, base: 'bbb' },
  ];
  assert.deepEqual(decide(stateOf(bodies, undefined, PROVING), PROVING_PIECES), { how: 'new' });
});

test('issue 30, critério 4: goBack que volta à base de antes continua a conversa', () => {
  const state = stateOf([...BASE_CHANGED, ...BROKEN], undefined, PROVING);
  assert.equal(state.base, 'aaa');
  assert.deepEqual(decide(state, PROVING_PIECES), { how: 'continue', session: 's1', counted: 1, trees: ['t1'] });
});

test('issue 30, critério 4: quando a base nova fica, abre outra conversa', () => {
  const state = stateOf(BASE_CHANGED, undefined, PROVING);
  assert.equal(state.base, 'bbb');
  assert.deepEqual(decide(state, PROVING_PIECES), { how: 'new' });
});

test('issue 30, critério 4: reabrir numa base nova abre outra conversa', () => {
  assert.deepEqual(decide(stateOf([...PROVED, ...REOPENED], undefined, PROVING), PROVING_PIECES), { how: 'new' });
});

test('issue 30, critério 4: desistir da nova prova volta à conversa de antes, e planejar de novo a junta à dela', () => {
  const planAgain: EventBody[] = [
    { type: 'step_started', step: 'plan', visit: 2, interrupted: false, session: 's1', tree: 't2' },
    { type: 'step_finished', step: 'plan', verdict: 'planned', data: { plan: PLAN }, usage: usage(2) },
  ];
  const bodies: EventBody[] = [
    ...PROVED, ...REOPENED, ...BROKEN, ...planAgain,
    { type: 'ended', state: 'cancelled' },
    ...REOPENED, ...BROKEN,
  ];
  const state = stateOf(bodies, undefined, PROVING);
  assert.equal(state.status, 'running');
  assert.deepEqual(decide(state, [good(), good()]), { how: 'continue', session: 's1', counted: 2, trees: ['t1', 't2'] });
  assert.deepEqual(decide(state, [good()]), { how: 'new' });
});

// O abandono devolve as visitas à contagem de antes, e a nova prova seguinte repete o número da visita.
const REOPENED_READY: EventBody[] = [
  ...REOPENED,
  { type: 'step_started', step: 'prove_old', visit: 2, interrupted: false },
  { type: 'step_finished', step: 'prove_old', verdict: 'ready', data: {} },
];

test('issue 30, critério 7: depois de uma nova prova abandonada, o trecho dela com o mesmo número de visita não é desta visita', () => {
  const again: EventBody[] = [...PROVED, ...REOPENED_READY, ...thinks('s2', 2, 't2'), ...plans(1), { type: 'ended', state: 'cancelled' }, ...REOPENED_READY];
  const stopped: EventBody[] = [...again, ...thinks('s2', 2, 't3'), ...pauses(2)];
  assert.deepEqual(decide(stateOf(again, undefined, PROVING), [good()]), { how: 'continue', session: 's2', counted: 1, trees: ['t2'] });
  assert.deepEqual(decide(stateOf(stopped, undefined, PROVING), [good(), mute()]), { how: 'continue', session: 's2', counted: 2, trees: ['t2', 't3'] });
  assert.deepEqual(decide(stateOf(stopped, undefined, PROVING), [good(), good(60)]), { how: 'go_on', session: 's2', counted: 2 });
});

test('issue 30, critério 7: o trecho sem gasto dito de uma nova prova abandonada abre outra, mesmo com o mesmo número de visita', () => {
  const bodies: EventBody[] = [
    ...PROVED, ...REOPENED_READY, ...thinks('s2', 2, 't2'), ...resumes('interrupted'), ...thinks('s2', 2, 't2', true), ...plans(1),
    { type: 'ended', state: 'cancelled' }, ...REOPENED_READY, ...thinks('s2', 2, 't3'), ...pauses(2),
  ];
  assert.deepEqual(decide(stateOf(bodies, undefined, PROVING), [good(), good(), mute()]), { how: 'new' });
});
