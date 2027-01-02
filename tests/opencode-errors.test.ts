import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { type TestContext, test } from 'node:test';
import { serveCommands } from '../src/agent/commands.ts';
import { type Address, openExit } from '../src/agent/exit.ts';
import {
  beat, type CallStop, callEnd, emptyTurn, isStuck, opencodeArgs, readTurnLine, type Pulse, silencedTurn, startPulse, turnOutcome, type Turn,
} from '../src/agent/opencode.ts';
import { type CallResult, runOpencode } from '../src/agent/opencode-call.ts';
import { commandBox, findOnPath, opencodeBox, writeBoxFiles } from '../src/system/sandbox.ts';
import type { RoleRuntime } from '../src/run/runtime.ts';
import { AgentWorld, agent, RUNTIME } from './agents.ts';
import { assertState } from './proofs.ts';
import { approval } from './tickets.ts';
import { person, script, World } from './world.ts';

// Os testes de função e os de saída rodam em qualquer caixa. Os que abrem a caixa de verdade, com um opencode de mentira,
// pulam quando o `bwrap` desta máquina não cria o namespace. Para rodar tudo, numa máquina com bwrap:
// `npm run limitado -- node --test tests/opencode-errors.test.ts`. Os que abrem a caixa terminam em `(abre a caixa)`.
const REAL_BWRAP = findOnPath('bwrap');
const BWRAP_OK = REAL_BWRAP !== undefined && spawnSync(REAL_BWRAP, ['--unshare-all', '--ro-bind', '/', '/', 'true'], { encoding: 'utf8' }).status === 0;
const BWRAP_SKIP = BWRAP_OK ? false : 'o bwrap desta máquina não cria o namespace: este caso abre a caixa e não roda aqui';

const MODEL = 'opencode/deepseek-v4.1-flash-free';
const SILENCIO = 'o opencode.ai não respondeu em 10 minutos';
const COLOR = 'export const formatColor = () => "#0af";\n';
const EDIT_AND_DONE = `edit('src/color.ts', ${JSON.stringify(COLOR)}); await answer('done', { summary: 'troquei a cor' }); speak(0);`;

// ---- Eventos que a saída do opencode traz, escritos à mão.

const fala = (cost: number, sessionID = 'ses_a1') => ({ type: 'step_finish', sessionID, part: { cost } });
const FALA = fala(0);
const OUTRA = fala(0, 'ses_b2');
const TENTA = { type: 'retry', sessionID: 'ses_a1', attempt: 2, error: { type: 'provider.internal', message: 'boom do servidor', status: 500 } };
const usa = (tool: string, status = 'completed') => ({ type: 'tool_use', sessionID: 'ses_a1', part: { tool, state: { status, input: {}, error: 'x' } } });
const resposta = (summary: string) => ({
  type: 'tool_use', sessionID: 'ses_a1', part: { tool: 'ovenbird_answer', state: { status: 'completed', input: { answer: { verdict: 'done', summary } } } },
});
const ERRO = (type: string, message = 'x') => ({ type: 'error', sessionID: 'ses_a1', error: { type, message } });

/** O resumo de um trecho, como `readTurnLine` o faz linha por linha. */
function trecho(eventos: unknown[]): Turn {
  const turn = emptyTurn();
  for (const evento of eventos) readTurnLine(turn, JSON.stringify(evento));
  return turn;
}

/** O desfecho de `turnOutcome`, como um registro para ler `reason`, `detail` ou `kind`. */
const desfecho = (turn: Turn, stop?: CallStop, listed = true): Record<string, unknown> =>
  turnOutcome({ turn, listed, stop, model: 'opencode/m', run: 'r', problem: 'p' }) as unknown as Record<string, unknown>;

/** O motivo e o detalhe de um silêncio, com os eventos que vieram antes dele. */
const silencio = (...eventos: unknown[]): unknown[] => {
  const outcome = desfecho(trecho(eventos), 'provider_silent');
  return [outcome.reason, outcome.detail];
};

// ---- Critério 1: o passo que não avança encerra aos 10 minutos. Os números dos testes são os da spec, não os do código.

type Passo = { at: number; le?: unknown[]; ouviu?: number };

/** O que `isStuck` diz em cada volta de uma chamada simulada: `le` são os eventos lidos nela, `ouviu` a hora do último byte. */
function preso(passos: Passo[]): boolean[] {
  const turn = emptyTurn();
  let pulse: Pulse = startPulse();
  return passos.map(({ at, le = [], ouviu = -Infinity }) => {
    for (const evento of le) readTurnLine(turn, JSON.stringify(evento));
    pulse = beat(pulse, { turn, at, heard: ouviu });
    return isStuck(pulse, at);
  });
}

test('issue 171, parte H, critério 1: sem avanço, 599 s continuam e 600 s encerram, contando da abertura', () => {
  assert.deepEqual(preso([{ at: 599 }, { at: 600 }]), [false, true]);
});

test('issue 171, parte H, critério 1: um evento que não é retry avança: de 100 s, 699 continua e 700 encerra', () => {
  assert.deepEqual(preso([{ at: 100, le: [FALA] }, { at: 699 }, { at: 700 }]), [false, false, true]);
});

test('issue 171, parte H, critério 1: bytes do provedor seguram até 1489 s, e 1490 s encerra', () => {
  assert.deepEqual(preso([{ at: 890, ouviu: 890 }, { at: 1489 }, { at: 1490 }]), [false, false, true]);
});

test('issue 171, parte H, critério 1: um heard que volta a -Infinity não apaga o avanço anterior', () => {
  assert.deepEqual(preso([{ at: 100, ouviu: 100 }, { at: 101, ouviu: -Infinity }, { at: 699 }, { at: 700 }]), [false, false, false, true]);
});

test('issue 171, parte H, critério 1: um comando rodando segura por mais de 600 s, e o tempo conta do fim dele', () => {
  const rodando = [0, 300, 600, 900].map((at) => ({ at, ouviu: at }));
  assert.deepEqual(preso([...rodando, { at: 1200 }, { at: 1499 }, { at: 1500 }]), [false, false, false, false, false, false, true]);
});

test('issue 171, parte H, critério 1: beat não muda o estado que recebe, e copia os números do resumo', () => {
  const turn = trecho([FALA]);
  const antes = Object.freeze(startPulse());
  const depois = beat(antes, { turn, at: 5, heard: 5 });
  assert.deepEqual(antes, { others: 0, retries: 0, movedAt: 0 });
  assert.equal(depois.others, 1);
  readTurnLine(turn, JSON.stringify(FALA));
  assert.equal(depois.others, 1, 'o estado copia o número, e não guarda o resumo');
  assert.equal(turn.others, 2);
});

test('issue 171, parte H, critério 1: o terceiro argumento de isStuck troca o limite', () => {
  assert.equal(isStuck(startPulse(), 10), false);
  assert.equal(isStuck(startPulse(), 10, 10), true);
});

// ---- Critério 2: a sequência de `retry` encerra no primeiro `retry` 600 s depois do primeiro dela.

test('issue 171, parte H, critério 2: com bytes em toda volta, retry em 10 e 609 não encerra, sem retry em 610 não, e o de 615 encerra', () => {
  assert.deepEqual(preso([
    { at: 10, le: [TENTA], ouviu: 10 }, { at: 609, le: [TENTA], ouviu: 609 }, { at: 610, ouviu: 610 }, { at: 615, le: [TENTA], ouviu: 615 },
  ]), [false, false, false, true]);
});

test('issue 171, parte H, critério 2: em outra sequência, o retry em exatos 610 s encerra', () => {
  assert.deepEqual(preso([{ at: 10, le: [TENTA], ouviu: 10 }, { at: 609, le: [TENTA], ouviu: 609 }, { at: 610, le: [TENTA], ouviu: 610 }]), [false, false, true]);
});

test('issue 171, parte H, critério 2: sem bytes, o critério 1 encerra durante a sequência de retry', () => {
  assert.deepEqual(preso([{ at: 0, le: [TENTA] }, { at: 300, le: [TENTA] }, { at: 600 }]), [false, false, true]);
});

test('issue 171, parte H, critério 2: um evento que não é retry acaba a sequência, e a seguinte conta do primeiro dela', () => {
  assert.deepEqual(preso([
    { at: 0, le: [TENTA] },
    { at: 100, le: [FALA], ouviu: 100 },
    { at: 200, le: [TENTA], ouviu: 200 },
    { at: 799, le: [TENTA], ouviu: 799 },
    { at: 800, le: [TENTA], ouviu: 800 },
  ]), [false, false, false, false, true]);
});

test('issue 171, parte H, critério 2: depois de um retry, com bytes e sem outro retry, não encerra', () => {
  assert.deepEqual(preso([
    { at: 10, le: [TENTA], ouviu: 10 }, { at: 500, ouviu: 500 }, { at: 1000, ouviu: 1000 }, { at: 1299, ouviu: 1299 },
  ]), [false, false, false, false]);
});

test('issue 171, parte H, critério 2: retry, evento e retry numa leitura só começam a sequência nessa leitura', () => {
  assert.deepEqual(preso([
    { at: 100, le: [TENTA, FALA, TENTA], ouviu: 100 }, { at: 699, le: [TENTA], ouviu: 699 }, { at: 700, le: [TENTA], ouviu: 700 },
  ]), [false, false, true]);
});

test('issue 171, parte H, critério 2: retry, evento e retry numa leitura só acabam a sequência que já corria', () => {
  assert.deepEqual(preso([
    { at: 10, le: [TENTA], ouviu: 10 }, { at: 500, le: [TENTA, FALA, TENTA], ouviu: 500 }, { at: 1099, le: [TENTA], ouviu: 1099 }, { at: 1100, le: [TENTA], ouviu: 1100 },
  ]), [false, false, false, true]);
});

test('issue 171, parte H, critério 2: dois retry iguais contam como dois', () => {
  const turn = trecho([TENTA, TENTA]);
  assert.equal(turn.retries, 2);
  assert.equal(beat(startPulse(), { turn, at: 0, heard: -Infinity }).retries, 2);
});

test('issue 171, parte H, critério 2: com bytes no meio, dois retry a 600 s um do outro encerram no segundo', () => {
  assert.deepEqual(preso([{ at: 0, le: [TENTA], ouviu: 0 }, { at: 300, ouviu: 300 }, { at: 600, le: [TENTA], ouviu: 600 }]), [false, false, true]);
});

// ---- Critério 3: o motivo, a ordem das paradas e o que vale depois do sinal.

test('issue 171, parte H, critério 3: sem retry, o silêncio diz só o tempo', () => {
  assert.deepEqual(silencio(), ['agent_unavailable', SILENCIO]);
});

test('issue 171, parte H, critério 3: com retry na sequência, o motivo do último vem depois dos dois pontos', () => {
  assert.deepEqual(silencio(FALA, TENTA), ['agent_unavailable', `${SILENCIO}: provider.internal: boom do servidor`]);
});

test('issue 171, parte H, critério 3: com a sequência acabada por um evento, o silêncio volta a dizer só o tempo', () => {
  assert.deepEqual(silencio(TENTA, FALA), ['agent_unavailable', SILENCIO]);
});

test('issue 171, parte H, critério 3: um retry sem error diz sem tipo e sem mensagem', () => {
  assert.deepEqual(silencio({ type: 'retry', sessionID: 'ses_a1', attempt: 1 }), ['agent_unavailable', `${SILENCIO}: sem tipo: sem mensagem`]);
});

test('issue 171, parte H, critério 3: quebra de linha no tipo e na mensagem vira espaço, numa linha só', () => {
  const [, detail] = silencio({ type: 'retry', sessionID: 'ses_a1', error: { type: 'provider.x\ny', message: 'a\nb' } });
  assert.ok(typeof detail === 'string' && !detail.includes('\n'), 'o motivo não pode ter quebra de linha');
  assert.ok(String(detail).startsWith(`${SILENCIO}: provider.x`));
});

test('issue 171, parte H, critério 3: a mensagem de 1000 caracteres vai inteira, e a de 1001 é cortada em 1000', () => {
  const dito = (message: string) => silencio({ type: 'retry', sessionID: 'ses_a1', error: { type: 'provider.internal', message } })[1];
  assert.equal(dito('x'.repeat(1000)), `${SILENCIO}: provider.internal: ${'x'.repeat(1000)}`);
  assert.equal(dito('x'.repeat(1001)), `${SILENCIO}: provider.internal: ${'x'.repeat(1000)}`);
});

test('issue 171, parte H, critério 3: uma resposta aceita vence o silêncio, mesmo com retry', () => {
  assert.equal(desfecho(trecho([resposta('feito')]), 'provider_silent').verdict, 'done');
  assert.equal(desfecho(trecho([TENTA, resposta('feito')]), 'provider_silent').verdict, 'done');
});

test('issue 171, parte H, critério 3: uma ferramenta indevida, uma troca de conversa e uma fala sem a lista dão agent_broken', () => {
  assert.equal(desfecho(trecho([usa('bash')]), 'provider_silent').reason, 'agent_broken');
  assert.equal(desfecho(trecho([FALA, OUTRA]), 'provider_silent').reason, 'agent_broken');
  assert.equal(desfecho(trecho([FALA]), 'provider_silent', false).reason, 'agent_broken');
});

test('issue 171, parte H, critério 3: um provider.free-limit com a hora e a espera pausa em free_limit, com a hora de volta', () => {
  const turn = trecho([{ type: 'error', sessionID: 'ses_a1', timestamp: 1767225600000, error: { type: 'provider.free-limit', message: 'cota', retryAfterMs: 3600000 } }]);
  assert.deepEqual(desfecho(turn, 'provider_silent'), {
    kind: 'paused', reason: 'free_limit', detail: 'a cota gratuita do opencode acabou', resets_at: '2026-01-01T01:00:00.000Z',
  });
});

test('issue 171, parte H, critério 3: um error seguido de step_finish volta ao silêncio', () => {
  assert.deepEqual(silencio(ERRO('provider.x'), FALA), ['agent_unavailable', SILENCIO]);
});

test('issue 171, parte H, critério 3: com stuck, o cancelamento, o desvio e a resposta vêm antes do silêncio', () => {
  const fim = (turn: Turn, troca: { listed?: boolean; cancelled?: boolean; limit?: number; stuck?: boolean } = {}) =>
    callEnd({ turn, listed: true, cancelled: false, seconds: 700, limit: 9999, stuck: true, ...troca });
  assert.equal(fim(trecho([]), { cancelled: true }), 'cancelled');
  assert.equal(fim(trecho([usa('bash')])), 'broken');
  assert.equal(fim(trecho([FALA]), { listed: false }), 'broken');
  assert.equal(fim(trecho([FALA, OUTRA])), 'broken');
  assert.equal(fim(trecho([resposta('feito')])), 'answered');
});

test('issue 171, parte H, critério 3: o silêncio vem antes do tempo, e sem silêncio o tempo encerra', () => {
  const fim = (troca: { stuck: boolean; limit: number }) => callEnd({ turn: emptyTurn(), listed: true, cancelled: false, seconds: 700, ...troca });
  assert.equal(fim({ stuck: true, limit: 600 }), 'provider_silent');
  assert.equal(fim({ stuck: false, limit: 600 }), 'time_limit');
});

test('issue 171, parte H, critério 3: depois do sinal, step_finish, error, retry e bash não mudam o motivo, e o custo de depois conta', () => {
  const then = trecho([TENTA]);
  const end = trecho([TENTA, fala(0.5), ERRO('provider.x'), { ...TENTA, error: { type: 'provider.outro', message: 'depois' } }, usa('bash')]);
  const silenced = silencedTurn(end, then);
  assert.equal(desfecho(silenced, 'provider_silent').detail, `${SILENCIO}: provider.internal: boom do servidor`);
  assert.equal(silenced.usd, 0.5, 'o custo de depois é somado');
  const cota = ERRO('provider.free-limit');
  assert.equal(desfecho(silencedTurn(trecho([cota, FALA]), trecho([cota])), 'provider_silent').reason, 'free_limit', 'uma fala depois do sinal não apaga o error já escrito');
});

test('issue 171, parte H, critério 3: um retry escrito só depois do sinal não vira o motivo', () => {
  assert.equal(desfecho(silencedTurn(trecho([FALA, TENTA]), trecho([FALA])), 'provider_silent').detail, SILENCIO);
});

test('issue 171, parte H, critério 3: depois do sinal, uma troca de conversa não vira desvio', () => {
  const silenced = silencedTurn(trecho([FALA, OUTRA]), trecho([]));
  assert.equal(desfecho(silenced, 'provider_silent', true).detail, SILENCIO);
});

test('issue 171, parte H, critério 3: depois do sinal, uma resposta aceita vale', () => {
  const silenced = silencedTurn(trecho([TENTA, resposta('tarde')]), trecho([TENTA]));
  assert.equal(desfecho(silenced, 'provider_silent').verdict, 'done');
});

test('issue 171, parte H, critério 3: depois do sinal, um desvio não derruba a resposta aceita', () => {
  const then = trecho([TENTA]);
  const fins = [
    trecho([TENTA, usa('bash'), resposta('tarde')]),
    trecho([TENTA, resposta('tarde'), usa('bash')]),
    trecho([TENTA, resposta('tarde'), OUTRA]),
  ];
  for (const fim of fins) assert.equal(desfecho(silencedTurn(fim, then), 'provider_silent').verdict, 'done');
});

test('issue 171, parte H, critério 3: silencedTurn não muda os resumos que recebe', () => {
  const end = trecho([TENTA, usa('bash')]);
  const then = trecho([TENTA]);
  const antes = [JSON.stringify(end), JSON.stringify(then)];
  silencedTurn(end, then);
  assert.deepEqual([JSON.stringify(end), JSON.stringify(then)], antes);
});

// ---- Critério 1, na saída: o que conta como avanço do provedor. A saída é a de verdade, com um destino local.

const espera = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Um destino local, que guarda as conexões e manda os bytes de `ms` em `ms` se o teste pedir. */
async function destino(t: TestContext, ms?: number): Promise<{ port: number; conexoes: net.Socket[] }> {
  const conexoes: net.Socket[] = [];
  const server = net.createServer({ allowHalfOpen: true }, (socket) => {
    socket.on('error', () => {});
    conexoes.push(socket);
    if (ms !== undefined) {
      const fala = setInterval(() => socket.write('.'), ms);
      socket.on('close', () => clearInterval(fala));
    }
  });
  t.after(() => {
    for (const socket of conexoes) socket.destroy();
    server.close();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  return { port: (server.address() as net.AddressInfo).port, conexoes };
}

/** A saída ligada a um destino, no socket que o teste escolhe. Ela fecha no fim do teste. */
async function saidaPara(t: TestContext, socketPath: string, porta: number): Promise<{ socketPath: string; heardAt: () => number }> {
  const exit = await openExit({
    socketPath,
    log: () => {},
    reach: (to: Address) => net.connect({ host: '127.0.0.1', port: porta, allowHalfOpen: to.allowHalfOpen }),
  });
  t.after(() => exit.close());
  return { socketPath, heardAt: exit.heardAt };
}

/** Um cliente da saída: manda o pedido e devolve a primeira linha da resposta, com a conexão aberta. */
function pedir(t: TestContext, socketPath: string, pedido: string): Promise<{ socket: net.Socket; primeira: string }> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(socketPath);
    t.after(() => {
      socket.destroy();
    });
    socket.once('error', reject);
    socket.once('connect', () => socket.write(`${pedido}\r\n\r\n`));
    socket.once('data', (parte: Buffer) => resolve({ socket, primeira: parte.toString('utf8').split('\r\n')[0]! }));
  });
}

test('issue 171, parte H, critério 1: a saída anota o último byte do provedor, e não conta o que o programa manda nem a resposta da própria saída', async (t) => {
  const world = new World(t);
  const d = await destino(t);
  const { socketPath, heardAt } = await saidaPara(t, world.path('saida.sock'), d.port);
  assert.equal(heardAt(), -Infinity);
  const { socket, primeira } = await pedir(t, socketPath, 'CONNECT opencode.ai:443 HTTP/1.1');
  assert.equal(primeira, 'HTTP/1.1 200 Connection Established');
  await espera(50);
  assert.equal(heardAt(), -Infinity, 'a resposta 200 não vem do provedor');
  socket.write('o programa manda isto');
  await espera(100);
  assert.equal(heardAt(), -Infinity, 'o que o programa manda não é avanço');
  await espera(50);
  d.conexoes[0]!.write('resposta');
  await espera(100);
  const primeiro = heardAt();
  assert.ok(primeiro > -Infinity, 'um byte do provedor conta');
  await espera(50);
  d.conexoes[0]!.write('mais');
  await espera(100);
  assert.ok(heardAt() > primeiro, 'o byte seguinte é mais tarde');
});

test('issue 171, parte H, critério 1: um pedido recusado com 403 não conta como avanço', async (t) => {
  const world = new World(t);
  const d = await destino(t);
  const { socketPath, heardAt } = await saidaPara(t, world.path('saida.sock'), d.port);
  const { primeira } = await pedir(t, socketPath, 'CONNECT outro.com:443 HTTP/1.1');
  assert.equal(primeira, 'HTTP/1.1 403 Forbidden');
  await espera(50);
  assert.equal(heardAt(), -Infinity);
});

test('issue 171, parte H, critério 1: um destino que não existe responde 502, e não conta como avanço', async (t) => {
  const world = new World(t);
  const morta = net.createServer();
  await new Promise<void>((resolve) => morta.listen(0, '127.0.0.1', () => resolve()));
  const porta = (morta.address() as net.AddressInfo).port;
  await new Promise<void>((resolve) => morta.close(() => resolve()));
  const { socketPath, heardAt } = await saidaPara(t, world.path('saida.sock'), porta);
  const { primeira } = await pedir(t, socketPath, 'CONNECT opencode.ai:443 HTTP/1.1');
  assert.equal(primeira, 'HTTP/1.1 502 Bad Gateway');
  await espera(50);
  assert.equal(heardAt(), -Infinity);
});

// ---- Chamadas que abrem a caixa, com um opencode de mentira. Os de função acima não abrem nada.

/** Tudo o que cada teste de caixa usa: o mundo, a caixa, o programa, e onde a saída e o log vão. */
type Ambiente = { world: World; boxDir: string; copia: string; data: string; program: string; exit: string; socket: string; trava: string; saida: string; log: string };

/** Um mundo com a caixa do opencode montada, e os sockets e a trava vazios. */
function preparar(t: TestContext): Ambiente {
  const world = new World(t).uncached();
  const boxDir = world.path('caixa');
  writeBoxFiles(boxDir);
  const copia = world.path('copia');
  fs.mkdirSync(copia);
  fs.writeFileSync(path.join(copia, 'package.json'), '{}\n');
  fs.writeFileSync(path.join(copia, '.git'), 'gitdir: /nenhum\n');
  const data = world.path('dados');
  fs.mkdirSync(data);
  const program = world.path('programa/opencode');
  fs.mkdirSync(path.dirname(program));
  for (const vazio of ['exit.sock', 'run.sock', 'trava']) fs.writeFileSync(world.path(vazio), '');
  return {
    world, boxDir, copia, data, program, exit: world.path('exit.sock'), socket: world.path('run.sock'), trava: world.path('trava'),
    saida: world.path('saida'), log: world.path('log'),
  };
}

/**
 * O começo do opencode de mentira, em CommonJS: registra o SIGINT, acrescenta uma linha em `sinais` a cada um, e
 * grava os argumentos e o pedido. Por padrão sai com 130 no sinal; o roteiro pode trocar `aoSinal`.
 */
const COMECO = `const fs = require('node:fs');
const dados = '/home/agent/.local/share/opencode';
let aoSinal = () => process.exit(130);
process.on('SIGINT', () => { fs.appendFileSync(dados + '/sinais', 'SIGINT\\n'); aoSinal(); });
const diz = (evento) => fs.writeSync(1, JSON.stringify(evento) + '\\n');
const dorme = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
(async () => {
  const partes = [];
  for await (const parte of process.stdin) partes.push(parte);
  fs.writeFileSync(dados + '/argumentos', JSON.stringify(process.argv.slice(2)));
  fs.writeFileSync(dados + '/pedido', Buffer.concat(partes));
`;

/** Escreve o opencode de mentira: o começo comum, o roteiro, e o executável. */
function programa(a: Ambiente, roteiro: string): void {
  fs.writeFileSync(a.program, `#!/usr/bin/env node\n${COMECO}${roteiro}\n})();\n`);
  fs.chmodSync(a.program, 0o755);
}

/** Os argumentos da caixa do opencode, com o programa de mentira. */
function caixa(a: Ambiente): string[] {
  return opencodeBox({ boxDir: a.boxDir, program: a.program, data: a.data, exit: a.exit, socket: a.socket, work: { dir: a.copia, locked: ['package.json'] } });
}

type Opcoes = { seconds?: number; isCancelled?: () => boolean; listed?: () => boolean; heardAt?: () => number; silentSeconds?: number };

/** Uma chamada do opencode: conversa nova, 60 s, sem cancelamento, a lista pedida, e nenhum byte do provedor, salvo se o teste diz. */
function chamar(a: Ambiente, opcoes: Opcoes = {}): Promise<CallResult> {
  return runOpencode({
    box: caixa(a), args: opencodeArgs({ model: 'opencode/m' }), prompt: 'Diga oi.\n', streamPath: a.saida, logPath: a.log, lockPath: a.trava,
    cwd: a.world.home, seconds: 60, isCancelled: () => false, listed: () => true, heardAt: () => -Infinity, ...opcoes,
  });
}

/** O texto de um arquivo da pasta de dados do programa, ou `undefined` se ele não existe. */
const lido = (a: Ambiente, arquivo: string): string | undefined => (fs.existsSync(path.join(a.data, arquivo)) ? fs.readFileSync(path.join(a.data, arquivo), 'utf8') : undefined);
/** As linhas de `sinais`: uma por SIGINT que o programa recebeu. */
const sinais = (a: Ambiente): string[] => (lido(a, 'sinais') ?? '').split('\n').filter((linha) => linha !== '');

/** O programa que fala com o destino pela saída, pelo `HTTPS_PROXY` da caixa, e depois o roteiro. */
const CONECTA = `const net = process.getBuiltinModule('node:net');
const proxy = new URL(process.env.HTTPS_PROXY);
const conexao = net.connect(Number(proxy.port), proxy.hostname, () => conexao.write('CONNECT opencode.ai:443 HTTP/1.1\\r\\n\\r\\n'));
conexao.on('data', () => {});
`;
const RESPOSTA = (summary: string) => `diz(${JSON.stringify(resposta(summary))});`;
const TENTA_TEXTO = JSON.stringify(TENTA);
const ERRO_COTA = JSON.stringify({ type: 'error', sessionID: 'ses_a1', timestamp: 1767225600000, error: { type: 'provider.free-limit', message: 'cota', retryAfterMs: 3600000 } });

test('issue 171, parte H, critério 1: calado, a chamada encerra com provider_silent, e nenhum processo da caixa fica vivo (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const a = preparar(t);
  programa(a, 'await dorme(60000);');
  const r = await chamar(a, { silentSeconds: 1.5 });
  assert.equal(r.stop, 'provider_silent');
  assert.deepEqual(desfecho(r.turn, r.stop, r.listed), { kind: 'failed', reason: 'agent_unavailable', detail: SILENCIO });
  assert.deepEqual(a.world.boxed(), []);
});

test('issue 171, parte H, critério 1: com o destino mandando um byte a cada 100 ms por mais que o dobro do limite, a chamada não encerra (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const a = preparar(t);
  const d = await destino(t, 100);
  const exit = await saidaPara(t, a.exit, d.port);
  programa(a, `${CONECTA}await dorme(4000);\n${RESPOSTA('feito')}`);
  const r = await chamar(a, { silentSeconds: 1.5, heardAt: () => exit.heardAt() });
  assert.equal(r.stop, undefined);
  assert.equal(desfecho(r.turn, r.stop, r.listed).verdict, 'done');
});

test('issue 171, parte H, critério 1: o programa manda bytes a um destino mudo, e a chamada encerra com provider_silent (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const a = preparar(t);
  const d = await destino(t);
  const exit = await saidaPara(t, a.exit, d.port);
  programa(a, `${CONECTA}setInterval(() => conexao.write('x'), 100);\nawait dorme(60000);`);
  const r = await chamar(a, { silentSeconds: 1.5, heardAt: () => exit.heardAt() });
  assert.equal(r.stop, 'provider_silent');
});

test('issue 171, parte H, critério 1: um byte de antes da chamada não a segura: o silêncio encerra antes do tempo (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const a = preparar(t);
  const d = await destino(t);
  const exit = await saidaPara(t, a.exit, d.port);
  await pedir(t, a.exit, 'CONNECT opencode.ai:443 HTTP/1.1');
  await espera(1000);
  d.conexoes[0]!.write('.');
  await espera(100);
  assert.ok(exit.heardAt() > -Infinity, 'o byte chegou');
  programa(a, 'await dorme(60000);');
  // O tempo da chamada acaba logo depois do silêncio: contar a hora do byte a partir de outro começo daria time_limit.
  const r = await chamar(a, { silentSeconds: 0.5, seconds: 1, heardAt: () => exit.heardAt() });
  assert.equal(r.stop, 'provider_silent');
});

test('issue 171, parte H, critério 1: dois comandos do agente rodando juntos, com limite de 1.5 s, não encerram a chamada (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const a = preparar(t);
  const d = await destino(t);
  const exit = await saidaPara(t, a.exit, d.port);
  const commands = await serveCommands({
    socketPath: a.socket, logPath: a.world.path('comandos.log'), lockPath: a.trava,
    box: () => commandBox({ boxDir: a.boxDir, work: { dir: a.copia, locked: [] } }), seconds: 60,
  });
  const fonte = fs.readFileSync(path.join(import.meta.dirname, 'fake-opencode.mjs'), 'utf8');
  const roteiro = "const textos = await Promise.all([run('sleep 1.8'), run('sleep 1.8')]); keep('comandos', JSON.stringify(textos)); speak(0);";
  fs.writeFileSync(a.program, fonte.replace('const SCRIPT = [];', () => `const SCRIPT = ${JSON.stringify([roteiro])};`), { mode: 0o755 });
  try {
    const r = await chamar(a, { silentSeconds: 1.5, heardAt: () => Math.max(exit.heardAt(), commands.activeAt()) });
    assert.equal(r.stop, undefined, 'comando rodando não é silêncio');
    const textos = JSON.parse(lido(a, 'comandos') ?? '[]') as string[];
    assert.equal(textos.length, 2, 'os dois comandos rodaram e devolveram texto');
    assert.ok(textos.every((texto) => texto.startsWith('código de saída: 0')), textos.join(' | '));
  } finally {
    await commands.close();
  }
});

test('issue 171, parte H, critério 2: retry a cada 300 ms, com bytes a cada 100 ms, encerra com o motivo do último (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const a = preparar(t);
  const d = await destino(t, 100);
  const exit = await saidaPara(t, a.exit, d.port);
  programa(a, `${CONECTA}for (let i = 0; i < 30; i++) { diz(${TENTA_TEXTO}); await dorme(300); }`);
  const r = await chamar(a, { silentSeconds: 1.5, heardAt: () => exit.heardAt() });
  assert.equal(r.stop, 'provider_silent');
  assert.deepEqual(desfecho(r.turn, r.stop, r.listed).detail, `${SILENCIO}: provider.internal: boom do servidor`);
});

test('issue 171, parte H, critério 2: só retry, sem bytes, também encerra com o motivo (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const a = preparar(t);
  programa(a, `for (let i = 0; i < 30; i++) { diz(${TENTA_TEXTO}); await dorme(300); }`);
  const r = await chamar(a, { silentSeconds: 1.5 });
  assert.equal(r.stop, 'provider_silent');
  assert.deepEqual(desfecho(r.turn, r.stop, r.listed).detail, `${SILENCIO}: provider.internal: boom do servidor`);
});

test('issue 171, parte H, critério 3: um provider.free-limit num programa que fica aberto pausa em free_limit, com a hora (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const a = preparar(t);
  programa(a, `diz(${ERRO_COTA});\nawait dorme(60000);`);
  const r = await chamar(a, { silentSeconds: 1.5 });
  assert.equal(r.stop, 'provider_silent');
  assert.deepEqual(desfecho(r.turn, r.stop, r.listed), {
    kind: 'paused', reason: 'free_limit', detail: 'a cota gratuita do opencode acabou', resets_at: '2026-01-01T01:00:00.000Z',
  });
});

test('issue 171, parte H, critério 3: um cancelamento pedido depois do sinal do silêncio dá cancelled (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const a = preparar(t);
  programa(a, 'aoSinal = () => {};\nawait dorme(60000);');
  const r = await chamar(a, { silentSeconds: 1.5, isCancelled: () => sinais(a).length > 0 });
  assert.equal(r.stop, 'cancelled');
  assert.equal(desfecho(r.turn, r.stop, r.listed).kind, 'cancelled');
});

test('issue 171, parte H, critério 3: no sinal do silêncio, fala, erro e bash escritos antes de sair não mudam o motivo, e o gasto traz 0.25 (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const a = preparar(t);
  programa(a, `aoSinal = () => { diz(${JSON.stringify(fala(0.25))}); diz(${JSON.stringify(ERRO('session.outro'))}); diz(${JSON.stringify(usa('bash'))}); process.exit(0); };\ndiz(${TENTA_TEXTO});\nawait dorme(60000);`);
  const r = await chamar(a, { silentSeconds: 1.5 });
  assert.equal(r.stop, 'provider_silent');
  assert.equal(r.turn.usd, 0.25);
  assert.deepEqual(desfecho(r.turn, r.stop, r.listed), { kind: 'failed', reason: 'agent_unavailable', detail: `${SILENCIO}: provider.internal: boom do servidor` });
});

test('issue 171, parte H, critério 3: com o roteiro sem lista, uma fala no sinal não vira agent_broken (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const a = preparar(t);
  programa(a, `aoSinal = () => { diz(${JSON.stringify(FALA)}); process.exit(0); };\nawait dorme(60000);`);
  const r = await chamar(a, { silentSeconds: 1.5, listed: () => false });
  assert.equal(r.listed, true);
  assert.deepEqual(desfecho(r.turn, r.stop, r.listed), { kind: 'failed', reason: 'agent_unavailable', detail: SILENCIO });
});

test('issue 171, parte H, critério 3: no sinal do silêncio, uma resposta aceita escrita depois vale: o desfecho é done (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const a = preparar(t);
  programa(a, `aoSinal = () => { diz(${JSON.stringify(usa('bash'))}); ${RESPOSTA('tarde')} diz(${JSON.stringify(OUTRA)}); process.exit(0); };\nawait dorme(60000);`);
  const r = await chamar(a, { silentSeconds: 1.5 });
  assert.equal(r.stop, 'provider_silent');
  assert.equal(desfecho(r.turn, r.stop, r.listed).verdict, 'done');
});

// ---- Critério 4: o que a pessoa lê quando o opencode termina com erro, por `ovenbird run`.

type Ev = Record<string, any>;
const eventsOf = (world: AgentWorld, id: string): Ev[] => world.events(id) as unknown as Ev[];
const implementFailure = (world: AgentWorld, id: string): Ev | undefined =>
  eventsOf(world, id).find((event) => event.type === 'failed' && event.step === 'implement');
/** As visitas do opencode de mentira: uma pasta com um `.json` por chamada. */
const visitas = (world: AgentWorld, id: string): number => {
  const dir = world.runPath(id, 'opencode', 'seen');
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter((name) => name.endsWith('.json')).length : 0;
};

/** O opencode de mentira: o roteiro entra no lugar da lista vazia de `fake-opencode.mjs`. */
function fakeOpencode(world: AgentWorld, lines: string[]): void {
  const source = fs.readFileSync(path.join(import.meta.dirname, 'fake-opencode.mjs'), 'utf8');
  const file = world.path('bin/opencode');
  fs.rmSync(file, { force: true });
  fs.writeFileSync(file, source.replace('const SCRIPT = [];', () => `const SCRIPT = ${JSON.stringify(lines)};`).replace('const MODELS = [];', () => `const MODELS = ${JSON.stringify([MODEL])};`), { mode: 0o755 });
}

const OC = (model: string): RoleRuntime => ({ program: 'opencode', model });

/** Um mundo em que só o implementador escreve, e ele é o opencode de mentira com o roteiro dado. */
function soloWorld(t: TestContext, lines: string[]): AgentWorld {
  const world = new AgentWorld(t, {
    runtime: { ...RUNTIME, roles: { implementer: OC(MODEL) }, limits: { usd: RUNTIME.limits.usd, minutes: RUNTIME.limits.minutes } },
    steps: {
      approve: approval({ approved: 'implement' }),
      implement: agent('implementer', { done: 'prove', contradiction: 'ask', blocked: 'ask', no_change: 'ask', exhausted: 'ask' }, { max_visits: 3 }),
      prove: script('prove', { passed: 'delivered', failed: 'ask' }),
      ask: person({ continue: 'implement', change_ticket: 'approve', cancel: 'cancelled' }),
    },
    project: {},
  });
  fakeOpencode(world, lines);
  return world;
}

/** O erro que o programa escreve e sai com 1; com `resume`, a segunda visita edita e responde, e a execução entrega. */
async function falhaEResume(t: TestContext, erro: string): Promise<{ world: AgentWorld; id: string; status: Record<string, any> }> {
  const world = soloWorld(t, [erro, EDIT_AND_DONE]);
  const id = await world.approved();
  const status = (await world.settled(id)) as unknown as Record<string, any>;
  return { world, id, status };
}

test('issue 171, parte H, critério 4: provider.no-route vira agent_unavailable com o modelo, e o resume tenta de novo (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const { world, id, status } = await falhaEResume(t, "speak(0.25); fail({ type: 'provider.no-route', message: 'sem rota' }); process.exit(1);");
  assertState(status, 'failed', 'agent_unavailable', 'implement');
  assert.equal(status.detail, `o opencode não oferece mais ${MODEL}; troque o model do implementer em claude.json e rode o ticket de novo: esta execução segue com o modelo que tinha`);
  assert.equal((implementFailure(world, id)?.usage as Ev).usd, 0.25);
  assert.equal(world.cli('resume', id).code, 0);
  const done = (await world.settled(id)) as unknown as Record<string, any>;
  assertState(done, 'delivered');
  assert.equal(visitas(world, id), 2, 'o opencode foi chamado duas vezes');
  assert.equal(done.usage.usd, 0.25, 'o gasto da primeira visita continua no status');
});

test('issue 171, parte H, critério 4: provider.auth vira agent_unavailable com o id da execução, e o resume tenta de novo (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const { world, id, status } = await falhaEResume(t, "speak(0.25); fail({ type: 'provider.auth', message: 'não' }); process.exit(1);");
  assertState(status, 'failed', 'agent_unavailable', 'implement');
  assert.equal(status.detail, `o opencode.ai recusou o pedido (provider.auth: não); tente ovenbird resume ${id}. Se repetir, o modelo pode ter saído do ar: troque o model do implementer em claude.json e rode o ticket de novo`);
  assert.equal((implementFailure(world, id)?.usage as Ev).usd, 0.25);
  assert.equal(world.cli('resume', id).code, 0);
  const done = (await world.settled(id)) as unknown as Record<string, any>;
  assertState(done, 'delivered');
  assert.equal(visitas(world, id), 2);
  assert.equal(done.usage.usd, 0.25, 'o gasto da primeira visita continua no status');
});

test('issue 171, parte H, critério 4: um tipo que não começa por provider. vira agent_broken com o tipo e a mensagem, e o resume tenta de novo (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const { world, id, status } = await falhaEResume(t, "speak(0.25); fail({ type: 'session.outro', message: 'x' }); process.exit(1);");
  assertState(status, 'failed', 'agent_broken', 'implement');
  assert.equal(status.detail, 'session.outro: x');
  assert.equal((implementFailure(world, id)?.usage as Ev).usd, 0.25);
  assert.equal(world.cli('resume', id).code, 0);
  const done = (await world.settled(id)) as unknown as Record<string, any>;
  assertState(done, 'delivered');
  assert.equal(visitas(world, id), 2);
  assert.equal(done.usage.usd, 0.25, 'o gasto da primeira visita continua no status');
});

test('issue 171, parte H, critério 4: a saída sem evento nenhum vira agent_broken com a última linha do log, e o resume tenta de novo (abre a caixa)', { skip: BWRAP_SKIP }, async (t) => {
  const { world, id, status } = await falhaEResume(t, "console.error('linha de cima'); console.error('linha final'); process.exit(1);");
  assertState(status, 'failed', 'agent_broken', 'implement');
  assert.equal(status.detail, 'o programa do agente terminou sem resultado: linha final');
  const usage = implementFailure(world, id)?.usage as Ev;
  assert.deepEqual([usage.usd, usage.seconds > 0], [0, true]);
  assert.equal(world.cli('resume', id).code, 0);
  assertState(await world.settled(id), 'delivered');
  assert.equal(visitas(world, id), 2);
});
