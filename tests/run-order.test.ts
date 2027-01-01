import assert from 'node:assert/strict';
import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { test } from 'node:test';
import { approval, ticket } from './tickets.ts';
import { flow, person, script, until, World } from './world.ts';

const ROOT = path.join(import.meta.dirname, '..');
const PROGRAM = path.join(ROOT, 'src', 'run-order.ts');
const DONE = '{"v":1,"done":true}\n';

type Outcome = { code: number | null; out: string; err: string };

const ask = () => flow('ask', { ask: person({ yes: 'delivered', no: 'cancelled' }) });

/** Começa uma execução e espera a pergunta. O evento 2 é o último que a pessoa viu. */
async function waiting(world: World): Promise<string> {
  const id = world.run();
  await until(() => world.status(id).state === 'waiting');
  return id;
}

/** O pedido como a janela o manda: `text` só aparece se a pessoa escreveu. Um campo `undefined` some, e um `null` fica. */
function order(id: string, fields: Record<string, unknown> = {}): string {
  return JSON.stringify({ v: 1, run: id, seen: 2, verb: 'answer', option: 'yes', ...fields });
}

/** Manda a entrada ao programa do pedido e espera ele sair. Com `gone`, fecha a saída antes de mandar a entrada. */
async function send(world: World, input: string | Buffer, { gone = false } = {}): Promise<Outcome> {
  const child = spawn(process.execPath, [PROGRAM], { cwd: world.home, env: world.env });
  const result = { code: null as number | null, out: '', err: '' };
  child.stdout.on('data', (chunk) => (result.out += chunk));
  child.stderr.on('data', (chunk) => (result.err += chunk));
  // Uma entrada que chega depois de o programa sair não é erro de quem testa.
  child.stdin.on('error', () => {});
  const exited = once(child, 'close');
  if (gone) {
    const closed = Promise.all([once(child.stdout, 'close'), once(child.stderr, 'close')]);
    child.stdout.destroy();
    child.stderr.destroy();
    await closed;
  }
  child.stdin.end(input);
  const [code] = await exited;
  return { ...result, code };
}

/** Os eventos `answered` da execução, sem `seq` e sem `at`: o resto tem de ser igual ao que `ovenbird answer` grava. */
function answers(world: World, id: string): Record<string, unknown>[] {
  return world.events(id).filter((event) => event.type === 'answered').map(({ seq, at, ...rest }) => rest);
}

/** Uma recusa: código 1, nada no erro, nada gravado, e a lista `refused` de volta. */
async function refusal(world: World, id: string, input: string | Buffer): Promise<string[]> {
  const before = fs.readFileSync(world.runPath(id, 'events.jsonl'), 'utf8');
  const result = await send(world, input);
  assert.equal(result.code, 1, result.err);
  assert.equal(result.err, '');
  assert.equal(fs.readFileSync(world.runPath(id, 'events.jsonl'), 'utf8'), before);
  const { v, refused } = JSON.parse(result.out);
  assert.equal(v, 1);
  return refused;
}

/**
 * Uma execução que caiu: espera a pergunta e o condutor sair, e tira a última linha de `events.jsonl`. O estado passa a `failed`.
 * Duas podem ser montadas ao mesmo tempo, porque `settled` espera todos os processos do mundo saírem antes do corte.
 */
async function crashed(world: World): Promise<string> {
  const id = world.run();
  assert.equal((await world.settled(id)).state, 'waiting');
  const file = world.runPath(id, 'events.jsonl');
  const lines = fs.readFileSync(file, 'utf8').split('\n').filter((line) => line !== '');
  lines.pop();
  fs.writeFileSync(file, lines.map((line) => `${line}\n`).join(''));
  assert.equal(world.status(id).state, 'failed');
  return id;
}

/** O pedido de retomar, com `seen` 1 e sem `option` nem `text`. Um campo `undefined` some do JSON. */
function resume(id: string, fields: Record<string, unknown> = {}): string {
  return order(id, { seen: 1, verb: 'resume', option: undefined, ...fields });
}

/** O pedido de cancelar, com `seen` 2 e sem `option` nem `text`. Um campo `undefined` some do JSON. */
function cancel(id: string, fields: Record<string, unknown> = {}): string {
  return order(id, { seen: 2, verb: 'cancel', option: undefined, ...fields });
}

/** Um condutor vivo, imitado: um processo que segura a trava da execução. Ele vira um grupo, para sair com ele todo. */
async function hold(world: World, id: string): Promise<ChildProcess> {
  const child = spawn('flock', ['-F', world.runPath(id, 'lock'), '-c', 'echo presa; exec sleep 30'], { cwd: world.home, env: world.env, detached: true });
  let out = '';
  child.stdout.on('data', (chunk) => (out += chunk));
  await until(() => out.includes('presa'));
  return child;
}

/** Encerra o condutor imitado, com o grupo inteiro, e espera ele sair. */
async function release(child: ChildProcess): Promise<void> {
  const exited = once(child, 'close');
  process.kill(-child.pid!, 'SIGKILL');
  await exited;
}

/** Os eventos `resumed` da execução, sem `seq`, `at` e `died_at`: o resto tem de ser igual ao que `ovenbird resume` grava. */
function resumes(world: World, id: string): Record<string, unknown>[] {
  return world
    .events(id)
    .map((event) => event as Record<string, unknown>)
    .filter((event) => event.type === 'resumed')
    .map(({ seq, at, died_at, ...rest }) => rest);
}

test('janela, critério 15: um pedido com texto grava a resposta, a saída diz feito, e a execução segue sozinha', async (t) => {
  const world = new World(t).write({ flow: ask() });
  const id = await waiting(world);
  const result = await send(world, order(id, { text: '--seen 9' }));
  assert.equal(result.out, DONE);
  assert.equal(result.code, 0);
  assert.equal(result.err, '');
  assert.deepEqual(answers(world, id), [{ v: 1, type: 'answered', step: 'ask', verdict: 'yes', text: '--seen 9' }]);
  assert.equal((await world.settled(id)).state, 'delivered');
});

test('janela, critério 15: sem `text`, a resposta grava o texto vazio', async (t) => {
  const world = new World(t).write({ flow: ask() });
  const id = await waiting(world);
  const result = await send(world, order(id));
  assert.equal(result.out, DONE);
  assert.equal(result.code, 0);
  assert.deepEqual(answers(world, id), [{ v: 1, type: 'answered', step: 'ask', verdict: 'yes', text: '' }]);
});

test('janela, critério 15: uma aprovação de ticket grava o mesmo evento que `ovenbird answer`', async (t) => {
  const world = new World(t).write({ flow: flow('approve', { approve: approval({ approved: 'delivered' }) }), ticket: ticket() });
  const byCli = world.run();
  const byProgram = world.run();
  await until(() => world.status(byCli).state === 'waiting' && world.status(byProgram).state === 'waiting');
  assert.equal(world.cli('answer', byCli, 'approved', '--seen', '2').code, 0);
  const result = await send(world, order(byProgram, { option: 'approved' }));
  assert.equal(result.out, DONE);
  assert.equal(result.code, 0);
  assert.equal(answers(world, byCli).length, 1);
  assert.deepEqual(answers(world, byProgram), answers(world, byCli));
  await world.settledAlone(byCli);
  await world.settledAlone(byProgram);
});

test('janela, critério 16: um `seen` velho é recusado com as duas linhas do motor, e nada é gravado', async (t) => {
  const world = new World(t).write({ flow: ask() });
  const id = await waiting(world);
  assert.deepEqual(await refusal(world, id, order(id, { seen: 1 })), [
    `a execução ${id} mudou desde que você a viu: era #1 e agora está em #2; nada foi gravado`,
    `veja de novo: ovenbird status ${id}`,
  ]);
});

test('janela, critério 16: uma opção que não existe e uma execução que não existe são recusadas com as frases do motor', async (t) => {
  const world = new World(t).write({ flow: ask() });
  const id = await waiting(world);
  assert.deepEqual(await refusal(world, id, order(id, { option: 'talvez' })), ['"talvez" não é uma resposta possível', 'respostas possíveis: yes, no']);
  assert.deepEqual(await refusal(world, id, order('zzzzzz')), ['a execução zzzzzz não existe']);
  assert.equal(world.events(id).length, 2);
});

test('janela, critério 16: dois pedidos iguais ao mesmo tempo gravam uma só resposta', async (t) => {
  const world = new World(t).write({ flow: ask() });
  const id = await waiting(world);
  const results = await Promise.all([send(world, order(id)), send(world, order(id))]);
  assert.deepEqual(results.map((result) => result.code).sort(), [0, 1]);
  assert.equal(results.filter((result) => result.out === DONE).length, 1);
  const refused = results.filter((result) => result.out !== DONE);
  assert.equal(refused.length, 1);
  assert.ok('refused' in JSON.parse(refused[0]!.out));
  assert.equal(answers(world, id).length, 1);
  assert.equal((await world.settled(id)).state, 'delivered');
});

test('janela, critério 17: uma entrada que não é um JSON inteiro é recusada, e nada é lido sem conferir', async (t) => {
  const world = new World(t).write({ flow: ask() });
  const id = await waiting(world);
  const notJson = ['pedido não entendido: a entrada não é um JSON inteiro'];
  assert.deepEqual(await refusal(world, id, ''), notJson);
  assert.deepEqual(await refusal(world, id, order(id).slice(0, -5)), notJson);
  assert.deepEqual(await refusal(world, id, '[]'), notJson);
  assert.deepEqual(await refusal(world, id, 'null'), notJson);
  assert.deepEqual(await refusal(world, id, '5'), notJson);
  assert.deepEqual(await refusal(world, id, Buffer.from('{"v":1,"x":"\xff"}', 'latin1')), notJson);
});

test('janela, critério 17: a versão que não é 1 é recusada com a frase da versão', async (t) => {
  const world = new World(t).write({ flow: ask() });
  const id = await waiting(world);
  const version = ['pedido não entendido: este motor só entende a versão 1'];
  assert.deepEqual(await refusal(world, id, order(id, { v: 2 })), version);
  assert.deepEqual(await refusal(world, id, order(id, { v: '1' })), version);
  assert.deepEqual(await refusal(world, id, order(id, { v: undefined })), version);
});

test('janela, critério 17: cada campo que falta ou tem a forma errada sai com o nome dele', async (t) => {
  const world = new World(t).write({ flow: ask() });
  const id = await waiting(world);
  const cases: [Record<string, unknown>, string][] = [
    [{ run: undefined }, 'run'],
    [{ run: 7 }, 'run'],
    [{ seen: undefined }, 'seen'],
    [{ seen: '2' }, 'seen'],
    [{ seen: 0 }, 'seen'],
    [{ seen: -1 }, 'seen'],
    [{ seen: 1.5 }, 'seen'],
    [{ verb: undefined }, 'verb'],
    [{ verb: 'pause' }, 'verb'],
    [{ option: undefined }, 'option'],
    [{ option: null }, 'option'],
    [{ text: null }, 'text'],
    [{ text: 5 }, 'text'],
    [{ extra: 'x' }, 'extra'],
  ];
  const results = await Promise.all(cases.map(([fields]) => refusal(world, id, order(id, fields))));
  results.forEach((refused, index) => assert.deepEqual(refused, [`pedido não entendido: ${cases[index]![1]}`]));
});

test('janela, critério 17: com mais de um campo errado, sai o primeiro na ordem do pedido', async (t) => {
  const world = new World(t).write({ flow: ask() });
  const id = await waiting(world);
  const cases: [Record<string, unknown>, string][] = [
    [{ seen: '2', verb: 'resume' }, 'seen'],
    [{ text: 5, extra: 1 }, 'text'],
    [{ extra: 1, run: 7 }, 'run'],
  ];
  const results = await Promise.all(cases.map(([fields]) => refusal(world, id, order(id, fields))));
  results.forEach((refused, index) => assert.deepEqual(refused, [`pedido não entendido: ${cases[index]![1]}`]));
});

test('janela, critério 17: um nome de campo com quebra de linha sai numa linha só', async (t) => {
  const world = new World(t).write({ flow: ask() });
  const id = await waiting(world);
  assert.deepEqual(await refusal(world, id, order(id, { 'a\nb': 1 })), ['pedido não entendido: a b']);
});

test('janela, critério 17: um texto de 10.001 caracteres é recusado, e um de 10.000 passa', async (t) => {
  const world = new World(t).write({ flow: ask() });
  const id = await waiting(world);
  assert.deepEqual(await refusal(world, id, order(id, { text: 'a'.repeat(10_001) })), ['o texto passa de 10000 caracteres; nada foi gravado']);
  const result = await send(world, order(id, { text: 'a'.repeat(10_000) }));
  assert.equal(result.out, DONE);
  assert.equal(result.code, 0);
  assert.equal(answers(world, id)[0]!.text, 'a'.repeat(10_000));
});

test('janela, critério 23: com a saída fechada, o pedido certo grava a resposta e sai com 0', async (t) => {
  const world = new World(t).write({ flow: ask() });
  const id = await waiting(world);
  const result = await send(world, order(id), { gone: true });
  assert.equal(result.code, 0);
  assert.equal(result.err, '');
  assert.equal((await world.settled(id)).state, 'delivered');
  assert.equal(answers(world, id).length, 1);
});

test('janela, critério 23: com a saída fechada, um pedido recusado sai com 1 e não grava nada', async (t) => {
  const world = new World(t).write({ flow: ask() });
  const id = await waiting(world);
  const before = fs.readFileSync(world.runPath(id, 'events.jsonl'), 'utf8');
  const result = await send(world, order(id, { seen: 1 }), { gone: true });
  assert.equal(result.code, 1);
  assert.equal(fs.readFileSync(world.runPath(id, 'events.jsonl'), 'utf8'), before);
});

test('janela, critério 16: um pedido de retomar que o motor recusa não grava nada, e diz o motivo', async (t) => {
  const world = new World(t).write({ flow: ask() });
  const id = await waiting(world);
  assert.deepEqual(await refusal(world, id, resume(id)), [
    `a execução ${id} mudou desde que você a viu: era #1 e agora está em #2; nada foi gravado`,
    `veja de novo: ovenbird status ${id}`,
  ]);
  assert.deepEqual(await refusal(world, id, resume(id, { seen: 2 })), [`só dá para retomar uma execução failed ou parada num limite; ${id} está waiting`]);
  assert.equal(world.events(id).length, 2);
});

test('janela, critério 34: um pedido de retomar retoma a execução que caiu, e ela segue sozinha', async (t) => {
  const world = new World(t).write({ flow: ask() });
  const id = await crashed(world);
  const result = await send(world, resume(id));
  assert.equal(result.out, DONE);
  assert.equal(result.code, 0);
  assert.equal(result.err, '');
  assert.equal((await world.settled(id)).state, 'waiting');
  assert.deepEqual(
    world.events(id).map((event) => event.type),
    ['run_created', 'resumed', 'asked'],
  );
});

test('janela, critério 34: retomar pelo programa grava o mesmo evento que `ovenbird resume`', async (t) => {
  const world = new World(t).write({ flow: ask() });
  const [byCli, byProgram] = await Promise.all([crashed(world), crashed(world)]);
  const [cli, result] = await Promise.all([world.cliAsync('resume', byCli, '--seen', '1'), send(world, resume(byProgram))]);
  assert.equal(cli.code, 0, cli.err);
  assert.equal(result.out, DONE);
  assert.equal(result.code, 0);
  assert.deepEqual(resumes(world, byCli), [{ v: 1, type: 'resumed', step: 'ask', reason: 'interrupted' }]);
  assert.deepEqual(resumes(world, byProgram), resumes(world, byCli));
});

test('janela, critério 34: dois pedidos de retomar ao mesmo tempo gravam um só', async (t) => {
  const world = new World(t).write({ flow: ask() });
  const id = await crashed(world);
  const results = await Promise.all([send(world, resume(id)), send(world, resume(id))]);
  assert.deepEqual(results.map((result) => result.code).sort(), [0, 1]);
  assert.equal(results.filter((result) => result.out === DONE).length, 1);
  const refused = results.filter((result) => result.out !== DONE);
  assert.equal(refused.length, 1);
  assert.ok('refused' in JSON.parse(refused[0]!.out));
  assert.equal((await world.settled(id)).state, 'waiting');
  assert.equal(resumes(world, id).length, 1);
});

test('janela, critério 34: com a saída fechada, a retomada vale do mesmo jeito e o programa sai com 0', async (t) => {
  const world = new World(t).write({ flow: ask() });
  const id = await crashed(world);
  const result = await send(world, resume(id), { gone: true });
  assert.equal(result.code, 0);
  assert.equal(result.err, '');
  assert.equal((await world.settled(id)).state, 'waiting');
  assert.equal(resumes(world, id).length, 1);
});

test('janela, critério 17: retomar com `option` ou `text` é recusado com o nome do primeiro campo, de qualquer valor', async (t) => {
  const world = new World(t).write({ flow: ask() });
  const id = await crashed(world);
  const cases: [Record<string, unknown>, string][] = [
    [{ option: 'yes' }, 'option'],
    [{ option: null }, 'option'],
    [{ option: '' }, 'option'],
    [{ text: 'oi' }, 'text'],
    [{ text: null }, 'text'],
    [{ text: '' }, 'text'],
    [{ text: 'oi', option: 'yes' }, 'option'],
    [{ text: 'oi', extra: 1 }, 'text'],
    [{ extra: 1 }, 'extra'],
    [{ seen: '1', option: 'yes' }, 'seen'],
  ];
  const results = await Promise.all(cases.map(([fields]) => refusal(world, id, resume(id, fields))));
  results.forEach((refused, index) => assert.deepEqual(refused, [`pedido não entendido: ${cases[index]![1]}`]));
  assert.equal(world.events(id).length, 1);
});

test('janela, critério 17: um verbo que não existe é recusado em `verb`, e `seen` é conferido antes', async (t) => {
  const world = new World(t).write({ flow: ask() });
  const id = await crashed(world);
  assert.deepEqual(await refusal(world, id, resume(id, { verb: 'pause' })), ['pedido não entendido: verb']);
  assert.deepEqual(await refusal(world, id, resume(id, { verb: 'pause', option: 'yes' })), ['pedido não entendido: verb']);
  assert.deepEqual(await refusal(world, id, resume(id, { verb: 'pause', seen: '1' })), ['pedido não entendido: seen']);
  assert.equal(world.events(id).length, 1);
});

test('janela, critério 23: um erro que não é recusa sai com 1, vai para o erro, e a resposta já gravada fica', async (t) => {
  const world = new World(t).write({ flow: ask() });
  const id = await waiting(world);
  // Uma pasta onde o arquivo do pedido de cancelamento deveria estar faz o relançamento falhar, depois da gravação.
  fs.mkdirSync(world.runPath(id, 'cancel'));
  const result = await send(world, order(id));
  assert.equal(result.code, 1);
  assert.equal(result.out, '');
  assert.notEqual(result.err, '');
  assert.equal(answers(world, id).length, 1);
});

test('janela, critério 39: cancelar uma execução parada devolve feito, sai com 0 e a encerra como `ovenbird cancel`', async (t) => {
  const world = new World(t).write({ flow: ask() });
  const id = await waiting(world);
  const result = await send(world, cancel(id));
  assert.equal(result.out, DONE);
  assert.equal(result.code, 0);
  assert.equal(result.err, '');
  assert.equal(world.status(id).state, 'cancelled');
  assert.deepEqual(
    world.events(id).map((event) => event.type),
    ['run_created', 'asked', 'ended'],
  );
});

test('janela, critério 39: cancelar uma execução que caiu grava o mesmo fim que `ovenbird cancel`, com `died_at`', async (t) => {
  const world = new World(t).write({ flow: ask() });
  const [byCli, byProgram] = await Promise.all([crashed(world), crashed(world)]);
  const mtime = fs.statSync(world.runPath(byProgram, 'events.jsonl')).mtimeMs;
  const [cli, result] = await Promise.all([world.cliAsync('cancel', byCli), send(world, cancel(byProgram, { seen: 1 }))]);
  assert.equal(cli.code, 0, cli.err);
  assert.equal(result.out, DONE);
  assert.equal(result.code, 0);
  assert.equal(result.err, '');
  const ended = (id: string) => world.events(id).filter((event) => event.type === 'ended').map(({ seq, at, died_at, ...rest }) => rest);
  assert.equal(world.status(byProgram).state, 'cancelled');
  assert.deepEqual(ended(byProgram), ended(byCli));
  const [programEnd] = world.events(byProgram).filter((event) => event.type === 'ended');
  assert.equal(programEnd!.died_at, new Date(mtime).toISOString());
});

test('janela, critério 39: com a saída fechada, o cancelamento vale do mesmo jeito e o programa sai com 0', async (t) => {
  const world = new World(t).write({ flow: ask() });
  const id = await waiting(world);
  const result = await send(world, cancel(id), { gone: true });
  assert.equal(result.code, 0);
  assert.equal(result.err, '');
  assert.equal(world.status(id).state, 'cancelled');
  assert.equal(world.events(id).filter((event) => event.type === 'ended').length, 1);
});

test('janela, critério 16: cancelar com `seen` velho, ou numa execução que já terminou, é recusado, e nada é gravado', async (t) => {
  const world = new World(t).write({ flow: ask() });
  const id = await waiting(world);
  assert.deepEqual(await refusal(world, id, cancel(id, { seen: 1 })), [
    `a execução ${id} mudou desde que você a viu: era #1 e agora está em #2; nada foi gravado`,
    `veja de novo: ovenbird status ${id}`,
  ]);
  assert.equal(world.cli('cancel', id).code, 0);
  assert.deepEqual(await refusal(world, id, cancel(id, { seen: 2 })), [
    `a execução ${id} mudou desde que você a viu: era #2 e agora está em #3; nada foi gravado`,
    `veja de novo: ovenbird status ${id}`,
  ]);
  assert.deepEqual(await refusal(world, id, cancel(id, { seen: 3 })), [`a execução ${id} já terminou: cancelled`]);
  assert.equal(world.events(id).length, 3);
});

test('janela, critério 39: com um condutor vivo, cancelar é recusado, sem evento e sem deixar o arquivo `cancel`', async (t) => {
  const world = new World(t).write({ flow: ask() });
  const id = await waiting(world);
  const holder = await hold(world, id);
  try {
    assert.deepEqual(await refusal(world, id, cancel(id)), [`a execução ${id} já tem um condutor ou passo vivo`]);
    assert.equal(fs.existsSync(world.runPath(id, 'cancel')), false);
  } finally {
    await release(holder);
  }
});

test('janela, critério 17: `cancel` com `option` ou `text` é recusado com o nome do primeiro, de qualquer valor', async (t) => {
  const world = new World(t).write({ flow: ask() });
  const id = await waiting(world);
  const cases: [Record<string, unknown>, string][] = [
    [{ option: 'no' }, 'option'],
    [{ option: null }, 'option'],
    [{ option: '' }, 'option'],
    [{ text: 'oi' }, 'text'],
    [{ text: null }, 'text'],
    [{ text: '' }, 'text'],
    [{ text: 'oi', option: 'no' }, 'option'],
    [{ text: 'oi', extra: 1 }, 'text'],
    [{ extra: 1 }, 'extra'],
    [{ seen: '2', option: 'no' }, 'seen'],
  ];
  const results = await Promise.all(cases.map(([fields]) => refusal(world, id, cancel(id, fields))));
  results.forEach((refused, index) => assert.deepEqual(refused, [`pedido não entendido: ${cases[index]![1]}`]));
  assert.equal(world.events(id).length, 2);
});

test('janela, critério 24: o que quem pediu deixou aberto não chega ao condutor nem ao passo, e fecha com a execução ainda rodando', async (t) => {
  const steps = { ask: person({ yes: 'build', no: 'cancelled' }), build: script('build', { done: 'delivered' }) };
  const world = new World(t).write({ flow: flow('ask', steps), scripts: { build: `while (!fs.existsSync(process.env.HOME + '/segue')) await new Promise((done) => setTimeout(done, 20)); reply({ verdict: 'done' });` } });
  const id = await waiting(world);
  // Dois canais a mais, com números altos, como os que o Electron deixa passar aos programas que abre.
  const stdio = Array.from({ length: 62 }, (_, fd) => (fd <= 2 || fd === 40 || fd === 61 ? 'pipe' : 'ignore'));
  const child = spawn(process.execPath, [PROGRAM], { cwd: world.home, env: world.env, stdio });
  const extras = [40, 61].map((fd) => (child.stdio as unknown as Readable[])[fd]!.resume());
  const closed = extras.map((extra) => once(extra, 'close').then(() => 'fechou'));
  child.stdin!.end(order(id));
  assert.deepEqual(await once(child, 'exit'), [0, null]);
  assert.deepEqual(await Promise.race([Promise.all(closed), new Promise((done) => setTimeout(done, 3000, 'o condutor ficou com eles'))]), ['fechou', 'fechou']);
  assert.equal(world.status(id).state, 'running');
  fs.writeFileSync(world.path('segue'), '');
  await until(() => world.status(id).state === 'delivered');
});
