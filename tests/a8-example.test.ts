import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { AgentWorld } from './agents.ts';

const EXAMPLE = path.join(import.meta.dirname, '..', 'examples', 'agente');

/** O exemplo do roteiro, com o Claude de mentira no lugar do de verdade. */
function example(t: ConstructorParameters<typeof AgentWorld>[0], implementer: string[]): AgentWorld {
  const world = new AgentWorld(t, { script: { planner: ['plan();', `plan({ reason: 'a prova falhou' });`], implementer } });
  for (const name of ['repo', 'flow']) fs.rmSync(world.path(name), { recursive: true });
  for (const name of ['repo', 'flow', 'project.json', 'claude.json', 'ticket.md']) fs.cpSync(path.join(EXAMPLE, name), world.path(name), { recursive: true });
  world.git('init', '-q');
  world.git('add', '.');
  world.git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', 'exemplo');
  return world;
}

const fix = `fs.writeFileSync('src/frete.js', fs.readFileSync('src/frete.js', 'utf8').replace('> 100', '>= 100')); answer('done');`;

test('A40: o exemplo do roteiro vai de run a delivered, e a prova dele pega um conserto errado', async (t) => {
  const wrong = `fs.writeFileSync('src/frete.js', fs.readFileSync('src/frete.js', 'utf8').replace('> 100', '> 101')); answer('done');`;
  const world = example(t, [wrong, fix.replace('> 100', '> 101')]);
  const id = await world.approved();
  assert.equal((await world.settled(id)).state, 'delivered');
  const proofs = world.events(id).filter((event) => event.type === 'step_finished' && event.step === 'prove') as { verdict: string; failure?: string; summary: string }[];
  assert.deepEqual(proofs.map(({ verdict, failure }) => [verdict, failure]), [['failed', 'case-1'], ['passed', undefined]]);
  assert.equal(proofs[0]!.summary, 'frete(100) devolveu 15, e o esperado era 0');
  assert.match(world.delivered(id, 'src/frete.js'), />= 100/);
});

test('A40: o limite das duas execuções do roteiro cabe em US$ 1', () => {
  // O exemplo não traz limite: o que põe é o testar.sh, na cópia dele.
  const script = fs.readFileSync(path.join(EXAMPLE, 'testar.sh'), 'utf8');
  const usd = Number(/limits: \{ usd: ([\d.]+), minutes: \d+ \}/.exec(script)![1]);
  assert.ok(usd * 2 <= 1);
});
