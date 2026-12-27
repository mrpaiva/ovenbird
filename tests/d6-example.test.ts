import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { DeliveryWorld } from './deliveries.ts';
import { assertState, review } from './proofs.ts';

const EXAMPLES = path.join(import.meta.dirname, '..', 'examples');
const program = (call: string): string => `import fs from 'node:fs';\nimport { frete } from '../src/frete.js';\nfs.writeFileSync('/out/observed', String(${call}));\n`;

test('D22: o exemplo vai de run a delivered, e a branch faz passar o caso que falhava na main', async (t) => {
  const world = new DeliveryWorld(t, {
    script: {
      tester: [`prove(${JSON.stringify({ 'case-1': [program('frete(100)'), '0'], 'case-2': [program('frete(99.99)'), '15'] })});`],
      implementer: [`fs.writeFileSync('src/frete.js', fs.readFileSync('src/frete.js', 'utf8').replace(/compra > \\d+/, 'compra >= 100')); answer('done');`], reviewer: [review()],
    },
  });
  for (const name of ['repo', 'flow']) fs.rmSync(world.path(name), { recursive: true });
  for (const name of ['repo', 'flow', 'project.json', 'claude.json', 'ticket.md']) fs.cpSync(path.join(EXAMPLES, 'entrega', name), world.path(name), { recursive: true });
  world.git('init', '-q', '-b', 'main');
  world.git('config', 'user.name', 'Ana');
  world.git('config', 'user.email', 'ana@example.com');
  world.git('add', '.');
  world.git('commit', '-q', '-m', 'exemplo');
  const { id, status } = await world.through();
  assertState(status, 'delivered');
  const [branch] = world.branches();
  assert.equal(branch, `ovenbird/${id}-frete-gratis-a-partir-de-r-100`);
  // O comando que o próprio ticket manda conferir à mão, nas duas branches.
  const command = /`node -e "(.*)"` imprime `0 15`/.exec(fs.readFileSync(world.path('ticket.md'), 'utf8'))![1]!;
  const seen = ['main', branch!].map((name) => {
    world.git('checkout', '-q', name);
    return execFileSync(process.execPath, ['-e', command], { cwd: world.path('repo'), encoding: 'utf8' });
  });
  assert.deepEqual(seen, ['15 15\n', '0 15\n']);
});

test('D22: o fluxo do exemplo é o da Prova, com as diferenças que a spec diz', () => {
  const read = (...parts: string[]): any => JSON.parse(fs.readFileSync(path.join(EXAMPLES, ...parts), 'utf8'));
  const { flow: _, steps: before, ...rest } = read('prova', 'flow', 'flow.json');
  const plan = fs.readFileSync(path.join(EXAMPLES, '../.specs/features/entrega/plan.md'), 'utf8');
  const changes = JSON.parse(/```json\n([^]*?)```/.exec(plan)![1]!) as Record<string, object>;
  const steps = { ...before, ...Object.fromEntries(Object.entries(changes).map(([name, step]) => [name, { ...before[name], ...step }])) };
  assert.deepEqual(read('entrega', 'flow', 'flow.json'), { ...rest, flow: 'com-entrega', steps });
});

test('D22: o teste com o Claude de verdade diz o gasto máximo e pede Enter antes de chamar qualquer coisa', () => {
  const script = fs.readFileSync(path.join(EXAMPLES, 'entrega', 'testar.sh'), 'utf8');
  const { limits } = JSON.parse(fs.readFileSync(path.join(EXAMPLES, 'entrega', 'claude.json'), 'utf8'));
  assert.ok(limits.usd <= 2);
  const [ask, wait, run] = ['até cerca de US$ 2. Enter para continuar', 'read -r _', 'ovenbird run '].map((text) => script.indexOf(text));
  assert.ok(ask! > 0 && ask! < wait! && wait! < run!);
  assert.doesNotMatch(script, /publish|gh |push/);
});
