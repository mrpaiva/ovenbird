import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { AgentWorld, EDIT } from './agents.ts';
import { commit } from './tickets.ts';
import { until } from './world.ts';

function photo(world: AgentWorld): object {
  const files = (dir: string): string[] => fs.readdirSync(world.path(dir), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile()).map((entry) => path.join(entry.parentPath, entry.name))
    .map((file) => `${file} ${fs.statSync(file).size}`).sort();
  return { head: fs.readFileSync(world.path('repo/.git/HEAD'), 'utf8'), files: files('repo') };
}

test('A5: o repositório da pessoa fica como estava, e só a lista de worktrees muda enquanto a execução anda', async (t) => {
  const world = new AgentWorld(t, { script: { implementer: [`${EDIT} fs.writeFileSync('novo.bin', Buffer.from([0, 1, 2])); answer('contradiction', { summary: 'qual?' });`] } });
  fs.writeFileSync(world.path('repo/.git/hooks/post-checkout'), `#!/bin/sh\ntouch "${world.path('gancho')}"\n`, { mode: 0o755 });
  const before = photo(world);
  const objects = world.git('count-objects', '-v');
  const id = await world.approved();
  await world.settled(id);
  const list = world.git('worktree', 'list', '--porcelain');
  assert.equal(list.match(/^worktree /gm)!.length, 2);
  assert.ok(list.includes(`worktree ${world.runPath(id, 'worktree-1')}\nHEAD ${world.base(id)}\ndetached`), list);
  assert.equal(world.git('count-objects', '-v'), objects);
  assert.equal(world.cli('cancel', id).code, 0);
  assert.deepEqual(photo(world), before);
  assert.equal(fs.existsSync(world.path('gancho')), false);
  assert.ok(world.delivered(id, 'src/color.ts').includes('#0af'));
});

test('A5: o git que prepara os testes não deixa nada rodando no repositório', (t) => {
  const world = new AgentWorld(t);
  const trace = world.path('traco');
  world.env.GIT_TRACE = trace;
  commit(world, { 'outro.txt': 'x' });
  world.git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'y');
  const seen = fs.readFileSync(trace, 'utf8');
  assert.equal(seen.match(/built-in: git .*commit/g)?.length, 2, seen);
  assert.doesNotMatch(seen, /git (maintenance|gc)/);
});

const ALL_KINDS = `${EDIT}
  fs.mkdirSync('novo'); fs.writeFileSync('novo/dado.bin', Buffer.from([0, 255, 1, 2, 0]));
  fs.writeFileSync('com espaço "e aspas".txt', 'sem fim de linha');
  fs.symlinkSync('color.ts', 'src/atalho'); fs.chmodSync('script.sh', 0o755); fs.rmSync('velho.txt');
  fs.mkdirSync('dist'); fs.writeFileSync('dist/saida.js', 'ignorado'); fs.writeFileSync('x.tmp', 'ignorado');
  answer('done');`;

test('A6: changes.patch leva arquivo novo, binário, link, permissão e remoção, e deixa de fora o que o git ignora', async (t) => {
  const world = new AgentWorld(t, { script: { implementer: [ALL_KINDS] }, files: { 'script.sh': 'echo\n', 'velho.txt': 'x\n' } });
  const id = await world.approved();
  const status = await world.settled(id);
  assert.deepEqual(status.changes, { state: 'saved', path: world.runPath(id, 'changes.patch') });
  assert.match(world.cli('status', id).out, new RegExp(`mudança: ${world.runPath(id, 'changes.patch')}`));
  const dir = world.path('aplicar');
  world.git('worktree', 'add', '-q', '--detach', dir);
  world.git('-C', dir, 'apply', world.runPath(id, 'changes.patch'));
  assert.deepEqual(world.git('-C', dir, 'status', '--porcelain', '-uall').split('\n').filter((line) => line !== '').sort(), [
    ' D velho.txt', ' M script.sh', ' M src/color.ts', '?? "com espa\\303\\247o \\"e aspas\\".txt"', '?? novo/dado.bin', '?? src/atalho',
  ]);
  assert.deepEqual([...fs.readFileSync(path.join(dir, 'novo/dado.bin'))], [0, 255, 1, 2, 0]);
  assert.equal(fs.readlinkSync(path.join(dir, 'src/atalho')), 'color.ts');
  assert.equal(fs.existsSync(world.runPath(id, 'worktree-1')), false);
});

test('A6: a configuração de git da pessoa não muda o arquivo gravado', async (t) => {
  const plain = new AgentWorld(t, { script: { implementer: [ALL_KINDS] }, files: { 'script.sh': 'echo\n', 'velho.txt': 'x\n' } });
  const custom = new AgentWorld(t, { script: { implementer: [ALL_KINDS] }, files: { 'script.sh': 'echo\n', 'velho.txt': 'x\n' } });
  fs.writeFileSync(custom.path('ignorados'), 'novo/\n');
  fs.writeFileSync(custom.path('.gitconfig'), `[diff]\n external = false\n noprefix = true\n context = 0\n renames = copies\n[core]\n excludesFile = ${custom.path('ignorados')}\n[apply]\n whitespace = error-all\n[color]\n ui = always\n`);
  const patches = [];
  for (const world of [plain, custom]) {
    const id = await world.approved();
    assert.equal((await world.settled(id)).changes.state, 'saved');
    patches.push(fs.readFileSync(world.runPath(id, 'changes.patch'), 'utf8'));
  }
  assert.equal(patches[1], patches[0]);
});

test('A6: cancelada esperando resposta, em failed ou no meio do passo, a mudança é gravada', async (t) => {
  for (const [body, state] of [
    [`${EDIT} answer('contradiction', { summary: 'qual?' });`, 'waiting'],
    [`${EDIT} process.exit(3);`, 'failed'],
    [`${EDIT} await sleep(60000);`, 'running'],
  ] as const) {
    const world = new AgentWorld(t, { script: { implementer: [body] } });
    const id = await world.approved();
    if (state === 'running') await until(() => fs.existsSync(world.runPath(id, 'worktree-1/src/color.ts')) && fs.readFileSync(world.runPath(id, 'worktree-1/src/color.ts'), 'utf8').includes('#0af'));
    else assert.equal((await world.settled(id)).state, state);
    assert.equal(world.cli('cancel', id).code, 0);
    const end = await world.settled(id);
    assert.deepEqual([end.state, end.changes.state], ['cancelled', 'saved'], state);
    assert.ok(world.delivered(id, 'src/color.ts').includes('#0af'));
    assert.equal(world.git('worktree', 'list').trim().split('\n').length, 1);
  }
});

test('A6: sem mudança, ended diz none e não há arquivo; cancelar antes de tudo também', async (t) => {
  const world = new AgentWorld(t, { script: { implementer: [`answer('contradiction', { summary: 'qual?' });`] } });
  const worked = await world.approved();
  await world.settled(worked);
  const waiting = world.run();
  await world.settledAlone(waiting);
  for (const id of [worked, waiting]) {
    assert.equal(world.cli('cancel', id).code, 0);
    assert.deepEqual((await world.settled(id)).changes, { state: 'none' });
    assert.match(world.cli('status', id).out, /mudança: nenhuma/);
    assert.equal(fs.existsSync(world.runPath(id, 'changes.patch')), false);
    assert.equal(fs.existsSync(world.runPath(id, 'worktree-1')), false);
  }
});

test('A6: se a mudança não pode ser gravada, ended diz unsaved, a cópia fica e o status mostra onde', async (t) => {
  const world = new AgentWorld(t, { script: { implementer: [`${EDIT} answer('contradiction');`] } });
  const id = await world.approved();
  await world.settled(id);
  // Uma pasta no lugar do arquivo faz a gravação falhar, como um disco cheio faria.
  fs.mkdirSync(world.runPath(id, 'changes.patch.new'));
  assert.equal(world.cli('cancel', id).code, 0);
  const { changes } = await world.settled(id);
  assert.deepEqual([changes.state, changes.path], ['unsaved', world.runPath(id, 'worktree-1')]);
  assert.ok(world.cli('status', id).out.includes(`o trabalho continua em ${world.runPath(id, 'worktree-1')}`));
  assert.ok(fs.readFileSync(world.runPath(id, 'worktree-1/src/color.ts'), 'utf8').includes('#0af'));
  // Nem a próxima execução apaga o que não foi salvo.
  await world.settled(world.run());
  assert.ok(fs.existsSync(world.runPath(id, 'worktree-1/src/color.ts')));
});

test('A6: a cópia que sobrou de uma queda depois de ended é apagada pelo próximo run', async (t) => {
  const world = new AgentWorld(t, { script: { implementer: [`${EDIT} answer('contradiction');`] } });
  const id = await world.approved();
  await world.settled(id);
  const copy = world.runPath(id, 'worktree-1');
  const admin = fs.readdirSync(world.path('repo/.git/worktrees'))[0]!;
  fs.cpSync(copy, world.path('guardada'), { recursive: true });
  fs.cpSync(world.path('repo/.git/worktrees', admin), world.path('guardada.git'), { recursive: true });
  assert.equal(world.cli('cancel', id).code, 0);
  // O condutor morreu entre gravar `ended` e apagar: a cópia e a linha dela continuam.
  fs.cpSync(world.path('guardada'), copy, { recursive: true });
  fs.cpSync(world.path('guardada.git'), world.path('repo/.git/worktrees', admin), { recursive: true });
  assert.equal(world.git('worktree', 'list').trim().split('\n').length, 2);
  await world.settledAlone(world.run());
  await until(() => !fs.existsSync(copy));
  assert.equal(world.git('worktree', 'list').trim().split('\n').length, 1);
  assert.ok(fs.existsSync(world.runPath(id, 'changes.patch')));
});
