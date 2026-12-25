import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { test } from 'node:test';
import { AgentWorld, EDIT, RUNTIME } from './agents.ts';
import { until } from './world.ts';

// Cada teste daqui é uma sonda da segunda revisão, a das correções, que falhava no código de antes dela.

const DONE = `${EDIT} answer('done');`;

/** Um programa que passa na frente do git: `body` roda antes, e o git de verdade depois. */
function beforeGit(world: AgentWorld, body: string): void {
  const real = spawnSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim();
  fs.writeFileSync(world.path('bin/git'), `#!/bin/sh\n${body}\nexec ${real} "$@"\n`, { mode: 0o755 });
}

/** Faz uma chamada do condutor falhar, ou o mata nela. `when` é uma expressão sobre `name` e `args`. */
function sabotage(world: AgentWorld, name: string, when: string, action: string): void {
  const file = world.path(`sabotagem-${name}.mjs`);
  fs.writeFileSync(file, `
    import fs from 'node:fs';
    import { syncBuiltinESMExports } from 'node:module';
    const real = fs.${name};
    let last = '';
    const write = fs.writeFileSync;
    if (process.argv[1]?.endsWith('conductor.ts')) {
      fs.writeFileSync = (file, data, ...rest) => { last = String(data); return write(file, data, ...rest); };
      const target = fs.${name};
      fs.${name} = (...args) => {
        const mark = ${JSON.stringify(`${file}.feito`)};
        if (!fs.existsSync(mark) && (${when})) { write(mark, ''); ${action} }
        return target(...args);
      };
      syncBuiltinESMExports();
    }
  `);
  world.env.NODE_OPTIONS = `--import=${file}`;
}

test('A14, A18: o git do condutor não recebe do ambiente nada que o faça carregar algo da cópia', async (t) => {
  const world = new AgentWorld(t);
  beforeGit(world, `{ pwd; env; echo ==; } >> "$HOME/git.log"`);
  Object.assign(world.env, { LD_LIBRARY_PATH: '/opt/x/lib:', LD_PRELOAD: '', XDG_CONFIG_HOME: 'src', GCONV_PATH: '.' });
  const id = await world.approved();
  assert.equal((await world.settled(id)).state, 'delivered');
  const calls = fs.readFileSync(world.path('git.log'), 'utf8').split('==\n').slice(0, -1);
  assert.ok(calls.length > 10);
  for (const call of calls) {
    assert.equal(call.split('\n')[0], '/');
    assert.doesNotMatch(call, /^(LD_|XDG_|GCONV_)/m);
  }
});

test('A33: um comando do agente que solta a trava pelo descritor 3 não solta a do condutor', async (t) => {
  const release = `python3 -c 'import ctypes,fcntl; c=ctypes.CDLL(None); fd=c.syscall(438, c.syscall(434, 1, 0), 3, 0); fcntl.flock(fd, fcntl.LOCK_UN); print("soltou", fd)'`;
  const world = new AgentWorld(t, {
    script: { implementer: [`const said = await run(${JSON.stringify(release)}); fs.writeFileSync(process.env.HOME + '/.claude/projects/said', String(said)); await sleep(1500); ${DONE}`] },
  });
  const id = await world.approved();
  await until(() => fs.existsSync(world.runPath(id, 'sessions/said')));
  assert.match(fs.readFileSync(world.runPath(id, 'sessions/said'), 'utf8'), /soltou \d/);
  assert.equal(world.status(id).state, 'running');
  assert.equal(world.cli('resume', id).code, 1);
  assert.equal((await world.settled(id)).state, 'delivered');
  assert.equal(world.calls(id, 'implementer').length, 1);
});

test('A6, A32: um evento que não chega ao disco não estraga o registro', async (t) => {
  const world = new AgentWorld(t);
  const id = world.run();
  await world.settled(id);
  sabotage(world, 'fsyncSync', `last.includes('"step_finished","step":"implement"')`, `throw Object.assign(new Error('EIO'), { code: 'EIO' });`);
  world.approve(id);
  assert.equal((await world.settled(id)).reason, 'interrupted');
  delete world.env.NODE_OPTIONS;
  assert.equal(world.cli('resume', id).code, 0);
  assert.equal((await world.settled(id)).state, 'delivered');
  assert.equal(world.calls(id, 'implementer').length, 1);
});

test('A32: a trava que um git morto no meio deixou não impede o resume', async (t) => {
  const world = new AgentWorld(t, { script: { implementer: [`${EDIT} answer('contradiction');`, `fs.writeFileSync('novo.txt', ''); answer('done');`], planner: ['plan();', `plan({ reason: 'x' });`] } });
  const id = await world.approved();
  await world.settled(id);
  for (const name of ['index.lock', 'check-index.lock']) fs.writeFileSync(world.runPath(id, 'objects', name), '');
  world.cli('answer', id, 'continue');
  assert.equal((await world.settled(id)).state, 'delivered');
});

test('A25, A31: se a cópia não pode ser conferida, o gasto conta, e resume usa a resposta já paga', async (t) => {
  const world = new AgentWorld(t, { script: { implementer: [`spend(0.5); ${EDIT} fs.writeFileSync('.gitattributes', '*.txt working-tree-encoding=UTF-16\\n'); fs.writeFileSync('a.txt', 'abc'); answer('done');`] } });
  const id = await world.approved();
  const broken = await world.settled(id);
  assert.deepEqual([broken.state, broken.reason, broken.usage.usd, broken.usage_incomplete], ['failed', 'copy_broken', 0.5, false]);
  world.cli('resume', id);
  assert.equal((await world.settled(id)).reason, 'copy_broken');
  fs.rmSync(world.runPath(id, 'worktree-1/.gitattributes'));
  world.cli('resume', id);
  const end = await world.settled(id);
  assert.deepEqual([end.state, end.usage.usd, end.usage_incomplete], ['delivered', 0.5, false]);
  assert.equal(world.calls(id, 'implementer').length, 1);
});

test('A1, A6, A16: nomes de arquivo que não são UTF-8 funcionam, no projeto, na mudança e nos protegidos', async (t) => {
  const latin = (text: string): string => `Buffer.from(${JSON.stringify(text)}, 'latin1')`;
  const world = new AgentWorld(t, {
    project: { protected: ['fixo/**'] },
    script: { implementer: [`${EDIT} fs.writeFileSync(${latin('n\xe3o.txt')}, 'novo'); answer('done');`, `fs.mkdirSync('fixo'); fs.writeFileSync(${latin('fixo/\xe3')}, ''); answer('done');`, `fs.mkdirSync(${latin('\xe3/.git')}, { recursive: true }); answer('contradiction');`], planner: ['plan();', `plan({ reason: 'x' });`] },
    scripts: { prove: `reply({ verdict: input.visit === 1 ? 'failed' : 'passed', failure: 'x' });` },
  });
  fs.writeFileSync(Buffer.from(`${world.path('repo')}/a\xe7\xe3o.txt`, 'latin1'), 'velho');
  world.git('add', '-A');
  world.git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'latin1');
  const id = await world.approved();
  await world.settled(id);
  const verdicts = world.events(id).filter((event) => event.type === 'step_finished' && event.step === 'implement') as { verdict: string; failure?: string }[];
  assert.deepEqual(verdicts.map(({ verdict, failure }) => [verdict, failure]), [['done', undefined], ['blocked', 'protected_files'], ['blocked', 'nested_git']]);
  assert.equal(fs.existsSync(Buffer.from(world.runPath(id, 'worktree-1/fixo/\xe3'), 'latin1')), false);
  world.cli('cancel', id);
  const patch = fs.readFileSync(world.runPath(id, 'changes.patch'), 'utf8');
  assert.match(patch, /n\\343o\.txt/);
  assert.doesNotMatch(patch, /fixo|a\\347/);
});

test('A23, A33: login que some no meio para com o motivo certo, e o condutor sai', async (t) => {
  const world = new AgentWorld(t, { script: { planner: ['plan(); await sleep(300);'] } });
  const id = await world.approved();
  await world.called(id, 'planner');
  fs.renameSync(world.path('.claude'), world.path('.claude-fora'));
  const status = await world.settledAlone(id);
  assert.deepEqual([status.state, status.reason], ['failed', 'agent_broken']);
  assert.match(status.detail, /não consegui ler a pasta do login/);
  fs.renameSync(world.path('.claude-fora'), world.path('.claude'));
  world.cli('resume', id);
  assert.equal((await world.settledAlone(id)).state, 'delivered');
});

test('A6: uma sobra de cópia apagada nunca leva junto a cópia inteira', async (t) => {
  const world = new AgentWorld(t, { script: { implementer: [`${EDIT} answer('contradiction');`, `answer('done');`] } });
  const id = await world.approved();
  await world.settled(id);
  fs.mkdirSync(world.runPath(id, 'worktree-1.apagando/src'), { recursive: true });
  world.cli('answer', id, 'continue');
  await world.settled(id);
  world.cli('cancel', id);
  assert.equal((await world.settled(id)).changes.state, 'saved');
  assert.ok(world.delivered(id, 'src/color.ts').includes('#0af'));
  assert.deepEqual(fs.readdirSync(world.runPath(id)).filter((name) => name.startsWith('worktree')), []);
});

test('A6: o próximo run apaga a cópia que uma queda deixou meio apagada', async (t) => {
  const world = new AgentWorld(t);
  const id = await world.approved();
  await world.settledAlone(id);
  fs.mkdirSync(world.runPath(id, 'worktree-1.apagando/src'), { recursive: true });
  await world.settled(await world.approved());
  assert.equal(fs.existsSync(world.runPath(id, 'worktree-1.apagando')), false);
});

for (const text of ['{}', 'null', '{"version":1,"roles":{},"limits":{}}']) {
  test(`A38: runtime.json com ${text} não derruba o status`, async (t) => {
    const world = new AgentWorld(t, { script: { implementer: [`answer('contradiction');`] } });
    const id = await world.approved();
    await world.settled(id);
    fs.writeFileSync(world.runPath(id, 'runtime.json'), text);
    assert.equal(world.cli('status').code, 0);
    assert.match(world.cli('status', id).out, /^gasto dos agentes: US\$ 0,00, estimado/m);
  });
}

test('A10, A27: se um pedido mínimo gasta o limite, o seguinte não é feito, e a pausa diz o motivo', async (t) => {
  const world = new AgentWorld(t, { runtime: { ...RUNTIME, limits: { usd: 0.02, minutes: 60 } }, script: { probe: ['spend(0.02); end({});'] } });
  const id = await world.approved();
  const status = await world.settled(id);
  assert.deepEqual([status.state, status.reason, status.usage.usd], ['waiting', 'cost_limit', 0.02]);
  assert.equal(world.calls(id, 'probe').length, 1);
});

test('A35: um pedido mínimo que morre sem dizer o gasto faz o total virar "ao menos"', async (t) => {
  const world = new AgentWorld(t, { script: { probe: ['spend(0.3); end({});', 'process.exit(9);'] } });
  const id = await world.approved();
  const status = await world.settled(id);
  assert.deepEqual([status.reason, status.usage.usd, status.usage_incomplete], ['agent_unavailable', 0.3, true]);
});

test('A10, A15: o pedido mínimo também confere com que o programa abriu', async (t) => {
  const world = new AgentWorld(t, { script: { probe: [`// sem init\ninit({ tools: ['Bash'] }); end({});`] } });
  const id = await world.approved();
  const status = await world.settled(id);
  assert.deepEqual([status.state, status.reason], ['failed', 'agent_unavailable']);
  assert.match(status.detail, /ferramentas do programa: Bash/);
});

for (const [name, planted, failure] of [
  ['um arquivo protegido', `fs.mkdirSync('fixo'); fs.writeFileSync('fixo/a', '');`, 'protected_files'],
  ['um .git plantado', `fs.mkdirSync('sub/.git', { recursive: true });`, 'nested_git'],
] as const) {
  test(`A16, A18: queda entre desfazer ${name} e gravar o resultado não vira done`, async (t) => {
    const world = new AgentWorld(t, { project: { protected: ['fixo/**'] }, script: { implementer: [`${EDIT} ${planted} answer('done');`, `answer('contradiction');`], planner: ['plan();', `plan({ reason: 'x' });`] } });
    const id = world.run();
    await world.settled(id);
    sabotage(world, 'writeFileSync', `String(args[1]).includes('"step_finished","step":"implement"')`, `process.kill(process.pid, 'SIGKILL');`);
    world.approve(id);
    assert.equal((await world.settled(id)).reason, 'interrupted');
    delete world.env.NODE_OPTIONS;
    assert.equal(world.cli('resume', id).code, 0);
    await world.settled(id);
    const [first] = world.events(id).filter((event) => event.type === 'step_finished' && event.step === 'implement') as { verdict: string; failure?: string }[];
    assert.deepEqual([first!.verdict, first!.failure], ['blocked', failure]);
  });
}
