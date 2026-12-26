import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { finished } from './agents.ts';
import { assertState, ProofWorld, review } from './proofs.ts';

const EXAMPLE = path.join(import.meta.dirname, '..', 'examples', 'prova');
const program = (call: string, from: string): string => `import fs from 'node:fs';\nimport { frete } from '${from}';\nfs.writeFileSync('/out/observed', String(${call}));\n`;
const prove = (first: string): string => `prove(${JSON.stringify({ 'case-1': [first, '0'], 'case-2': [program('frete(99.99)', '../src/frete.js'), '15'] })});`;
const change = (to: string): string => `fs.writeFileSync('src/frete.js', fs.readFileSync('src/frete.js', 'utf8').replace(/compra >=? \\d+/, 'compra ${to}')); answer('done');`;

test('P37: o exemplo vai de run a delivered por uma prova quebrada, um conserto errado e um certo', async (t) => {
  const good = program('frete(100)', '../src/frete.js');
  const world = new ProofWorld(t, {
    script: { tester: [prove(program('calcular(100)', '../src/frete.js')), prove(good)], implementer: [change('> 101'), change('>= 100')], reviewer: [review()] },
  });
  for (const name of ['repo', 'flow']) fs.rmSync(world.path(name), { recursive: true });
  for (const name of ['repo', 'flow', 'project.json', 'claude.json', 'ticket.md']) fs.cpSync(path.join(EXAMPLE, name), world.path(name), { recursive: true });
  world.git('init', '-q');
  world.git('add', '.');
  world.git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', 'exemplo');
  const { id, status } = await world.through();
  assertState(status, 'delivered');
  assert.deepEqual(world.verdicts(id), [
    'write_proof proof_ready', 'prove_old broken_proof', 'write_proof proof_ready', 'prove_old ready',
    'plan planned', 'implement done', 'prove failed', 'plan planned', 'implement done', 'prove passed', 'review clean',
  ]);
  assert.equal(finished(world, id, 'prove')[0].summary, 'case-1: esperado 0, veio 15');
  assert.ok(world.lines(id).includes('- testes: nenhum piorou'));

  // O patch, num clone do projeto, faz o caso passar.
  const clone = world.path('clone');
  execFileSync('git', ['clone', '-q', world.path('repo'), clone]);
  execFileSync('git', ['-C', clone, 'apply', world.runPath(id, 'changes.patch')]);
  const seen = execFileSync(process.execPath, ['--input-type=module', '-e', `import { frete } from ${JSON.stringify(`${clone}/src/frete.js`)}; console.log(frete(100), frete(99.99));`], { encoding: 'utf8' });
  assert.equal(seen, '0 15\n');
});

test('P37: o fluxo do exemplo é o da spec', () => {
  const plan = fs.readFileSync(path.join(EXAMPLE, '../../.specs/features/prova/plan.md'), 'utf8');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(EXAMPLE, 'flow/flow.json'), 'utf8')), JSON.parse(/```json\n([^]*?)```/.exec(plan)![1]!));
});
