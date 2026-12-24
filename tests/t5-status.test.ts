import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { approvedFlow, approvedScripts, ticket } from './tickets.ts';
import { CLI, until, World } from './world.ts';

const edited = ticket({ title: 'A cor nova' });

async function start(t: TestContext, scripts: Record<string, string> = approvedScripts): Promise<[World, string]> {
  const world = new World(t).write({ ticket: ticket(), flow: approvedFlow(), scripts });
  const id = world.run();
  await world.settled(id);
  return [world, id];
}
const untilGo = `while (!fs.existsSync(home + '/go')) await sleep(20);`;

test('T25, T26: ticket editado depois de aprovado: status avisa, e a execução segue sem perguntar nem gravar', async (t) => {
  const [world, id] = await start(t, { ...approvedScripts, build: `${untilGo} reply({ verdict: 'done' });` });
  const warning = `o ticket mudou em ${world.path('ticket.md')}; a execução segue com a versão 1, já aprovada`;
  world.cli('answer', id, 'approved');
  await until(() => world.seen('build').length === 1);
  assert.equal(world.status(id).ticket.source_state, 'same');
  assert.doesNotMatch(world.cli('status').out + world.cli('status', id).out, /aviso/);
  const before = world.events(id);
  world.write({ ticket: edited });
  assert.ok(world.cli('status').out.endsWith(`\n\naviso: ${id}: ${warning}\n`), world.cli('status').out);
  assert.ok(world.cli('status', id).out.includes(`\naviso: ${warning}\n`));
  assert.equal(world.status(id).ticket.source_state, 'changed');
  assert.equal(JSON.parse(world.cli('status', '--json').out)[0].ticket.source_state, 'changed');
  world.write({ ticket: ticket() });
  assert.doesNotMatch(world.cli('status').out, /aviso/);
  world.write({ ticket: edited });
  assert.deepEqual(world.events(id), before);
  assert.equal(world.status(id).state, 'running');
  fs.writeFileSync(world.path('go'), '');
  assert.equal((await world.settled(id)).state, 'delivered');
  assert.equal(world.seen('prove')[0]!.ticket, ticket());
  assert.equal(world.events(id).filter((event) => event.type === 'asked').length, 1);
  // Terminada, a execução não segue versão nenhuma.
  assert.doesNotMatch(world.cli('status').out + world.cli('status', id).out, /aviso/);
  assert.equal('source_state' in world.status(id).ticket, false);
});

test('T25: na aprovação, o aviso diz qual versão está em aprovação; original apagado aparece no detalhe', async (t) => {
  const [world, id] = await start(t);
  world.write({ ticket: edited });
  assert.match(world.cli('status', id).out, /aviso: o ticket mudou em .*; a execução segue com a versão 1, que está em aprovação/);
  assert.match(world.cli('status', id).out, /^ticket: A cor do botão some no tema escuro$/m);
  fs.rmSync(world.path('ticket.md'));
  assert.match(world.cli('status', id).out, /aviso: não encontrei o original do ticket em .*ticket\.md/);
  assert.equal(world.status(id).ticket.source_state, 'missing');
  assert.doesNotMatch(world.cli('status').out, /aviso/);
  // Uma pasta no lugar do arquivo não pode derrubar o status das outras execuções.
  fs.mkdirSync(world.path('ticket.md'));
  assert.equal(world.cli('status').code, 0);
  assert.equal(world.status(id).ticket.source_state, 'missing');
});

test('T27: a pergunta que aceita mudar o ticket mostra o arquivo e o comando', async (t) => {
  const [world, id] = await start(t, { ...approvedScripts, prove: `reply({ verdict: 'failed' });` });
  const line = `para mudar o ticket: edite ${world.path('ticket.md')} e rode ovenbird answer ${id} change_ticket\n`;
  assert.ok(world.cli('status', id).out.endsWith(line));
  world.cli('answer', id, 'approved');
  assert.equal((await world.settled(id)).step, 'ask');
  assert.ok(world.cli('status', id).out.endsWith(line));
  assert.deepEqual(world.status(id).ticket_changes, ['change_ticket']);
});

test('T28: status e aviso na tela usam o título da versão atual', async (t) => {
  const [world, id] = await start(t);
  world.write({ ticket: edited });
  assert.equal(world.status(id).title, 'A cor do botão some no tema escuro');
  world.cli('answer', id, 'change_ticket');
  await world.settled(id);
  assert.equal(world.status(id).title, 'A cor nova');
  assert.match(world.cli('status').out, / {2}A cor nova\n/);
  world.cli('answer', id, 'approved');
  await world.settled(id);
  assert.deepEqual(world.notices().map((args) => args.at(-2)), ['A cor do botão some no tema escuro', 'A cor nova', 'A cor nova']);
});

/** Pastas de execução geradas pelo commit 466f724, antes de existir a aprovação do ticket. */
function oldRun(t: TestContext, name: string): [World, string] {
  const world = new World(t);
  const id = name.padEnd(6, '0').slice(0, 6);
  fs.mkdirSync(path.dirname(world.runPath(id)), { recursive: true });
  fs.cpSync(path.join(import.meta.dirname, 'fixtures/fluxo', name), world.runPath(id), { recursive: true });
  return [world, id];
}

for (const [name, command, end] of [
  ['waiting', ['answer', 'continue'], 'delivered'],
  ['waiting', ['cancel'], 'cancelled'],
  ['failed', ['resume'], 'delivered'],
  ['failed', ['cancel'], 'cancelled'],
] as const) {
  test(`T29: execução da Fluxo em ${name} aceita ${command[0]} como antes, sem aviso sobre o ticket`, async (t) => {
    const [world, id] = oldRun(t, name);
    assert.equal(world.status(id).state, name);
    const { out } = world.cli('status', id);
    assert.match(out, /^ticket: Ticket antigo/m);
    assert.doesNotMatch(out + world.cli('status').out, /aviso|versão do ticket|mudar o ticket/);
    assert.equal('ticket' in world.status(id), false);
    const [verb, ...rest] = command;
    assert.equal(world.cli(verb, id, ...rest).code, 0);
    assert.equal((await world.settled(id)).state, end);
    if (end === 'delivered') {
      const last = world.events(id).findLast((event) => event.type === 'step_finished');
      assert.equal(last?.summary, 'v run step visit interrupted run_dir ticket project previous results answers');
    }
  });
}

test('T27: resposta com espaço no nome sai entre aspas, e o comando mostrado funciona', async (t) => {
  const value = approvedFlow({ approve: { kind: 'person', approves: 'ticket', question: 'Aprova?', next: { approved: 'build', "mudar d'água": 'approve', cancel: 'cancelled' } } });
  const world = new World(t).write({ ticket: ticket(), flow: value, scripts: approvedScripts });
  const id = world.run();
  await world.settled(id);
  world.write({ ticket: edited });
  const command = /rode ovenbird (.*)\n$/.exec(world.cli('status', id).out)![1]!;
  assert.ok(world.cli('answer', id, 'approved').err.includes(`ovenbird ${command}\n`));
  const result = spawnSync('sh', ['-c', `"${process.execPath}" "${CLI}" ${command}`], { env: world.env, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.equal((await world.settled(id)).ticket.version, 2);
});

test('T2: status mantém o recuo com tabulação e mostra os caracteres que invertem o texto', async (t) => {
  const world = new World(t).write({
    ticket: ticket({ criteria: '1. The system SHALL:\n\t- pai\n\t\t- filho\n2. The system SHALL \u202eb' }), flow: approvedFlow(), scripts: approvedScripts,
  });
  const id = world.run();
  await world.settled(id);
  const { out } = world.cli('status', id);
  assert.match(out, /critério 1: The system SHALL:\n {2}- pai\n {6}- filho\n/);
  assert.match(out, /critério 2: The system SHALL <U\+202E>b\n/);
});

test('T25: um cano no lugar do original não prende o status', async (t) => {
  const [world, id] = await start(t);
  fs.rmSync(world.path('ticket.md'));
  assert.equal(spawnSync('mkfifo', [world.path('ticket.md')]).status, 0);
  assert.equal(world.status(id).ticket.source_state, 'missing');
});
