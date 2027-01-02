import assert from 'node:assert/strict';
import { type ChildProcess, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { type TestContext, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { type Address, openExit } from '../src/agent/exit.ts';
import { World } from './world.ts';

const N = '\r\n';
const PEDIDO = 'CONNECT opencode.ai:443 HTTP/1.1';
const OK = 'HTTP/1.1 200 Connection Established\r\n\r\n';
const FORBIDDEN = 'HTTP/1.1 403 Forbidden\r\n\r\n';
const BAD_GATEWAY = 'HTTP/1.1 502 Bad Gateway\r\n\r\n';
const PRAZO = 5000;
const BRIDGE = path.join(import.meta.dirname, '..', 'src', 'bridge.ts');

// ---- Ajudantes: destino, saída de teste, conexão ao socket e ponte. Tudo local, sem rede.

async function escutar(t: TestContext, server: net.Server): Promise<number> {
  t.after(() => {
    server.close();
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  return (server.address() as net.AddressInfo).port;
}

/** Um destino que responde `eco:` com tudo o que recebeu, quando o cliente termina de mandar, e conta as conexões. */
async function abrirDestino(t: TestContext): Promise<{ port: number; conexoes: number; fechadas: number }> {
  const destino = { port: 0, conexoes: 0, fechadas: 0 };
  const server = net.createServer({ allowHalfOpen: true }, (socket) => {
    destino.conexoes += 1;
    const partes: Buffer[] = [];
    socket.on('error', () => {});
    socket.on('close', () => {
      destino.fechadas += 1;
    });
    socket.on('data', (parte: Buffer) => partes.push(parte));
    socket.on('end', () => socket.end(Buffer.concat([Buffer.from('eco:'), ...partes])));
  });
  destino.port = await escutar(t, server);
  return destino;
}

/** A saída de teste: `reach` liga cada chamada à próxima porta da lista (a última vale para as seguintes). */
async function abrirSaida(t: TestContext, socketPath: string, ...portas: number[]) {
  const textos: string[] = [];
  const enderecos: Address[] = [];
  const { close } = await openExit({
    socketPath,
    log: (texto) => {
      textos.push(texto);
    },
    reach: (to) => {
      enderecos.push(to);
      const porta = portas[Math.min(enderecos.length - 1, portas.length - 1)]!;
      return net.connect({ host: '127.0.0.1', port: porta, allowHalfOpen: to.allowHalfOpen });
    },
  });
  let fechada = false;
  const fecha = async (): Promise<void> => {
    if (fechada) return;
    fechada = true;
    await close();
  };
  t.after(fecha);
  return { close: fecha, textos, enderecos };
}

type Conexao = {
  socket: net.Socket;
  aberta: () => boolean;
  bytes: () => Buffer;
  respondeu: Promise<void>;
  fechou: Promise<void>;
};

/** Uma conexão à saída. `respondeu` termina quando chega a linha vazia; `fechou`, no primeiro entre end, close e erro. */
function conectar(socketPath: string): Conexao {
  const socket = net.connect({ path: socketPath, allowHalfOpen: true });
  const partes: Buffer[] = [];
  let aberta = true;
  let responder: () => void = () => {};
  const respondeu = new Promise<void>((resolve) => {
    responder = resolve;
  });
  const fechou = new Promise<void>((resolve) => {
    const fim = (): void => {
      aberta = false;
      responder();
      resolve();
    };
    socket.on('data', (parte: Buffer) => {
      partes.push(parte);
      if (Buffer.concat(partes).includes('\r\n\r\n')) responder();
    });
    socket.on('end', () => {
      socket.end();
      fim();
    });
    socket.on('close', fim);
    socket.on('error', fim);
  });
  return { socket, aberta: () => aberta, bytes: () => Buffer.concat(partes), respondeu, fechou };
}

/**
 * Manda o pedido (em pedaços, se for uma lista). Se há resto, manda-o depois da resposta e termina de mandar; sem resto, espera
 * a conexão fechar. Devolve tudo o que chegou. Passar de 5 s é falha.
 */
async function pedirBytes(socketPath: string, pedido: string | string[], resto?: string | Buffer): Promise<Buffer> {
  const conexao = conectar(socketPath);
  const pedacos = typeof pedido === 'string' ? [pedido] : pedido;
  for (const [i, parte] of pedacos.entries()) {
    conexao.socket.write(parte);
    if (i < pedacos.length - 1) await sleep(30);
  }
  if (resto !== undefined) {
    void conexao.respondeu.then(() => {
      if (conexao.aberta()) conexao.socket.end(resto);
    });
  }
  let timer: NodeJS.Timeout | undefined;
  const prazo = new Promise<'prazo'>((resolve) => {
    timer = setTimeout(() => resolve('prazo'), PRAZO);
  });
  const fim = await Promise.race([conexao.fechou.then(() => 'fechou' as const), prazo]);
  clearTimeout(timer);
  if (fim === 'prazo') {
    conexao.socket.destroy();
    throw new Error('a conexão não fechou em 5 s');
  }
  return conexao.bytes();
}

const pedir = async (socketPath: string, pedido: string | string[], resto?: string): Promise<string> =>
  (await pedirBytes(socketPath, pedido, resto)).toString('utf8');

async function esperarAte(condicao: () => boolean): Promise<void> {
  for (let i = 0; i < 500 && !condicao(); i++) await sleep(10);
  assert.ok(condicao(), 'a condição não aconteceu em 5 s');
}

async function portaSemNinguem(): Promise<number> {
  const server = net.createServer();
  const port = await new Promise<number>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve((server.address() as net.AddressInfo).port));
  });
  await new Promise((resolve) => server.close(resolve));
  return port;
}

/** Um programa Node na pasta do teste: devolve o comando que o roda. */
function programa(world: World, nome: string, codigo: string): string[] {
  const arquivo = world.path(nome);
  fs.writeFileSync(arquivo, codigo);
  return [process.execPath, arquivo];
}

type Ponte = { child: ChildProcess; out: () => string; err: () => string; saiu: Promise<number> };

/**
 * Roda a ponte com os argumentos dados. Sem `entrada`, a entrada fica aberta, como numa pessoa que digita. `saiu` devolve o código,
 * ou 128 mais o número do sinal, como o shell.
 */
function iniciarPonte(
  world: World,
  argv: string[],
  { entrada, arquivo = BRIDGE, env = {} }: { entrada?: string; arquivo?: string; env?: Record<string, string> } = {},
): Ponte {
  const ambiente: NodeJS.ProcessEnv = { ...world.env, ...env };
  delete ambiente.HTTPS_PROXY;
  const child = spawn(process.execPath, [arquivo, ...argv], { env: ambiente, stdio: 'pipe' });
  let out = '';
  let err = '';
  child.stdin.on('error', () => {});
  if (entrada !== undefined) child.stdin.end(entrada);
  child.stdin.on('error', () => {});
  child.stdout.setEncoding('utf8').on('data', (parte: string) => {
    out += parte;
  });
  child.stderr.setEncoding('utf8').on('data', (parte: string) => {
    err += parte;
  });
  const saiu = new Promise<number>((resolve) => {
    child.on('close', (code, signal) => resolve(code ?? 128 + os.constants.signals[signal!]));
  });
  return { child, out: () => out, err: () => err, saiu };
}

/** O código com que a ponte terminou, dentro de 10 s. */
async function codigoDaPonte(ponte: Ponte): Promise<number> {
  let timer: NodeJS.Timeout | undefined;
  const limite = new Promise<'prazo'>((resolve) => {
    timer = setTimeout(() => resolve('prazo'), 10_000);
  });
  const codigo = await Promise.race([ponte.saiu, limite]);
  clearTimeout(timer);
  if (codigo === 'prazo') {
    ponte.child.kill('SIGKILL');
    throw new Error('a ponte não terminou em 10 s');
  }
  return codigo;
}

// ---- Critério 1: a saída liga a opencode.ai:443 e repassa os bytes nos dois sentidos.

test('issue 171, parte C1, critério 1: a saída responde 200 com linha vazia, repassa o que vem depois e liga a opencode.ai:443', async (t) => {
  const world = new World(t);
  const destino = await abrirDestino(t);
  const socket = world.path('s');
  const saida = await abrirSaida(t, socket, destino.port);
  const resposta = await pedir(socket, `${PEDIDO}${N}Host: opencode.ai:443${N}${N}`, 'ola');
  assert.equal(resposta, `${OK}eco:ola`);
  assert.deepEqual(saida.enderecos, [{ host: 'opencode.ai', port: 443, allowHalfOpen: true }]);
  assert.deepEqual(saida.textos, []);
});

test('issue 171, parte C1, critério 1: um pedido que chega aos pedaços, com a linha vazia cortada no meio, é entendido', async (t) => {
  const world = new World(t);
  const destino = await abrirDestino(t);
  const socket = world.path('s');
  await abrirSaida(t, socket, destino.port);
  const resposta = await pedir(socket, ['CONNECT opencode.ai:4', `43 HTTP/1.1${N}Host: x${N}\r`, '\ncolado'], '');
  assert.equal(resposta, `${OK}eco:colado`);
});

test('issue 171, parte C1, critério 1: a resposta só sai depois de o destino aceitar a conexão', async (t) => {
  const world = new World(t);
  const destino = await abrirDestino(t);
  const socket = world.path('s');
  let ligou = false;
  const { close } = await openExit({
    socketPath: socket,
    log: () => {},
    reach: ({ allowHalfOpen }) => {
      const alvo = new net.Socket({ allowHalfOpen });
      setTimeout(() => {
        ligou = true;
        alvo.connect(destino.port, '127.0.0.1');
      }, 300);
      return alvo;
    },
  });
  t.after(close);
  const conexao = conectar(socket);
  conexao.socket.write(`${PEDIDO}${N}${N}ola`);
  await sleep(150);
  assert.equal(ligou, false);
  assert.equal(conexao.bytes().length, 0, 'nada chegou ao cliente antes de o destino aceitar');
  await conexao.respondeu;
  assert.equal(conexao.bytes().toString('utf8'), OK);
  conexao.socket.end();
  await conexao.fechou;
  assert.equal(conexao.bytes().toString('utf8'), `${OK}eco:ola`);
});

test('issue 171, parte C1, critério 1: um megabyte vai e volta igual, byte a byte', async (t) => {
  const world = new World(t);
  const destino = await abrirDestino(t);
  const socket = world.path('s');
  await abrirSaida(t, socket, destino.port);
  const dados = crypto.randomBytes(1 << 20);
  const bytes = await pedirBytes(socket, `${PEDIDO}${N}${N}`, dados);
  const esperado = Buffer.concat([Buffer.from(`${OK}eco:`), dados]);
  // Sem `deepEqual`: ao falhar, ele monta a diferença byte a byte e gasta gigabytes de memória.
  assert.ok(bytes.equals(esperado), `chegaram ${bytes.length} bytes, diferentes dos ${esperado.length} esperados`);
});

test('issue 171, parte C1, critério 1: quando o cliente termina de mandar, o destino sabe e a resposta ainda chega', async (t) => {
  const world = new World(t);
  const destino = await abrirDestino(t);
  const socket = world.path('s');
  await abrirSaida(t, socket, destino.port);
  const resposta = await pedir(socket, `${PEDIDO}${N}${N}ola`, '');
  assert.equal(resposta, `${OK}eco:ola`);
});

test('issue 171, parte C1, critério 1: quando o destino termina primeiro, o cliente vê o fim, ainda manda, e o destino recebe', async (t) => {
  const world = new World(t);
  const recebido: string[] = [];
  const server = net.createServer({ allowHalfOpen: true }, (socket) => {
    socket.on('error', () => {});
    socket.end('oi');
    socket.on('data', (parte: Buffer) => recebido.push(parte.toString('utf8')));
    socket.on('end', () => socket.end());
  });
  const destinoPorta = await escutar(t, server);
  const socket = world.path('s');
  await abrirSaida(t, socket, destinoPorta);
  const cliente = net.connect({ path: socket, allowHalfOpen: true });
  let bytes = '';
  cliente.on('error', () => {});
  cliente.on('data', (parte: Buffer) => {
    bytes += parte.toString('utf8');
  });
  const fimVisto = new Promise<void>((resolve) => cliente.on('end', resolve));
  const fechou = new Promise<void>((resolve) => cliente.on('close', resolve));
  cliente.write(`${PEDIDO}${N}${N}`);
  await fimVisto;
  cliente.end('depois');
  await fechou;
  assert.equal(bytes, `${OK}oi`);
  await esperarAte(() => recebido.join('') === 'depois');
});

// ---- Critério 2: outro pedido é recusado com 403, sem abrir nada, e o endereço vai ao log.

test('issue 171, parte C1, critério 2: os pedidos de outro endereço ou método recebem 403, o log grava o endereço e o destino não é aberto', async (t) => {
  const world = new World(t);
  const destino = await abrirDestino(t);
  const socket = world.path('s');
  const saida = await abrirSaida(t, socket, destino.port);
  const pedidos = [
    'CONNECT exemplo.com:443 HTTP/1.1',
    'CONNECT opencode.ai:80 HTTP/1.1',
    'CONNECT opencode.ai.outro.com:443 HTTP/1.1',
    'CONNECT x@opencode.ai:443 HTTP/1.1',
    'CONNECT opencode.ai:443.outro.com:443 HTTP/1.1',
    'CONNECT opencode.ai:4430 HTTP/1.1',
    'CONNECT opencodexai:443 HTTP/1.1',
    'CONNECT opencode.ai:443 HTTP/1.1 x',
    'GET http://opencode.ai/ HTTP/1.1',
    'GET opencode.ai:443 HTTP/1.1',
    'connect opencode.ai:443 HTTP/1.1',
  ];
  const respostas: string[] = [];
  for (const pedido of pedidos) respostas.push(await pedir(socket, `${pedido}${N}${N}`));
  await sleep(200);
  assert.deepEqual(respostas, pedidos.map(() => FORBIDDEN));
  assert.deepEqual(saida.textos, [
    'saída recusada: exemplo.com:443\n',
    'saída recusada: opencode.ai:80\n',
    'saída recusada: opencode.ai.outro.com:443\n',
    'saída recusada: x@opencode.ai:443\n',
    'saída recusada: opencode.ai:443.outro.com:443\n',
    'saída recusada: opencode.ai:4430\n',
    'saída recusada: opencodexai:443\n',
    'saída recusada: opencode.ai:443\n',
    'saída recusada: http://opencode.ai/\n',
    'saída recusada: opencode.ai:443\n',
    'saída recusada: opencode.ai:443\n',
  ]);
  assert.equal(destino.conexoes, 0);
});

test('issue 171, parte C1, critério 2: o log grava <vazio> sem segunda palavra, tira o controle e corta o endereço em 200 letras', async (t) => {
  const world = new World(t);
  const destino = await abrirDestino(t);
  const socket = world.path('s');
  const saida = await abrirSaida(t, socket, destino.port);
  for (const pedido of ['GET', 'CONNECT a\x1b[0mb HTTP/1.1', `CONNECT ${'a'.repeat(300)} HTTP/1.1`]) {
    assert.equal(await pedir(socket, `${pedido}${N}${N}`), FORBIDDEN);
  }
  assert.deepEqual(saida.textos, ['saída recusada: <vazio>\n', 'saída recusada: a [0mb\n', `saída recusada: ${'a'.repeat(200)}\n`]);
});

test('issue 171, parte C1, critério 2: um pedido de exatamente 8192 bytes, com a linha vazia dentro deles, passa', async (t) => {
  const world = new World(t);
  const destino = await abrirDestino(t);
  const socket = world.path('s');
  await abrirSaida(t, socket, destino.port);
  const prefixo = `${PEDIDO}${N}Host: `;
  const enchimento = 'a'.repeat(8192 - Buffer.byteLength(prefixo) - 4);
  const pedido = `${prefixo}${enchimento}${N}${N}`;
  assert.equal(Buffer.byteLength(pedido), 8192);
  assert.equal(await pedir(socket, pedido, 'x'), `${OK}eco:x`);
});

test('issue 171, parte C1, critério 2: 8193 bytes sem linha vazia recebem 403 e não abrem nada', async (t) => {
  const world = new World(t);
  const destino = await abrirDestino(t);
  const socket = world.path('s');
  const saida = await abrirSaida(t, socket, destino.port);
  assert.equal(await pedir(socket, 'a'.repeat(8193)), FORBIDDEN);
  await sleep(200);
  assert.deepEqual(saida.textos, ['saída recusada: <vazio>\n']);
  assert.equal(destino.conexoes, 0);
});

test('issue 171, parte C1, critério 2: mais de 8192 bytes com a linha vazia só depois deles recebem 403', async (t) => {
  const world = new World(t);
  const destino = await abrirDestino(t);
  const socket = world.path('s');
  await abrirSaida(t, socket, destino.port);
  const pedido = `${PEDIDO}${N}Host: ${'a'.repeat(8200)}${N}${N}`;
  assert.equal(await pedir(socket, pedido), FORBIDDEN);
  await sleep(200);
  assert.equal(destino.conexoes, 0);
});

test('issue 171, parte C1, critério 2: 9000 bytes colados depois da linha vazia não contam no limite e chegam ao destino', async (t) => {
  const world = new World(t);
  const destino = await abrirDestino(t);
  const socket = world.path('s');
  await abrirSaida(t, socket, destino.port);
  const resposta = await pedir(socket, `${PEDIDO}${N}${N}${'b'.repeat(9000)}`, '');
  assert.equal(resposta, `${OK}eco:${'b'.repeat(9000)}`);
});

test('issue 171, parte C1, critério 2: um pedido incompleto de quem terminou de mandar recebe 403 e grava o log', async (t) => {
  const world = new World(t);
  const destino = await abrirDestino(t);
  const socket = world.path('s');
  const saida = await abrirSaida(t, socket, destino.port);
  const conexao = conectar(socket);
  conexao.socket.write(`${PEDIDO}${N}`);
  conexao.socket.end();
  await conexao.fechou;
  assert.equal(conexao.bytes().toString('utf8'), FORBIDDEN);
  assert.deepEqual(saida.textos, ['saída recusada: opencode.ai:443\n']);
  assert.equal(destino.conexoes, 0);
});

test('issue 171, parte C1, critério 2: quem abre e fecha sem mandar nada só é fechado, sem log', async (t) => {
  const world = new World(t);
  const destino = await abrirDestino(t);
  const socket = world.path('s');
  const saida = await abrirSaida(t, socket, destino.port);
  const conexao = conectar(socket);
  conexao.socket.end();
  await conexao.fechou;
  assert.equal(conexao.bytes().length, 0);
  assert.deepEqual(saida.textos, []);
});

// ---- Critério 3: destino que não aceita dá 502; erro numa ponta não derruba o resto.

test('issue 171, parte C1, critério 3: um destino que não aceita recebe 502, e a conexão seguinte funciona', async (t) => {
  const world = new World(t);
  const destino = await abrirDestino(t);
  const socket = world.path('s');
  await abrirSaida(t, socket, await portaSemNinguem(), destino.port);
  assert.equal(await pedir(socket, `${PEDIDO}${N}${N}`), BAD_GATEWAY);
  assert.equal(await pedir(socket, `${PEDIDO}${N}${N}ola`, ''), `${OK}eco:ola`);
});

test('issue 171, parte C1, critério 3: um erro numa conexão não derruba as outras, e a saída aceita novas', async (t) => {
  const world = new World(t);
  const server = net.createServer({ allowHalfOpen: true }, (socket) => {
    socket.on('error', () => {});
    socket.on('data', (parte: Buffer) => {
      if (parte.includes('derruba')) socket.resetAndDestroy();
      else socket.write(parte);
    });
    socket.on('end', () => socket.end());
  });
  const destinoPorta = await escutar(t, server);
  const socket = world.path('s');
  await abrirSaida(t, socket, destinoPorta);

  const primeira = conectar(socket);
  primeira.socket.write(`${PEDIDO}${N}${N}a`);
  await primeira.respondeu;
  await esperarAte(() => primeira.bytes().toString('utf8').endsWith('a'));

  const derrubada = conectar(socket);
  derrubada.socket.write(`${PEDIDO}${N}${N}derruba`);
  await derrubada.fechou;
  assert.ok(derrubada.bytes().toString('utf8').startsWith(OK));

  const destruida = conectar(socket);
  destruida.socket.write(`${PEDIDO}${N}${N}`);
  destruida.socket.destroy();

  primeira.socket.write('b');
  await esperarAte(() => primeira.bytes().toString('utf8').endsWith('ab'));
  assert.equal(primeira.aberta(), true);

  assert.equal(await pedir(socket, `${PEDIDO}${N}${N}c`, ''), `${OK}c`);
  primeira.socket.end();
  await primeira.fechou;
});

test('issue 171, parte C1, critério 3: se a ligação ao destino lança um erro, o cliente recebe 502, e a conexão seguinte funciona', async (t) => {
  const world = new World(t);
  const destino = await abrirDestino(t);
  const socket = world.path('s');
  let chamadas = 0;
  const { close } = await openExit({
    socketPath: socket,
    log: () => {},
    reach: ({ allowHalfOpen }) => {
      chamadas += 1;
      if (chamadas === 1) throw new Error('sem ligação');
      return net.connect({ host: '127.0.0.1', port: destino.port, allowHalfOpen });
    },
  });
  t.after(close);
  assert.equal(await pedir(socket, `${PEDIDO}${N}${N}`), BAD_GATEWAY);
  assert.equal(await pedir(socket, `${PEDIDO}${N}${N}ola`, ''), `${OK}eco:ola`);
});

test('issue 171, parte C1, critério 3: quando o cliente some no meio de uma resposta, a ligação com o destino é fechada', async (t) => {
  const world = new World(t);
  let fechadas = 0;
  const server = net.createServer({ allowHalfOpen: true }, (socket) => {
    const falando = setInterval(() => socket.write('mais'), 10);
    socket.on('error', () => {});
    socket.on('close', () => {
      clearInterval(falando);
      fechadas += 1;
    });
  });
  const destinoPorta = await escutar(t, server);
  const socket = world.path('s');
  await abrirSaida(t, socket, destinoPorta);
  const conexao = conectar(socket);
  conexao.socket.write(`${PEDIDO}${N}${N}`);
  await conexao.respondeu;
  assert.equal(fechadas, 0);
  conexao.socket.destroy();
  await esperarAte(() => fechadas === 1);
});

// ---- Critério 4: fechar a saída encerra tudo e apaga o socket.

test('issue 171, parte C1, critério 4: fechar a saída encerra as três conexões, a do destino também, e apaga o socket', async (t) => {
  const world = new World(t);
  const destino = await abrirDestino(t);
  const socket = world.path('s');
  const saida = await abrirSaida(t, socket, destino.port);

  const calada = conectar(socket);
  const pelaMetade = conectar(socket);
  pelaMetade.socket.write('CONNECT opencode.ai:4');
  const ligada = conectar(socket);
  ligada.socket.write(`${PEDIDO}${N}${N}`);
  await ligada.respondeu;
  assert.equal(fs.existsSync(socket), true);

  const prazo = sleep(PRAZO).then(() => 'prazo' as const);
  const fechadas = Promise.all([calada.fechou, pelaMetade.fechou, ligada.fechou]).then(() => 'fecharam' as const);
  const fim = await Promise.race([Promise.all([saida.close(), fechadas]).then(() => 'fechou' as const), prazo]);
  assert.equal(fim, 'fechou');
  await esperarAte(() => destino.fechadas === 1);
  assert.equal(fs.existsSync(socket), false);
});

// ---- Critério 5: a ponte dá HTTPS_PROXY ao programa, e o resto como recebeu.

test('issue 171, parte C1, critério 5: o programa recebe argumento, ambiente e entrada, e a saída e a saída de erro saem separadas', async (t) => {
  const world = new World(t);
  const destino = await abrirDestino(t);
  const socket = world.path('s');
  await abrirSaida(t, socket, destino.port);
  const cliente = programa(
    world,
    'cliente.mjs',
    String.raw`import net from 'node:net';
const FIM = '\r\n\r\n';
let entrada = '';
for await (const parte of process.stdin.setEncoding('utf8')) entrada += parte;
process.stderr.write('aviso');
const { hostname, port } = new URL(process.env.HTTPS_PROXY);
const socket = net.connect({ host: hostname, port: Number(port), allowHalfOpen: true });
socket.setEncoding('utf8');
let recebido = '';
let mandou = false;
socket.write('CONNECT opencode.ai:443 HTTP/1.1' + FIM);
socket.on('data', (parte) => {
  recebido += parte;
  if (mandou || !recebido.includes(FIM)) return;
  mandou = true;
  socket.end(entrada);
});
socket.on('error', () => {});
socket.on('close', () => {
  const corpo = recebido.slice(recebido.indexOf(FIM) + FIM.length);
  process.stdout.write(JSON.stringify([process.argv.at(-1), hostname, process.env.MARCA, corpo]));
});
`,
  );
  const ponte = iniciarPonte(world, [socket, ...cliente, 'um dois'], { entrada: 'pela ponte', env: { MARCA: 'sim' } });
  assert.equal(await codigoDaPonte(ponte), 0);
  assert.deepEqual(JSON.parse(ponte.out()), ['um dois', '127.0.0.1', 'sim', 'eco:pela ponte']);
  assert.ok(ponte.err().includes('aviso'));
});

test('issue 171, parte C1, critério 5: a porta da ponte aceita em 127.0.0.1 e recusa em 127.0.0.2', async (t) => {
  const world = new World(t);
  const socket = world.path('nao-existe');
  const parado = programa(world, 'parado.mjs', "process.stdout.write(process.env.HTTPS_PROXY);\nprocess.stdin.resume();\nprocess.stdin.on('end', () => process.exit(0));\n");
  const ponte = iniciarPonte(world, [socket, ...parado]);
  await esperarAte(() => ponte.out().startsWith('http://'));
  const porta = Number(new URL(ponte.out().trim()).port);
  const tentar = (host: string): Promise<string> =>
    new Promise((resolve) => {
      const conexao = net.connect({ host, port: porta });
      conexao.once('connect', () => {
        conexao.destroy();
        resolve('ligou');
      });
      conexao.once('error', (erro: NodeJS.ErrnoException) => resolve(erro.code ?? erro.message));
    });
  assert.equal(await tentar('127.0.0.1'), 'ligou');
  assert.equal(await tentar('127.0.0.2'), 'ECONNREFUSED');
  ponte.child.stdin?.end();
  assert.equal(await codigoDaPonte(ponte), 0);
});

test('issue 171, parte C1, critério 5: o fim de cada lado passa pela ponte nos dois sentidos', async (t) => {
  const world = new World(t);
  const recebido: string[] = [];
  const server = net.createServer({ allowHalfOpen: true }, (socket) => {
    socket.on('error', () => {});
    socket.end('oi');
    socket.on('data', (parte: Buffer) => recebido.push(parte.toString('utf8')));
    socket.on('end', () => socket.end());
  });
  const destinoPorta = await escutar(t, server);
  const socket = world.path('s');
  await abrirSaida(t, socket, destinoPorta);
  const cliente = programa(
    world,
    'fim.mjs',
    String.raw`import net from 'node:net';
const { hostname, port } = new URL(process.env.HTTPS_PROXY);
const socket = net.connect({ host: hostname, port: Number(port), allowHalfOpen: true });
socket.setEncoding('utf8');
let texto = '';
socket.on('data', (parte) => { texto += parte; });
socket.on('end', () => socket.end('depois'));
socket.on('close', () => process.stdout.write(JSON.stringify(texto)));
socket.on('error', () => {});
socket.write('CONNECT opencode.ai:443 HTTP/1.1\r\n\r\n');
`,
  );
  const ponte = iniciarPonte(world, [socket, ...cliente]);
  assert.equal(await codigoDaPonte(ponte), 0);
  assert.equal(JSON.parse(ponte.out()), `${OK}oi`);
  await esperarAte(() => recebido.join('') === 'depois');
});

test('issue 171, parte C1, critério 5: uma cópia só do bridge.ts, sozinha numa pasta, roda: ele não importa nada de src/', async (t) => {
  const world = new World(t);
  const destino = await abrirDestino(t);
  const socket = world.path('s');
  await abrirSaida(t, socket, destino.port);
  const solo = world.path('solo');
  fs.mkdirSync(solo);
  fs.copyFileSync(BRIDGE, path.join(solo, 'bridge.ts'));
  const cliente = programa(world, 'ola.mjs', 'process.stdout.write(process.env.HTTPS_PROXY);\n');
  const ponte = iniciarPonte(world, [socket, ...cliente], { arquivo: path.join(solo, 'bridge.ts') });
  assert.equal(await codigoDaPonte(ponte), 0);
  assert.match(ponte.out(), /^http:\/\/127\.0\.0\.1:\d+$/);
});

// ---- Critério 6: a ponte termina com o código do programa, e não espera conexão aberta.

test('issue 171, parte C1, critério 6: a ponte termina com o código 0 ou 7 do programa, e 137 quando ele é morto', async (t) => {
  const world = new World(t);
  const socket = world.path('nao-existe');
  const codigos: number[] = [];
  for (const codigo of [
    programa(world, 'zero.mjs', 'process.exit(0);\n'),
    programa(world, 'sete.mjs', 'process.exit(7);\n'),
    programa(world, 'morto.mjs', "process.kill(process.pid, 'SIGKILL');\nsetTimeout(() => {}, 5000);\n"),
  ]) {
    codigos.push(await codigoDaPonte(iniciarPonte(world, [socket, ...codigo])));
  }
  assert.deepEqual(codigos, [0, 7, 137]);
});

test('issue 171, parte C1, critério 6: um programa que não abre sai com 127 e o motivo na saída de erro', async (t) => {
  const world = new World(t);
  const socket = world.path('nao-existe');
  const ausente = iniciarPonte(world, [socket, '/nao/existe']);
  assert.equal(await codigoDaPonte(ausente), 127);
  assert.ok(ausente.err().includes('não consegui abrir /nao/existe'));

  fs.writeFileSync(world.path('arquivo'), '');
  const dentroDeArquivo = iniciarPonte(world, [socket, world.path('arquivo', 'x')]);
  assert.equal(await codigoDaPonte(dentroDeArquivo), 127);
  assert.ok(dentroDeArquivo.err().includes('não consegui abrir'));
});

for (const sinal of ['SIGINT', 'SIGTERM'] as const) {
  test(`issue 171, parte C1, critério 6: ${sinal} na ponte chega ao programa, e a ponte só termina depois dele`, async (t) => {
    const world = new World(t);
    const socket = world.path('nao-existe');
    const programaParado = programa(
      world,
      `parado-${sinal}.mjs`,
      `process.on('${sinal}', () => { process.stdout.write('recebeu ${sinal}\\n'); setTimeout(() => process.exit(5), 200); });\nprocess.stdout.write('pronto\\n');\nsetTimeout(() => process.exit(9), 5000);\n`,
    );
    const ponte = iniciarPonte(world, [socket, ...programaParado]);
    await esperarAte(() => ponte.out().includes('pronto'));
    ponte.child.kill(sinal);
    assert.equal(await codigoDaPonte(ponte), 5);
    assert.ok(ponte.out().includes(`recebeu ${sinal}`));
  });
}

test('issue 171, parte C1, critério 6: um programa que termina com a conexão aberta, dos dois lados, não segura a ponte', async (t) => {
  const world = new World(t);
  const server = net.createServer((socket) => {
    socket.on('error', () => {});
  });
  const destinoPorta = await escutar(t, server);
  const socket = world.path('s');
  await abrirSaida(t, socket, destinoPorta);
  const cliente = programa(
    world,
    'aberto.mjs',
    String.raw`import net from 'node:net';
const { hostname, port } = new URL(process.env.HTTPS_PROXY);
const socket = net.connect({ host: hostname, port: Number(port) });
socket.on('error', () => {});
socket.on('data', () => process.exit(0));
socket.write('CONNECT opencode.ai:443 HTTP/1.1\r\n\r\n');
`,
  );
  assert.equal(await codigoDaPonte(iniciarPonte(world, [socket, ...cliente])), 0);
});

test('issue 171, parte C1, critério 6: um socket que não existe derruba só a conexão, e uma segunda ainda é aceita', async (t) => {
  const world = new World(t);
  const socket = world.path('nao-existe');
  const cliente = programa(
    world,
    'duas.mjs',
    String.raw`import net from 'node:net';
const { hostname, port } = new URL(process.env.HTTPS_PROXY);
let ligacoes = 0;
const uma = () => new Promise((resolve) => {
  const s = net.connect({ host: hostname, port: Number(port) });
  s.on('connect', () => { ligacoes += 1; });
  s.on('error', () => {});
  s.on('close', resolve);
});
await uma();
await uma();
process.stdout.write(String(ligacoes));
process.exit(7);
`,
  );
  const ponte = iniciarPonte(world, [socket, ...cliente]);
  assert.equal(await codigoDaPonte(ponte), 7);
  assert.equal(ponte.out(), '2');
});

test('issue 171, parte C1, critério 6: sem argumentos, a ponte sai com 2 e diz o uso', async (t) => {
  const world = new World(t);
  const ponte = iniciarPonte(world, []);
  assert.equal(await codigoDaPonte(ponte), 2);
  assert.ok(ponte.err().includes('uso: node src/bridge.ts <socket> <programa> [argumentos]'));
});
