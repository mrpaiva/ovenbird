import fs from 'node:fs';

const { computeState } = await import('/work/src/state.ts');
const { projectStats } = await import('/work/src/stats.ts');
const flow = { version: 1, flow: 'teste', start: 'build', steps: { build: { kind: 'script', command: ['node', 'build.mjs'], next: { done: 'delivered', stop: 'cancelled' } } } };
const run = (id, hour, reviews) => {
  const bodies = [
    { type: 'run_created', project: 'loja', flow: 'teste' }, { type: 'step_started', step: 'build', visit: 1, interrupted: false },
    { type: 'step_finished', step: 'build', verdict: 'done' }, { type: 'ended', state: 'delivered' }, ...reviews,
  ];
  return { id, repository: '/srv/loja', state: computeState(flow, bodies.map((body, i) => ({ v: 1, seq: i + 1, at: `2026-01-01T0${hour}:0${i}:00.000Z`, ...body }))) };
};
const refused = { type: 'reviewed', result: 'refused', text: 'a cor voltou' };
const defect = { type: 'reviewed', result: 'defect', text: 'o total sai errado' };
const [{ held_by: held }] = projectStats([
  run('aaaaaa', 1, [{ type: 'reviewed', result: 'accepted', text: '' }, defect]),
  run('bbbbbb', 2, [refused]),
]);
fs.writeFileSync('/out/observed', `${held.run} #${held.item}`);
