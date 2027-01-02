import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeState, type Flow, type RunEvent } from '../src/run/index.ts';
import { nextWaveAct } from '../src/wave/next.ts';
import type { WaveEvent } from '../src/wave/events.ts';
import { computeWave, type WaveState } from '../src/wave/state.ts';

type Ev = Record<string, unknown>;
type Issue = { issue: string; criteria: number[]; after?: string[] };

const AT = '2027-01-02T10:00:00.000Z';
/** Os eventos numerados como no journal: `v` 1, `seq` a partir de 1 e `at` fixo. */
const numbered = (events: Ev[]) => events.map((event, index) => ({ v: 1, seq: index + 1, at: AT, ...event }));

const ISSUES: Issue[] = [
  { issue: '#46', criteria: [1] },
  { issue: '#47', criteria: [2], after: ['#46'] },
  { issue: '#48', criteria: [3] },
];

/** A onda a partir dos eventos dados, depois do `wave_started` com as issues dadas. */
function wave(events: Ev[] = [], issues: Issue[] = ISSUES): WaveState {
  const started: Ev = {
    type: 'wave_started', name: 'n', project: 'loja', repository: '/r', spec: 's.md', base: 'c0', from: 'refs/heads/main', branch: 'onda/n', issues,
  };
  return computeWave(numbered([started, ...events]) as WaveEvent[]);
}

const started = (part: string, run: string): Ev => ({ type: 'run_started', part, run });
const joined = (part: string, run: string, commit = 'c1'): Ev => ({ type: 'part_joined', part, run, commit });
const aside = (part: string, reason: string): Ev => ({ type: 'part_aside', part, reason });
const finished = (state: 'finished' | 'cancelled'): Ev => ({ type: 'wave_ended', state });

const FLOW = {
  version: 1, flow: 'f', start: 'approve',
  steps: {
    approve: { kind: 'person', approves: 'ticket', question: 'Aprova?', next: { approved: 'faz', change_ticket: 'approve', cancel: 'cancelled' } },
    faz: { kind: 'script', command: ['true'], next: { done: 'entrega', duvida: 'pergunta' } },
    pergunta: { kind: 'person', question: 'Segue?', next: { sim: 'faz', cancel: 'cancelled' } },
    entrega: { kind: 'script', deliver: 'branch', next: { done: 'delivered' } },
  },
} as unknown as Flow;

/** O mesmo fluxo, com a aprovação que também oferece o caminho curto. */
const SHORT_FLOW = {
  ...FLOW,
  steps: { ...FLOW.steps, approve: { ...(FLOW.steps.approve as object), next: { approved: 'faz', approved_short: 'faz', change_ticket: 'approve', cancel: 'cancelled' } } },
} as unknown as Flow;

const RUN_CREATED: Ev = {
  type: 'run_created', project: 'loja', flow: 'f', base: 'c0', from: 'refs/heads/onda/n', ticket: { version: 1, sha256: 'x', found: {}, source: '/t.md' },
};
const ASKED_APPROVE: Ev = { type: 'asked', step: 'approve', question: 'Aprova?', options: ['approved', 'change_ticket', 'cancel'] };
const APPROVED: Ev = { type: 'answered', step: 'approve', verdict: 'approved', text: '' };
const FAZ: Ev = { type: 'step_started', step: 'faz', visit: 1, interrupted: false };
const FAZ_DONE: Ev = { type: 'step_finished', step: 'faz', verdict: 'done' };
const ENTREGA: Ev[] = [
  FAZ_DONE,
  { type: 'step_started', step: 'entrega', visit: 1, interrupted: false },
  { type: 'step_finished', step: 'entrega', verdict: 'done', summary: 'b', data: { delivery: { branch: 'b', commit: 'c1', base: 'c0', from: 'refs/heads/onda/n', attention: [] } } },
  { type: 'ended', state: 'delivered' },
];

/** O estado de uma execução a partir dos eventos dados, depois de `run_created`. */
function run(flow: Flow, ...events: Ev[]): { flow: Flow; state: ReturnType<typeof computeState> } {
  return { flow, state: computeState(flow, numbered([RUN_CREATED, ...events]) as RunEvent[]) };
}

/** Uma execução com o id dado, para o `views` da função. */
const views = (...entries: [string, ReturnType<typeof run>][]) => new Map(entries);

const PART_46 = wave([started('46', 'aaaaaa')]);

test('issue 115, parte 11, critério 1: os sete momentos de uma onda andam uma parte por vez', () => {
  const full = [...ENTREGA];
  const acts = [
    nextWaveAct(wave(), new Map()),
    nextWaveAct(PART_46, views(['aaaaaa', run(FLOW)])),
    nextWaveAct(PART_46, views(['aaaaaa', run(FLOW, ASKED_APPROVE)])),
    nextWaveAct(PART_46, views(['aaaaaa', run(FLOW, ASKED_APPROVE, APPROVED, FAZ)])),
    nextWaveAct(PART_46, views(['aaaaaa', run(FLOW, ASKED_APPROVE, APPROVED, FAZ, ...full)])),
    nextWaveAct(wave([started('46', 'aaaaaa'), joined('46', 'aaaaaa')]), views(['aaaaaa', run(FLOW, ASKED_APPROVE, APPROVED, FAZ, ...full)])),
    nextWaveAct(
      wave([
        started('46', 'aaaaaa'), joined('46', 'aaaaaa'),
        started('47', 'bbbbbb'), joined('47', 'bbbbbb'),
        started('48', 'cccccc'), joined('48', 'cccccc'),
      ]),
      views(
        ['aaaaaa', run(FLOW, ASKED_APPROVE, APPROVED, FAZ, ...full)],
        ['bbbbbb', run(FLOW, ASKED_APPROVE, APPROVED, FAZ, ...full)],
        ['cccccc', run(FLOW, ASKED_APPROVE, APPROVED, FAZ, ...full)],
      ),
    ),
  ];
  assert.deepEqual(acts, [
    { do: 'start', part: '46' },
    { do: 'wait', part: '46', run: 'aaaaaa' },
    { do: 'approve', part: '46', run: 'aaaaaa' },
    { do: 'wait', part: '46', run: 'aaaaaa' },
    { do: 'join', part: '46', run: 'aaaaaa', commit: 'c1' },
    { do: 'start', part: '47' },
    { do: 'end', state: 'finished' },
  ]);
});

test('issue 115, parte 11, critério 1: a execução na fila, por agente ou por prova, é espera', () => {
  for (const slot of ['agent', 'proof']) {
    const queued = run(FLOW, ASKED_APPROVE, APPROVED, FAZ, { type: 'queued', step: 'faz', slot, position: 1 });
    assert.deepEqual(nextWaveAct(PART_46, views(['aaaaaa', queued])), { do: 'wait', part: '46', run: 'aaaaaa' });
  }
});

test('issue 115, parte 11, critério 1: uma parte que vem antes na lista e ainda espera outra não é a primeira a começar', () => {
  const issues: Issue[] = [{ issue: '#47', criteria: [2], after: ['#46'] }, { issue: '#46', criteria: [1] }];
  assert.deepEqual(nextWaveAct(wave([], issues), new Map()), { do: 'start', part: '46' });
});

test('issue 115, parte 11, critério 1: uma parte com duas issues em after espera as duas, em qualquer ordem', () => {
  for (const after of [['#46', '#48'], ['#48', '#46']]) {
    const issues: Issue[] = [{ issue: '#46', criteria: [1] }, { issue: '#47', criteria: [2], after }, { issue: '#48', criteria: [3] }];
    const one = [started('46', 'aaaaaa'), joined('46', 'aaaaaa')];
    assert.deepEqual(nextWaveAct(wave(one, issues), new Map()), { do: 'start', part: '48' });
    assert.deepEqual(nextWaveAct(wave([...one, started('48', 'bbbbbb'), joined('48', 'bbbbbb')], issues), new Map()), { do: 'start', part: '47' });
  }
});

test('issue 115, parte 11, critério 1: uma issue de after fora da onda conta como pronta', () => {
  const issues: Issue[] = [{ issue: '#47', criteria: [2], after: ['#45'] }];
  assert.deepEqual(nextWaveAct(wave([], issues), new Map()), { do: 'start', part: '47' });
});

test('issue 115, parte 11, critério 1: uma cadeia bloqueada não tem próximo ato, e a onda termina', () => {
  const issues: Issue[] = [
    { issue: '#46', criteria: [1] },
    { issue: '#47', criteria: [2], after: ['#46'] },
    { issue: '#48', criteria: [3], after: ['#47'] },
  ];
  assert.deepEqual(nextWaveAct(wave([aside('46', 'x')], issues), new Map()), { do: 'end', state: 'finished' });
});

test('issue 115, parte 11, critério 1: com a 46 andando, o ato é o dela, mesmo com a 48 livre', () => {
  const act = nextWaveAct(PART_46, views(['aaaaaa', run(FLOW, ASKED_APPROVE, APPROVED, FAZ)]));
  assert.deepEqual(act, { do: 'wait', part: '46', run: 'aaaaaa' });
});

test('issue 115, parte 11, critério 1: um fluxo que também oferece o curto continua a aprovar com approve', () => {
  assert.deepEqual(nextWaveAct(PART_46, views(['aaaaaa', run(SHORT_FLOW, ASKED_APPROVE)])), { do: 'approve', part: '46', run: 'aaaaaa' });
});

test('issue 115, parte 11, critério 1: uma troca de ticket antes da aprovação volta a pedir aprovação', () => {
  const changed: Ev[] = [
    { type: 'asked', step: 'approve', question: 'Aprova?', options: ['approved', 'change_ticket', 'cancel'] },
    { type: 'answered', step: 'approve', verdict: 'change_ticket', text: '', at: AT, ticket: { version: 2, sha256: 'y', found: {}, source: '/t.md' } },
    { type: 'asked', step: 'approve', question: 'Aprova?', options: ['approved', 'change_ticket', 'cancel'] },
  ];
  assert.deepEqual(nextWaveAct(PART_46, views(['aaaaaa', run(FLOW, ...changed)])), { do: 'approve', part: '46', run: 'aaaaaa' });
});

test('issue 115, parte 11, critério 1: uma onda terminada ou cancelada não tem próximo ato', () => {
  assert.equal(nextWaveAct(wave([finished('finished')]), new Map()), undefined);
  assert.equal(nextWaveAct(wave([finished('cancelled')]), new Map()), undefined);
});

test('issue 115, parte 11, critério 1: a função não muda o que recebe', () => {
  const onda = wave([started('46', 'aaaaaa')]);
  const flow = structuredClone(FLOW);
  const execution = run(flow, ASKED_APPROVE, APPROVED, FAZ);
  const map = views(['aaaaaa', execution]);
  const before = structuredClone({ onda, flow, state: execution.state });
  nextWaveAct(onda, map);
  assert.deepEqual({ onda, flow, state: execution.state }, before);
});

test('issue 115, parte 11, critério 2: os seis momentos de de-lado-e-segue', () => {
  const duvida = run(FLOW, ASKED_APPROVE, APPROVED, FAZ, { type: 'step_finished', step: 'faz', verdict: 'duvida', summary: '', data: {} }, { type: 'asked', step: 'pergunta', question: 'Segue?', options: ['sim', 'cancel'] });
  const failed = run(FLOW, ASKED_APPROVE, APPROVED, FAZ, { type: 'failed', step: 'faz', reason: 'exit', detail: 'saiu com 1' });
  const cancelled = run(FLOW, ASKED_APPROVE, APPROVED, FAZ, { type: 'ended', state: 'cancelled' });
  const acts = [
    nextWaveAct(PART_46, views(['aaaaaa', duvida])),
    nextWaveAct(PART_46, views(['aaaaaa', failed])),
    nextWaveAct(PART_46, views(['aaaaaa', cancelled])),
    nextWaveAct(PART_46, new Map()),
    nextWaveAct(wave([aside('46', 'x')]), new Map()),
    nextWaveAct(wave([aside('46', 'x'), started('48', 'bbbbbb'), joined('48', 'bbbbbb', 'c2')]), new Map()),
  ];
  assert.deepEqual(acts, [
    { do: 'aside', part: '46', run: 'aaaaaa', reason: 'espera uma resposta no passo pergunta: Segue?' },
    { do: 'aside', part: '46', run: 'aaaaaa', reason: 'parou no passo faz (exit): saiu com 1' },
    { do: 'aside', part: '46', run: 'aaaaaa', reason: 'a execução foi cancelada' },
    { do: 'aside', part: '46', run: 'aaaaaa', reason: 'a execução não existe mais' },
    { do: 'start', part: '48' },
    { do: 'end', state: 'finished' },
  ]);
});

test('issue 115, parte 11, critério 2: uma pausa de custo ou de tempo fica de lado, com o motivo', () => {
  for (const reason of ['cost_limit', 'time_limit']) {
    const paused = run(FLOW, ASKED_APPROVE, APPROVED, FAZ, { type: 'paused', step: 'faz', reason, detail: 'd' });
    assert.deepEqual(nextWaveAct(PART_46, views(['aaaaaa', paused])), { do: 'aside', part: '46', run: 'aaaaaa', reason: `parou no passo faz (${reason}): d` });
  }
});

test('issue 115, parte 11, critério 2: uma entrega que falhou e uma parada interrompida ficam de lado', () => {
  const delivery = run(FLOW, ASKED_APPROVE, APPROVED, FAZ, ...ENTREGA.slice(0, 2), { type: 'failed', step: 'entrega', reason: 'delivery_failed', detail: 'd' });
  const interrupted = run(FLOW, ASKED_APPROVE, APPROVED, FAZ, { type: 'failed', step: 'faz', reason: 'interrupted', detail: 'd' });
  assert.deepEqual(nextWaveAct(PART_46, views(['aaaaaa', delivery])), { do: 'aside', part: '46', run: 'aaaaaa', reason: 'parou no passo entrega (delivery_failed): d' });
  assert.deepEqual(nextWaveAct(PART_46, views(['aaaaaa', interrupted])), { do: 'aside', part: '46', run: 'aaaaaa', reason: 'parou no passo faz (interrupted): d' });
});

test('issue 115, parte 11, critério 2: a primeira travada do agente é espera, e a segunda seguida põe de lado', () => {
  const idle: Ev = { type: 'failed', step: 'faz', reason: 'agent_idle', detail: 'd' };
  const once = run(FLOW, ASKED_APPROVE, APPROVED, FAZ, idle);
  const twice = run(FLOW, ASKED_APPROVE, APPROVED, FAZ, idle, { ...FAZ, visit: 2 }, idle);
  assert.deepEqual(nextWaveAct(PART_46, views(['aaaaaa', once])), { do: 'wait', part: '46', run: 'aaaaaa' });
  assert.deepEqual(nextWaveAct(PART_46, views(['aaaaaa', twice])), { do: 'aside', part: '46', run: 'aaaaaa', reason: 'parou no passo faz (agent_idle): d' });
});

test('issue 115, parte 11, critério 2: uma falha sem detail, ou com detail vazio, termina no parêntese', () => {
  const bare = run(FLOW, ASKED_APPROVE, APPROVED, FAZ, { type: 'failed', step: 'faz', reason: 'exit' });
  const empty = run(FLOW, ASKED_APPROVE, APPROVED, FAZ, { type: 'failed', step: 'faz', reason: 'exit', detail: '' });
  for (const execution of [bare, empty]) {
    assert.deepEqual(nextWaveAct(PART_46, views(['aaaaaa', execution])), { do: 'aside', part: '46', run: 'aaaaaa', reason: 'parou no passo faz (exit)' });
  }
});

test('issue 115, parte 11, critério 2: uma espera de ticket ou de agente fica de lado com o motivo da espera', () => {
  const byTicket = run(FLOW, ASKED_APPROVE, APPROVED, FAZ, { type: 'waiting_on', by: 'ticket', reason: 'depende da 45', on: [] });
  const byPlanner = run(FLOW, ASKED_APPROVE, APPROVED, FAZ, { type: 'waiting_on', by: 'planner', step: 'faz', reason: 'espera a 44', on: [], usage: { usd: 0, seconds: 0, models: [] } });
  assert.deepEqual(nextWaveAct(PART_46, views(['aaaaaa', byTicket])), { do: 'aside', part: '46', run: 'aaaaaa', reason: 'espera outra execução: depende da 45' });
  assert.deepEqual(nextWaveAct(PART_46, views(['aaaaaa', byPlanner])), { do: 'aside', part: '46', run: 'aaaaaa', reason: 'espera outra execução: espera a 44' });
});

test('issue 115, parte 11, critério 2: uma aprovação que volta com erros no ticket fica de lado, com os erros', () => {
  const back: Ev[] = [
    ASKED_APPROVE, APPROVED, FAZ,
    { type: 'wait_over', how: 'released', on: [], found: {}, errors: ['a', 'b'] },
    { type: 'asked', step: 'approve', question: 'Aprova?', options: ['approved', 'change_ticket', 'cancel'] },
  ];
  assert.deepEqual(nextWaveAct(PART_46, views(['aaaaaa', run(FLOW, ...back)])), { do: 'aside', part: '46', run: 'aaaaaa', reason: 'o ticket não passa mais: a; b' });
});

test('issue 115, parte 11, critério 2: uma aprovação que volta sem erros é uma pergunta qualquer', () => {
  const pergunta = { kind: 'person', question: 'Segue?', next: { sim: 'faz', troca: 'approve', cancel: 'cancelled' } };
  const flow = { ...FLOW, steps: { ...FLOW.steps, pergunta } } as unknown as Flow;
  const state = run(
    flow, ASKED_APPROVE, APPROVED, FAZ,
    { type: 'step_finished', step: 'faz', verdict: 'duvida' },
    { type: 'asked', step: 'pergunta', question: 'Segue?', options: ['sim', 'troca', 'cancel'] },
    { type: 'answered', step: 'pergunta', verdict: 'troca', text: '', ticket: { version: 2, sha256: 'y', found: {} } },
    ASKED_APPROVE,
  );
  assert.equal(state.state.ticket!.approved, false);
  assert.deepEqual(nextWaveAct(PART_46, views(['aaaaaa', state])), { do: 'aside', part: '46', run: 'aaaaaa', reason: 'espera uma resposta no passo approve: Aprova?' });
});

test('issue 115, parte 11, critério 2: uma execução que não pode ser lida fica de lado, com o motivo', () => {
  assert.deepEqual(nextWaveAct(PART_46, views(['aaaaaa', { problem: 'motivo' } as never])), { do: 'aside', part: '46', run: 'aaaaaa', reason: 'a execução não pode ser lida: motivo' });
});

test('issue 115, parte 11, critério 2: uma entrega sem delivery fica de lado', () => {
  const noDelivery = run(FLOW, ASKED_APPROVE, APPROVED, FAZ, FAZ_DONE, { type: 'step_started', step: 'entrega', visit: 1, interrupted: false }, { type: 'ended', state: 'delivered' });
  assert.deepEqual(nextWaveAct(PART_46, views(['aaaaaa', noDelivery])), { do: 'aside', part: '46', run: 'aaaaaa', reason: 'a execução terminou sem entrega' });
});

test('issue 115, parte 11, critério 2: um detail com quebra de linha sai inteiro, como foi gravado', () => {
  const detail = 'linha um\nlinha dois';
  const failed = run(FLOW, ASKED_APPROVE, APPROVED, FAZ, { type: 'failed', step: 'faz', reason: 'exit', detail });
  assert.deepEqual(nextWaveAct(PART_46, views(['aaaaaa', failed])), { do: 'aside', part: '46', run: 'aaaaaa', reason: `parou no passo faz (exit): ${detail}` });
});

test('issue 115, parte 11, critério 3: limites, créditos e agente fora pausam a onda, em qualquer passo', () => {
  const cases: [Ev, string][] = [
    [{ type: 'paused', step: 'faz', reason: 'usage_limit', detail: 'd' }, 'usage_limit'],
    [{ type: 'paused', step: 'faz', reason: 'paid_credits', detail: 'd' }, 'paid_credits'],
    [{ type: 'paused', step: 'faz', reason: 'free_limit', detail: 'd' }, 'free_limit'],
    [{ type: 'failed', step: 'faz', reason: 'checks_failing', detail: 'd' }, 'checks_failing'],
    [{ type: 'failed', step: 'faz', reason: 'agent_unavailable', detail: 'd' }, 'agent_unavailable'],
  ];
  for (const [event, reason] of cases) {
    const execution = run(FLOW, ASKED_APPROVE, APPROVED, FAZ, event);
    assert.deepEqual(nextWaveAct(PART_46, views(['aaaaaa', execution])), { do: 'pause', part: '46', run: 'aaaaaa', reason, detail: 'd' });
  }
  const entrega = run(FLOW, ASKED_APPROVE, APPROVED, FAZ, ...ENTREGA.slice(0, 2), { type: 'failed', step: 'entrega', reason: 'agent_unavailable', detail: 'd' });
  assert.deepEqual(nextWaveAct(PART_46, views(['aaaaaa', entrega])), { do: 'pause', part: '46', run: 'aaaaaa', reason: 'agent_unavailable', detail: 'd' });
});

test('issue 115, parte 11, critério 3: uma execução cancelada depois de uma pausa fica de lado, porque o status vem antes', () => {
  const cancelled = run(FLOW, ASKED_APPROVE, APPROVED, FAZ, { type: 'paused', step: 'faz', reason: 'usage_limit', detail: 'd' }, { type: 'ended', state: 'cancelled' });
  assert.deepEqual(nextWaveAct(PART_46, views(['aaaaaa', cancelled])), { do: 'aside', part: '46', run: 'aaaaaa', reason: 'a execução foi cancelada' });
});
