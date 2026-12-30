import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { flow, script, World } from './world.ts';

const single = () => flow('a', { a: script('a', { done: 'delivered' }) });
const WAIT_FOR_GO = `while (!fs.existsSync(home + '/go')) await sleep(50); reply({ verdict: 'done' });`;

test('30: 200 consultas durante 10 inícios não impedem nenhum, e todas mostram running', async (t) => {
  const world = new World(t).write({ flow: single(), scripts: { a: WAIT_FOR_GO } });
  // Dez inícios de uma vez: o total de vagas de prova precisa deixar todos passarem.
  fs.mkdirSync(world.path('.config/ovenbird'), { recursive: true });
  fs.writeFileSync(world.path('.config/ovenbird/machine.json'), JSON.stringify({ version: 1, slots: { proof: 10 } }));
  const states = new Set<string>();
  let polls = 0;
  let starting = true;
  const poll = async () => {
    while (starting || polls < 200) {
      polls++;
      const { out } = await world.cliAsync('status', '--json');
      for (const row of JSON.parse(out)) states.add(`${row.state} ${row.reason ?? ''}`);
    }
  };
  const start = async () => {
    const results = [];
    for (let i = 0; i < 10; i++) results.push(await world.cliAsync('run', 'project.json', 'ticket.md'));
    starting = false;
    return results;
  };
  const [results] = await Promise.all([start(), poll(), poll(), poll(), poll()]);
  assert.ok(results.every((r) => r.code === 0));
  assert.ok(polls >= 200);
  assert.deepEqual([...states], ['running ']);
  fs.writeFileSync(world.path('go'), '');
  for (const { out } of results) assert.equal((await world.settledAlone(out.trim())).state, 'delivered');
});
