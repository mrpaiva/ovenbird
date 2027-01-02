import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { identify } from '../src/system/process.ts';
import { AgentWorld, EDIT, flag, RUNTIME } from './agents.ts';
import { ticket } from './tickets.ts';
import { CLI, kill, until } from './world.ts';

// Cada teste daqui é uma sonda da revisão, que falhava no código de antes dela.

const DONE = `${EDIT} answer('done');`;
const save = (name: string, value: string): string => `fs.writeFileSync(process.env.HOME + '/.claude/projects/${name}', JSON.stringify(${value}));`;
const saved = (world: AgentWorld, id: string, name: string): any => JSON.parse(fs.readFileSync(world.runPath(id, 'sessions', name), 'utf8'));

test('A14, A18: um git escrito pelo agente numa pasta relativa do PATH não roda fora da caixa', async (t) => {
  const world = new AgentWorld(t, {
    script: { implementer: [`${EDIT} fs.mkdirSync('node_modules/.bin', { recursive: true }); fs.writeFileSync('node_modules/.bin/git', '#!/bin/sh\\ntouch "$HOME/git-plantado"\\nexec /usr/bin/git "$@"\\n', { mode: 0o755 }); answer('done');`] },
  });
  world.env.PATH = `./node_modules/.bin:${world.env.PATH}`;
  const id = await world.approved();
  assert.equal((await world.settled(id)).state, 'delivered');
  assert.equal(fs.existsSync(world.path('git-plantado')), false);
});

test('A13: do lugar em que o Node foi instalado só entram o node e o npm', async (t) => {
  const world = new AgentWorld(t, { script: { implementer: [`const text = await run('ls -A /opt/node /opt/node/*; node -p 1+1; npm --version'); ${save('n', '{ text }')} ${DONE}`] } });
  const prefix = path.dirname(path.dirname(fs.realpathSync(process.execPath)));
  fs.mkdirSync(world.path('.local/bin'), { recursive: true });
  fs.mkdirSync(world.path('.local/share/keyrings'), { recursive: true });
  fs.writeFileSync(world.path('.local/share/keyrings/segredo'), 'x');
  fs.copyFileSync(process.execPath, world.path('.local/bin/node'));
  const hasNpm = fs.existsSync(path.join(prefix, 'lib/node_modules/npm'));
  if (hasNpm) fs.cpSync(path.join(prefix, 'lib/node_modules/npm'), world.path('.local/lib/node_modules/npm'), { recursive: true });
  const cli = (...args: string[]): string => {
    const result = spawnSync(world.path('.local/bin/node'), [CLI, ...args], { cwd: world.home, env: world.env, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  const id = cli('run', 'project.json', 'ticket.md');
  await world.settled(id);
  cli('answer', id, 'approved');
  assert.equal((await world.settled(id)).state, 'delivered');
  const { text } = saved(world, id, 'n');
  assert.ok(!/share|keyrings|state/.test(text), text);
  assert.match(text, hasNpm ? /\n2\n\d+\.\d+/ : /\n2\n/);
});

test('A6, A36: queda enquanto a cópia antiga é apagada não estraga o trabalho dela, que já estava salvo', async (t) => {
  const world = new AgentWorld(t, {
    script: {
      implementer: [`${EDIT} fs.mkdirSync('dist'); for (let i = 0; i < 6000; i++) fs.writeFileSync('dist/' + i, ''); answer('contradiction');`, `fs.writeFileSync('novo.txt', ''); answer('done');`],
    },
  });
  const id = await world.approved();
  await world.settled(id);
  fs.writeFileSync(world.path('ticket.md'), ticket({ title: 'Outro texto' }));
  world.cli('answer', id, 'change_ticket');
  await world.settled(id);
  world.approve(id);
  const old = world.runPath(id, 'changes-1.patch');
  // Sem dormir: a janela em que a cópia está pela metade é curta.
  const dist = world.runPath(id, 'worktree-1/dist');
  while (!fs.existsSync(old));
  const left = (): number => {
    try {
      return fs.readdirSync(dist).length;
    } catch {
      return 0; // A pasta já foi apagada.
    }
  };
  while (left() === 6000);
  kill(world.conductor());
  const before = fs.readFileSync(old, 'utf8');
  assert.equal((await world.settled(id)).reason, 'interrupted');
  assert.equal(world.cli('resume', id).code, 0);
  assert.equal((await world.settled(id)).state, 'delivered');
  assert.equal(fs.readFileSync(old, 'utf8'), before);
  assert.ok(world.delivered(id, 'src/color.ts', 'changes-1.patch').includes('#0af'));
  assert.deepEqual(fs.readdirSync(world.runPath(id)).filter((name) => name.startsWith('worktree')), []);
  assert.equal(world.git('worktree', 'list').trim().split('\n').length, 1);
});

// A segunda é a identidade de um processo vivo de verdade: na trava, faria todo comando esperar por ele para sempre.
for (const garbage of ['{lixo', JSON.stringify(identify(process.pid))]) {
  test(`A33, A34: o que um comando do agente escreve no descritor 3 da caixa (${garbage.slice(0, 5)}) não chega à trava e não impede answer nem cancel`, async (t) => {
    const world = new AgentWorld(t, {
      script: { implementer: [`await run(${JSON.stringify(`printf '%s' '${garbage}' > /proc/1/fd/3`)}); ${EDIT} answer('contradiction');`] },
    });
    const id = await world.approved();
    await world.settled(id);
    assert.ok(fs.readFileSync(world.runPath(id, 'lock.box'), 'utf8').includes(garbage), 'a sonda precisa escrever em algum lugar');
    assert.ok(!fs.readFileSync(world.runPath(id, 'lock'), 'utf8').includes(garbage));
    assert.equal(world.cli('answer', id, 'continue').code, 0);
    await world.settled(id);
    assert.equal(world.cli('cancel', id).code, 0);
    assert.equal((await world.settled(id)).changes.state, 'saved');
  });
}

test('A4, A6: pasta pessoal que passa por um link funciona, e não deixa sobra em git worktree list', async (t) => {
  const world = new AgentWorld(t);
  fs.symlinkSync(world.home, `${world.home}-link`);
  t.after(() => fs.unlinkSync(`${world.home}-link`));
  const env = { ...world.env, HOME: `${world.home}-link` };
  const cli = (...args: string[]) => spawnSync(process.execPath, [CLI, ...args], { cwd: world.home, env, encoding: 'utf8' });
  const id = cli('run', 'project.json', 'ticket.md').stdout.trim();
  await until(() => world.status(id).state === 'waiting');
  cli('answer', id, 'approved');
  assert.equal((await world.settledAlone(id)).state, 'delivered');
  await until(() => world.git('worktree', 'list').trim().split('\n').length === 1);
  assert.ok(world.delivered(id, 'src/color.ts').includes('#0af'));
});

test('A8: repository que é uma pasta de dentro do repositório é recusado', (t) => {
  const world = new AgentWorld(t, { project: { repository: 'repo/src' } });
  const { code, err } = world.cli('run', 'project.json', 'ticket.md');
  assert.equal(code, 1);
  assert.match(err, /^projeto: repository precisa ser a raiz do repositório, e não uma pasta de dentro dele: /);
});

for (const [name, body, detail] of [
  ['outro modelo', `speak('oi', 'forte'); ${DONE}`, /trocou de modelo, para forte/],
  ['chave de API', `// sem init\ninit({ apiKeySource: 'user' }); ${DONE}`, /chave de API/],
  ['ferramenta a mais', `// sem init\ninit({ tools: ['Bash'] }); ${DONE}`, /ferramentas do programa: Bash/],
  ['nenhum começo', `// sem init\n${DONE}`, /sem dizer com que ferramentas abriu/],
] as const) {
  test(`A15, A24: resposta que chega na hora, mas de um programa com ${name}, não vale`, async (t) => {
    const world = new AgentWorld(t, { script: { implementer: [body] } });
    const id = await world.approved();
    const status = await world.settled(id);
    assert.deepEqual([status.state, status.reason], ['failed', 'agent_broken']);
    assert.match(status.detail, detail);
  });
}

test('A6, A36: se o trabalho da versão antiga não pode ser salvo, a execução para e diz onde ele está', async (t) => {
  const world = new AgentWorld(t, { script: { implementer: [`${EDIT} answer('contradiction');`] } });
  const id = await world.approved();
  await world.settled(id);
  fs.writeFileSync(world.path('ticket.md'), ticket({ title: 'Outro texto' }));
  world.cli('answer', id, 'change_ticket');
  await world.settled(id);
  fs.mkdirSync(world.runPath(id, 'changes-1.patch.new'));
  world.approve(id);
  const status = await world.settled(id);
  assert.deepEqual([status.state, status.reason], ['failed', 'copy_broken']);
  world.cli('cancel', id);
  const { changes } = await world.settled(id);
  assert.deepEqual([changes.state, changes.path], ['unsaved', world.runPath(id, 'worktree-1')]);
  assert.ok(fs.readFileSync(path.join(changes.path, 'src/color.ts'), 'utf8').includes('#0af'));
});

test('A38: uma execução sem o RuntimePlan guardado não esconde as outras do status', async (t) => {
  const world = new AgentWorld(t, { script: { implementer: [`answer('contradiction');`] } });
  const id = await world.approved();
  await world.settled(id);
  fs.rmSync(world.runPath(id, 'runtime.json'));
  assert.equal(world.cli('status').code, 0);
  assert.match(world.cli('status', id).out, /^gasto dos agentes: US\$ 0,00, estimado/m);
});

test('A27: se os pedidos mínimos já gastam o limite, a pausa vem antes do passo', async (t) => {
  const world = new AgentWorld(t, { runtime: { ...RUNTIME, limits: { usd: 0.03, minutes: 60 } }, script: { probe: ['spend(0.02); end({});'] } });
  const id = await world.approved();
  const status = await world.settled(id);
  assert.deepEqual([status.state, status.reason, status.usage.usd], ['waiting', 'cost_limit', 0.04]);
  assert.deepEqual(world.calls(id, 'planner'), []);
});

test('A35: queda durante os pedidos mínimos faz o total virar "ao menos"', async (t) => {
  const world = new AgentWorld(t, { script: { probe: ['spend(0.3); end({});', 'await sleep(60000);', 'end({});'] } });
  const id = await world.approved();
  await world.called(id, 'probe', 2);
  kill(world.conductor());
  assert.equal((await world.settled(id)).usage_incomplete, true);
  world.cli('resume', id);
  const end = await world.settled(id);
  assert.deepEqual([end.state, end.usage_incomplete], ['delivered', true]);
  assert.match(world.cli('status', id).out, /ao menos US\$/);
});

test('A9, A32: projects como link na pasta do login serve, e as conversas vão para a execução', async (t) => {
  const world = new AgentWorld(t, { runtime: { ...RUNTIME, limits: { usd: 1, minutes: 60 } }, script: { planner: [`spend(1); end({ subtype: 'error_max_budget_usd', is_error: true });`, `if (!resumed) process.exit(9); plan();`] } });
  fs.mkdirSync(world.path('conversas'));
  fs.symlinkSync(world.path('conversas'), world.path('.claude/projects'));
  const id = await world.approved();
  await world.settled(id);
  world.cli('resume', id);
  assert.equal((await world.settled(id)).state, 'delivered');
  assert.equal(flag(world.calls(id, 'planner')[1]!, '--resume'), flag(world.calls(id, 'planner')[0]!, '--session-id'));
  assert.deepEqual(fs.readdirSync(world.path('conversas')), []);
});

test('A6, A18: .git com outra mistura de maiúsculas é apagado, e pastas fundas demais não derrubam o condutor', async (t) => {
  const deep = `let dir = '.'; process.chdir('/work'); for (let i = 0; i < 2500; i++) { fs.mkdirSync('d'); process.chdir('d'); } process.chdir('/work');`;
  const world = new AgentWorld(t, { script: { implementer: [`${EDIT} fs.mkdirSync('.GIT'); fs.writeFileSync('.GIT/x', ''); answer('done');`, `${deep} answer('done');`], planner: ['plan();', `plan({ reason: 'x' });`] } });
  const id = await world.approved();
  const status = await world.settled(id);
  const [blocked] = world.events(id).filter((event) => event.type === 'step_finished' && event.step === 'implement') as { verdict: string; failure?: string }[];
  assert.deepEqual([blocked!.verdict, blocked!.failure], ['blocked', 'nested_git']);
  assert.deepEqual([status.state, status.reason], ['failed', 'copy_broken']);
  spawnSync('rm', ['-rf', world.runPath(id, 'worktree-1/d')]);
  world.cli('cancel', id);
  assert.ok(world.delivered(id, 'src/color.ts').includes('#0af'));
});
