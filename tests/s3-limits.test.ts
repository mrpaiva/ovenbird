import assert from 'node:assert/strict';
import { test } from 'node:test';
import { flow, script, World } from './world.ts';

test('15: na execução de verdade, o passo esgotado não roda e o destino de exhausted roda', async (t) => {
  const world = new World(t).write({
    flow: flow('fix', {
      fix: script('fix', { done: 'prove', exhausted: 'give_up' }, { max_visits: 3 }),
      prove: script('prove', { failed: 'fix', passed: 'delivered' }),
      give_up: script('give_up', { done: 'cancelled' }),
    }),
    scripts: {
      fix: `reply({ verdict: 'done' });`,
      prove: `reply({ verdict: 'failed', failure: 'case-' + input.visit });`,
      give_up: `reply({ verdict: 'done' });`,
    },
  });
  assert.equal((await world.settled(world.run())).state, 'cancelled');
  assert.deepEqual(world.seen('fix').map((s) => s.visit), [1, 2, 3]);
  assert.equal(world.seen('prove').length, 3);
  assert.equal(world.seen('give_up').length, 1);
});

test('16: na execução de verdade, a segunda falha igual segue repeated', async (t) => {
  const world = new World(t).write({
    flow: flow('prove', {
      prove: script('prove', { failed: 'prove', passed: 'delivered', repeated: 'stop', exhausted: 'stop' }, { max_same_failure: 2, max_visits: 9 }),
      stop: script('stop', { done: 'cancelled' }),
    }),
    scripts: { prove: `reply({ verdict: 'failed', failure: 'case-2' });`, stop: `reply({ verdict: 'done' });` },
  });
  await world.settled(world.run());
  assert.equal(world.seen('prove').length, 2);
  assert.equal(world.seen('stop')[0]!.previous!.verdict, 'failed');
});

test('32: o planejador recebe a falha e o executor recebe o plano mais recente', async (t) => {
  const world = new World(t).write({
    flow: flow('plan', {
      plan: script('plan', { planned: 'implement' }),
      implement: script('implement', { done: 'prove', exhausted: 'cancelled' }, { max_visits: 3 }),
      prove: script('prove', { passed: 'delivered', failed: 'plan' }),
    }),
    scripts: {
      plan: `reply({ verdict: 'planned', summary: 'plano ' + input.visit, data: { files: [input.visit] } });`,
      implement: `reply({ verdict: 'done' });`,
      prove: `reply(input.visit === 1 ? { verdict: 'failed', failure: 'case-2', summary: 'a cor não mudou', data: { got: 'azul' } } : { verdict: 'passed' });`,
    },
  });
  assert.equal((await world.settled(world.run())).state, 'delivered');
  const failure = { verdict: 'failed', failure: 'case-2', summary: 'a cor não mudou', data: { got: 'azul' } };
  assert.deepEqual(world.seen('plan')[1]!.previous, { step: 'prove', ...failure });
  const [first, second] = world.seen('implement');
  assert.deepEqual(first!.results.plan, { verdict: 'planned', summary: 'plano 1', data: { files: [1] } });
  assert.deepEqual(second!.results.plan, { verdict: 'planned', summary: 'plano 2', data: { files: [2] } });
  assert.deepEqual(second!.results.prove, failure);
});
