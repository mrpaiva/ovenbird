import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { balance } from '../src/runtime.ts';
import type { RunState } from '../src/state.ts';
import { AgentWorld, EDIT, flag, RUNTIME } from './agents.ts';
import { ticket } from './tickets.ts';

const limits = (usd: number, minutes = 60): object => ({ ...RUNTIME, limits: { usd, minutes } });
const finished = (world: AgentWorld, id: string): any[] => world.events(id).filter((event) => event.type === 'step_finished');
const pauses = (world: AgentWorld, id: string): any[] => world.events(id).filter((event) => event.type === 'paused');
const DONE = `${EDIT} answer('done');`;

test('A25: o gasto e o tempo somam na execução inteira, também entre versões do ticket, e só dos agentes', async (t) => {
  const world = new AgentWorld(t, {
    script: { planner: [`spend(0.25); await sleep(300); plan();`], implementer: [`${EDIT} spend(0.5); answer('contradiction', { summary: '?' });`, `spend(0.125); ${DONE}`] },
    scripts: { prove: `await sleep(1500); reply({ verdict: 'passed' });` },
  });
  const id = await world.approved();
  await world.settled(id);
  assert.equal(world.status(id).usage.usd, 0.75);
  fs.writeFileSync(world.path('ticket.md'), ticket({ title: 'Outro texto' }));
  world.cli('answer', id, 'change_ticket');
  await world.settled(id);
  world.approve(id);
  const status = await world.settled(id);
  assert.equal(status.state, 'delivered');
  assert.equal(status.usage.usd, 1.125);
  const agents = finished(world, id).filter(({ usage }) => usage !== undefined);
  const sum = agents.reduce((total, { usage }) => total + usage.seconds, 0);
  const probes = (world.events(id).find((event) => event.type === 'step_started') as { usage: { seconds: number } }).usage.seconds;
  assert.equal(agents.length, 4);
  assert.ok(agents[0].usage.seconds >= 0.3);
  assert.equal(status.usage.seconds, Math.round(sum + probes));
  assert.equal(finished(world, id).at(-1).usage, undefined, 'o tempo do script não conta');
});

test('A26: o programa recebe como teto o que resta do limite', async (t) => {
  const world = new AgentWorld(t, { script: { planner: ['spend(4.2); plan();'] } });
  const id = await world.approved();
  await world.settled(id);
  assert.equal(flag(world.calls(id, 'planner')[0]!, '--max-budget-usd'), '5');
  assert.equal(flag(world.calls(id, 'implementer')[0]!, '--max-budget-usd'), '0.8');
});

test('A26, A30: cada pausa liberada soma um limite igual, só do tipo que acabou', () => {
  const plan = RUNTIME as Parameters<typeof balance>[0];
  const state = (usd: number, seconds: number, grants: object): RunState => ({ usage: { usd, seconds }, grants } as unknown as RunState);
  assert.deepEqual(balance(plan, state(5, 3600, { usd: 0, minutes: 0 })), { usd: 0, seconds: 0 });
  assert.deepEqual(balance(plan, state(5.02, 3600, { usd: 1, minutes: 0 })), { usd: 4.98, seconds: 0 });
  assert.deepEqual(balance(plan, state(5.02, 3601, { usd: 0, minutes: 2 })), { usd: 0, seconds: 7199 });
});

test('A27, A30: limite de gasto no meio do passo pausa, e resume continua a mesma conversa na mesma visita', async (t) => {
  const world = new AgentWorld(t, {
    runtime: limits(1),
    script: { implementer: [`${EDIT} spend(1.02); end({ subtype: 'error_max_budget_usd', is_error: true }); process.exit(1);`, `if (!resumed) process.exit(9); spend(0.1); answer('done');`] },
  });
  const id = await world.approved();
  const status = await world.settled(id);
  assert.deepEqual([status.state, status.reason, status.step], ['waiting', 'cost_limit', 'implement']);
  assert.ok(fs.readFileSync(world.runPath(id, 'worktree-1/src/color.ts'), 'utf8').includes('#0af'), 'a cópia fica');
  const text = world.cli('status', id).out;
  assert.match(text, /gasto dos agentes: US\$ 1,02 de 1,00, estimado a preço de API\n/);
  assert.match(text, new RegExp(`para continuar: ovenbird resume ${id}\\n`));
  assert.deepEqual(world.notices().at(-1)!.slice(-1), ['parou no passo implement (cost_limit): o gasto chegou ao limite no meio do passo; para continuar, use ovenbird resume']);

  const refused = world.cli('answer', id, 'continue');
  assert.equal(refused.code, 1);
  assert.ok(refused.err.includes(`para continuar: ovenbird resume ${id}`), refused.err);

  assert.equal(world.cli('resume', id).code, 0);
  const end = await world.settled(id);
  assert.deepEqual([end.state, end.usage.usd, end.usage.limits.usd, end.usage_incomplete], ['delivered', 1.12, 2, false]);
  const [first, second] = world.calls(id, 'implementer');
  assert.equal(flag(second!, '--resume'), flag(first!, '--session-id'));
  assert.equal(flag(second!, '--max-budget-usd'), '0.98');
  assert.match(second!.prompt, /Continue de onde você estava/);
  assert.deepEqual(world.events(id).filter((event) => event.type === 'step_started' && event.step === 'implement').map((event) => (event as { visit: number }).visit), [1, 1]);
});

test('A27: passo que termina passando do limite vale, e a pausa vem antes do próximo passo agent', async (t) => {
  const world = new AgentWorld(t, { runtime: limits(1), script: { planner: ['spend(1.5); plan();'] } });
  const id = await world.approved();
  const status = await world.settled(id);
  assert.deepEqual([status.state, status.reason, status.step], ['waiting', 'cost_limit', 'implement']);
  assert.equal(status.detail, 'os agentes já gastaram o limite de US$ 1');
  assert.deepEqual(world.story(id).slice(-2), ['step_finished plan planned', 'paused implement cost_limit']);
  assert.deepEqual(world.calls(id, 'implementer'), []);
  // Dois limites já gastos e meio: o primeiro resume libera até 2, e sobra meio dólar.
  world.cli('resume', id);
  assert.equal((await world.settled(id)).state, 'delivered');
  assert.equal(flag(world.calls(id, 'implementer')[0]!, '--max-budget-usd'), '0.5');
});

test('A28: no limite de tempo o programa recebe SIGINT, e a pausa traz o gasto do trecho', async (t) => {
  const world = new AgentWorld(t, { runtime: limits(5, 0.05), script: { implementer: [`${EDIT} spend(0.3); await sleep(60000);`, `answer('done');`] } });
  const id = await world.approved();
  const status = await world.settled(id);
  assert.deepEqual([status.state, status.reason, status.usage.usd, status.usage_incomplete], ['waiting', 'time_limit', 0.3, false]);
  const [pause] = pauses(world, id);
  assert.ok(pause.usage.seconds >= 1 && pause.usage.seconds < 4, `${pause.usage.seconds} s`);
  world.cli('resume', id);
  const end = await world.settled(id);
  assert.deepEqual([end.state, end.usage.limits.minutes, end.usage.limits.usd], ['delivered', 0.1, 5]);
});

test('A28: programa que ignora o SIGINT é morto 10 segundos depois', async (t) => {
  const world = new AgentWorld(t, { runtime: limits(5, 0.03), script: { planner: ['ignore(); await sleep(60000);'] } });
  const id = await world.approved();
  const status = await world.settled(id);
  assert.deepEqual([status.state, status.reason, status.usage_incomplete], ['waiting', 'time_limit', true]);
  const [started, paused] = world.events(id).slice(-2);
  const seconds = (Date.parse(paused!.at) - Date.parse(started!.at)) / 1000;
  assert.ok(seconds >= 10 && seconds < 14, `${seconds} s`);
  assert.deepEqual(world.boxed(), []);
});

for (const [name, info, reason] of [
  ['limite do plano', { status: 'rejected', resetsAt: 1798200000 }, 'usage_limit'],
  ['crédito pago', { status: 'rejected', resetsAt: 1798200000, isUsingOverage: true }, 'paid_credits'],
] as const) {
  test(`A29, A30: ${name} encerra o programa e pausa sem gastar tentativa; resume cedo demais pausa de novo`, async (t) => {
    const stop = `spend(0.2); limit(${JSON.stringify(info)}); await sleep(60000);`;
    const world = new AgentWorld(t, { script: { implementer: [`${EDIT} ${stop}`, `limit(${JSON.stringify(info)}); await sleep(60000);`, `answer('done');`] } });
    const id = await world.approved();
    let status = await world.settled(id);
    assert.deepEqual([status.state, status.reason, status.step, status.usage.usd], ['waiting', reason, 'implement', 0.2]);
    if (reason === 'usage_limit') {
      assert.equal(status.resets_at, '2026-12-25T12:00:00.000Z');
      assert.match(world.cli('status', id).out, /o limite volta em: 25\/12\/2026/);
    }
    world.cli('resume', id);
    status = await world.settled(id);
    assert.deepEqual([status.state, status.reason, status.usage.usd, status.usage.limits.usd], ['waiting', reason, 0.2, 5]);
    world.cli('resume', id);
    assert.equal((await world.settled(id)).state, 'delivered');
    const visits = world.events(id).filter((event) => event.type === 'step_started' && event.step === 'implement') as { visit: number }[];
    assert.deepEqual(visits.map(({ visit }) => visit), [1, 1, 1]);
  });
}

test('A29: só um aviso de que o limite está perto não para nada', async (t) => {
  const world = new AgentWorld(t, { script: { implementer: [`limit({ status: 'allowed_warning', utilization: 0.9 }); await sleep(500); ${DONE}`] } });
  const id = await world.approved();
  assert.equal((await world.settled(id)).state, 'delivered');
});

test('A29: resposta que já veio com crédito pago é guardada, e resume a usa sem pagar outra vez', async (t) => {
  const world = new AgentWorld(t, { script: { implementer: [`limit({ status: 'rejected', isUsingOverage: true }); spend(0.4); ${DONE}`] } });
  const id = await world.approved();
  assert.equal((await world.settled(id)).reason, 'paid_credits');
  world.cli('resume', id);
  const end = await world.settled(id);
  assert.deepEqual([end.state, end.usage.usd], ['delivered', 0.4]);
  assert.equal(world.calls(id, 'implementer').length, 1);
});

test('A30: pausada há 30 dias, continua pausada; nada retoma sozinho', async (t) => {
  const world = new AgentWorld(t, { runtime: limits(1), script: { planner: ['spend(1.5); plan();'] } });
  const id = await world.approved();
  await world.settled(id);
  const file = world.runPath(id, 'events.jsonl');
  const old = fs.readFileSync(file, 'utf8').replace(/"at":"([^"]+)"/g, (_, at) => `"at":"${new Date(Date.parse(at) - 30 * 86_400_000).toISOString()}"`);
  fs.writeFileSync(file, old);
  const status = world.status(id);
  assert.deepEqual([status.state, status.reason], ['waiting', 'cost_limit']);
  assert.ok(status.idle_seconds >= 30 * 86_400);
  assert.deepEqual(world.processes(), []);
  assert.equal(world.cli('resume', id).code, 0);
  assert.equal((await world.settled(id)).state, 'delivered');
});
