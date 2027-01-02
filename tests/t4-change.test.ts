import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { test, type TestContext } from 'node:test';
import type { Flow } from '../src/run/flow.ts';
import type { EventBody, RunEvent } from '../src/run/journal.ts';
import { computeState, nextAction } from '../src/run/state.ts';
import { approval, approvedFlow, approvedScripts, caseText, ticket } from './tickets.ts';
import { flow, person, script, until, World } from './world.ts';

const failing = { ...approvedScripts, prove: `reply(input.approved.version === 1 ? { verdict: 'failed', failure: 'case-2', summary: 'não mudou' } : { verdict: 'passed' });` };
const edited = ticket({ title: 'A cor nova' });

/** Aprova a versão 1 e para na pergunta que segue a prova reprovada. */
async function asking(t: TestContext, scripts: Record<string, string> = failing, value = approvedFlow()): Promise<[World, string]> {
  const world = new World(t).write({ ticket: ticket(), flow: value, scripts });
  const id = world.run();
  await world.settled(id);
  assert.equal(world.cli('answer', id, 'approved').code, 0);
  assert.equal((await world.settled(id)).step, 'ask');
  return [world, id];
}

test('T19: o que muda o ticket é o destino da resposta, e não o nome dela', async (t) => {
  const value = approvedFlow({ ask: person({ change_ticket: 'build', reescrever: 'approve', cancel: 'cancelled' }) });
  const [world, id] = await asking(t, failing, value);
  // `change_ticket` aqui só volta a construir: não relê nada, e aceita texto.
  assert.equal(world.cli('answer', id, 'change_ticket', 'de novo').code, 0);
  await world.settled(id);
  assert.equal(world.status(id).ticket.version, 1);
  world.write({ ticket: edited });
  assert.equal(world.cli('answer', id, 'reescrever').code, 0);
  const status = await world.settled(id);
  assert.deepEqual([status.step, status.ticket.version, status.ticket.approved], ['approve', 2, false]);
});

test('T20, T2: com o original editado, a resposta guarda a versão 2 e pergunta de novo sem executar nada', async (t) => {
  const [world, id] = await asking(t);
  const ran = world.seen('build').length + world.seen('prove').length;
  world.write({ ticket: edited });
  assert.equal(world.cli('answer', id, 'change_ticket').code, 0);
  const status = await world.settled(id);
  assert.equal(status.state, 'waiting');
  assert.equal(status.title, 'A cor nova');
  assert.deepEqual(world.story(id).slice(-2), ['answered ask change_ticket', 'asked approve']);
  assert.equal(world.seen('build').length + world.seen('prove').length, ran);
  assert.equal(fs.readFileSync(world.runPath(id, 'ticket-2.md'), 'utf8'), edited);
  assert.equal(fs.readFileSync(world.runPath(id, 'ticket.md'), 'utf8'), ticket());
  assert.deepEqual([status.ticket.version, status.ticket.approved, status.ticket.approved_path], [2, false, world.runPath(id, 'ticket.md')]);
  assert.ok(world.cli('status', id).out.includes(`última versão aprovada: ${world.runPath(id, 'ticket.md')}`));
  world.cli('answer', id, 'approved');
  assert.equal((await world.settled(id)).state, 'delivered');
  const input = world.seen('build').at(-1) as unknown as { ticket: string; approved: { version: number; path: string } };
  assert.deepEqual([input.ticket, input.approved.version, input.approved.path], [edited, 2, world.runPath(id, 'ticket-2.md')]);
});

test('T20: texto na resposta que muda o ticket é recusado, porque não passaria pela aprovação', async (t) => {
  const [world, id] = await asking(t);
  world.write({ ticket: edited });
  const before = world.events(id);
  const result = world.cli('answer', id, 'change_ticket', 'agora use azul');
  assert.equal(result.code, 1);
  assert.match(result.err, /escreva no ticket: .*ticket\.md/);
  assert.deepEqual(world.events(id), before);
});

test('T20: duas respostas que mudam o ticket ao mesmo tempo: uma vale, e a versão dela fica intacta', async (t) => {
  const [world, id] = await asking(t);
  world.write({ ticket: edited });
  const results = await Promise.all([1, 2, 3].map(() => world.cliAsync('answer', id, 'change_ticket')));
  assert.deepEqual(results.map(({ code }) => code).sort(), [0, 1, 1]);
  const status = await world.settled(id);
  assert.deepEqual([status.step, status.ticket.version, status.ticket.problem], ['approve', 2, undefined]);
  assert.equal(world.events(id).filter((event) => event.type === 'answered').length, 2);
});

for (const [name, prepare, expected] of [
  ['apagado', (w: World) => fs.rmSync(w.path('ticket.md')), /não consegui ler o ticket: .*ticket\.md não existe/],
  ['igual', () => {}, /o ticket não mudou desde a versão 1; .*ticket\.md/],
  ['só com o andamento do TLC mudado', (w: World) => w.write({ ticket: ticket().replace('## Problem', '**Approved**: 2026-12-24 - user: "ok"\n**Review:** feita\n\n## Problem').replace('**Review:** feita\n\n', '**Review:** feita\n') }), /o ticket não mudou desde a versão 1/],
  ['com critério sem caso', (w: World) => w.write({ ticket: ticket({ cases: caseText('case-1', { old_code: 'fails' }) }) }), /critério 2: nenhum caso o prova[^]*corrija o arquivo e responda de novo: .*ticket\.md/],
  ['com nome que não existe', (w: World) => w.write({ ticket: ticket({ names: '' }) }), /não consegui procurar os nomes/],
] as const) {
  test(`T21: com o original ${name}, a resposta é recusada e a pergunta continua`, async (t) => {
    const [world, id] = await asking(t);
    prepare(world);
    const before = world.events(id);
    const result = world.cli('answer', id, 'change_ticket');
    assert.equal(result.code, 1);
    assert.match(result.err, expected);
    assert.deepEqual(world.events(id), before);
    assert.equal(world.status(id).step, 'ask');
    assert.equal(fs.existsSync(world.runPath(id, 'ticket-2.md')), false);
  });
}

test('T22: aprovar recomeça visitas, falhas iguais, resultados e respostas', () => {
  const value = flow('approve', {
    approve: approval({ approved: 'implement' }),
    implement: { ...script('i', { done: 'prove', exhausted: 'ask' }), max_visits: 3 },
    prove: { ...script('p', { passed: 'delivered', failed: 'implement', repeated: 'ask' }), max_same_failure: 2 },
    ask: person({ continue: 'implement', change_ticket: 'approve', cancel: 'cancelled' }),
  }) as Flow;
  const events: RunEvent[] = [];
  const add = (body: EventBody): void => void events.push({ v: 1, seq: events.length + 1, at: '2026-12-24T10:00:00.000Z', ...body });
  const state = () => computeState(value, events);
  const version = (n: number) => ({ version: n, sha256: String(n), found: {} });
  const answer = (step: string, verdict: string, text = '', extra = {}) => {
    add({ type: 'asked', step, question: '?', options: [] });
    add({ type: 'answered', step, verdict, text, ...extra });
  };
  const run = (step: string, result: { verdict: string; failure?: string }): void => {
    const action = nextAction(value, state());
    assert.ok(action.do === 'run' && action.step === step, `${step}: ${JSON.stringify(action)}`);
    add({ type: 'step_started', step, visit: action.visit, interrupted: false });
    add({ type: 'step_finished', step, ...result });
  };
  add({ type: 'run_created', project: 'p', flow: 'f', ticket: { ...version(1), source: '/t.md' } });
  answer('approve', 'approved');
  // Falhas alternadas gastam as três visitas; a pessoa manda continuar, e a última falha foi case-2.
  for (const failure of ['case-2', 'case-5', 'case-2']) {
    run('implement', { verdict: 'done' });
    run('prove', { verdict: 'failed', failure });
  }
  assert.deepEqual(nextAction(value, state()), { do: 'ask', step: 'ask' });
  answer('ask', 'continue', 'aceito assim');
  run('implement', { verdict: 'done' });
  run('prove', { verdict: 'failed', failure: 'case-9' });
  answer('ask', 'change_ticket', '', { ticket: version(2) });
  assert.deepEqual([state().ticket?.version, state().ticket?.approved, state().ticket?.lastApproved], [2, false, 1]);
  assert.deepEqual(nextAction(value, state()), { do: 'ask', step: 'approve' });
  answer('approve', 'approved', 'pode ir');
  const fresh = state();
  assert.deepEqual([...fresh.results.keys()], ['approve']);
  assert.deepEqual(fresh.answers.map(({ step, verdict, text }) => [step, verdict, text]), [['approve', 'approved', 'pode ir']]);
  assert.deepEqual([fresh.visits.size, fresh.extra.size, fresh.streaks.size], [0, 0, 0]);
  assert.deepEqual(nextAction(value, fresh), { do: 'run', step: 'implement', visit: 1, interrupted: false });
  for (const failure of ['case-9', 'case-2', 'case-9']) {
    run('implement', { verdict: 'done' });
    run('prove', { verdict: 'failed', failure });
  }
  assert.deepEqual(nextAction(value, state()), { do: 'ask', step: 'ask' });
});

test('T22: na execução de verdade, o aceite antigo não chega aos passos, e o que ficou em arquivo continua lá', async (t) => {
  const [world, id] = await asking(t, { ...failing, build: `fs.appendFileSync('plano.txt', input.approved.version + ' '); reply({ verdict: 'done' });` });
  world.cli('answer', id, 'continue', 'aceito o caso 2');
  await world.settled(id);
  assert.equal(world.seen('build')[1]!.answers.length, 2);
  world.write({ ticket: edited });
  world.cli('answer', id, 'change_ticket');
  await world.settled(id);
  world.cli('answer', id, 'approved');
  await world.settled(id);
  const last = world.seen('build').at(-1)!;
  assert.deepEqual([last.visit, last.interrupted, Object.keys(last.results), last.answers.map((a) => a.verdict)], [1, false, ['approve'], ['approved']]);
  assert.ok(world.events(id).some((event) => event.type === 'answered' && event.text === 'aceito o caso 2'));
  assert.equal(fs.readFileSync(world.runPath(id, 'flow/plano.txt'), 'utf8'), '1 1 2 ');
});

test('T23: comando morto antes de gravar a resposta não muda nada, e repetir usa o mesmo número', async (t) => {
  const [world, id] = await asking(t);
  // O que sobra de uma queda entre guardar o texto e gravar o evento.
  fs.writeFileSync(world.runPath(id, 'ticket-2.md'), 'pela metade');
  fs.writeFileSync(world.runPath(id, 'ticket-2.md.new'), 'pela meta');
  const status = world.status(id);
  assert.deepEqual([status.state, status.step, status.ticket.version, status.ticket.approved], ['waiting', 'ask', 1, true]);
  world.write({ ticket: edited });
  assert.equal(world.cli('answer', id, 'change_ticket').code, 0);
  assert.equal((await world.settled(id)).ticket.version, 2);
  assert.equal(fs.readFileSync(world.runPath(id, 'ticket-2.md'), 'utf8'), edited);
});

test('T23: a versão está em disco antes do evento que a cita', async (t) => {
  const [world, id] = await asking(t);
  world.write({ ticket: edited });
  // Sem poder gravar o evento, o comando falha depois de guardar a versão.
  const file = world.runPath(id, 'events.jsonl');
  const events = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(world.path('trap.mjs'), `
    import fs from 'node:fs';
    const open = fs.openSync;
    fs.openSync = (name, ...rest) => {
      if (String(name).endsWith('events.jsonl') && rest[0] === 'a') {
        fs.writeFileSync(process.env.HOME + '/saved', fs.readFileSync(name.replace('events.jsonl', 'ticket-2.md')));
        process.kill(process.pid, 'SIGKILL');
      }
      return open(name, ...rest);
    };
  `);
  world.env.NODE_OPTIONS = `--import ${world.path('trap.mjs')}`;
  const killed = world.cli('answer', id, 'change_ticket');
  assert.equal(killed.code, null, killed.err);
  delete world.env.NODE_OPTIONS;
  assert.equal(fs.readFileSync(world.path('saved'), 'utf8'), edited);
  assert.equal(fs.readFileSync(file, 'utf8'), events);
  assert.equal(world.status(id).step, 'ask');
});

test('T23: versão 2 cancelada na aprovação deixa a aprovada como estava', async (t) => {
  const [world, id] = await asking(t);
  world.write({ ticket: edited });
  world.cli('answer', id, 'change_ticket');
  await world.settled(id);
  world.cli('answer', id, 'cancel');
  await until(() => world.status(id).state === 'cancelled');
  assert.equal(fs.readFileSync(world.runPath(id, 'ticket.md'), 'utf8'), ticket());
});

test('T24: approved é recusado quando o original mudou depois da pergunta', async (t) => {
  const world = new World(t).write({ ticket: ticket(), flow: approvedFlow(), scripts: approvedScripts });
  const id = world.run();
  await world.settled(id);
  world.write({ ticket: edited });
  const before = world.events(id);
  const result = world.cli('answer', id, 'approved');
  assert.equal(result.code, 1);
  assert.match(result.err, new RegExp(`o ticket mudou depois da versão 1[^]*ovenbird answer ${id} change_ticket`));
  assert.deepEqual(world.events(id), before);
  assert.equal(world.cli('answer', id, 'change_ticket').code, 0);
  await world.settled(id);
  assert.equal(world.cli('answer', id, 'approved').code, 0);
  assert.equal((await world.settled(id)).state, 'delivered');
});

test('T24: sem resposta que recarregue, diz para restaurar ou cancelar; apagado, a versão guardada vale', async (t) => {
  const value = approvedFlow({ approve: { ...approval(), next: { approved: 'build', cancel: 'cancelled' } } });
  const world = new World(t).write({ ticket: ticket(), flow: value, scripts: approvedScripts });
  const id = world.run();
  await world.settled(id);
  world.write({ ticket: edited });
  assert.match(world.cli('answer', id, 'approved').err, /restaure o arquivo para aprovar essa versão, ou cancele/);
  // A linha que o TLC anota depois não é uma mudança do que se espera.
  world.write({ ticket: ticket({ kind: '**Approved**: 2026-12-24 - user: "ok"\n**Kind**: defect' }) });
  assert.doesNotMatch(world.cli('answer', id, 'cancel').err, /mudou/);
  const other = new World(t).write({ ticket: ticket(), flow: value, scripts: approvedScripts });
  const second = other.run();
  await other.settled(second);
  fs.rmSync(other.path('ticket.md'));
  assert.equal(other.cli('answer', second, 'approved').code, 0);
  assert.equal((await other.settled(second)).state, 'delivered');
});

test('T24, T25: linha de andamento do TLC não conta como edição; decisão nova conta', async (t) => {
  const world = new World(t).write({ ticket: ticket(), flow: approvedFlow(), scripts: approvedScripts });
  const id = world.run();
  await world.settled(id);
  world.write({ ticket: ticket({ kind: '**Kind**: defect\n**Settled mid-build:** agora é azul' }) });
  assert.equal(world.cli('answer', id, 'approved').code, 1);
  world.write({ ticket: ticket().replace('**Kind**: defect\n', '**Kind**: defect\n**Approved**: 2026-12-24\n**Review:** x\n**Fix pass:** y\n**Break the plan:** z\n') });
  assert.equal(world.cli('answer', id, 'approved').code, 0);
});

test('T24: linha com cara de andamento no meio do texto conta como edição', async (t) => {
  const world = new World(t).write({ ticket: ticket(), flow: approvedFlow(), scripts: approvedScripts });
  const id = world.run();
  await world.settled(id);
  world.write({ ticket: ticket().replace('Texto livre.', 'Texto livre.\n**Approved**: só com a cor nova') });
  assert.equal(world.cli('answer', id, 'approved').code, 1);
});

test('T23: quem não consegue a trava não toca nos arquivos de versão', async (t) => {
  const [world, id] = await asking(t);
  world.write({ ticket: edited });
  const holder = spawn('flock', [world.runPath(id, 'lock'), 'sleep', '30'], { env: world.env });
  await until(() => world.processes('sleep').length > 0);
  const result = world.cli('answer', id, 'change_ticket');
  holder.kill();
  assert.equal(result.code, 1);
  assert.match(result.err, /já tem um condutor ou passo vivo/);
  assert.deepEqual(fs.readdirSync(world.runPath(id)).filter((name) => name.startsWith('ticket')), ['ticket.md']);
});

test('T22: uma resposta chamada approved numa pergunta comum não aprova nem recomeça', async (t) => {
  const value = approvedFlow({ ask: person({ approved: 'build', change_ticket: 'approve', cancel: 'cancelled' }) });
  const [world, id] = await asking(t, failing, value);
  world.cli('answer', id, 'approved', 'de novo');
  await world.settled(id);
  const last = world.seen('build').at(-1)!;
  assert.deepEqual([last.visit, last.answers.length, Object.keys(last.results).sort()], [2, 2, ['approve', 'ask', 'build', 'prove']]);
});

test('T21, T25: com a cópia estragada, um original intacto continua sendo o mesmo ticket', async (t) => {
  const [world, id] = await asking(t);
  fs.writeFileSync(world.runPath(id, 'ticket.md'), 'estragada');
  assert.equal(world.status(id).ticket.source_state, 'same');
  assert.match(world.cli('answer', id, 'change_ticket').err, /o ticket não mudou desde a versão 1/);
  // Com texto novo, trocar de versão também é uma saída.
  world.write({ ticket: edited });
  assert.equal(world.cli('answer', id, 'change_ticket').code, 0);
  assert.equal((await world.settled(id)).ticket.version, 2);
});
