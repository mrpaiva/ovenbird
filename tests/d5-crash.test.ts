import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { BRANCH, DeliveryWorld, DIE } from './deliveries.ts';
import { assertState, done, FIXED, read, write } from './proofs.ts';

/** Roda até a armadilha matar o condutor. */
async function crashed(world: DeliveryWorld): Promise<string> {
  const { id, status } = await world.through();
  assertState(status, 'failed', 'interrupted');
  return id;
}

async function resumed(world: DeliveryWorld, id: string): Promise<Record<string, any>> {
  const { code, err } = world.cli('resume', id);
  assert.equal(code, 0, err);
  return world.settled(id);
}

for (const [name, command, when, exists] of [
  ['com a branch já anunciada, e nada no repositório', 'unpack-objects', 'before', false],
  ['com o commit no repositório, e sem a branch', 'update-ref', 'before', false],
  ['com a branch criada, e o passo aberto', 'update-ref', 'after', true],
  ['com o passo fechado, enquanto a mudança é gravada', 'apply', 'before', true],
] as const) {
  test(`D18, D20: morto ${name}, resume termina com uma branch só`, async (t) => {
    const world = new DeliveryWorld(t);
    world.trap(command, when, DIE);
    const id = await crashed(world);
    assert.deepEqual(world.branches(), exists ? [BRANCH(id)] : []);
    const line = `branch: ${BRANCH(id)}, criada antes da parada; para terminar: ovenbird resume ${id}`;
    assert.equal(world.lines(id).includes(line), exists);
    assert.equal(world.lines(id).some((text) => text.startsWith('branch')), exists);
    const before = exists ? world.git('rev-parse', BRANCH(id)) : undefined;

    const status = await resumed(world, id);
    assertState(status, 'delivered');
    assert.deepEqual(world.branches(), [BRANCH(id)]);
    if (before !== undefined) assert.equal(world.git('rev-parse', BRANCH(id)), before);
    assert.equal(status.delivery.commit, world.git('rev-parse', BRANCH(id)).trim());
    assert.equal(world.git('rev-parse', `${BRANCH(id)}^{tree}`).trim(), world.tree(id));
    assert.ok(read(world.runPath(id, 'entrega.md')).startsWith('# '));
    // Nem a prova nem a revisão rodam de novo.
    assert.equal(world.verdicts(id).filter((line) => line === 'prove passed').length, 1);
  });
}

test('D18: se a pessoa já fez um commit em cima da branch, a entrega é outra, e a primeira continua à vista', async (t) => {
  const world = new DeliveryWorld(t);
  world.trap('update-ref', 'after', DIE);
  const id = await crashed(world);
  world.git('checkout', '-q', BRANCH(id));
  world.git('commit', '-q', '--allow-empty', '-m', 'meu');
  const mine = world.git('rev-parse', 'HEAD');
  const status = await resumed(world, id);
  assertState(status, 'delivered');
  assert.deepEqual([status.delivery.branch, world.branches()], [`${BRANCH(id)}-2`, [BRANCH(id), `${BRANCH(id)}-2`]]);
  assert.equal(world.git('rev-parse', BRANCH(id)), mine);
  assert.ok(world.lines(id).includes(`branch anterior: ${BRANCH(id)}`));
});

test('D20: morta com a branch criada e depois cancelada, o status mostra a branch e como apagar', async (t) => {
  const world = new DeliveryWorld(t);
  world.trap('update-ref', 'after', DIE);
  const id = await crashed(world);
  assert.equal(world.cli('cancel', id).code, 0);
  const repo = world.path('repo');
  assertState(world.status(id), 'cancelled');
  assert.ok(world.lines(id).includes(`branch: ${BRANCH(id)}, criada antes do cancelamento; para apagar: git -C ${repo} branch -D ${BRANCH(id)}`));
  assert.deepEqual(world.branches(), [BRANCH(id)]);

  // Com o repositório fora do ar, nada se perde da lista, e o status diz que não sabe.
  fs.renameSync(repo, `${repo}-fora`);
  assert.ok(world.lines(id).includes(`branch: ${BRANCH(id)}, e não deu para conferir se ela ainda existe em ${repo}`));
  assert.match(world.cli('status').out, new RegExp(`^${id} +cancelled`, 'm'));
  fs.renameSync(`${repo}-fora`, repo);
  world.git('branch', '-D', BRANCH(id));
  assert.equal(world.lines(id).some((line) => line.startsWith('branch')), false);
});

test('D20: um cancelamento pedido no meio do passo termina em cancelled, com a branch à vista', async (t) => {
  const world = new DeliveryWorld(t);
  world.trap('update-ref', 'after', ': > "$HOME/.local/state/ovenbird/runs/$(ls "$HOME/.local/state/ovenbird/runs")/cancel"');
  const { id, status } = await world.through();
  assertState(status, 'cancelled');
  assert.ok(world.lines(id).some((line) => line.startsWith(`branch: ${BRANCH(id)}, criada antes do cancelamento; `)));
});

test('D20, D21: a cópia que muda entre a branch e o fim não é entregue; provada de novo, sai em outra branch', async (t) => {
  const world = new DeliveryWorld(t);
  world.trap('update-ref', 'after', `for file in "$HOME"/.local/state/ovenbird/runs/*/worktree-1/src/total.mjs; do echo '// depois' >> "$file"; done`);
  const { id, status } = await world.through();
  assertState(status, 'failed', 'changed_after_proof', 'prove');
  assert.ok(world.lines(id).includes(`branch anterior: ${BRANCH(id)}`));
  const last = await resumed(world, id);
  assertState(last, 'delivered');
  const branch = `${BRANCH(id)}-2`;
  assert.deepEqual([last.delivery.branch, last.delivery.others], [branch, [{ branch: BRANCH(id), exists: true, old: true }]]);
  assert.ok(world.lines(id).includes(`branch anterior: ${BRANCH(id)}`));
  assert.equal(world.git('show', `${BRANCH(id)}:src/total.mjs`), FIXED);
  assert.equal(world.git('show', `${branch}:src/total.mjs`), `${FIXED}// depois\n`);
  assert.equal(world.git('rev-parse', `${branch}^{tree}`).trim(), world.tree(id));
  assert.equal(world.delivered(id, 'src/total.mjs'), `${FIXED}// depois\n`);
});

test('D19: uma trava do git para a entrega com o motivo, e resume tenta só a entrega', async (t) => {
  const world = new DeliveryWorld(t);
  const id = world.run();
  await world.settled(id);
  const lock = world.path('repo/.git/refs/heads', `${BRANCH(id)}.lock`);
  fs.mkdirSync(world.path('repo/.git/refs/heads/ovenbird'));
  fs.writeFileSync(lock, '');
  world.approve(id);
  const status = await world.settled(id);
  assertState(status, 'failed', 'delivery_failed', 'deliver');
  assert.match(status.detail, new RegExp(`^git update-ref: .*\\.lock.*; quando resolver: ovenbird resume ${id}$`));
  assert.equal(status.log, undefined);
  assert.equal(world.lines(id).some((line) => line.startsWith('branch')), false);
  fs.rmSync(lock);
  const before = world.verdicts(id);
  assertState(await resumed(world, id), 'delivered');
  assert.deepEqual(world.verdicts(id), [...before, 'deliver done']);
  assert.deepEqual(world.branches(), [BRANCH(id)]);
});

test('D7, D19: um projeto com filtro avisa no run, e só para se a mudança passa por ele', async (t) => {
  const world = new DeliveryWorld(t, { files: { 'arte/.gitattributes': '*.png filter=lfs diff=lfs\n# *.x filter=nada\n', 'arte/a.png': 'ponteiro\n' } });
  const warning = 'aviso: este projeto usa filtro do git (cofre, lfs); se a mudança criar ou alterar um arquivo assim, a entrega para sem criar a branch, e ovenbird cancel grava a mudança em changes.patch; se o ticket precisa disso, use um fluxo sem deliver\n';
  fs.writeFileSync(world.path('repo/.git/info/attributes'), 'segredo.txt filter=cofre\n');
  const { code, err, out } = world.cli('run', 'project.json', 'ticket.md');
  assert.deepEqual([code, err], [0, `${warning}limite: US$ 5 e 60 min\n`]);
  const id = out.trim();
  await world.settled(id);
  world.approve(id);
  assertState(await world.settled(id), 'delivered');
});

test('D19: um arquivo com filtro não vira commit, e a mudança provada não se perde', async (t) => {
  const file = 'arte/novo.png';
  const world = new DeliveryWorld(t, { files: { 'arte/.gitattributes': '*.png filter=lfs\n' }, script: { implementer: [`${write('cru', file)} ${done()}`] } });
  const { id, status } = await world.through();
  assertState(status, 'failed', 'delivery_failed', 'deliver');
  const repo = world.path('repo');
  assert.equal(status.detail, `${file} passa pelo filtro lfs do git, e o conteúdo dele iria cru para o commit; para ficar com a mudança: ovenbird cancel ${id}, `
    + `depois git -C ${repo} apply ${world.runPath(id, 'changes.patch')}, e só então git add e git commit; não use apply com --index nem --cached, que gravariam o conteúdo sem o filtro`);
  assert.deepEqual(world.branches(), []);
  assert.equal(world.cli('cancel', id).code, 0);
  world.git('apply', world.runPath(id, 'changes.patch'));
  assert.deepEqual([read(repo, file), read(repo, 'src/total.mjs')], ['cru', FIXED]);
});
