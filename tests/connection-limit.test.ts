import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import { type TestContext, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { serveCommands } from '../src/agent/commands.ts';
import { openExit } from '../src/agent/exit.ts';
import { commandBox, writeBoxFiles } from '../src/system/sandbox.ts';
import { until, World } from './world.ts';

// O que um programa de dentro da caixa pode ocupar da memória do condutor, que é quem atende os dois sockets.

const REQUEST = 'CONNECT opencode.ai:443 HTTP/1.1\r\n\r\n';

type Client = { socket: net.Socket; closed: () => boolean; text: () => string };

function connect(socketPath: string): Client {
  const socket = net.connect(socketPath);
  let closed = false;
  let text = '';
  socket.on('error', () => {}).on('close', () => (closed = true)).setEncoding('utf8').on('data', (part: string) => (text += part));
  return { socket, closed: () => closed, text: () => text };
}

async function exit(t: TestContext, onTarget: (socket: net.Socket) => void) {
  const world = new World(t);
  const target = net.createServer({ allowHalfOpen: true }, (socket) => onTarget(socket.on('error', () => {})));
  await new Promise<void>((resolve) => target.listen(0, '127.0.0.1', resolve));
  const { port } = target.address() as net.AddressInfo;
  const logged: string[] = [];
  const socketPath = world.path('s');
  const { close } = await openExit({ socketPath, log: (text) => logged.push(text), reach: () => net.connect({ port, host: '127.0.0.1', allowHalfOpen: true }) });
  t.after(async () => {
    await close();
    target.close();
  });
  return { socketPath, logged };
}

async function commands(t: TestContext) {
  const world = new World(t);
  const box = world.path('box');
  const work = world.path('work');
  fs.mkdirSync(work);
  writeBoxFiles(box);
  const socketPath = world.path('box/run.sock');
  const { close } = await serveCommands({
    socketPath, logPath: world.path('log'), lockPath: world.path('lock'), box: () => commandBox({ boxDir: box, work: { dir: work, locked: [] } }),
  });
  t.after(close);
  return { socketPath, log: () => fs.readFileSync(world.path('log'), 'utf8') };
}

const ask = (id: number, method: string, params?: object): string => JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n';
const call = (id: number, command: string): string => ask(id, 'tools/call', { name: 'run', arguments: { command } });

/** Manda o pedaço muitas vezes a quem não lê, cada um depois de o anterior sair, e devolve quantos saíram quando para de sair. */
async function pushed(socket: net.Socket, chunk: Buffer, times: number): Promise<number> {
  let sent = 0;
  const next = (): unknown => sent < times && socket.write(chunk, (error) => {
    if (error) return;
    sent++;
    next();
  });
  next();
  for (let before = -1; before !== sent; await sleep(300)) before = sent;
  return sent;
}

const MB = Buffer.alloc(1024 ** 2, 1);

test('limite de conexões, saída: 100 ficam abertas, a 101ª é fechada com aviso no log, e as outras seguem', async (t) => {
  const { socketPath, logged } = await exit(t, (socket) => socket.resume());
  const clients = Array.from({ length: 100 }, () => connect(socketPath));
  for (const { socket } of clients) socket.write(REQUEST);
  await until(() => clients.every(({ text }) => text().includes(' 200 ')));
  assert.deepEqual(logged, []);
  const extra = connect(socketPath);
  await until(extra.closed);
  assert.deepEqual([extra.text(), logged], ['', ['saída cheia: mais de 100 conexões abertas\n']]);
  assert.equal(clients.some(({ closed }) => closed()), false);
});

test('limite de conexões, saída: depois que uma termina dos dois lados, outra é aceita', async (t) => {
  const { socketPath } = await exit(t, (socket) => socket.resume().on('end', () => socket.end()));
  const clients = Array.from({ length: 100 }, () => connect(socketPath));
  for (const { socket } of clients) socket.write(REQUEST);
  await until(() => clients.every(({ text }) => text().includes(' 200 ')));
  clients[0]!.socket.end();
  await until(clients[0]!.closed);
  const next = connect(socketPath);
  next.socket.write(REQUEST);
  await until(() => next.text().includes(' 200 '));
});

test('limite de memória, saída: quem manda a um destino que não lê é segurado, e não guardado', async (t) => {
  const { socketPath } = await exit(t, (socket) => socket.pause());
  const client = connect(socketPath);
  client.socket.write(REQUEST);
  await until(() => client.text().includes(' 200 '));
  const sent = await pushed(client.socket, MB, 256);
  assert.ok(sent > 0 && sent < 128, `saíram ${sent} MB`);
});

test('limite de memória, saída: um destino que manda a quem não lê é segurado, e não guardado', async (t) => {
  let far: net.Socket | undefined;
  const { socketPath } = await exit(t, (socket) => (far = socket));
  const client = net.connect(socketPath).on('error', () => {});
  client.write(REQUEST);
  await until(() => far !== undefined);
  const sent = await pushed(far!, MB, 256);
  assert.ok(sent > 0 && sent < 128, `saíram ${sent} MB`);
  client.destroy();
});

test('limite de conexões, comandos: 20 ficam abertas, a 21ª é fechada com aviso no log, e uma que fecha dá lugar a outra', async (t) => {
  const { socketPath, log } = await commands(t);
  const clients = Array.from({ length: 20 }, () => connect(socketPath));
  for (const { socket } of clients) socket.write(ask(1, 'tools/list'));
  await until(() => clients.every(({ text }) => text().endsWith('\n')));
  assert.equal(log(), '');
  const extra = connect(socketPath);
  await until(extra.closed);
  assert.deepEqual([extra.text(), log()], ['', '\n[conexão recusada: já há 20 abertas]\n']);
  clients[0]!.socket.end();
  await until(clients[0]!.closed);
  const next = connect(socketPath);
  next.socket.write(ask(1, 'tools/list'));
  await until(() => next.text().endsWith('\n'));
});

test('limite de memória, comandos: um pedido de 1.048.576 caracteres ainda é lido, e um maior fecha a conexão com aviso no log', async (t) => {
  const { socketPath, log } = await commands(t);
  const client = connect(socketPath);
  const start = ask(7, 'tools/list').trimEnd();
  client.socket.write(start + ' '.repeat(1_048_576 - start.length));
  await sleep(100);
  client.socket.write('\n');
  await until(() => client.text().endsWith('\n'));
  assert.equal(JSON.parse(client.text()).id, 7);
  client.socket.write('x'.repeat(1_048_577));
  await until(client.closed);
  assert.equal(log(), '\n[conexão encerrada: um pedido passou de 1048576 caracteres]\n');
});

test('limite de memória, comandos: quem não lê as respostas para de ser lido', async (t) => {
  const { socketPath } = await commands(t);
  const client = net.connect(socketPath).on('error', () => {});
  const sent = await pushed(client, Buffer.from(ask(1, 'tools/list').repeat(1000)), 200);
  assert.ok(sent > 0 && sent < 100, `foram lidos ${sent} mil pedidos sem ninguém ler as respostas`);
  let answers = 0;
  client.setEncoding('utf8').on('data', (part: string) => (answers += part.split('\n').length - 1));
  // O que já tinha saído e o pedaço que estava preso: quem volta a ler recebe tudo.
  await until(() => answers >= 200_000);
  client.destroy();
});

test('limite de comandos esperando: 100 cabem, e o 101º recebe um erro que diz isso', async (t) => {
  const { socketPath } = await commands(t);
  const client = connect(socketPath);
  client.socket.write(Array.from({ length: 101 }, (_, i) => call(i + 1, 'sleep 60')).join(''));
  await until(() => client.text().endsWith('\n'));
  const answers = client.text().trim().split('\n').map((line) => JSON.parse(line));
  assert.deepEqual(answers, [{ jsonrpc: '2.0', id: 101, result: { content: [{ type: 'text', text: 'há 100 comandos esperando; espere um terminar' }], isError: true } }]);
});

test('limite de memória, comandos: o que vem a mais num pedido não fica guardado enquanto o comando espera', async (t) => {
  setFlagsFromString('--expose-gc');
  const clean = runInNewContext('gc') as () => void;
  const heapMB = (): number => {
    clean();
    return process.memoryUsage().heapUsed / 1024 ** 2;
  };
  const { socketPath } = await commands(t);
  const client = connect(socketPath);
  client.socket.write(call(1, 'sleep 60'));
  const before = heapMB();
  const extra = `[${'{},'.repeat(330_000)}{}]`;
  for (let id = 2; id <= 11; id++) {
    client.socket.write(`{"jsonrpc":"2.0","id":${id},"method":"tools/call","params":{"name":"run","arguments":{"command":"true"}},"extra":${extra}}\n`);
  }
  client.socket.write(ask(12, 'tools/list'));
  await until(() => client.text().endsWith('\n'));
  const grew = heapMB() - before;
  assert.ok(grew < 60, `dez pedidos na espera guardam ${Math.round(grew)} MB`);
});

test('limite de memória, comandos: um id ou uma versão que não são um nome curto não voltam, e não derrubam o condutor', async (t) => {
  const { socketPath } = await commands(t);
  const client = connect(socketPath);
  const deep = '['.repeat(200_000) + ']'.repeat(200_000);
  const ids = [deep, JSON.stringify('x'.repeat(201)), '{}', 'null', JSON.stringify('x'.repeat(200)), '7'];
  for (const id of ids) client.socket.write(`{"jsonrpc":"2.0","id":${id},"method":"ping"}\n`);
  for (const version of [deep, '"2025-06-18"']) client.socket.write(`{"jsonrpc":"2.0","id":8,"method":"initialize","params":{"protocolVersion":${version}}}\n`);
  await until(() => client.text().split('\n').length === 9);
  const answers = client.text().trim().split('\n').map((line) => JSON.parse(line));
  assert.deepEqual(answers.map(({ id }) => id), [null, null, null, null, 'x'.repeat(200), 7, 8, 8]);
  assert.deepEqual(answers.slice(6).map(({ result }) => result.protocolVersion), [undefined, '2025-06-18']);
});
