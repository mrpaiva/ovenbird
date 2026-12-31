import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import type { Flow } from '../src/flow.ts';
import type { EventBody, RunEvent } from '../src/journal.ts';
import { activeStop, isRetry, limitWarnings, type PlanFacts, planFacts } from '../src/plan-limit.ts';
import { AgentWorld, EDIT, flag, RUNTIME, type Script } from './agents.ts';
import { DraftWorld, TICKET_RUNTIME } from './drafts.ts';
import { done, PROOF_RUNTIME, ProofWorld, review, sees } from './proofs.ts';
import { until, World } from './world.ts';

// Os testes deste arquivo leem a hora só pelos eventos e por `Date.UTC`: nenhum usa o relógio do processo.
const BASE = Date.UTC(2026, 0, 1, 10);
const at = (minutes: number): string => new Date(BASE + minutes * 60_000).toISOString();
const now = (minutes: number): Date => new Date(BASE + minutes * 60_000);
/** Um evento com a hora em minutos desde `BASE`. */
const ev = (seq: number, minutes: number, body: EventBody): RunEvent => ({ v: 1, seq, at: at(minutes), ...body }) as RunEvent;
const pause = (model: string | undefined, extra: Partial<EventBody> = {}, reason: 'usage_limit' | 'paid_credits' = 'usage_limit'): EventBody =>
  ({ type: 'paused', step: 'implement', reason, detail: 'd', ...(model === undefined ? {} : { model }), ...extra }) as EventBody;
const reply = (models: string[]): EventBody => ({ type: 'step_finished', step: 'implement', verdict: 'done', usage: { usd: 1, seconds: 1, models } });
const probing = (models: string[]): EventBody => ({ type: 'probing', step: 'implement', models });
const flow = {
  version: 1, flow: 'f', start: 'approve',
  steps: { implement: { kind: 'agent', role: 'implementer', next: { done: 'delivered' } }, check: { kind: 'script' } },
} as unknown as Flow;

/** Uma execução com um só evento de pausa, que vale para o modelo dado. */
const stopped = (model: string | undefined, extra: Partial<EventBody> = {}, reason: 'usage_limit' | 'paid_credits' = 'usage_limit'): PlanFacts[] =>
  [planFacts('parada', [ev(1, 0, pause(model, extra, reason))])];

test('issue 41, critério 1: a família é a palavra no nome, sem distinguir maiúsculas', () => {
  const facts = stopped('opus');
  for (const model of ['opus', 'opus[1m]', 'Claude-OPUS-5-6', 'claude-opus-5-6']) {
    assert.ok(activeStop(facts, model, now(5)), model);
  }
  assert.equal(activeStop(facts, 'claude-sonnet-5-6', now(5)), undefined);
  assert.equal(activeStop(facts, 'claude-haiku-5-5', now(5)), undefined);
});

test('issue 41, critério 1: um nome sem família vale só para ele, e a resposta de qualquer modelo acaba a parada', () => {
  const facts = stopped('modelo-x');
  assert.ok(activeStop(facts, 'modelo-x', now(5)));
  assert.equal(activeStop(facts, 'claude-opus-5-6', now(5)), undefined);
  const answered = [planFacts('parada', [ev(1, 0, pause('modelo-x')), ev(2, 1, probing(['x'])), ev(3, 2, reply(['claude-sonnet-5-6']))])];
  assert.equal(activeStop(answered, 'modelo-x', now(5)), undefined);
});

test('issue 41, critério 1: crédito pago vale para toda família, até sem modelo', () => {
  const withModel = stopped('claude-sonnet-5-6', {}, 'paid_credits');
  assert.ok(activeStop(withModel, 'claude-opus-5-6', now(5)));
  const without = [planFacts('parada', [ev(1, 0, pause(undefined, {}, 'paid_credits'))])];
  assert.ok(activeStop(without, 'claude-haiku-5-5', now(5)));
});

test('issue 41, critério 1: usage_limit sem modelo, de antes desta mudança, não pausa ninguém', () => {
  assert.equal(activeStop([planFacts('parada', [ev(1, 0, pause(undefined))])], 'claude-opus-5-6', now(5)), undefined);
});

test('issue 41, critério 4: uma pausa com from_run não é uma parada nova', () => {
  const facts = [planFacts('terce1', [ev(1, 0, pause('opus', { from_run: 'parada' }))])];
  assert.equal(activeStop(facts, 'opus', now(5)), undefined);
});

test('issue 41, critério 4: a parada mais recente decide, e nunca se passa para uma mais antiga', () => {
  const older = planFacts('antiga', [ev(1, 0, pause('opus'))]);
  const newer = planFacts('nova', [ev(1, 5, pause('opus', { resets_at: at(-60) }))]);
  // A mais nova já acabou (resets_at no passado): a mais antiga, que ainda não acabou, não vale.
  assert.equal(activeStop([older, newer], 'opus', now(10)), undefined);
  const newest = planFacts('nova', [ev(1, 5, pause('opus'))]);
  assert.equal(activeStop([older, newest], 'opus', now(10))?.run, 'nova');
});

test('issue 41, critério 4: `resets_at` na hora exata já conta como de volta, e um milissegundo antes ainda não', () => {
  const facts = stopped('opus', { resets_at: at(60) });
  assert.ok(activeStop(facts, 'opus', new Date(BASE + 60 * 60_000 - 1)));
  assert.equal(activeStop(facts, 'opus', new Date(BASE + 60 * 60_000)), undefined);
  assert.equal(activeStop(facts, 'opus', new Date(BASE + 61 * 60_000)), undefined);
});

test('issue 41, critério 4: uma resposta que começou depois da parada acaba com ela; uma que começou antes não', () => {
  const sameInstant = [planFacts('parada', [ev(1, 0, probing(['opus'])), ev(2, 0, pause('opus')), ev(3, 1, reply(['claude-opus-5-6']))])];
  assert.ok(activeStop(sameInstant, 'opus', now(5)), 'começou antes, no mesmo instante');
  const after = [planFacts('parada', [ev(1, 0, pause('opus')), ev(2, 1, probing(['opus'])), ev(3, 2, reply(['claude-opus-5-6']))])];
  assert.equal(activeStop(after, 'opus', now(5)), undefined);
});

test('issue 41, critério 4: um agente que falhou sem modelo nenhum responder não conta', () => {
  const facts = [planFacts('parada', [ev(1, 0, pause('opus')), ev(2, 1, probing(['opus'])), ev(3, 2, { type: 'failed', step: 'implement', reason: 'agent_broken', detail: 'x', usage: { usd: 0, seconds: 0, models: [] } })])];
  assert.ok(activeStop(facts, 'opus', now(5)));
});

test('issue 41, critério 4: o gasto de uma pausa por limite do plano não conta como resposta, e o de outra pausa conta', () => {
  const limited = [planFacts('parada', [ev(1, 0, pause('opus')), ev(2, 1, probing(['opus'])), ev(3, 2, pause('opus', { usage: { usd: 0, seconds: 0, models: ['claude-opus-5-6'] } }))])];
  assert.ok(activeStop(limited, 'opus', now(5)));
  const costed = [planFacts('parada', [ev(1, 0, pause('opus')), ev(2, 1, probing(['opus'])), ev(3, 2, { type: 'paused', step: 'implement', reason: 'cost_limit', detail: 'x', usage: { usd: 0, seconds: 0, models: ['claude-opus-5-6'] } })])];
  assert.equal(activeStop(costed, 'opus', now(5)), undefined);
});

test('issue 41, critério 4: o `usage` do pedido mínimo em `step_started` usa a hora do `probing` anterior', () => {
  const facts = [planFacts('parada', [ev(1, 0, pause('opus')), ev(2, 1, probing(['claude-opus-5-6'])), ev(3, 2, { type: 'step_started', step: 'implement', visit: 1, interrupted: false, usage: { usd: 0, seconds: 0, models: ['claude-opus-5-6'] } })])];
  assert.equal(activeStop(facts, 'opus', now(5)), undefined);
});

test('issue 41, critério 4: uma resposta da própria execução libera, e a parada dela não a pausa', () => {
  const facts = [planFacts('parada', [ev(1, 0, pause('opus')), ev(2, 1, probing(['opus'])), ev(3, 2, reply(['claude-opus-5-6']))])];
  assert.equal(activeStop(facts, 'opus', now(5), 'parada'), undefined);
  const own = [planFacts('parada', [ev(1, 0, pause('opus'))])];
  assert.equal(activeStop(own, 'opus', now(5), 'parada'), undefined);
});

test('issue 41, critério 4: a parada mais recente decide também quando é da própria execução, e a mais antiga, de outra, não volta a valer', () => {
  const older = planFacts('parada', [ev(1, 0, pause('opus'))]);
  // Parou por crédito pago, a pessoa retomou, e um modelo respondeu: a parada mais recente já acabou, para todas.
  const back = planFacts('aaaaaa', [
    ev(1, 10, pause('claude-sonnet-5-6', {}, 'paid_credits')),
    ev(2, 15, { type: 'resumed', step: 'implement', reason: 'paid_credits' }),
    ev(3, 16, { type: 'step_started', step: 'implement', visit: 1, interrupted: true }),
    ev(4, 20, reply(['claude-sonnet-5-6'])),
  ]);
  assert.equal(activeStop([older, back], 'opus', now(40), 'bbbbbb'), undefined);
  assert.equal(activeStop([older, back], 'opus', now(40), 'aaaaaa'), undefined);
  // Uma parada de outra execução, mais nova que a dela, continua pausando.
  const newer = planFacts('outraa', [ev(1, 30, pause('opus'))]);
  assert.equal(activeStop([older, back, newer], 'opus', now(40), 'aaaaaa')?.run, 'outraa');
  // Se a mais recente é dela e ainda vale, pausa as outras, e não a ela.
  const own = planFacts('aaaaaa', [ev(1, 10, pause('opus'))]);
  assert.equal(activeStop([older, own], 'opus', now(40), 'bbbbbb')?.run, 'aaaaaa');
  assert.equal(activeStop([older, own], 'opus', now(40), 'aaaaaa'), undefined);
});

test('issue 41, critério 4: cancelar a execução que bateu no limite não muda nada', () => {
  const cancelled = ev(2, 1, { type: 'ended', state: 'cancelled' });
  for (const reason of ['usage_limit', 'paid_credits'] as const) {
    const facts = [planFacts('parada', [ev(1, 0, pause('opus', {}, reason)), cancelled])];
    assert.equal(activeStop(facts, 'opus', now(5))?.run, 'parada', reason);
  }
});

test('issue 41, critério 4: depois de crédito pago, a resposta de qualquer família serve', () => {
  const facts = [planFacts('parada', [ev(1, 0, pause('claude-sonnet-5-6', {}, 'paid_credits')), ev(2, 1, probing(['sonnet'])), ev(3, 2, reply(['claude-sonnet-5-6']))])];
  assert.equal(activeStop(facts, 'claude-opus-5-6', now(5)), undefined);
});

test('issue 41, critério 5: `resume` conta como a tentativa até o primeiro `probing` ou `step_started` de agente', () => {
  const resumed = (...rest: RunEvent[]): RunEvent[] => [ev(1, 0, { type: 'resumed', step: 'implement', reason: 'x' }), ...rest];
  assert.equal(isRetry(flow, resumed()), true);
  assert.equal(isRetry(flow, resumed(ev(2, 1, probing(['opus'])))), false);
  assert.equal(isRetry(flow, resumed(ev(2, 1, { type: 'step_started', step: 'implement', visit: 1, interrupted: false }))), false);
  assert.equal(isRetry(flow, resumed(ev(2, 1, { type: 'step_started', step: 'check', visit: 1, interrupted: false }))), true);
  assert.equal(isRetry(flow, [ev(1, 0, probing(['opus'])), ev(2, 1, { type: 'resumed', step: 'implement', reason: 'x' })]), true);
  assert.equal(isRetry(flow, [ev(1, 0, { type: 'step_started', step: 'implement', visit: 1, interrupted: false })]), false);
});

// Os casos abaixo leem execuções escritas à mão, num `HOME` de teste.

/** Roda `body` com o `HOME` e o fuso do teste, e devolve os dois ao que eram. */
function inHome<T>(home: string, body: () => T): T {
  const saved = { HOME: process.env.HOME, TZ: process.env.TZ };
  process.env.HOME = home;
  process.env.TZ = 'UTC';
  try {
    return body();
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

/** Uma execução escrita à mão: `runtime.json` com o login, e os eventos em linhas. */
function writeRun(home: string, id: string, login: string | undefined, lines: string[] | string): void {
  const dir = path.join(home, '.local', 'state', 'ovenbird', 'runs', id);
  fs.mkdirSync(dir, { recursive: true });
  if (login !== undefined) fs.writeFileSync(path.join(dir, 'runtime.json'), JSON.stringify({ version: 1, roles: {}, limits: { usd: 1, minutes: 1 }, login }));
  fs.writeFileSync(path.join(dir, 'events.jsonl'), typeof lines === 'string' ? lines : lines.map((line) => `${line}\n`).join(''));
}

const line = (seq: number, minutes: number, body: EventBody): string => JSON.stringify({ v: 1, seq, at: at(minutes), ...body });

test('issue 41, critério 7: o aviso sai com a data de volta, ou sem ela, uma linha por execução', (t) => {
  const world = new World(t);
  const login = path.join(world.home, '.claude');
  const { home } = world;
  writeRun(home, 'parada', login, [line(1, -60, pause('opus', { resets_at: '2099-01-02T03:04:05.000Z' }))]);
  writeRun(home, 'outraa', login, [line(1, -50, pause('claude-sonnet-5-6'))]);
  writeRun(home, 'outro1', '/outro', [line(1, -60, pause('claude-opus-5-6'))]);
  const warnings = (models: string[], login: string): string[] => inHome(home, () => limitWarnings(login, models, now(0)));
  assert.deepEqual(warnings(['claude-opus-5-6', 'opus'], login), ['aviso: o limite de uso do plano acabou na execução parada, e volta em: 02/01/2099, 03:04:05']);
  assert.deepEqual(warnings(['claude-opus-5-6', 'claude-sonnet-5-6'], login), [
    'aviso: o limite de uso do plano acabou na execução parada, e volta em: 02/01/2099, 03:04:05',
    'aviso: o limite de uso do plano acabou na execução outraa, e não se sabe quando volta',
  ]);
  assert.deepEqual(warnings(['haiku'], login), []);
  assert.deepEqual(warnings(['claude-opus-5-6'], path.join(home, '.outro')), []);
});

test('issue 41, critério 6: uma execução com eventos estragados, ou sem runtime.json, não para a leitura', (t) => {
  const world = new World(t);
  const login = path.join(world.home, '.claude');
  const { home } = world;
  writeRun(home, 'parada', login, [line(1, -60, pause('opus'))]);
  writeRun(home, 'estrag', login, '{\n{\n');
  writeRun(home, 'semrun', undefined, [line(1, -50, pause('claude-sonnet-5-6'))]);
  const lines = inHome(home, () => limitWarnings(login, ['opus'], now(0)));
  assert.deepEqual(lines, ['aviso: o limite de uso do plano acabou na execução parada, e não se sabe quando volta']);
});

// Os testes daqui em diante sobem o Claude de mentira, que abre outra caixa: não rodam dentro da caixa da prova.
// Ficam para rodar fora dela, antes do PR, com `node --test tests/plan-limit.test.ts`.

const OPUS = 'claude-opus-5-6';
const SONNET = 'claude-sonnet-5-6';
const role = (model: string): object => ({ program: 'claude-code', model, effort: 'high' });
/** Quem planeja é de uma família, e quem implementa, de outra. */
const MIXED = { ...RUNTIME, roles: { planner: role(SONNET), implementer: role(OPUS) } };
/** Bate no limite do plano, sem dizer quando ele volta, e espera ser encerrado. */
const LIMITED = `limit({ status: 'rejected' }); await sleep(60000);`;
const HIT = 'o limite de uso do plano acabou';
/** Cada pausa: o passo, o motivo, o detalhe, o modelo, a execução que bateu no limite e o gasto. */
const pauses = (world: World, id: string): unknown[][] => world.events(id).flatMap((event) =>
  (event.type === 'paused' ? [[event.step, event.reason, event.detail, event.model, event.from_run, event.usage]] : []));
/** O passo, o motivo, o detalhe, o modelo e a execução, sem o gasto, que muda a cada vez em quem bateu no limite. */
const stops = (world: World, id: string): unknown[][] => pauses(world, id).map((pause) => pause.slice(0, 5));
const probed = (world: AgentWorld, id: string): (string | undefined)[] => world.calls(id, 'probe').map((call) => flag(call, '--model'));
const visits = (world: World, id: string, step: string): number[] => world.events(id).flatMap((event) =>
  (event.type === 'step_started' && event.step === step ? [event.visit] : []));

test('issue 41, critério 1: com o Claude de mentira, uma bate no limite, as outras pausam, e uma retomada que dá certo as libera', async (t) => {
  const world = new AgentWorld(t, { runtime: MIXED, script: { planner: ['spend(0.5); plan();'], implementer: [LIMITED] } });
  const a = await world.approved();
  assert.equal((await world.settled(a)).reason, 'usage_limit');
  assert.deepEqual(stops(world, a), [['implement', 'usage_limit', HIT, OPUS, undefined]]);

  const b = await world.approved();
  const status = await world.settled(b);
  assert.deepEqual([status.state, status.reason, status.step, status.usage.usd], ['waiting', 'usage_limit', 'implement', 0.5]);
  assert.deepEqual(pauses(world, b), [['implement', 'usage_limit', `${HIT} na execução ${a}`, OPUS, a, undefined]]);
  assert.deepEqual(world.story(b).slice(-4), ['probing plan', 'step_started plan', 'step_finished plan planned', 'paused implement usage_limit']);
  assert.deepEqual(probed(world, b), [SONNET]);
  assert.deepEqual(world.calls(b, 'implementer'), []);

  // O limite voltou, mas ninguém tentou ainda: sem a hora, as outras continuam paradas.
  world.claude({ planner: ['plan();'], implementer: [`${EDIT} answer('done');`] });
  const c = await world.approved();
  await world.settled(c);
  assert.deepEqual(stops(world, c), [['implement', 'usage_limit', `${HIT} na execução ${a}`, OPUS, a]]);

  assert.equal(world.cli('resume', a).code, 0);
  assert.equal((await world.settled(a)).state, 'delivered');
  assert.deepEqual(visits(world, a, 'implement'), [1, 1]);

  const d = await world.approved();
  assert.equal((await world.settled(d)).state, 'delivered');
  assert.deepEqual(pauses(world, d), []);
  assert.deepEqual(probed(world, d), [SONNET, OPUS]);

  // Nenhuma volta sozinha: a segunda só segue quando a pessoa a retoma.
  assert.equal(world.status(b).state, 'waiting');
  assert.equal(world.cli('resume', b).code, 0);
  assert.equal((await world.settled(b)).state, 'delivered');
  assert.deepEqual(visits(world, b, 'implement'), [1]);
});

test('issue 41, critério 1: com o Claude de mentira, quem esperou uma vaga confere o limite outra vez, devolve a vaga e pausa', async (t) => {
  const world = new AgentWorld(t, { runtime: MIXED });
  const totals = world.path('.config/ovenbird/machine.json');
  fs.mkdirSync(path.dirname(totals), { recursive: true });
  fs.writeFileSync(totals, JSON.stringify({ version: 1, slots: { agent: 1, proof: 1 } }));
  const slots = world.path('.local/state/ovenbird/slots/agent');
  fs.mkdirSync(slots, { recursive: true });
  const entry = path.join(slots, '000000001-outra1');
  const holder = spawn('flock', ['-o', entry, 'sleep', '300'], { stdio: 'ignore', detached: true });
  const free = (): void => {
    try {
      process.kill(-holder.pid!, 'SIGKILL');
    } catch {
      // Já foi encerrado.
    }
  };
  t.after(free);
  await until(() => fs.existsSync(entry) && spawnSync('flock', ['-n', entry, 'true']).status === 1);

  const id = await world.approved();
  await until(() => world.events(id).at(-1)?.type === 'queued');
  // O limite só acaba agora, com a execução já na fila: a primeira conferência não tinha como ver.
  writeRun(world.home, 'parada', world.path('.claude'), [line(1, 0, pause('sonnet'))]);
  free();
  await world.settled(id);
  assert.deepEqual(world.events(id).slice(-3).map(({ type }) => type), ['queued', 'slot_granted', 'paused']);
  assert.deepEqual(pauses(world, id), [['plan', 'usage_limit', `${HIT} na execução parada`, SONNET, 'parada', undefined]]);
  assert.deepEqual(probed(world, id), []);
  assert.deepEqual(fs.readdirSync(slots).filter((name) => name.endsWith(id)), []);
});

test('issue 41, critério 2: com o Claude de mentira, o pedido mínimo pula a família parada, e nem começa se ela é a do primeiro agente', async (t) => {
  const later = new AgentWorld(t, { runtime: MIXED });
  writeRun(later.home, 'parada', later.path('.claude'), [line(1, 0, pause('opus'))]);
  const id = await later.approved();
  await later.settled(id);
  assert.deepEqual(probed(later, id), [SONNET]);
  assert.deepEqual(later.story(id).slice(-4), ['probing plan', 'step_started plan', 'step_finished plan planned', 'paused implement usage_limit']);

  const first = new AgentWorld(t, { runtime: MIXED });
  writeRun(first.home, 'parada', first.path('.claude'), [line(1, 0, pause('sonnet'))]);
  const other = await first.approved();
  await first.settled(other);
  assert.deepEqual(probed(first, other), []);
  assert.deepEqual(first.story(other).slice(-2), ['answered approve approved', 'paused plan usage_limit']);
  assert.deepEqual(pauses(first, other), [['plan', 'usage_limit', `${HIT} na execução parada`, SONNET, 'parada', undefined]]);
});

test('issue 41, critério 3: com o Claude de mentira, quem bate no limite no pedido mínimo grava o modelo que ia ser chamado', async (t) => {
  const world = new AgentWorld(t, { runtime: MIXED, script: { probe: [`if (model === '${OPUS}') { ${LIMITED} } end({ result: 'OK' });`] } });
  const id = await world.approved();
  await world.settled(id);
  assert.deepEqual(stops(world, id), [['plan', 'usage_limit', HIT, OPUS, undefined]]);
  assert.deepEqual(probed(world, id), [SONNET, OPUS]);
  assert.deepEqual(world.calls(id, 'planner'), []);
});

test('issue 41, critério 5: com o Claude de mentira, a conversa retomada que bate outra vez no limite pausa, e depois continua na mesma visita', async (t) => {
  const world = new AgentWorld(t, { runtime: MIXED, script: { implementer: [`${EDIT} ${LIMITED}`, LIMITED, `if (!resumed) process.exit(9); answer('done');`] } });
  const id = await world.approved();
  await world.settled(id);
  world.cli('resume', id);
  assert.equal((await world.settled(id)).reason, 'usage_limit');
  world.cli('resume', id);
  assert.equal((await world.settled(id)).state, 'delivered');
  const own = ['implement', 'usage_limit', HIT, OPUS, undefined];
  assert.deepEqual(stops(world, id), [own, own]);
  assert.deepEqual(visits(world, id, 'implement'), [1, 1, 1]);
  const [start, ...rest] = world.calls(id, 'implementer');
  const session = flag(start!, '--session-id');
  assert.ok(session);
  assert.deepEqual(rest.map((call) => flag(call, '--resume')), [session, session]);
});

test('issue 41, critério 1: com o Claude de mentira, o revisor pausa sem rodar de novo os defeitos confirmados, e `resume` roda e chama o modelo', async (t) => {
  const better = 'export const frete = (total) => (total < 0 || total >= 100 ? 0 : 15);\n';
  const world = new ProofWorld(t, {
    project: { review: true },
    runtime: { ...PROOF_RUNTIME, roles: { ...PROOF_RUNTIME.roles, reviewer: role(OPUS) } },
    script: {
      implementer: [done(), `while (!fs.existsSync(process.env.HOME + '/.claude/projects/siga')) await sleep(20); ${done(better)}`],
      reviewer: [review([[sees('m.frete(-1)', '../../src/total.mjs'), '0', { criterion: '1' }]]), review()],
    },
  });
  const id = await world.approved();
  await until(() => world.calls(id, 'implementer').length === 2, 60);
  // A parada é do instante do último evento: a primeira revisão começou antes dela, e não conta como volta do limite.
  const last = world.events(id).at(-1)!;
  writeRun(world.home, 'parada', world.path('.claude'), [JSON.stringify({ v: 1, seq: 1, at: last.at, ...pause('opus') })]);
  fs.writeFileSync(world.runPath(id, 'sessions/siga'), '');
  await world.settled(id);
  assert.deepEqual(world.story(id).slice(-2), ['step_finished prove passed', 'paused review usage_limit']);
  assert.deepEqual(pauses(world, id), [['review', 'usage_limit', `${HIT} na execução parada`, OPUS, 'parada', undefined]]);
  assert.equal(world.calls(id, 'reviewer').length, 1);

  assert.equal(world.cli('resume', id).code, 0);
  assert.equal((await world.settled(id)).state, 'delivered');
  // O primeiro `step_started` roda de novo os defeitos; o segundo é o do modelo. O `resume` vale para as duas conferências.
  assert.deepEqual(world.story(id).slice(-5), ['resumed review usage_limit', 'step_started review', 'step_started review', 'step_finished review clean', 'ended delivered']);
  assert.equal(world.calls(id, 'reviewer').length, 2);
});

/** Um projeto em que o limite acabou para quem escreve e para quem lê o ticket, em duas execuções. */
function limitedDraft(t: TestContext, script: Script = {}): DraftWorld {
  const world = new DraftWorld(t, script, { runtime: { ...TICKET_RUNTIME, ticket: { ...TICKET_RUNTIME.ticket, writer: role(OPUS), reader: role(SONNET) } } });
  world.env.TZ = 'UTC';
  writeRun(world.home, 'parada', world.path('.claude'), [line(1, 0, pause('opus', { resets_at: '2099-01-02T03:04:05.000Z' }))]);
  writeRun(world.home, 'outraa', world.path('.claude'), [line(1, 0, pause('sonnet'))]);
  return world;
}
const WARNED = [
  'aviso: o limite de uso do plano acabou na execução parada, e volta em: 02/01/2099, 03:04:05',
  'aviso: o limite de uso do plano acabou na execução outraa, e não se sabe quando volta',
  'teto: US$ 1,50 e 10 min',
];

test('issue 41, critério 7: com o Claude de mentira, `ovenbird ticket` avisa antes do teto, na saída comum, e tenta', (t) => {
  const world = limitedDraft(t);
  const { code, out, err } = world.cli('ticket', 'loja', '25');
  assert.equal(code, 0, err);
  assert.deepEqual(out.split('\n').slice(0, 3), WARNED);
  assert.deepEqual([world.asked('writer').length, world.asked('reader').length], [1, 1]);
});

test('issue 41, critério 7: com o Claude de mentira, se o limite continua, `ovenbird ticket` avisa, tenta e para como hoje', (t) => {
  const world = limitedDraft(t, { writer: [LIMITED] });
  const { code, out, err } = world.cli('ticket', 'loja', '25');
  assert.equal(code, 1);
  assert.deepEqual(out.split('\n').slice(0, 3), WARNED);
  assert.match(err, /^nenhum ticket foi gravado: o limite de uso do plano acabou\n/);
  assert.deepEqual([world.asked('writer').length, world.asked('reader').length], [1, 0]);
});

// issue 171, parte F2, critério 7: a resposta do opencode não diz nada sobre o plano do Claude.
test('issue 171, parte F2, critério 7: a resposta de um modelo do opencode não encerra uma parada por paid_credits', () => {
  const facts = [planFacts('outra', [ev(1, 0, pause('sonnet', {}, 'paid_credits')), ev(2, 5, { type: 'step_started', step: 'implement', visit: 1, interrupted: false, session: 'x' } as EventBody), ev(3, 6, { type: 'step_finished', step: 'implement', verdict: 'done', summary: '', usage: { usd: 0, seconds: 1, models: ['opencode/a'] } } as EventBody)])];
  assert.notEqual(activeStop(facts, 'claude-opus-5-6', now(60), 'esta'), undefined);
});

test('issue 171, parte F2, critério 7: a resposta de um modelo do opencode não encerra a parada de usage_limit de um modelo sem família', () => {
  const facts = [planFacts('outra', [ev(1, 0, pause('modelo-sem-familia')), ev(2, 5, { type: 'step_started', step: 'implement', visit: 1, interrupted: false, session: 'x' } as EventBody), ev(3, 6, { type: 'step_finished', step: 'implement', verdict: 'done', summary: '', usage: { usd: 0, seconds: 1, models: ['opencode/a'] } } as EventBody)])];
  assert.notEqual(activeStop(facts, 'modelo-sem-familia', now(60), 'esta'), undefined);
});

test('issue 171, parte F2, critério 7: a resposta de claude-haiku-5-5 encerra a parada de paid_credits', () => {
  const facts = [planFacts('outra', [ev(1, 0, pause('sonnet', {}, 'paid_credits')), ev(2, 5, { type: 'step_started', step: 'plan', visit: 1, interrupted: false, session: 'x' } as EventBody), ev(3, 6, { type: 'step_finished', step: 'plan', verdict: 'planned', summary: '', usage: { usd: 0, seconds: 1, models: ['claude-haiku-5-5'] } } as EventBody)])];
  assert.equal(activeStop(facts, 'claude-opus-5-6', now(60), 'esta'), undefined);
});

test('issue 171, parte F2, critério 7: um gasto com os dois modelos conta só o do Claude', () => {
  const facts = [planFacts('outra', [ev(1, 0, pause('sonnet', {}, 'paid_credits')), ev(2, 5, { type: 'step_started', step: 'implement', visit: 1, interrupted: false, session: 'x' } as EventBody), ev(3, 6, { type: 'step_finished', step: 'implement', verdict: 'done', summary: '', usage: { usd: 0, seconds: 1, models: ['opencode/a', 'claude-haiku-5-5'] } } as EventBody)])];
  assert.equal(facts[0]!.replies.length, 1);
  assert.deepEqual(facts[0]!.replies[0]!.models, ['claude-haiku-5-5']);
});
