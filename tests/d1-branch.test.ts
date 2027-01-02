import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { branchName } from '../src/repository/branch.ts';
import { checkFlow } from '../src/run/flow.ts';
import { BRANCH, deliverySteps, DeliveryWorld } from './deliveries.ts';
import { assertState, done, FIXED, freight, proofSteps, read, STRAIGHT } from './proofs.ts';
import { flow, person, script } from './world.ts';

const DELIVER = { kind: 'script', deliver: 'branch', next: { done: 'delivered' } };

test('D1: um fluxo com deliver é aceito, e um sem ele vale como antes', () => {
  assert.deepEqual(checkFlow(flow('approve', deliverySteps())), []);
  assert.deepEqual(checkFlow(flow('approve', proofSteps())), []);
});

for (const [name, extra, expected] of [
  ['outro valor', { deliver: { ...DELIVER, deliver: 'pr' } }, ['passo deliver: deliver só pode ser "branch"']],
  ['um comando junto', { deliver: { ...DELIVER, command: ['true'], timeout_seconds: 3 } }, [
    'passo deliver: um passo com deliver não aceita command: quem entrega é o Ovenbird, e ele só precisa de next',
    'passo deliver: um passo com deliver não aceita timeout_seconds: quem entrega é o Ovenbird, e ele só precisa de next',
  ]],
  ['sem done', { deliver: { ...DELIVER, next: {} } }, ['passo deliver: next está vazio: falta ao menos um veredito', 'passo deliver: falta o destino de done em next']],
  ['done para outro passo', { deliver: { ...DELIVER, next: { done: 'plan' } } }, ['passo deliver: next.done precisa levar a delivered']],
  ['um veredito que não existe', { deliver: { ...DELIVER, next: { done: 'delivered', failed: 'plan' } } }, ['passo deliver: next.failed não é um veredito do passo com deliver']],
  ['um ask_review que ainda vai direto ao fim', { ask_review: person({ deliver: 'delivered', cancel: 'cancelled' }) }, ['passo ask_review: next.deliver leva a delivered sem criar a branch; leve a deliver']],
  ['dois passos deliver', { deliver2: DELIVER, ask_review: person({ deliver: 'deliver2', cancel: 'cancelled' }) }, [
    'passo deliver2: só pode haver um passo com deliver, e já existe deliver', 'passo deliver2: next.done leva a delivered sem criar a branch; leve a deliver',
  ]],
] as const) {
  test(`D1: ${name} é recusado, com o nome do passo`, () => {
    const errors = checkFlow(flow('approve', deliverySteps(extra)));
    for (const line of expected) assert.ok(errors.includes(line), `${line} em ${JSON.stringify(errors, null, 2)}`);
  });
}

test('D1: deliver num fluxo sem prova é recusado', () => {
  const errors = checkFlow(flow('build', { build: script('build', { done: 'deliver' }), deliver: DELIVER }));
  assert.deepEqual(errors, ['passo deliver: um passo com deliver só vale num fluxo com prova, que tem passos com prove']);
});

test('D2, D4: a mudança provada vira uma branch com um commit só, e nada mais muda no repositório', async (t) => {
  const world = new DeliveryWorld(t);
  fs.appendFileSync(world.path('repo/package.json'), '\n');
  fs.writeFileSync(world.path('repo/preparado.txt'), 'x');
  fs.writeFileSync(world.path('repo/solto.txt'), 'x');
  world.git('add', 'preparado.txt');
  const before = [world.untouched(), read(world.path('repo/.git/index'))];
  const { id, status } = await world.through();
  assertState(status, 'delivered');
  assert.deepEqual(world.verdicts(id), [...STRAIGHT, 'deliver done']);
  assert.deepEqual([world.untouched(), read(world.path('repo/.git/index'))], before);
  assert.deepEqual(world.branches(), [BRANCH(id)]);
  assert.equal(world.git('rev-list', '--count', `main..${BRANCH(id)}`), '1\n');
  assert.equal(world.git('rev-parse', `${BRANCH(id)}^`), world.git('rev-parse', 'main'));
  assert.equal(world.git('show', `${BRANCH(id)}:src/total.mjs`), FIXED);
  assert.equal(world.git('fsck', '--full', '--strict'), '');
  assert.deepEqual(world.calls(id, 'implementer').length, 1);
});

test('D2, D21: changes.patch, o commit e a prova têm a mesma árvore', async (t) => {
  const world = new DeliveryWorld(t);
  const { id } = await world.through();
  const tree = world.tree(id);
  assert.equal(world.git('rev-parse', `${BRANCH(id)}^{tree}`).trim(), tree);
  world.git('checkout', '-q', '--detach', world.base(id));
  world.git('apply', '--index', world.runPath(id, 'changes.patch'));
  assert.equal(world.git('write-tree').trim(), tree);
});

test('D2: o nome da branch vem da execução e do título', () => {
  assert.equal(branchName('p20xza', 'Frete grátis a partir de R$ 100'), 'ovenbird/p20xza-frete-gratis-a-partir-de-r-100');
  assert.equal(branchName('p20xza', '修正'), 'ovenbird/p20xza');
  assert.equal(branchName('p20xza', '  ..Ação/../^~: [x] '), 'ovenbird/p20xza-acao-x');
  assert.equal(branchName('p20xza', 'a'.repeat(41)), `ovenbird/p20xza-${'a'.repeat(40)}`);
  assert.equal(branchName('p20xza', `${'a'.repeat(39)} b`), `ovenbird/p20xza-${'a'.repeat(39)}`);
});

test('D3: a cópia que mudou depois da prova não vira branch, e resume volta à prova', async (t) => {
  // O revisor é o último a rodar antes da entrega: enquanto ele trabalha, alguém mexe na cópia.
  const world = new DeliveryWorld(t, {
    project: { review: true },
    script: { reviewer: [`fs.writeFileSync(process.env.HOME + '/.claude/projects/espera', ''); while (!fs.existsSync(process.env.HOME + '/.claude/projects/segue')) await sleep(20); review([]);`, 'review([]);'] },
  });
  const id = await world.approved();
  await world.called(id, 'reviewer');
  const file = world.runPath(id, 'worktree-1/src/total.mjs');
  fs.writeFileSync(file, FIXED.replace('15', '16'));
  fs.writeFileSync(world.runPath(id, 'sessions/segue'), '');
  const status = await world.settled(id);
  assertState(status, 'failed', 'changed_after_proof', 'prove');
  assert.deepEqual([world.branches(), world.events(id).some(({ type }) => type === 'branching')], [[], false]);
  assert.match(status.detail, /^a cópia de trabalho mudou depois da prova/);

  fs.writeFileSync(file, FIXED);
  assert.equal(world.cli('resume', id).code, 0);
  assertState(await world.settled(id), 'delivered');
  assert.deepEqual(world.verdicts(id).slice(-4), ['review clean', 'prove passed', 'review clean', 'deliver done']);
  assert.deepEqual(world.branches(), [BRANCH(id)]);
});

test('D5: um nome ocupado ganha o primeiro número livre, e a branch que existia não muda', async (t) => {
  const world = new DeliveryWorld(t);
  const id = world.run();
  await world.settled(id);
  world.git('branch', BRANCH(id));
  // Uma branch dentro da pasta deste nome também o ocupa.
  world.git('branch', `${BRANCH(id)}-2/outra`);
  world.approve(id);
  assertState(await world.settled(id), 'delivered');
  assert.deepEqual(world.branches().sort(), [BRANCH(id), `${BRANCH(id)}-2/outra`, `${BRANCH(id)}-3`]);
  for (const name of [BRANCH(id), `${BRANCH(id)}-2/outra`]) assert.equal(world.git('rev-parse', name), world.git('rev-parse', 'main'));
});

test('D6: nenhum programa da pessoa roda, e o commit sai com a identidade dela naquele repositório', async (t) => {
  const world = new DeliveryWorld(t, {
    // O agente escolhe, na mudança, um programa que a pessoa tem configurado.
    script: { implementer: [`fs.writeFileSync('.gitattributes', '*.mjs text merge=espiao diff=espiao\\n'); ${done()}`] },
  });
  const spy = world.path('bin/espiao');
  fs.writeFileSync(spy, `#!/bin/sh\necho "$0 $@" >> ${world.path('rodou')}\nexit 1\n`, { mode: 0o755 });
  fs.mkdirSync(world.path('ganchos'));
  for (const name of ['reference-transaction', 'pre-commit', 'commit-msg', 'post-commit', 'post-checkout', 'prepare-commit-msg']) fs.copyFileSync(spy, world.path('ganchos', name));
  for (const [key, value] of [
    ['core.hooksPath', world.path('ganchos')], ['commit.gpgsign', 'true'], ['gpg.program', spy], ['merge.espiao.driver', spy], ['diff.espiao.command', spy], ['core.fsmonitor', spy],
  ] as const) world.git('config', key, value);
  const id = world.run();
  await world.settled(id);
  world.approve(id);
  assertState(await world.settled(id), 'delivered');
  assert.equal(fs.existsSync(world.path('rodou')), false);
  const raw = world.git('cat-file', 'commit', BRANCH(id));
  assert.doesNotMatch(raw, /gpgsig/);
  assert.match(raw, /^author Ana <ana@example\.com> \d+ [+-]\d{4}\ncommitter Ana <ana@example\.com> /m);
  assert.ok(Math.abs(Number(/^author .* (\d+) /m.exec(raw)![1]) * 1000 - Date.now()) < 60_000);
});

test('D7: sem saber em nome de quem gravar, run recusa antes de criar a execução', async (t) => {
  const world = new DeliveryWorld(t);
  world.git('config', '--unset', 'user.name');
  world.git('config', '--unset', 'user.email');
  const repo = world.path('repo');
  const { code, err } = world.cli('run', 'project.json', 'ticket.md');
  assert.deepEqual([code, err.trimEnd().split('\n')], [1, [
    `não sei em nome de quem gravar o commit em ${repo}; diga com: git -C ${repo} config user.name "<seu nome>"`,
    `não sei em nome de quem gravar o commit em ${repo}; diga com: git -C ${repo} config user.email "<seu email>"`,
  ]]);
  assert.equal(world.cli('status').out, 'nenhuma execução\n');
  // Um fluxo sem deliver não precisa de identidade.
  world.write({ flow: flow('approve', proofSteps()), ticket: freight(), project: { runtime: 'claude.json', protected: ['package.json'], checks: [], review: false } });
  assert.equal(world.cli('check', 'project.json', 'ticket.md').code, 0);
});

test('D7: uma branch chamada ovenbird impede as outras, e run diz', async (t) => {
  const world = new DeliveryWorld(t);
  world.git('branch', 'ovenbird');
  const { code, err } = world.cli('run', 'project.json', 'ticket.md');
  assert.deepEqual([code, err], [1, `já existe uma branch chamada ovenbird em ${world.path('repo')}, e o git não aceita outra que comece por ovenbird/; troque o nome dela\n`]);
});
