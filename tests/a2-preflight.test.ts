import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { freeSpaceProblem } from '../src/system/machine.ts';
import { agent, agentSteps, AgentWorld, flag, RUNTIME } from './agents.ts';
import { NO_RULES } from './tickets.ts';
import { flow, script, World } from './world.ts';

function refused(world: World): string {
  const result = world.cli('run', 'project.json', 'ticket.md');
  assert.equal(result.code, 1, result.out);
  assert.equal(result.out, '');
  assert.equal(fs.existsSync(world.path('.local')), false, 'não pode criar nada');
  assert.equal(world.cli('check', 'project.json', 'ticket.md').err, result.err, 'check diz o mesmo');
  return result.err;
}

const plan = { planned: 'implement', product_question: 'ask' };
const limits = { max_visits: 3 };
const { approve: _, ...withoutApproval } = agentSteps({ ask: { kind: 'person', question: 'E?', next: { continue: 'plan', cancel: 'cancelled' } } });

for (const [name, steps, reason] of [
  ['sem aprovação', withoutApproval, /^passo plan: um passo agent só roda num fluxo com aprovação do ticket\npasso implement: um passo agent só roda/],
  ['papel desconhecido', agentSteps({ plan: agent('arquiteto', plan) }), /^passo plan: papel desconhecido: arquiteto; os papéis são planner, tester, implementer, reviewer\n$/],
  ['veredito que falta', agentSteps({ plan: agent('planner', { planned: 'implement' }) }), /^passo plan: falta o destino de product_question em next, que o papel planner pode responder\n$/],
  ['no_change que falta', agentSteps({ implement: agent('implementer', { done: 'prove', contradiction: 'ask', blocked: 'plan', exhausted: 'ask' }, limits) }), /^passo implement: falta o destino de no_change/],
  ['veredito que sobra', agentSteps({ plan: agent('planner', { ...plan, done: 'implement' }) }), /^passo plan: next\.done não é um veredito do papel planner\n$/],
  ['tester sem quem rode a prova', agentSteps({ prove: agent('tester', { passed: 'delivered' }) }), /^o fluxo tem prova, mas falta o passo com "prove": "old"\no fluxo tem prova, mas falta o passo com "prove": "new"\n$/],
  ['reviewer ligado num fluxo sem prova', agentSteps({ prove: agent('reviewer', { skipped: 'delivered' }) }), /^passo prove: o papel reviewer só é executado num fluxo com prova; desligue com "review": false no projeto\n$/],
] as const) {
  test(`A7: ${name} é recusado com o passo e o motivo, sem criar pasta`, (t) => {
    const first = name === 'sem aprovação';
    const world = new AgentWorld(t, { steps });
    if (first) world.write({ flow: flow('plan', steps), project: { runtime: 'claude.json', protected: [] } });
    assert.match(refused(world), reason);
  });
}

test('A7: reviewer desligado sem o destino de skipped é recusado; com ele, serve', (t) => {
  const world = new AgentWorld(t, { steps: agentSteps({ prove: agent('reviewer', { passed: 'delivered' }) }), project: { review: false } });
  assert.match(refused(world), /^passo prove: falta o destino de skipped em next/);
  const good = new AgentWorld(t, { steps: agentSteps({ prove: agent('reviewer', { skipped: 'delivered', defect: 'plan' }) }), project: { review: false } });
  assert.equal(good.cli('check', 'project.json', 'ticket.md').out, `${NO_RULES}válido\n`);
});

test('A7: check de um fluxo sozinho continua conferindo só o formato', (t) => {
  const world = new AgentWorld(t, { steps: { ...withoutApproval, approve: agentSteps().approve! } });
  world.write({ flow: flow('plan', withoutApproval) });
  assert.equal(world.cli('check', 'flow/flow.json').out, 'válido\n');
});

const roles = RUNTIME.roles;
for (const [name, options, reason] of [
  ['sem runtime', { project: { runtime: undefined } }, /^projeto: falta o campo runtime/],
  ['sem protected', { project: { protected: undefined } }, /^projeto: falta o campo protected/],
  ['protected com chaves', { project: { protected: ['*.{json,yml}'] } }, /^projeto: protected: \*\.\{json,yml\} não aceita \{ \}/],
  ['protected com colchetes', { project: { protected: ['vitest.config.[jt]s'] } }, /^projeto: protected: vitest\.config\.\[jt\]s não aceita \{ \} nem \[ \]/],
  ['protected para fora', { project: { protected: ['../x'] } }, /^projeto: protected: \.\.\/x precisa ser um caminho relativo dentro do repositório/],
  ['campo desconhecido no plano', { runtime: { ...RUNTIME, cor: 1 } }, /^RuntimePlan: campo desconhecido: cor\n$/],
  ['campo desconhecido num papel', { runtime: { ...RUNTIME, roles: { ...roles, planner: { ...roles.planner, cor: 1 } } } }, /^RuntimePlan: roles\.planner: campo desconhecido: cor\n$/],
  ['papel sem modelo', { runtime: { ...RUNTIME, roles: { ...roles, planner: { program: 'claude-code', effort: 'high' } } } }, /^RuntimePlan: roles\.planner: falta o campo model\n$/],
  ['papel que falta', { runtime: { ...RUNTIME, roles: { planner: roles.planner } } }, /^RuntimePlan: roles: falta o papel implementer, que o fluxo usa\n$/],
  ['outro programa', { runtime: { ...RUNTIME, roles: { ...roles, planner: { ...roles.planner, program: 'outro' } } } }, /^RuntimePlan: roles\.planner: program só pode ser "claude-code"\n$/],
  ['esforço que não existe', { runtime: { ...RUNTIME, roles: { ...roles, planner: { ...roles.planner, effort: 'muito' } } } }, /^RuntimePlan: roles\.planner: effort precisa ser um destes: low, medium, high, xhigh, max\n$/],
  ['modelo que parece opção', { runtime: { ...RUNTIME, roles: { ...roles, planner: { ...roles.planner, model: '--x' } } } }, /^RuntimePlan: roles\.planner: model não parece o nome de um modelo\n$/],
  ['limite zero', { runtime: { ...RUNTIME, limits: { usd: 0, minutes: 60 } } }, /^RuntimePlan: limits: usd precisa ser um número maior que 0\n$/],
  ['limite em texto', { runtime: { ...RUNTIME, limits: { usd: 5, minutes: '60' } } }, /^RuntimePlan: limits: minutes precisa ser um número maior que 0\n$/],
  ['base que não existe', { project: { base: 'nada' } }, /^projeto: base: nada não é um commit de /],
  ['readonly que não existe', { project: { readonly: { node_modules: 'nada' } } }, /^projeto: readonly: node_modules aponta para \S+\/nada, que não existe\n$/],
  ['tools que não existe', { project: { tools: ['/opt/nada'] } }, /^projeto: tools: \/opt\/nada não existe\n$/],
] as [string, object, RegExp][]) {
  test(`A8: ${name} é recusado com o nome do campo`, (t) => {
    assert.match(refused(new AgentWorld(t, options)), reason);
  });
}

for (const [name, spoil, reason] of [
  ['sem o programa', (w) => w.onlyPrograms('node', 'git', 'bwrap', 'flock', 'sh'), /^não achei o programa claude no PATH; instale com: curl /],
  ['versão antiga', (w) => w.claude({ version: '2.1.353' }), /^o claude é a versão 2\.1\.353, e a mínima é 2\.1\.354; atualize com: claude update\n$/],
  ['sem login', (w) => fs.rmSync(w.path('.claude/.credentials.json')), /^não há login do plano em \S+\/\.claude; entre com: claude auth login\n$/],
  ['sem a pasta do login', (w) => fs.rmSync(w.path('.claude'), { recursive: true }), /^não há login do plano em /],
  ['login de API', (w) => w.claude({ auth: 'api_key' }), /^não há login do plano em /],
  ['sem bwrap', (w) => w.onlyPrograms('node', 'git', 'claude', 'flock', 'sh'), /^não achei o bwrap; instale com: sudo apt install bubblewrap\n$/],
  ['caixa que não abre', (w) => fs.writeFileSync(w.path('bin/bwrap'), '#!/bin/sh\necho "bwrap: setting up uid map: Permission denied" >&2\nexit 1\n', { mode: 0o755 }),
    /^a caixa dos comandos não isola: bwrap: setting up uid map: Permission denied; confira [^\n]*\na caixa do agente não isola: [^\n]*\n$/],
  ['caixa que deixa sair', (w) => fs.writeFileSync(w.path('bin/bwrap'), '#!/bin/sh\nwhile [ "$1" != -- ]; do shift; done\nshift\nexec "$@"\n', { mode: 0o755 }),
    /^a caixa dos comandos não isola: de dentro dá para alcançar a pasta pessoal, arquivos de fora, a rede; [^\n]*\na caixa do agente não isola: de dentro dá para alcançar a pasta pessoal, arquivos de fora;/],
] as [string, (world: AgentWorld) => void, RegExp][]) {
  test(`A9: ${name}: run diz o que falta e o comando que resolve`, (t) => {
    const world = new AgentWorld(t);
    spoil(world);
    assert.match(refused(world), reason);
  });
}

test('A9: a versão mínima do claude, 2.1.354, já basta', (t) => {
  const world = new AgentWorld(t);
  world.claude({ version: '2.1.354' });
  assert.equal(world.cli('check', 'project.json', 'ticket.md').out, `${NO_RULES}válido\n`);
});

test('A9: login aponta outra pasta, e o comando de entrar fala dela', (t) => {
  const world = new AgentWorld(t, { runtime: { ...RUNTIME, login: 'outra' } });
  assert.match(refused(world), /^não há login do plano em (\S+\/outra); entre com: CLAUDE_CONFIG_DIR=\1 claude auth login\n$/);
  fs.renameSync(world.path('.claude'), world.path('outra'));
  assert.equal(world.cli('check', 'project.json', 'ticket.md').out, `${NO_RULES}válido\n`);
});

test('A9: exatamente 2 GiB livres bastam; um byte a menos, não', () => {
  assert.equal(freeSpaceProblem(2147483648, '/x'), undefined);
  assert.match(freeSpaceProblem(2147483647, '/x')!, /\/x.*ao menos 2/);
});

test('A9: a chave de API da pessoa não chega ao programa nem conta como login', async (t) => {
  const world = new AgentWorld(t);
  world.env.ANTHROPIC_API_KEY = 'sk-plantada';
  const id = await world.approved();
  assert.equal((await world.settled(id)).state, 'delivered');
  for (const call of [...world.calls(id, 'probe'), ...world.calls(id, 'planner'), ...world.calls(id, 'implementer')]) {
    assert.ok(!JSON.stringify(call).includes('sk-plantada'));
  }
  fs.rmSync(world.path('.claude/.credentials.json'));
  assert.match(world.cli('run', 'project.json', 'ticket.md').err, /não há login do plano/);
});

test('A10: antes do primeiro agente, cada modelo recebe um pedido mínimo, contado no gasto', async (t) => {
  const world = new AgentWorld(t, { script: { probe: ['spend(0.01); end({});'], planner: ['spend(0.5); plan();'] } });
  const id = await world.approved();
  assert.equal((await world.settled(id)).state, 'delivered');
  const probes = world.calls(id, 'probe');
  assert.deepEqual(probes.map((call) => flag(call, '--model')), ['forte', 'barato']);
  assert.ok(probes.every((call) => flag(call, '--tools') === '' && call.prompt.length < 100));
  const [started] = world.events(id).filter((event) => event.type === 'step_started') as { usage?: { usd: number; models: string[] } }[];
  assert.deepEqual([started!.usage!.usd, started!.usage!.models], [0.02, ['forte', 'barato']]);
  assert.equal(flag(world.calls(id, 'planner')[0]!, '--max-budget-usd'), '4.98');
});

test('A10: modelo que não existe aparece antes de o planejador gastar, e resume repete os pedidos', async (t) => {
  const missing = `if (model === 'barato') { end({ is_error: true, api_error_status: 404, result: 'modelo barato não existe' }); process.exit(1); } end({});`;
  const world = new AgentWorld(t, { script: { probe: [missing] } });
  const id = await world.approved();
  const status = await world.settled(id);
  assert.deepEqual([status.state, status.reason, status.step], ['failed', 'agent_unavailable', 'plan']);
  assert.equal(status.detail, 'o modelo barato não respondeu ao pedido mínimo: modelo barato não existe');
  assert.deepEqual(world.calls(id, 'planner'), []);
  world.claude({ planner: ['plan();'], implementer: [`fs.writeFileSync('x', ''); answer('done');`] });
  assert.equal(world.cli('resume', id).code, 0);
  assert.equal((await world.settled(id)).state, 'delivered');
  assert.equal(world.calls(id, 'probe').length, 4);
});

for (const [name, overage, reason] of [['limite do plano', false, 'usage_limit'], ['crédito pago', true, 'paid_credits']] as const) {
  test(`A10: ${name} já no pedido mínimo pausa, sem fazer os pedidos seguintes`, async (t) => {
    const event = { type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: 1798200000, isUsingOverage: overage } };
    const world = new AgentWorld(t, { script: { probe: [`say(${JSON.stringify(event)}); end({ is_error: ${!overage}, api_error_status: 429 });`] } });
    const id = await world.approved();
    const status = await world.settled(id);
    assert.deepEqual([status.state, status.reason, status.step], ['waiting', reason, 'plan']);
    assert.equal(world.calls(id, 'probe').length, 1);
    assert.deepEqual(world.calls(id, 'planner'), []);
  });
}

test('A11: com review false, o passo reviewer responde skipped sem chamar o programa', async (t) => {
  const steps = agentSteps({ prove: script('prove', { passed: 'review', failed: 'plan' }), review: agent('reviewer', { skipped: 'delivered' }) });
  const world = new AgentWorld(t, { steps, project: { review: false } });
  const id = await world.approved();
  assert.equal((await world.settled(id)).state, 'delivered');
  assert.deepEqual(world.story(id).slice(-3), ['step_started review', 'step_finished review skipped', 'ended delivered']);
  assert.deepEqual([world.calls(id, 'planner').length, world.calls(id, 'implementer').length], [1, 1]);
});
