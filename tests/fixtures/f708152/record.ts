// Gravou as execuções desta pasta, uma vez, com o motor do commit f708152: `node tests/fixtures/f708152/record.ts <pasta do motor antigo>`.
// Não rode com um motor novo: os arquivos existem para provar que ele ainda lê o que o antigo gravou.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { TestContext } from 'node:test';
import { done, review } from '../../proofs.ts';
import { HOME, SAVED, SavedWorld, type SavedRuns } from '../../saved.ts';
import { flow, kill, script, until } from '../../world.ts';

const src = path.join(path.resolve(process.argv[2]!), 'src');
const cleaners: (() => unknown)[] = [];
const t = { after: (clean: () => unknown) => void cleaners.push(clean) } as unknown as TestContext;
try {
  const world = new SavedWorld(t, { project: { review: true }, script: { planner: [`spend(0.5); plan();`], implementer: [`await sleep(2000); spend(0.25); ${done()}`], reviewer: [`spend(1); ${review()}`] } });
  world.program = path.join(src, 'cli.ts');
  const { id: delivered, status } = await world.through();
  assert.equal(status.state, 'delivered', JSON.stringify(status));
  const waiting = world.run();
  assert.equal((await world.settled(waiting)).state, 'waiting');

  const ticket = fs.readFileSync(world.path('ticket.md'), 'utf8');
  // Na primeira visita, o segundo passo fica parado até a queda. Na seguinte, termina.
  world.write({
    ticket: '# Três passos sem agente\n',
    flow: flow('first', { first: script('first', { done: 'second' }), second: script('second', { done: 'third' }), third: script('third', { done: 'delivered' }) }),
    scripts: { first: `reply({ verdict: 'done' });`, second: `if (count === 1) await sleep(60_000); reply({ verdict: 'done' });`, third: `reply({ verdict: 'done' });` },
  });
  const crashed = world.run();
  fs.writeFileSync(world.path('ticket.md'), ticket);
  await until(() => fs.readdirSync(world.path('seen')).some((name) => name.startsWith('second-')));
  for (const pid of world.processes()) kill(pid);
  await until(() => world.processes().length === 0);
  assert.equal(world.status(crashed).reason, 'interrupted');

  const ids = { waiting, crashed, delivered };
  const files: SavedRuns['files'] = {};
  const objects: SavedRuns['objects'] = {};
  const save = (name: string): void => {
    const file = world.runPath(name);
    // A conversa fica de fora: nenhum leitor a abre, e ela leva o ambiente inteiro da máquina.
    if (/^\w+\/sessions$/.test(name)) return;
    const entries = fs.statSync(file).isDirectory() ? fs.readdirSync(file).sort() : undefined;
    if (entries === undefined && /^\w+\/objects\//.test(name)) objects[name] = fs.readFileSync(file, 'base64');
    else if (entries === undefined) files[name] = fs.readFileSync(file, 'utf8').replaceAll(world.home, HOME);
    else if (entries.length === 0) files[`${name}/`] = '';
    else for (const entry of entries) save(`${name}/${entry}`);
  };
  for (const id of Object.values(ids)) save(id);
  const branch = world.git('fast-export', '--reference-excluded-parents', `main..${world.branches()[0]}`);
  const saved: SavedRuns = { ids, base: world.git('rev-parse', 'main').trim(), branch, files, objects };

  const restored = new SavedWorld(t).restore(saved);
  const expected = await restored.readings(ids, src);
  // O disco guarda a hora da queda com mais casas do que o registro.
  const at = new Date(world.events(crashed).at(-1)!.at);
  fs.utimesSync(world.runPath(crashed, 'events.jsonl'), at, at);
  // Deixar a conversa de fora e mudar as datas não muda o que se lê: só a idade e o gasto de hoje.
  const ageless = (all: Record<string, unknown>): unknown =>
    JSON.parse(JSON.stringify({ ...all, 'board-feed': { ...all['board-feed'] as object, today: 0 } }).replace(/há \d+ [a-zç]+ *|agora/g, ''));
  assert.deepEqual(ageless(expected), ageless(await world.readings(ids, src)));
  fs.writeFileSync(path.join(SAVED, 'runs.json'), `${JSON.stringify(saved, null, 2)}\n`);
  fs.writeFileSync(path.join(SAVED, 'expected.json'), `${JSON.stringify(expected, null, 2)}\n`);
} finally {
  for (const clean of cleaners) await clean();
}
