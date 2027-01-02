import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { type TestContext, test } from 'node:test';
import type { RunEvent } from '../src/run/journal.ts';
import type { Flow } from '../src/run/flow.ts';
import { activeStop, isPlanLimit, planFacts } from '../src/run/plan-limit.ts';
import { computeState } from '../src/run/state.ts';
import { commit } from './tickets.ts';
import { World } from './world.ts';

type Body = Record<string, unknown>;

const ID = 'aaaaaa';
const TICKET = '# Outra\n';
const SHA = createHash('sha256').update(TICKET).digest('hex');
const HEAD_AT = Date.UTC(2026, 0, 1, 10);
const MODEL = 'opencode/deepseek-v4.1-flash-free';

/** O fluxo do ticket: aprovação de pessoa, e depois a implementação. */
const FLOW: Flow = {
  version: 1,
  flow: 'loja',
  start: 'approve',
  steps: {
    approve: { kind: 'person', question: 'Aprova?', approves: 'ticket', next: { approved: 'implement', change_ticket: 'approve', cancel: 'cancelled' } },
    implement: { kind: 'agent', role: 'implementer', next: { done: 'delivered', no_change: 'approve', blocked: 'approve', contradiction: 'approve' } },
  },
} as unknown as Flow;

/** A parada de cota gratuita, com a hora da volta. */
const STOP: Body = { type: 'paused', step: 'implement', reason: 'free_limit', detail: 'a cota gratuita do opencode acabou', model: MODEL, resets_at: '2030-01-02T03:04:00.000Z' };
/** A mesma parada, sem a hora da volta. */
const STOP_SEM_HORA: Body = { type: 'paused', step: 'implement', reason: 'free_limit', detail: 'a cota gratuita do opencode acabou', model: MODEL };
/** Uma parada de outro motivo, sem hora nem modelo, e a retomada dela. */
const pause = (reason: string): Body => ({ type: 'paused', step: 'implement', reason, detail: 'd' });
const resume = (reason: string): Body => ({ type: 'resumed', step: 'implement', reason });

/** Os eventos de uma execução parada no meio da implementação, sem o número nem a hora: `toEvents` põe os dois. */
function bodiesOf(base: string, stops: Body[], after: Body[] = []): Body[] {
  return [
    { type: 'run_created', project: 'loja', flow: 'loja', base, from: base, ticket: { version: 1, sha256: SHA, found: {}, source: 'ticket.md' } },
    { type: 'asked', step: 'approve', question: 'Aprova?', options: [] },
    { type: 'answered', step: 'approve', verdict: 'approved', text: '' },
    { type: 'step_started', step: 'implement', visit: 1, interrupted: false, session: 's1', tree: 't1' },
    ...stops,
    ...after,
  ];
}

/** Põe `v`, `seq` e `at` (um segundo entre eventos) em cada corpo: o que o disco guarda. */
function toEvents(bodies: Body[]): RunEvent[] {
  return bodies.map((body, i) => ({ v: 1, seq: i + 1, at: new Date(HEAD_AT + i * 1000).toISOString(), ...body })) as unknown as RunEvent[];
}

/** Uma execução parada no disco: pasta de execução escrita à mão, com o repositório e o fluxo, e os eventos dados. */
function parked(t: TestContext, { stops = [STOP], after = [] }: { stops?: Body[]; after?: Body[] } = {}): World {
  const world = new World(t);
  world.env.TZ = 'UTC';
  world.env.GIT_CONFIG_GLOBAL = '/dev/null';
  commit(world, { 'a.txt': 'a\n' });
  const base = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: world.path('repo'), env: world.env, encoding: 'utf8' }).stdout.trim();
  fs.writeFileSync(world.path('ticket.md'), TICKET);
  const dir = world.runPath(ID);
  fs.mkdirSync(path.join(dir, 'logs'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'flow'));
  fs.writeFileSync(path.join(dir, 'ticket.md'), TICKET);
  fs.writeFileSync(path.join(dir, 'lock'), '');
  fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify({ version: 1, name: 'loja', repository: world.path('repo'), flow: 'flow/flow.json' }));
  fs.writeFileSync(path.join(dir, 'runtime.json'), JSON.stringify({ version: 1, roles: {}, limits: { usd: 5, minutes: 30 } }));
  fs.writeFileSync(path.join(dir, 'flow', 'flow.json'), JSON.stringify(FLOW));
  const events = toEvents(bodiesOf(base, stops, after));
  fs.writeFileSync(path.join(dir, 'events.jsonl'), events.map((event) => JSON.stringify(event)).join('\n') + '\n');
  return world;
}

/** As linhas da saída que começam por um destes textos, na ordem em que saem. */
function linesStarting(out: string, prefixes: string[]): string[] {
  return out.split('\n').filter((line) => prefixes.some((prefix) => line.startsWith(prefix)));
}

test('issue 171, parte D, critério 1: status mostra o estado, o detalhe, a hora da volta e o resume', (t) => {
  const world = parked(t);
  const out = world.cli('status', ID).out;
  assert.deepEqual(linesStarting(out, ['estado:', 'detalhe:', 'o limite volta em:', 'para continuar:']), [
    'estado: waiting (free_limit)',
    'detalhe: a cota gratuita do opencode acabou',
    'o limite volta em: 02/01/2030, 03:04:00',
    'para continuar: ovenbird resume aaaaaa',
  ]);
});

test('issue 171, parte D, critério 1: sem resets_at, a linha da hora não aparece', (t) => {
  const world = parked(t, { stops: [STOP_SEM_HORA] });
  const out = world.cli('status', ID).out;
  assert.deepEqual(linesStarting(out, ['estado:', 'detalhe:', 'o limite volta em:', 'para continuar:']), [
    'estado: waiting (free_limit)',
    'detalhe: a cota gratuita do opencode acabou',
    'para continuar: ovenbird resume aaaaaa',
  ]);
});

test('issue 171, parte D, critério 2: pending lista a parada como um limite', (t) => {
  const world = parked(t);
  const { items } = JSON.parse(world.cli('pending', '--json').out) as { items: { kind: string; text: string }[] };
  assert.deepEqual(items.map((item) => [item.kind, item.text, 'releases' in item]), [['pause', 'free_limit: a cota gratuita do opencode acabou', false]]);
  assert.equal(linesStarting(world.cli('pending').out, ['aaaaaa  limite  ']).length, 1, 'a linha de texto também sai como limite');
});

test('issue 171, parte D, critério 2: retomar não libera gasto nem minutos', (t) => {
  const world = parked(t);
  const { items } = JSON.parse(world.cli('pending', '--json').out) as { items: Record<string, unknown>[] };
  assert.equal(items.length, 1);
  assert.equal('releases' in items[0]!, false, 'pending não diz o que libera');
  assert.equal(world.cli('pending').out.includes('retomar libera'), false);
  const after = toEvents(bodiesOf('b'.repeat(40), [STOP], [resume('free_limit')]));
  const state = computeState(FLOW, after);
  assert.equal(state.status, 'running');
  assert.equal(state.resetsAt, undefined);
  assert.deepEqual(state.grants, { usd: 0, minutes: 0 });
});

test('issue 171, parte D, critério 2: stats conta como cota gratuita do opencode', (t) => {
  const world = parked(t);
  assert.equal(world.cli('stats').out.split('\n').includes('  cota gratuita do opencode: 1'), true);
});

test('issue 171, parte D, critério 4: stats mantém o texto das outras quatro paradas', (t) => {
  const world = parked(t, {
    stops: [pause('cost_limit'), resume('cost_limit'), STOP, resume('free_limit'), pause('paid_credits'), resume('paid_credits'), pause('time_limit'), resume('time_limit'), pause('usage_limit')],
  });
  const lines = world.cli('stats').out.split('\n');
  const at = lines.findIndex((line) => line.startsWith('paradas para perguntar:'));
  assert.notEqual(at, -1, 'a saída tem o cabeçalho das paradas');
  assert.deepEqual(lines.slice(at + 1, at + 6).map((line) => line.trim()), [
    'limite de gasto: 1',
    'cota gratuita do opencode: 1',
    'crédito pago em uso: 1',
    'limite de tempo: 1',
    'limite de uso do plano: 1',
  ]);
});

test('issue 171, parte D, critério 4: free_limit não é limite do plano do Claude', () => {
  assert.deepEqual(['usage_limit', 'paid_credits', 'free_limit', 'cost_limit', 'time_limit'].map(isPlanLimit), [true, true, false, false, false]);
});

test('issue 171, parte D, critério 4: a parada da cota não conta como limite do plano', () => {
  const now = new Date('2026-01-01T11:00:00.000Z');
  const facts = planFacts(ID, toEvents(bodiesOf('b'.repeat(40), [STOP])));
  assert.deepEqual(facts.stops, [], 'free_limit não entra nos fatos do plano');
  assert.equal(activeStop([facts], MODEL, now), undefined);
  assert.equal(activeStop([facts], 'claude-opus-5-6', now), undefined);
  // Controle: a mesma parada com o motivo do plano pausa o mesmo modelo, para o teste poder falhar.
  const plano = planFacts(ID, toEvents(bodiesOf('b'.repeat(40), [{ ...STOP, reason: 'usage_limit' }])));
  assert.notEqual(activeStop([plano], MODEL, now), undefined);
});
