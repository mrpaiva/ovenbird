import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { agentArgs, probeArgs } from '../src/claude.ts';
import { leftAfter } from '../src/opencode.ts';
import { balance, checkRuntime, grantedLimits, limitText, type RuntimePlan } from '../src/runtime.ts';
import type { RunState } from '../src/state.ts';
import { AgentWorld, EDIT, finished, flag, RUNTIME } from './agents.ts';
import { DeliveryWorld } from './deliveries.ts';
import { DraftWorld, TICKET_RUNTIME } from './drafts.ts';
import { done, FIXED, PROOF_RUNTIME, review, sees } from './proofs.ts';
import { HabitWorld } from './repositories.ts';
import { CLI, flow, person, World } from './world.ts';

const noLimits = <T extends { limits?: unknown }>(plan: T): Omit<T, 'limits'> => {
  const { limits: _limits, ...rest } = plan;
  return rest;
};
const withLimits = (limits: object): object => ({ ...noLimits(RUNTIME), limits });
const asState = (usd: number, seconds: number, grants = { usd: 0, minutes: 0 }): RunState =>
  ({ grants, usage: { usd, seconds } }) as unknown as RunState;
// Passa nos dois casos da prova (100 dá 0 e 50 dá 15) e erra em 300, que dá 1.
const BAD = FIXED.replace('? 0', '? (total > 250 ? 1 : 0)');

test('issue 114, parte 3, critério 1: claude.json aceita sem limits, só usd, só minutes ou os dois', () => {
  const roles = ['planner', 'implementer'] as const;
  const base = noLimits(RUNTIME);
  assert.deepEqual(checkRuntime(base, roles), []);
  for (const limits of [{ usd: 5 }, { minutes: 45 }, { usd: 5, minutes: 45 }]) {
    assert.deepEqual(checkRuntime({ ...base, limits }, roles), [], JSON.stringify(limits));
  }
  // Os dois de hoje continuam valendo como estão.
  assert.deepEqual(checkRuntime(RUNTIME, roles), []);
});

test('issue 114, parte 3, critério 1: grantedLimits deixa ausente o limite que não existe', () => {
  const plan = { version: 1, roles: {} } as RuntimePlan;
  const state = asState(0, 0);
  assert.deepEqual(grantedLimits(plan, state), {});
  assert.deepEqual(grantedLimits({ ...plan, limits: { usd: 5 } }, state), { usd: 5 });
  assert.deepEqual(grantedLimits({ ...plan, limits: { minutes: 45 } }, state), { minutes: 45 });
  assert.deepEqual(grantedLimits({ ...plan, limits: { usd: 5, minutes: 45 } }, state), { usd: 5, minutes: 45 });
  assert.deepEqual(grantedLimits({ ...plan, limits: { usd: 5, minutes: 45 } }, asState(0, 0, { usd: 1, minutes: 2 })), { usd: 10, minutes: 135 });
  assert.deepEqual(grantedLimits({ ...plan, limits: { usd: 5 } }, asState(0, 0, { usd: 1, minutes: 2 })), { usd: 10 });
});

test('issue 114, parte 3, critério 2: limits inválido diz o motivo, sem aceitar campo fora da lista', () => {
  const roles = ['planner', 'implementer'] as const;
  const base = noLimits(RUNTIME);
  const cases: [unknown, string][] = [
    [null, 'limits precisa ser um objeto'],
    [3, 'limits precisa ser um objeto'],
    [0, 'limits precisa ser um objeto'],
    [{}, 'limits: diga usd, minutes ou os dois; para não ter limite, apague o campo'],
    [{ usd: 0 }, 'limits: usd precisa ser um número maior que 0'],
    [{ usd: -1 }, 'limits: usd precisa ser um número maior que 0'],
    [{ usd: '5' }, 'limits: usd precisa ser um número maior que 0'],
    [{ usd: null }, 'limits: usd precisa ser um número maior que 0'],
    [{ minutes: 0 }, 'limits: minutes precisa ser um número maior que 0'],
    [{ minutes: -1 }, 'limits: minutes precisa ser um número maior que 0'],
    [{ minutes: '5' }, 'limits: minutes precisa ser um número maior que 0'],
    [{ minutes: null }, 'limits: minutes precisa ser um número maior que 0'],
    [{ usd: 5, horas: 1 }, 'limits: campo desconhecido: horas'],
  ];
  for (const [limits, expected] of cases) {
    assert.deepEqual(checkRuntime({ ...base, limits }, roles), [expected], JSON.stringify(limits));
  }
});

test('issue 114, parte 3, critério 2: ticket.limits continua obrigatório, com os dois campos', () => {
  const { limits: _limits, ...withoutLimits } = TICKET_RUNTIME.ticket!;
  assert.deepEqual(checkRuntime({ ...TICKET_RUNTIME, ticket: withoutLimits }, []), ['ticket: falta o campo limits']);
  assert.deepEqual(checkRuntime({ ...TICKET_RUNTIME, ticket: { ...TICKET_RUNTIME.ticket, limits: {} } }, []), [
    'ticket: limits: falta o campo usd',
    'ticket: limits: falta o campo minutes',
  ]);
  assert.deepEqual(checkRuntime({ ...TICKET_RUNTIME, ticket: { ...TICKET_RUNTIME.ticket, limits: { usd: 0, minutes: 1 } } }, []), [
    'ticket: limits: usd precisa ser um número maior que 0',
  ]);
  assert.deepEqual(checkRuntime({ ...TICKET_RUNTIME, ticket: { ...TICKET_RUNTIME.ticket, limits: { usd: 1, minutes: 1, horas: 1 } } }, []), [
    'ticket: limits: campo desconhecido: horas',
  ]);
});

test('issue 114, parte 3, critério 2: run, check e ticket recusam limits inválido com 1 antes de gastar', (t) => {
  const cases: [unknown, string][] = [
    [null, 'limits precisa ser um objeto'],
    [{}, 'limits: diga usd, minutes ou os dois; para não ter limite, apague o campo'],
    [{ usd: 0 }, 'limits: usd precisa ser um número maior que 0'],
    [{ usd: '5' }, 'limits: usd precisa ser um número maior que 0'],
    [{ minutes: -1 }, 'limits: minutes precisa ser um número maior que 0'],
    [{ usd: 5, horas: 1 }, 'limits: campo desconhecido: horas'],
  ];
  const world = new AgentWorld(t);
  for (const [limits, message] of cases) {
    fs.writeFileSync(world.path('claude.json'), JSON.stringify({ ...noLimits(RUNTIME), limits }));
    for (const command of [['run', 'project.json', 'ticket.md'], ['check', 'project.json', 'ticket.md']]) {
      const result = world.cli(...command);
      assert.deepEqual([result.code, result.out, result.err], [1, '', `RuntimePlan: ${message}\n`], `${command[0]} ${JSON.stringify(limits)}`);
    }
  }
  assert.equal(fs.existsSync(world.path('.local/state/ovenbird/runs')), false);
  assert.equal(fs.existsSync(world.path('.claude/projects')), false);

  const draft = new DraftWorld(t);
  for (const [limits, message] of cases) {
    fs.writeFileSync(draft.path('claude.json'), JSON.stringify({ ...noLimits(TICKET_RUNTIME), limits }));
    const result = draft.cli('ticket', 'loja', '25');
    assert.deepEqual([result.code, result.out, result.err], [1, '', `RuntimePlan: ${message}\n`], `ticket ${JSON.stringify(limits)}`);
  }
  assert.deepEqual(draft.asked('writer'), []);
  assert.deepEqual(draft.tickets(), []);
});

test('issue 114, parte 3, critério 3: sem limite é Infinity por dentro, e o infinito nunca vira JSON', () => {
  const plan = { version: 1, roles: {} } as RuntimePlan;
  assert.deepEqual(balance(plan, asState(10.38, 5400)), { usd: Infinity, seconds: Infinity });
  assert.deepEqual(balance({ ...plan, limits: { usd: 5 } }, asState(4.9, 10800)), { usd: 0.1, seconds: Infinity });
  assert.deepEqual(balance({ ...plan, limits: { minutes: 45 } }, asState(20, 2640)), { usd: Infinity, seconds: 60 });
  assert.deepEqual(balance({ ...plan, limits: { minutes: 45 } }, asState(20, 2700)), { usd: Infinity, seconds: 0 });
  assert.deepEqual(balance({ ...plan, limits: { usd: 5 } }, asState(5, 10800)), { usd: 0, seconds: Infinity });
  assert.deepEqual(grantedLimits(plan, asState(0, 0)), {});
  assert.equal(JSON.stringify(grantedLimits(plan, asState(0, 0))), '{}');
  assert.equal(JSON.stringify(grantedLimits({ ...plan, limits: { usd: 5 } }, asState(0, 0))).includes('Infinity'), false);

  const agent = (usd: number): string[] => agentArgs({ worker: 'planner', model: 'opus', effort: 'low', usd, session: 's', resume: false });
  const probe = (usd: number): string[] => probeArgs('opus', usd);
  const budget = (args: string[]): string | null => {
    const at = args.indexOf('--max-budget-usd');
    return at === -1 ? null : args[at + 1]!;
  };
  assert.deepEqual([agent(Infinity), agent(5), probe(Infinity), probe(5)].map(budget), [null, '5', null, '5']);
  assert.deepEqual(leftAfter({ usd: Infinity, seconds: Infinity }, { usd: 10.38, seconds: 5400, models: [], cycles: 0 }), { usd: Infinity, seconds: Infinity });
});

test('issue 114, parte 3, critério 3: o caso da issue 40, US$ 10,38 gastos e um defeito confirmado na revisão, começa o plano seguinte sem parada', async (t) => {
  const finding = [sees('m.frete(300)', '../../src/total.mjs'), '0', { criterion: '1', text: 'quem compra 300 paga 1' }];
  const world = new DeliveryWorld(t, {
    runtime: noLimits(PROOF_RUNTIME),
    project: { review: true },
    script: {
      planner: [
        "speak('um'); spend(5); plan();",
        "speak('dois'); plan({ reason: 'a revisão achou um defeito' });",
      ],
      implementer: [done(BAD), done()],
      reviewer: [`spend(5.38); ${review([finding])}`, review()],
    },
  });
  const id = await world.approved();
  const status = await world.settled(id);
  const reviews = finished(world, id, 'review');
  assert.deepEqual(reviews.map((event: any) => event.verdict), ['defect', 'clean']);
  assert.equal(reviews[0]!.data.review.findings[0]!.confirmed, true);
  assert.equal(reviews[0]!.data.review.findings[0]!.observed, '1');
  const plans = world.calls(id, 'planner');
  assert.equal(plans.length, 2);
  assert.equal(flag(plans[1]!, '--resume'), flag(plans[0]!, '--session-id'));
  const events = world.events(id) as any[];
  const start = events.map((event, i) => ({ event, i })).filter(({ event }) => event.type === 'step_started' && event.step === 'plan')[1]!.i;
  const spent = events.slice(0, start).reduce((total, event) => total + (event.usage?.usd ?? 0), 0);
  assert.equal(spent.toFixed(2), '10.38');
  assert.deepEqual([status.state, status.usage.usd], ['delivered', 10.38]);
  assert.equal(Object.hasOwn(status.usage, 'limits'), false);
  assert.deepEqual(events.filter((event) => event.type === 'paused'), []);
  for (const role of ['probe', 'tester', 'planner', 'implementer', 'reviewer'] as const) {
    const calls = world.calls(id, role);
    assert.ok(calls.length > 0, role);
    for (const call of calls) assert.equal(flag(call, '--max-budget-usd'), undefined, role);
  }
  const text = world.cli('status', id).out;
  assert.match(text, /gasto dos agentes: US\$ 10,38, estimado a preço de API/);
  assert.doesNotMatch(text, /gasto dos agentes: US\$ [0-9.,]+ de /);
  assert.doesNotMatch(text, /tempo dos agentes: .* de /);
});

const RULE = { text: 'Use the helpers in src/.', at: 'AGENTS.md', where: 'src/total.mjs:1', why: 'the comparison was copied' };

for (const [name, limits, spent, returns] of [
  ['sem limite, com US$ 10,38 gastos, volta', undefined, 10.38, true],
  ['só minutes 60, com US$ 10 gastos, volta', { minutes: 60 }, 10, true],
  ['só usd 5, com US$ 2,50 gastos, na metade do saldo, volta', { usd: 5 }, 2.5, true],
  ['só usd 5, com US$ 2,60 gastos, não volta', { usd: 5 }, 2.6, false],
] as const) {
  test(`issue 114, parte 3, critério 3: a regra não cumprida ${name}`, async (t) => {
    const runtime = { ...noLimits(PROOF_RUNTIME), ...(limits === undefined ? {} : { limits }) };
    const world = new HabitWorld(t, {
      project: { review: true },
      runtime,
      script: {
        planner: ['plan();', "plan({ reason: 'segue a regra' });"],
        implementer: [done(), done(`// helpers\n${FIXED}`)],
        reviewer: [`spend(${spent}); ${review([], { rules: [RULE] })}`, review()],
      },
    });
    const id = await world.approved();
    const status = await world.settled(id);
    assert.equal(status.state, 'delivered');
    assert.deepEqual(world.events(id).filter((event: any) => event.type === 'paused'), []);
    const reviews = finished(world, id, 'review');
    const plans = finished(world, id, 'plan');
    if (returns) {
      assert.equal(reviews[0]!.data.review.returned, true);
      assert.equal(reviews[0]!.verdict, 'defect');
      assert.equal(plans.length, 2);
    } else {
      assert.equal(reviews[0]!.data.review.returned, undefined);
      assert.equal(reviews[0]!.verdict, 'clean');
      assert.equal(plans.length, 1);
    }
  });
}

const PAUSED_FLOW = {
  version: 1,
  flow: 'demo',
  start: 'implement',
  steps: {
    implement: {
      kind: 'agent', role: 'implementer', max_visits: 3,
      next: { done: 'delivered', contradiction: 'cancelled', blocked: 'cancelled', exhausted: 'cancelled' },
    },
  },
};

/** Uma execução parada num limite, escrita à mão, com o plano dado. */
function pausedRun(world: World, id: string, reason: string, runtime?: object): void {
  const dir = world.runPath(id);
  fs.mkdirSync(`${dir}/flow`, { recursive: true });
  fs.mkdirSync(`${dir}/logs`, { recursive: true });
  const text = '# Um ticket\n\n**Kind**: feature\n\n## Problem\n\nUm problema.\n';
  fs.writeFileSync(`${dir}/ticket.md`, text);
  fs.writeFileSync(`${dir}/lock`, '');
  fs.writeFileSync(`${dir}/project.json`, JSON.stringify({ version: 1, name: 'demo', repository: world.path('repo'), flow: 'flow/flow.json' }));
  if (runtime !== undefined) fs.writeFileSync(`${dir}/runtime.json`, JSON.stringify(runtime));
  fs.writeFileSync(`${dir}/flow/flow.json`, JSON.stringify(PAUSED_FLOW));
  const events = [
    { type: 'run_created', project: 'demo', flow: 'demo' },
    { type: 'step_started', step: 'implement', visit: 1, interrupted: false, session: 's1' },
    { type: 'paused', step: 'implement', reason, detail: 'x', usage: { usd: 10.38, seconds: 5400, models: ['opus'], cycles: 0, session_usd: 10.38 } },
  ];
  fs.writeFileSync(`${dir}/events.jsonl`, events.map((event, i) => `${JSON.stringify({ v: 1, seq: i + 1, at: `2026-01-01T12:0${i}:00.000Z`, ...event })}\n`).join(''));
}

test('issue 114, parte 3, critério 6: status e pending leem limits ausente sem inventar Infinity', (t) => {
  const world = new World(t);
  pausedRun(world, 'aaaaa1', 'cost_limit');
  pausedRun(world, 'aaaaa2', 'cost_limit', { version: 1, roles: {}, limits: { usd: 5 } });
  pausedRun(world, 'aaaaa3', 'cost_limit', { version: 1, roles: {}, limits: { minutes: 45 } });
  pausedRun(world, 'aaaaa4', 'cost_limit', { version: 1, roles: {}, limits: { usd: 5, minutes: 45 } });
  const status = (id: string): any => world.status(id);
  const lines = (id: string): string => world.cli('status', id).out;

  assert.equal('limits' in status('aaaaa1').usage, false);
  assert.match(lines('aaaaa1'), /gasto dos agentes: US\$ 10,38, estimado a preço de API/);
  assert.doesNotMatch(lines('aaaaa1'), /gasto dos agentes: US\$ [0-9.,]+ de /);
  assert.match(lines('aaaaa1'), /tempo dos agentes: 90,0 min/);
  assert.doesNotMatch(lines('aaaaa1'), /tempo dos agentes: .* de /);

  assert.deepEqual(status('aaaaa2').usage.limits, { usd: 5 });
  assert.match(lines('aaaaa2'), /gasto dos agentes: US\$ 10,38 de 5,00, estimado a preço de API/);
  assert.doesNotMatch(lines('aaaaa2'), /tempo dos agentes: .* de /);

  assert.deepEqual(status('aaaaa3').usage.limits, { minutes: 45 });
  assert.doesNotMatch(lines('aaaaa3'), /gasto dos agentes: US\$ [0-9.,]+ de /);
  assert.match(lines('aaaaa3'), /tempo dos agentes: 90,0 de 45 min/);

  assert.deepEqual(status('aaaaa4').usage.limits, { usd: 5, minutes: 45 });
  assert.match(lines('aaaaa4'), /gasto dos agentes: US\$ 10,38 de 5,00, estimado a preço de API/);
  assert.match(lines('aaaaa4'), /tempo dos agentes: 90,0 de 45 min/);

  const items = JSON.parse(world.cli('pending', '--json').out).items;
  const byId = Object.fromEntries(items.map((item: any) => [item.run, item]));
  assert.equal('releases' in byId.aaaaa1, false);
  assert.deepEqual(byId.aaaaa2.releases, { usd: 5 });
  assert.equal('releases' in byId.aaaaa3, false);
  assert.deepEqual(byId.aaaaa4.releases, { usd: 5 });
});

test('issue 114, parte 3, critério 6: status, pending e o quadro só mostram o limite que existe', (t) => {
  const world = new World(t);
  const plan = (limits: object): object => ({ version: 1, roles: {}, limits });
  pausedRun(world, 'aaaaa1', 'cost_limit', plan({ usd: 5 }));
  pausedRun(world, 'aaaaa2', 'cost_limit', plan({ minutes: 45 }));
  pausedRun(world, 'aaaaa3', 'time_limit', plan({ usd: 5 }));
  pausedRun(world, 'aaaaa4', 'time_limit', plan({ minutes: 45 }));
  pausedRun(world, 'aaaaa5', 'cost_limit', plan({ usd: 5, minutes: 45 }));
  pausedRun(world, 'aaaaa6', 'time_limit', plan({ usd: 5, minutes: 45 }));
  pausedRun(world, 'aaaaa7', 'cost_limit', { version: 1, roles: {} });

  const json = JSON.parse(world.cli('pending', '--json').out);
  const byId = Object.fromEntries(json.items.map((item: any) => [item.run, item]));
  assert.deepEqual(byId.aaaaa1.releases, { usd: 5 });
  assert.equal('releases' in byId.aaaaa2, false);
  assert.equal('releases' in byId.aaaaa3, false);
  assert.deepEqual(byId.aaaaa4.releases, { minutes: 45 });
  assert.deepEqual(byId.aaaaa5.releases, { usd: 5 });
  assert.deepEqual(byId.aaaaa6.releases, { minutes: 45 });
  assert.equal('releases' in byId.aaaaa7, false);

  const text = world.cli('pending').out;
  assert.equal((text.match(/retomar libera mais/g) ?? []).length, 4);
  assert.match(text, /retomar libera mais US\$ 5,00/);
  assert.match(text, /retomar libera mais 45 min/);

  // Trocar o runtime.json vale na hora para o status da execução parada.
  fs.writeFileSync(world.runPath('aaaaa7', 'runtime.json'), JSON.stringify(plan({ usd: 5 })));
  assert.deepEqual(world.status('aaaaa7').usage.limits, { usd: 5 });
  assert.match(world.cli('status', 'aaaaa7').out, /gasto dos agentes: US\$ 10,38 de 5,00, estimado a preço de API/);
  fs.writeFileSync(world.runPath('aaaaa7', 'runtime.json'), JSON.stringify({ version: 1, roles: {} }));
  assert.equal('limits' in world.status('aaaaa7').usage, false);
});

test('issue 114, parte 3, critério 4: com só usd, US$ 4,90 e 3 horas continua, e US$ 5 para', async (t) => {
  const plan = { version: 1, roles: {}, limits: { usd: 5 } } as RuntimePlan;
  assert.deepEqual(balance(plan, asState(4.9, 10800)), { usd: 0.1, seconds: Infinity });
  assert.deepEqual(balance(plan, asState(5, 10800)), { usd: 0, seconds: Infinity });

  const world = new AgentWorld(t, { runtime: withLimits({ usd: 5 }), script: { planner: ['spend(4.9); plan();'] } });
  const id = await world.approved();
  const status = await world.settled(id);
  assert.deepEqual([status.state, status.usage.limits], ['delivered', { usd: 5 }]);
  assert.deepEqual(world.events(id).filter((event: any) => event.type === 'paused'), []);
  assert.equal(flag(world.calls(id, 'implementer')[0]!, '--max-budget-usd'), '0.1');
});

test('issue 114, parte 3, critério 4: com só usd para em cost_limit, nunca em time_limit, e resume libera só o gasto', async (t) => {
  const world = new AgentWorld(t, { runtime: withLimits({ usd: 1 }), script: { planner: ['spend(1); plan();'] } });
  const id = await world.approved();
  const status = await world.settled(id);
  assert.deepEqual([status.state, status.reason, status.step], ['waiting', 'cost_limit', 'implement']);
  assert.deepEqual(status.usage.limits, { usd: 1 });
  assert.deepEqual(status.releases, { usd: 1 });
  assert.equal(flag(world.calls(id, 'planner')[0]!, '--max-budget-usd'), '1');
  assert.equal(world.events(id).some((event: any) => event.reason === 'time_limit'), false);
  const text = world.cli('status', id).out;
  assert.match(text, /gasto dos agentes: US\$ 1,00 de 1,00, estimado a preço de API/);
  assert.doesNotMatch(text, /tempo dos agentes: .* de /);
  assert.equal(world.cli('resume', id).code, 0);
  const end = await world.settled(id);
  assert.deepEqual([end.state, end.usage.limits], ['delivered', { usd: 2 }]);
  assert.equal(flag(world.calls(id, 'implementer')[0]!, '--max-budget-usd'), '1');
});

test('issue 114, parte 3, critério 4: com só minutes para em time_limit, nunca em cost_limit, e resume libera só o tempo', async (t) => {
  const world = new AgentWorld(t, {
    runtime: withLimits({ minutes: 0.05 }),
    script: { implementer: [`${EDIT} spend(20); await sleep(60000);`, `answer('done');`] },
  });
  const id = await world.approved();
  const status = await world.settled(id);
  assert.deepEqual([status.state, status.reason, status.step], ['waiting', 'time_limit', 'implement']);
  assert.deepEqual(status.usage.limits, { minutes: 0.05 });
  assert.equal(world.events(id).some((event: any) => event.reason === 'cost_limit'), false);
  for (const call of [...world.calls(id, 'planner'), ...world.calls(id, 'implementer')]) assert.equal(flag(call, '--max-budget-usd'), undefined);
  const text = world.cli('status', id).out;
  assert.doesNotMatch(text, /gasto dos agentes: US\$ [0-9.,]+ de /);
  assert.match(text, /tempo dos agentes: .* de 0\.05 min/);
  assert.equal(world.cli('resume', id).code, 0);
  const end = await world.settled(id);
  assert.deepEqual([end.state, end.usage.limits], ['delivered', { minutes: 0.1 }]);
});

test('issue 114, parte 3, critério 4: com os dois, o gasto que chega primeiro para, e resume libera só o gasto', async (t) => {
  const cost = new AgentWorld(t, { runtime: withLimits({ usd: 1, minutes: 60 }), script: { planner: ['spend(1.5); plan();'] } });
  const costId = await cost.approved();
  const costStatus = await cost.settled(costId);
  assert.deepEqual([costStatus.state, costStatus.reason], ['waiting', 'cost_limit']);
  assert.deepEqual(costStatus.usage.limits, { usd: 1, minutes: 60 });
  assert.equal(cost.cli('resume', costId).code, 0);
  const costEnd = await cost.settled(costId);
  assert.deepEqual([costEnd.state, costEnd.usage.limits], ['delivered', { usd: 2, minutes: 60 }]);
  assert.equal(flag(cost.calls(costId, 'implementer')[0]!, '--max-budget-usd'), '0.5');
});

test('issue 114, parte 3, critério 4: com os dois, o tempo que chega primeiro para, e resume libera só o tempo', async (t) => {
  const time = new AgentWorld(t, {
    runtime: withLimits({ usd: 5, minutes: 0.05 }),
    script: { implementer: [`${EDIT} spend(0.3); await sleep(60000);`, `answer('done');`] },
  });
  const timeId = await time.approved();
  const timeStatus = await time.settled(timeId);
  assert.deepEqual([timeStatus.state, timeStatus.reason], ['waiting', 'time_limit']);
  assert.deepEqual(timeStatus.usage.limits, { usd: 5, minutes: 0.05 });
  assert.equal(time.cli('resume', timeId).code, 0);
  const timeEnd = await time.settled(timeId);
  assert.deepEqual([timeEnd.state, timeEnd.usage.limits], ['delivered', { usd: 5, minutes: 0.1 }]);
});

test('issue 114, parte 3, critério 6: parada num limite que o plano não tem mais, releases não aparece, e resume continua sem esse limite', async (t) => {
  const world = new AgentWorld(t, { runtime: withLimits({ usd: 1 }), script: { planner: ['spend(1.5); plan();'] } });
  const id = await world.approved();
  const pausedStatus = await world.settled(id);
  assert.deepEqual([pausedStatus.state, pausedStatus.reason], ['waiting', 'cost_limit']);
  const runtime = JSON.parse(fs.readFileSync(world.runPath(id, 'runtime.json'), 'utf8'));
  fs.writeFileSync(world.runPath(id, 'runtime.json'), JSON.stringify({ ...runtime, limits: { minutes: 60 } }));
  const status = world.status(id);
  assert.equal('releases' in status, false);
  const items = JSON.parse(world.cli('pending', '--json').out).items;
  const item = items.find((entry: any) => entry.run === id);
  assert.ok(item !== undefined);
  assert.equal('releases' in item, false);
  assert.equal(world.cli('resume', id).code, 0);
  const end = await world.settled(id);
  assert.equal(end.state, 'delivered');
  assert.deepEqual(end.usage.limits, { minutes: 60 });
  assert.equal(world.events(id).filter((event: any) => event.type === 'paused').length, 1);
  assert.equal(flag(world.calls(id, 'implementer')[0]!, '--max-budget-usd'), undefined);
});

test('issue 114, parte 3, critério 5: limitText formata os cinco casos', () => {
  assert.deepEqual([
    limitText(), limitText({ usd: 5 }), limitText({ minutes: 45 }), limitText({ usd: 5, minutes: 45 }), limitText({ usd: 1.5, minutes: 0.5 }),
  ], [
    'limite: nenhum',
    'limite: US$ 5',
    'limite: 45 min',
    'limite: US$ 5 e 45 min',
    'limite: US$ 1,50 e 0,5 min',
  ]);
});

test('issue 114, parte 3, critério 5: a linha limite: fica no fim dos avisos do run, e não em requestWarnings nem no check', async (t) => {
  const world = new AgentWorld(t);
  const control = JSON.stringify(path.join(import.meta.dirname, '..', 'src', 'control.ts'));
  const helper = world.path('limite.mjs');
  fs.writeFileSync(helper, `import * as control from ${control};
const ready = await control.prepareRun('project.json', 'ticket.md');
const request = control.requestWarnings(ready.request, 'ticket.md').some((line) => line.startsWith('limite:'));
console.log(JSON.stringify({ warnings: ready.warnings, request }));
`);
  const runCheck = (testWorld: World): { warnings: string[]; request: boolean } => {
    const program = testWorld.program;
    testWorld.program = helper;
    const result = testWorld.cli();
    testWorld.program = program;
    assert.equal(result.code, 0, result.err);
    return JSON.parse(result.out);
  };
  const cases: [object, string][] = [
    [noLimits(RUNTIME), 'limite: nenhum'],
    [withLimits({ usd: 5 }), 'limite: US$ 5'],
    [withLimits({ minutes: 45 }), 'limite: 45 min'],
    [withLimits({ usd: 5, minutes: 45 }), 'limite: US$ 5 e 45 min'],
    [withLimits({ usd: 1.5, minutes: 0.5 }), 'limite: US$ 1,50 e 0,5 min'],
  ];
  for (const [runtime, expected] of cases) {
    fs.writeFileSync(world.path('claude.json'), JSON.stringify(runtime));
    const ready = runCheck(world);
    assert.equal(ready.warnings.at(-1), expected, JSON.stringify(runtime));
    assert.equal(ready.request, false, JSON.stringify(runtime));
    const checked = world.cli('check', 'project.json', 'ticket.md');
    assert.equal(checked.code, 0, checked.err);
    assert.equal(checked.err.includes('limite:'), false, JSON.stringify(runtime));
  }
  fs.writeFileSync(world.path('claude.json'), JSON.stringify(withLimits({ usd: 5, minutes: 45 })));
  const run = world.cli('run', 'project.json', 'ticket.md');
  assert.equal(run.code, 0, run.err);
  assert.equal(run.err.trimEnd().split('\n').at(-1), 'limite: US$ 5 e 45 min');

  const plain = new World(t);
  plain.write({ flow: flow('ask', { ask: person({ yes: 'delivered', no: 'cancelled' }) }), ticket: '# Um ticket\n' });
  const plainHelper = plain.path('limite.mjs');
  fs.writeFileSync(plainHelper, `import * as control from ${control};
const ready = await control.prepareRun('project.json', 'ticket.md');
const request = control.requestWarnings(ready.request, 'ticket.md').some((line) => line.startsWith('limite:'));
console.log(JSON.stringify({ runtime: ready.request.runtime === undefined, warnings: ready.warnings, request }));
`);
  plain.program = plainHelper;
  const prepared = plain.cli();
  plain.program = CLI;
  assert.equal(prepared.code, 0, prepared.err);
  const output = JSON.parse(prepared.out);
  assert.equal(output.runtime, true);
  assert.equal(output.warnings.some((line: string) => line.startsWith('limite:')), false);
  assert.equal(output.request, false);
  const checked = plain.cli('check', 'project.json', 'ticket.md');
  assert.equal(checked.code, 0, checked.err);
  assert.equal(checked.err.includes('limite:'), false);
  const plainRun = plain.cli('run', 'project.json', 'ticket.md');
  assert.equal(plainRun.code, 0, plainRun.err);
  assert.equal(plainRun.err.includes('limite:'), false);
});
