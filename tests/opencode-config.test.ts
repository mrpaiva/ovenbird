import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { runAgent } from '../src/agent/agent.ts';
import type { Flow } from '../src/run/flow.ts';
import { checkWorker, usesOpencode } from '../src/agent/programs.ts';
import { checkRuntime, type Role, roleRuntime, type RuntimePlan } from '../src/run/runtime.ts';
import type { RunState } from '../src/run/state.ts';
import { agent, agentSteps, AgentWorld, RUNTIME } from './agents.ts';
import { DraftWorld, TICKET_RUNTIME } from './drafts.ts';
import { DeliveryWorld } from './deliveries.ts';
import { ShortWorld, SHORT_RUNTIME } from './shorts.ts';
import { approval, NO_RULES } from './tickets.ts';
import { findOnPath } from '../src/system/sandbox.ts';
import { spawnSync } from 'node:child_process';

const REAL_BWRAP = findOnPath('bwrap');
const BWRAP_OK = REAL_BWRAP !== undefined && spawnSync(REAL_BWRAP, ['--unshare-all', '--ro-bind', '/', '/', 'true'], { encoding: 'utf8' }).status === 0;

const CLAUDE = { program: 'claude-code', model: 'm', effort: 'low' };
const OPENCODE = { program: 'opencode', model: 'opencode/deepseek-v4.1-flash-free' };
const PATH_LINE = 'não achei o programa opencode no PATH; instale por https://opencode.ai';
const BWRAP_SKIP = BWRAP_OK ? false : 'o bwrap desta máquina não cria o namespace: este caso abre a caixa e não roda aqui';
const ONLY_ROLE = 'program: o opencode só escreve o código; use "claude-code" neste papel';

/** Um plano mínimo, com os papéis e os campos que cada caso muda. */
function plan(roles: Record<string, unknown>, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { version: 1, roles, limits: { usd: 1, minutes: 1 }, ...extra };
}
const check = (value: unknown, used: Role[] = ['planner', 'implementer']): string[] => checkRuntime(value, used, checkWorker);
const ROLES_OK = { planner: CLAUDE, implementer: CLAUDE };

/** Um fluxo com o caminho curto, e um sem ele, só para ver se `usesOpencode` olha o `approved_short`. */
const FULL = { steps: agentSteps() } as unknown as Flow;
const SHORT = { steps: agentSteps({ approve: approval({ approved: 'plan', approved_short: 'plan' }) }) } as unknown as Flow;

test('issue 171, parte E1, critério 1: o implementer com o opencode só com program e model é aceito', () => {
  assert.deepEqual(check(plan({ planner: CLAUDE, implementer: OPENCODE })), []);
  assert.deepEqual(check(plan(ROLES_OK, { short: { implementer: OPENCODE } })), []);
  assert.deepEqual(check(plan({ planner: CLAUDE, implementer: OPENCODE }, { short: { implementer: OPENCODE } })), []);
  assert.deepEqual(check(plan({ planner: CLAUDE, implementer: OPENCODE }, { short: { implementer: CLAUDE } })), []);
  assert.deepEqual(check(plan({ planner: CLAUDE, implementer: CLAUDE }, { short: { implementer: OPENCODE } })), []);
});

test('issue 171, parte E1, critério 1: cada caminho usa o seu implementer, e sem short.implementer vale o de roles', () => {
  const both = plan({ planner: CLAUDE, implementer: OPENCODE }, { short: { implementer: CLAUDE } }) as unknown as RuntimePlan;
  assert.deepEqual(roleRuntime(both, 'implementer', 'full'), OPENCODE);
  assert.deepEqual(roleRuntime(both, 'implementer', 'short'), CLAUDE);
  const onlyRoles = plan({ planner: CLAUDE, implementer: OPENCODE }, { short: { planner: CLAUDE } }) as unknown as RuntimePlan;
  assert.deepEqual(roleRuntime(onlyRoles, 'implementer', 'short'), OPENCODE);
});

test('issue 171, parte E1, critério 2: planner, tester e reviewer com o opencode dão a linha do papel, mesmo sem model ou com effort', () => {
  assert.deepEqual(check(plan({ planner: OPENCODE, implementer: CLAUDE })), [`roles.planner: ${ONLY_ROLE}`]);
  assert.deepEqual(check(plan({ ...ROLES_OK, tester: OPENCODE })), [`roles.tester: ${ONLY_ROLE}`]);
  assert.deepEqual(check(plan({ ...ROLES_OK, reviewer: OPENCODE })), [`roles.reviewer: ${ONLY_ROLE}`]);
  assert.deepEqual(check(plan({ planner: { program: 'opencode' }, implementer: CLAUDE })), [`roles.planner: ${ONLY_ROLE}`]);
  assert.deepEqual(check(plan({ planner: { ...OPENCODE, effort: 'low' }, implementer: CLAUDE })), [`roles.planner: ${ONLY_ROLE}`]);
  assert.deepEqual(check(plan(ROLES_OK, { short: { planner: OPENCODE } })), [`short.planner: ${ONLY_ROLE}`]);
  assert.deepEqual(check(plan(ROLES_OK, { short: { reviewer: OPENCODE } })), [`short.reviewer: ${ONLY_ROLE}`]);
});

test('issue 171, parte E1, critério 2: writer e reader com o opencode dão a linha com ticket: writer: e ticket: reader:', () => {
  const ticket = { writer: OPENCODE, reader: OPENCODE, limits: { usd: 1, minutes: 1 } };
  assert.deepEqual(check(plan(ROLES_OK, { ticket })), [`ticket: writer: ${ONLY_ROLE}`, `ticket: reader: ${ONLY_ROLE}`]);
});

test('issue 171, parte E1, critério 2: program outro no implementer tem o texto novo; nos outros papéis e no ticket, o de hoje', () => {
  assert.deepEqual(check(plan({ planner: CLAUDE, implementer: { ...CLAUDE, program: 'outro' } })), ['roles.implementer: program só pode ser "claude-code" ou "opencode"']);
  assert.deepEqual(check(plan(ROLES_OK, { short: { implementer: { ...CLAUDE, program: 'outro' } } })), ['short.implementer: program só pode ser "claude-code" ou "opencode"']);
  assert.deepEqual(check(plan({ planner: { ...CLAUDE, program: 'outro' }, implementer: CLAUDE })), ['roles.planner: program só pode ser "claude-code"']);
  assert.deepEqual(check(plan(ROLES_OK, { ticket: { writer: { ...CLAUDE, program: 'outro' }, reader: CLAUDE, limits: { usd: 1, minutes: 1 } } })), ['ticket: writer: program só pode ser "claude-code"']);
});

test('issue 171, parte E1, critério 3: um model que não é opencode/ e um nome vira a linha do model', () => {
  const line = 'roles.implementer: model: com o opencode, o nome começa por opencode/, como opencode/deepseek-v4.1-flash-free';
  for (const model of ['deepseek-v4.1-flash-free', 'opencode/', 'opencode/a/b', 'opencode/-x', 'outro/m', 7, null, ['opencode/x']]) {
    assert.deepEqual(check(plan({ planner: CLAUDE, implementer: { program: 'opencode', model } })), [line], `model ${JSON.stringify(model)}`);
  }
});

test('issue 171, parte E1, critério 3: um nome depois de opencode/ com os caracteres de model passa', () => {
  assert.deepEqual(check(plan({ planner: CLAUDE, implementer: { program: 'opencode', model: 'opencode/a.b_c[1]-2' } })), []);
});

test('issue 171, parte E1, critério 3: effort, outro campo e model que falta têm os textos do ticket', () => {
  assert.deepEqual(check(plan({ planner: CLAUDE, implementer: { program: 'opencode', model: 'opencode/x', effort: 'low' } })), ['roles.implementer: campo desconhecido: effort']);
  assert.deepEqual(check(plan({ planner: CLAUDE, implementer: { program: 'opencode', model: 'opencode/x', cor: 1 } })), ['roles.implementer: campo desconhecido: cor']);
  assert.deepEqual(check(plan({ planner: CLAUDE, implementer: { program: 'opencode' } })), ['roles.implementer: falta o campo model']);
});

test('issue 171, parte E1, critério 4: usesOpencode é verdadeiro com o opencode no caminho que o fluxo tem', () => {
  const opencodeRoles = plan({ planner: CLAUDE, implementer: OPENCODE }) as unknown as RuntimePlan;
  assert.equal(usesOpencode(opencodeRoles, FULL, ['planner', 'implementer']), true);
  const opencodeShort = plan(ROLES_OK, { short: { implementer: OPENCODE } }) as unknown as RuntimePlan;
  assert.equal(usesOpencode(opencodeShort, SHORT, ['planner', 'implementer']), true);
  assert.equal(usesOpencode(opencodeRoles, SHORT, ['planner', 'implementer']), true);
  const onlyFull = plan({ planner: CLAUDE, implementer: OPENCODE }, { short: { implementer: CLAUDE } }) as unknown as RuntimePlan;
  assert.equal(usesOpencode(onlyFull, SHORT, ['planner', 'implementer']), true, 'só no caminho completo');
});

test('issue 171, parte E1, critério 4: usesOpencode é falso quando o opencode não é usado', () => {
  const opencodeShort = plan(ROLES_OK, { short: { implementer: OPENCODE } }) as unknown as RuntimePlan;
  assert.equal(usesOpencode(opencodeShort, FULL, ['planner', 'implementer']), false, 'short sem approved_short');
  assert.equal(usesOpencode(opencodeShort, SHORT, ['planner']), false, 'fluxo sem o papel implementer');
  const claudeOnly = plan(ROLES_OK) as unknown as RuntimePlan;
  assert.equal(usesOpencode(claudeOnly, SHORT, ['planner', 'implementer']), false, 'só Claude Code');
});

test('issue 171, parte E1, critério 4: runAgent recusa um papel com o opencode, com um defeito do Ovenbird', async () => {
  // O papel planner nunca usa o opencode: se chegar aqui, é defeito do Ovenbird, e a trava diz qual papel.
  const work = { runtime: plan({ planner: OPENCODE, implementer: CLAUDE }) } as unknown as Parameters<typeof runAgent>[0];
  const state = { path: 'full' } as unknown as RunState;
  const step = { kind: 'agent', role: 'planner', next: {} } as unknown as Parameters<typeof runAgent>[2];
  const action = { do: 'run' } as unknown as Parameters<typeof runAgent>[3];
  await assert.rejects(runAgent(work, state, step, action), /defeito do Ovenbird: o papel planner usa o opencode/);
});

test('issue 171, parte E1, critério 5: uma configuração só com o Claude Code não tem erro', () => {
  assert.deepEqual(check(plan(ROLES_OK)), []);
});

test('issue 171, parte E1, critério 5: os erros do Claude Code no implementer mantêm o texto', () => {
  assert.deepEqual(check(plan({ planner: CLAUDE, implementer: { program: 'claude-code', model: 'barato' } })), ['roles.implementer: falta o campo effort']);
  assert.deepEqual(check(plan({ planner: CLAUDE, implementer: { program: 'claude-code', model: 'barato', effort: 'muito' } })), ['roles.implementer: effort precisa ser um destes: low, medium, high, xhigh, max']);
  assert.deepEqual(check(plan({ planner: CLAUDE, implementer: { program: 'claude-code', model: '--x', effort: 'low' } })), ['roles.implementer: model não parece o nome de um modelo']);
});

// O `run` não recusa mais o opencode: a conferência da máquina é que diz o que falta, e a execução é criada depois dela.
// Cada caso espera a saída de erro exata. Os que chegam à conferência da máquina abrem a caixa (bwrap) e não rodam
// na caixa da prova.

const parado = (result: { code: number | null; out: string; err: string }, world: { path(...parts: string[]): string }): void => {
  assert.equal(result.code, 1, result.err);
  assert.equal(result.out, '');
  assert.equal(fs.existsSync(world.path('.local')), false, 'não pode criar nada');
};

test('issue 171, parte E1, critério 4: run não recusa o opencode no roles: sem o programa no PATH, a linha é a de instalação (abre a caixa)', { skip: BWRAP_SKIP }, (t) => {
  const world = new ShortWorld(t, { runtime: { ...SHORT_RUNTIME, roles: { ...SHORT_RUNTIME.roles, implementer: OPENCODE } } });
  world.onlyPrograms('node', 'git', 'bwrap', 'claude', 'flock', 'sh');
  const result = world.cli('run', 'project.json', 'ticket.md');
  parado(result, world);
  assert.equal(result.err, `${PATH_LINE}\n`);
});

test('issue 171, parte E1, critério 4: com o opencode no roles e no short, a linha de instalação sai uma vez só (abre a caixa)', { skip: BWRAP_SKIP }, (t) => {
  const world = new ShortWorld(t, { runtime: { ...SHORT_RUNTIME, roles: { ...SHORT_RUNTIME.roles, implementer: OPENCODE }, short: { ...SHORT_RUNTIME.short, implementer: OPENCODE } } });
  world.onlyPrograms('node', 'git', 'bwrap', 'claude', 'flock', 'sh');
  const result = world.cli('run', 'project.json', 'ticket.md');
  parado(result, world);
  assert.equal(result.err, `${PATH_LINE}\n`);
});

test('issue 171, parte E1, critério 4: run não recusa o opencode só no short: a linha de instalação sai igual (abre a caixa)', { skip: BWRAP_SKIP }, (t) => {
  const world = new ShortWorld(t, { runtime: { ...SHORT_RUNTIME, short: { ...SHORT_RUNTIME.short, implementer: OPENCODE } } });
  world.onlyPrograms('node', 'git', 'bwrap', 'claude', 'flock', 'sh');
  const result = world.cli('run', 'project.json', 'ticket.md');
  parado(result, world);
  assert.equal(result.err, `${PATH_LINE}\n`);
});

test('issue 171, parte E1, critério 4: o erro do project.json sai sozinho, sem linha do opencode', (t) => {
  const world = new ShortWorld(t, { runtime: { ...SHORT_RUNTIME, roles: { ...SHORT_RUNTIME.roles, implementer: OPENCODE } }, project: { protected: undefined } });
  const result = world.cli('run', 'project.json', 'ticket.md');
  parado(result, world);
  assert.ok(result.err.startsWith('projeto: falta o campo protected'), result.err);
  assert.doesNotMatch(result.err, /opencode/);
});

test('issue 171, parte E1, critério 4: o erro do fluxo sai sozinho, sem linha do opencode', (t) => {
  const steps = agentSteps({ prove: agent('reviewer', { passed: 'delivered' }) });
  const world = new AgentWorld(t, { steps, project: { review: false }, runtime: { ...RUNTIME, roles: { ...RUNTIME.roles, implementer: OPENCODE } } });
  const result = world.cli('run', 'project.json', 'ticket.md');
  parado(result, world);
  assert.match(result.err, /^passo prove: falta o destino de skipped em next/);
  assert.doesNotMatch(result.err, /opencode/);
});

test('issue 171, parte E1, critério 4: sem o bwrap, a linha do bwrap sai sozinha, sem a do opencode', (t) => {
  const world = new ShortWorld(t, { runtime: { ...SHORT_RUNTIME, roles: { ...SHORT_RUNTIME.roles, implementer: OPENCODE } } });
  world.onlyPrograms('node', 'git', 'flock', 'sh');
  const result = world.cli('run', 'project.json', 'ticket.md');
  parado(result, world);
  assert.equal(result.err, 'não achei o bwrap; instale com: sudo apt install bubblewrap\n');
});

test('issue 171, parte E1, critério 4: um erro do planner sai sem a recusa, porque o RuntimePlan não é aceito', (t) => {
  const world = new ShortWorld(t, { runtime: { ...SHORT_RUNTIME, roles: { ...SHORT_RUNTIME.roles, planner: { ...CLAUDE, program: 'outro' }, implementer: OPENCODE } } });
  const result = world.cli('check', 'project.json', 'ticket.md');
  parado(result, world);
  assert.equal(result.err, 'RuntimePlan: roles.planner: program só pode ser "claude-code"\n');
});

test('issue 171, parte E1, critério 4: run no projeto de ticket não cria a issue nem chama o gh com o opencode sem o programa (abre a caixa)', { skip: BWRAP_SKIP }, (t) => {
  const world = new DraftWorld(t, {}, { runtime: { ...TICKET_RUNTIME, roles: { ...TICKET_RUNTIME.roles, implementer: OPENCODE } } });
  world.onlyPrograms('node', 'git', 'bwrap', 'claude', 'gh', 'flock', 'sh');
  const result = world.cli('run', 'loja', 'ticket.md');
  parado(result, world);
  assert.equal(result.err, `${PATH_LINE}\n`);
  assert.deepEqual(world.gh.calls, []);
  assert.deepEqual(world.tickets(), []);
});

// Os casos abaixo chegam até `válido` e abrem a caixa do Ovenbird (bwrap). A caixa da prova não abre outra:
// eles não rodam lá. Rodam no computador com `npm run limitado -- node --test tests/opencode-config.test.ts`.

test('issue 171, parte E1, critério 5: uma configuração só com o Claude Code continua válida (abre a caixa)', (t) => {
  const world = new AgentWorld(t);
  assert.equal(world.cli('check', 'project.json', 'ticket.md').out, `${NO_RULES}válido\n`);
});

test('issue 171, parte E1, critério 4: opencode só no short de um fluxo sem approved_short segue válido (abre a caixa)', (t) => {
  const world = new DeliveryWorld(t, { runtime: { ...SHORT_RUNTIME, short: { ...SHORT_RUNTIME.short, implementer: OPENCODE } } });
  const result = world.cli('check', 'project.json', 'ticket.md');
  assert.equal(result.code, 0, result.err);
  assert.match(result.out, /válido\n$/);
});

test('issue 171, parte E1, critério 4: opencode no implementer de um fluxo sem esse papel segue válido (abre a caixa)', (t) => {
  const { implement: _, ...steps } = agentSteps({ plan: agent('planner', { planned: 'prove', product_question: 'ask', exhausted: 'ask' }, { max_visits: 3 }) });
  const world = new AgentWorld(t, { steps, runtime: { ...RUNTIME, roles: { planner: CLAUDE, implementer: OPENCODE } } });
  const result = world.cli('check', 'project.json', 'ticket.md');
  assert.equal(result.code, 0, result.err);
  assert.match(result.out, /válido\n$/);
});
