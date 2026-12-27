import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { agentSteps, AgentWorld, FILES, flag } from './agents.ts';
import { commit, ticket } from './tickets.ts';

test('A1: run imprime o identificador em até 2 s e para na aprovação sem chamar o programa', async (t) => {
  const world = new AgentWorld(t).uncached();
  let id = '';
  const seconds = await world.elapsed(() => (id = world.run())) / 1000;
  assert.ok(seconds <= 2, `demorou ${seconds} s`);
  assert.match(id, /^[a-z0-9]{6}$/);
  const status = await world.settled(id);
  assert.equal(status.state, 'waiting');
  assert.equal(status.step, 'approve');
  assert.equal(fs.existsSync(world.runPath(id, 'sessions')), false);
  assert.equal(fs.existsSync(world.runPath(id, 'worktree-1')), false);
});

test('A2: o programa recebe o modelo e o esforço do papel, e o texto vem pela entrada padrão', async (t) => {
  const world = new AgentWorld(t, { script: { planner: [`answer('product_question', { summary: 'azul ou verde?' });`, 'plan();'] } });
  const id = await world.approved();
  await world.settled(id);
  world.cli('answer', id, 'continue', 'azul, igual ao do menu');
  assert.equal((await world.settled(id)).state, 'delivered');
  const [, planner] = world.calls(id, 'planner');
  const [implementer] = world.calls(id, 'implementer');
  for (const [call, model, effort] of [[planner!, 'forte', 'high'], [implementer!, 'barato', 'medium']] as const) {
    assert.equal(flag(call, '--model'), model);
    assert.equal(flag(call, '--effort'), effort);
    for (const text of [
      ticket().trimEnd(), '- expected: devolve `#036`', '- formatColor: função exportada', 'em ask: continue, com o texto: azul, igual ao do menu',
    ]) {
      assert.ok(call.prompt.includes(text), text);
      assert.ok(!call.args.some((arg) => arg.includes(text)), 'o texto não pode ir nos argumentos');
    }
  }
});

test('A2: o nome citado num caso chega com o lugar em que foi achado', async (t) => {
  const world = new AgentWorld(t);
  fs.writeFileSync(world.path('ticket.md'), ticket({ names: '' }));
  const id = await world.approved();
  await world.settled(id);
  assert.match(world.calls(id, 'planner')[0]!.prompt, /`formatColor`: src\/color\.ts:1/);
});

const REUSE = { project: 'corDoMenu em src/menu.ts', platform: 'Intl', dependencies: 'nenhuma serve' };

test('A3: o plano fica em data.plan e chega inteiro ao implementador', async (t) => {
  const world = new AgentWorld(t, { script: { planner: [`plan({ reason: 'porque sim', files: ['a.ts', 'b.ts'], steps: ['um', 'dois'], avoid: ['c.ts'], reuse: ${JSON.stringify(REUSE)} });`] } });
  const id = await world.approved();
  await world.settled(id);
  const planned = world.events(id).find((event) => event.type === 'step_finished') as { data?: unknown };
  assert.deepEqual(planned.data, { plan: { revision: 1, reason: 'porque sim', files: ['a.ts', 'b.ts'], steps: ['um', 'dois'], avoid: ['c.ts'], reuse: REUSE, rules: [] } });
  const { prompt } = world.calls(id, 'implementer')[0]!;
  assert.match(prompt, /Revisão 1: porque sim\n\nArquivos:\n- a\.ts\n- b\.ts\n\nPassos:\n1\. um\n2\. dois\n\nNão mexer:\n- c\.ts\n\nJá existe pronto:\n- no projeto: corDoMenu em src\/menu\.ts\n- na linguagem: Intl\n- nas dependências: nenhuma serve\n```/);
});

for (const [name, plan] of [
  ['files', '{ steps: ["x"], avoid: [] }'], ['steps', '{ files: ["x"], avoid: [] }'], ['avoid', '{ files: ["x"], steps: ["x"] }'],
  ['files', '{ files: [], steps: ["x"], avoid: [] }'], ['steps', '{ files: ["x"], steps: "x", avoid: [] }'], ['files', 'undefined'],
  ['reuse', '{ files: ["x"], steps: ["x"], avoid: [] }'], ['reuse', '{ files: ["x"], steps: ["x"], avoid: [], reuse: { project: "a", platform: "b" } }'],
  ['reuse', '{ files: ["x"], steps: ["x"], avoid: [], reuse: { project: "a", platform: " ", dependencies: "c" } }'],
  ['rules', `{ files: ["x"], steps: ["x"], avoid: [], reuse: ${JSON.stringify(REUSE)}, rules: ["use tabs"] }`],
] as const) {
  test(`A3: plano sem ${name} (${plan}) é invalid_verdict, e o implementador não roda`, async (t) => {
    const world = new AgentWorld(t, { script: { planner: [`answer('planned', { plan: ${plan} });`] } });
    const id = await world.approved();
    const status = await world.settled(id);
    assert.deepEqual([status.state, status.reason, status.step], ['failed', 'invalid_verdict', 'plan']);
    assert.match(status.detail, new RegExp(name));
    assert.deepEqual(world.calls(id, 'implementer'), []);
  });
}

const LOOK = `const look = () => fs.readdirSync('src').map((name) => name + '=' + fs.readFileSync('src/' + name, 'utf8')).join();`;

test('A4: a cópia parte do commit do run, sem o que não tem commit, e não muda se a pessoa troca de branch', async (t) => {
  const world = new AgentWorld(t, {
    script: {
      planner: [`${LOOK} while (!fs.existsSync(process.env.HOME + '/.claude/projects/siga')) await sleep(20); plan({ reason: look() });`],
      implementer: [`${LOOK} answer('blocked', { summary: look() });`],
    },
    steps: agentSteps({ plan: { kind: 'agent', role: 'planner', next: { planned: 'implement', product_question: 'ask' }, max_visits: 1 } as object }),
  });
  world.write({ ticket: ticket(), project: { runtime: 'claude.json', protected: [] } });
  const flow = JSON.parse(fs.readFileSync(world.path('flow/flow.json'), 'utf8'));
  flow.steps.plan.next.exhausted = 'ask';
  fs.writeFileSync(world.path('flow/flow.json'), JSON.stringify(flow));
  fs.writeFileSync(world.path('repo/src/rascunho.ts'), 'sem commit');
  fs.writeFileSync(world.path('repo/src/color.ts'), 'mudado e sem commit');
  const id = world.run();
  await world.settled(id);
  const before = world.git('rev-parse', 'HEAD').trim();
  commit(world, { 'src/depois.ts': 'commit feito depois do run' });
  world.approve(id);
  await world.called(id, 'planner');
  world.git('checkout', '-q', '-f', '-b', 'outra');
  world.git('rm', '-q', '-r', 'src');
  fs.writeFileSync(world.runPath(id, 'sessions/siga'), '');
  await world.settled(id);
  assert.equal(world.base(id), before);
  const start = `color.ts=${FILES['src/color.ts']}`;
  const [planned, blocked] = world.events(id).filter((event) => event.type === 'step_finished') as { summary: string; data: { plan: { reason: string } } }[];
  assert.equal(planned!.data.plan.reason, start);
  assert.equal(blocked!.summary, start);
});

test('A4: base escolhe o commit da cópia, e os nomes do ticket são procurados nele', async (t) => {
  const world = new AgentWorld(t, { project: { base: 'antiga' } });
  world.git('branch', 'antiga');
  commit(world, { 'src/color.ts': 'export const outroNome = 1;\n' });
  const old = world.git('rev-parse', 'antiga').trim();
  fs.writeFileSync(world.path('ticket.md'), ticket({ names: '' }));
  const id = await world.approved();
  assert.equal((await world.settled(id)).state, 'delivered');
  assert.equal(world.base(id), old);
  fs.writeFileSync(world.path('ticket.md'), ticket({ names: '' }).replaceAll('formatColor', 'outroNome'));
  const refused = world.cli('run', 'project.json', 'ticket.md');
  assert.equal(refused.code, 1);
  assert.match(refused.err, new RegExp(`outroNome não existe no commit ${old.slice(0, 12)}`));
});
