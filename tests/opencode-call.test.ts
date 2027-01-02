import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { type TestContext, test } from 'node:test';
import { follow } from '../src/agent/claude.ts';
import { callEnd, emptyTurn, opencodeArgs, readTurnLine, turnOutcome, type Turn } from '../src/agent/opencode.ts';
import { type CallResult, runOpencode } from '../src/agent/opencode-call.ts';
import { opencodeBox, writeBoxFiles } from '../src/system/sandbox.ts';
import { World } from './world.ts';

// Os testes de função rodam em qualquer caixa. Os que abrem a caixa de verdade, com um opencode de mentira escrito
// à mão, precisam de bwrap: rodam com `npm run limitado -- node --test tests/opencode-call.test.ts` numa máquina
// com bwrap. Dentro da caixa de quem escreve o código, falham ao abrir a caixa, por isso não são pulados.

// ---- Eventos que a saída do opencode traz, escritos à mão.

const fala = (cost: number, sessionID = 'ses_a1') => ({ type: 'step_finish', sessionID, part: { cost } });
const FALA = fala(0);
const OUTRA = fala(0, 'ses_b2');
const usa = (tool: string, status: string) => ({ type: 'tool_use', sessionID: 'ses_a1', part: { tool, state: { status, input: {}, error: 'x' } } });
const resposta = (summary: string, verdict = 'done') => ({
  type: 'tool_use', sessionID: 'ses_a1', part: { tool: 'ovenbird_answer', state: { status: 'completed', input: { answer: { verdict, summary } }, error: 'x' } },
});
const ERRO_PROVEDOR = { type: 'error', sessionID: 'ses_a1', error: { type: 'provider.free-limit', message: 'cota' } };

/** O resumo de um trecho, como `readTurnLine` o faz linha por linha. */
function trecho(...eventos: unknown[]): Turn {
  const turn = emptyTurn();
  for (const evento of eventos) readTurnLine(turn, JSON.stringify(evento));
  return turn;
}

/** O que `callEnd` decide com o trecho, numa chamada de 60 s, sem cancelamento e com a lista pedida. */
const fim = (turn: Turn, troca: { listed?: boolean; cancelled?: boolean; seconds?: number; limit?: number } = {}) =>
  callEnd({ turn, listed: true, cancelled: false, seconds: 1, limit: 60, stuck: false, ...troca });

/** O que `turnOutcome` dá para o trecho, sem o programa ter dito nada além dele. */
const desfecho = (turn: Turn, listed = true) => turnOutcome({ turn, listed, model: 'opencode/m', run: 'r', problem: '' });

/** O desfecho numa palavra: o veredito, o motivo da falha, ou o tipo do desfecho. */
function motivo(turn: Turn, listed = true): string {
  const outcome = desfecho(turn, listed);
  if (outcome.kind === 'verdict') return outcome.verdict;
  if (outcome.kind === 'failed') return outcome.reason;
  return outcome.kind;
}

// ---- Critério 1: uma chamada, com os argumentos de `opencodeArgs`, e a saída lida inteira.

test('issue 171, parte F1, critério 1: os argumentos são os da conversa nova, e a continuada leva --session no fim', () => {
  assert.deepEqual(opencodeArgs({ model: 'opencode/m' }), ['run', '--standalone', '--format', 'json', '--archived', '--title', 'ovenbird', '--model', 'opencode/m']);
  assert.deepEqual(opencodeArgs({ model: 'opencode/m', session: 'ses_a1' }), ['run', '--standalone', '--format', 'json', '--archived', '--title', 'ovenbird', '--model', 'opencode/m', '--session', 'ses_a1']);
});

/** Um arquivo com o conteúdo dado, numa pasta que some depois do teste. */
function arquivo(t: TestContext, conteudo: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'f1-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'saida');
  fs.writeFileSync(file, conteudo);
  return file;
}

test('issue 171, parte F1, critério 1: a linha inteira já conta na leitura, e a última sem quebra só conta no fim', (t) => {
  const reader = follow(arquivo(t, `${JSON.stringify(fala(1))}\n${JSON.stringify(fala(2))}`), emptyTurn(), readTurnLine);
  assert.equal(reader.read().usd, 1, 'a leitura não conta a última linha, que ainda não tem quebra');
  assert.equal(reader.end().usd, 3, 'o fim conta a última linha, porque ela é um JSON completo');
  reader.close();
});

test('issue 171, parte F1, critério 1: uma linha cortada no meio não conta, nem no fim', (t) => {
  const cortada = JSON.stringify(fala(2)).slice(0, 30);
  const reader = follow(arquivo(t, `${JSON.stringify(fala(1))}\n${cortada}`), emptyTurn(), readTurnLine);
  assert.equal(reader.read().usd, 1);
  assert.equal(reader.end().usd, 1, 'a linha cortada não é um JSON, e não conta');
  reader.close();
});

// ---- Critério 2: a resposta aceita encerra a chamada; a recusada não.

test('issue 171, parte F1, critério 2: sem resposta aceita a chamada não encerra: nem sem eventos, nem com a resposta recusada', () => {
  assert.equal(fim(trecho()), undefined);
  assert.equal(fim(trecho(usa('ovenbird_answer', 'error'))), undefined);
});

test('issue 171, parte F1, critério 2: a resposta aceita encerra a chamada como answered', () => {
  assert.equal(fim(trecho(usa('ovenbird_answer', 'completed'))), 'answered');
});

// ---- Critério 3: os desvios encerram, e a lista só conta se foi pedida.

test('issue 171, parte F1, critério 3: fala sem a lista pedida encerra como desvio, e o desfecho é agent_broken', () => {
  const turn = trecho(FALA);
  assert.equal(fim(turn, { listed: false }), 'broken');
  assert.deepEqual(desfecho(turn, false), { kind: 'failed', reason: 'agent_broken', detail: 'o opencode abriu sem as ferramentas do Ovenbird' });
});

test('issue 171, parte F1, critério 3: fala com a lista pedida segue', () => {
  assert.equal(fim(trecho(FALA)), undefined);
});

test('issue 171, parte F1, critério 3: nada dito e sem a lista pedida segue', () => {
  assert.equal(fim(trecho(), { listed: false }), undefined);
});

test('issue 171, parte F1, critério 3: uma ferramenta fora da lista, aceita, encerra como desvio, com agent_broken', () => {
  const turn = trecho(usa('bash', 'completed'));
  assert.equal(fim(turn), 'broken');
  assert.equal(motivo(turn), 'agent_broken');
});

test('issue 171, parte F1, critério 3: uma ferramenta fora da lista, recusada, segue', () => {
  assert.equal(fim(trecho(usa('bash', 'error'))), undefined);
});

test('issue 171, parte F1, critério 3: a conversa trocada no meio encerra como desvio, e o desfecho é agent_broken', () => {
  const turn = trecho(FALA, OUTRA);
  assert.equal(fim(turn), 'broken');
  assert.equal(motivo(turn), 'agent_broken');
});

test('issue 171, parte F1, critério 3: um desvio antes da resposta encerra mesmo com a resposta aceita na saída', () => {
  assert.equal(fim(trecho(usa('bash', 'completed'), usa('ovenbird_answer', 'completed'))), 'broken');
  assert.equal(fim(trecho(FALA, usa('ovenbird_answer', 'completed')), { listed: false }), 'broken');
});

test('issue 171, parte F1, critério 3: um erro do provedor na saída não encerra a chamada', () => {
  assert.equal(fim(trecho(ERRO_PROVEDOR)), undefined);
});

test('issue 171, parte F1, critério 3: cada desvio que encerra tem o desfecho agent_broken de turnOutcome', () => {
  const desvios: [Turn, boolean][] = [
    [trecho(FALA), false],
    [trecho(usa('bash', 'completed')), true],
    [trecho(FALA, OUTRA), true],
    [trecho(usa('bash', 'completed'), usa('ovenbird_answer', 'completed')), true],
  ];
  for (const [turn, listed] of desvios) {
    assert.equal(fim(turn, { listed }), 'broken');
    assert.equal(motivo(turn, listed), 'agent_broken');
  }
});

// ---- Critério 4: cancelamento e tempo encerram, com a resposta aceita valendo por cima do tempo.

test('issue 171, parte F1, critério 4: sem resposta, a chamada segue até 60 s, e encerra com o tempo esgotado', () => {
  assert.equal(fim(trecho(), { seconds: 59.9, limit: 60 }), undefined);
  assert.equal(fim(trecho(), { seconds: 60, limit: 60 }), 'time_limit');
});

test('issue 171, parte F1, critério 4: cancelado encerra mesmo sem nada dito', () => {
  assert.equal(fim(trecho(), { cancelled: true }), 'cancelled');
});

test('issue 171, parte F1, critério 4: resposta aceita com o tempo esgotado: a resposta encerra, e vale', () => {
  assert.equal(fim(trecho(resposta('feito')), { seconds: 60, limit: 60 }), 'answered');
  assert.equal(motivo(trecho(resposta('feito'))), 'done');
});

test('issue 171, parte F1, critério 4: cancelado com resposta aceita: o cancelamento vence', () => {
  assert.equal(fim(trecho(resposta('feito')), { cancelled: true, seconds: 60, limit: 60 }), 'cancelled');
});

// ---- Chamadas que abrem a caixa, com um opencode de mentira. Os testes de prazo medem com `world.elapsed`.

/** Tudo o que cada teste de caixa usa: o mundo, a caixa, o programa, e onde a saída e o log vão. */
type Ambiente = { world: World; boxDir: string; copia: string; data: string; program: string; exit: string; socket: string; trava: string; saida: string; log: string };

/** Um mundo com a caixa do opencode montada: os arquivos da caixa, a cópia do projeto, a pasta da execução e os vazios. */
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
  // Os dois sockets e a trava são arquivos vazios: nenhum destes testes fala com a saída.
  for (const vazio of ['exit.sock', 'run.sock', 'trava']) fs.writeFileSync(world.path(vazio), '');
  return {
    world, boxDir, copia, data, program, exit: world.path('exit.sock'), socket: world.path('run.sock'), trava: world.path('trava'),
    saida: world.path('saida'), log: world.path('log'),
  };
}

/**
 * O começo comum do opencode de mentira, em CommonJS. Registra o SIGINT antes de tudo e acrescenta uma linha em
 * `sinais` a cada um; por padrão sai com 130, e o roteiro pode trocar `aoSinal`. Grava `argumentos` e `pedido` na
 * pasta da execução. `diz` escreve um evento na saída, e `dorme` espera. Depois dele vem o roteiro.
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

type Opcoes = Partial<Pick<Parameters<typeof runOpencode>[0], 'args' | 'prompt' | 'seconds' | 'isCancelled' | 'listed'>>;

/** Uma chamada do opencode, com os padrões do teste: conversa nova, 60 s, sem cancelamento, e a lista pedida. */
function chamar(a: Ambiente, opcoes: Opcoes = {}): Promise<CallResult> {
  return runOpencode({
    box: caixa(a), args: opencodeArgs({ model: 'opencode/m' }), prompt: 'Diga oi.\n', streamPath: a.saida, logPath: a.log, lockPath: a.trava,
    cwd: a.world.home, seconds: 60, isCancelled: () => false, listed: () => true, heardAt: () => -Infinity, ...opcoes,
  });
}

/** O texto de um arquivo da pasta da execução, ou `undefined` se ele não existe. */
const lido = (a: Ambiente, arquivo: string): string | undefined => (fs.existsSync(path.join(a.data, arquivo)) ? fs.readFileSync(path.join(a.data, arquivo), 'utf8') : undefined);
/** A saída da chamada, até agora. */
const saida = (a: Ambiente): string => (fs.existsSync(a.saida) ? fs.readFileSync(a.saida, 'utf8') : '');
/** As linhas de `sinais`: uma por SIGINT que o programa recebeu. */
const sinais = (a: Ambiente): string[] => (lido(a, 'sinais') ?? '').split('\n').filter((linha) => linha !== '');

/** Um pedido de 300 KB com acentos: cada `ação\n` tem 7 bytes, e o resto é de `a`. */
function pedidoGrande(): Buffer {
  const tamanho = 300 * 1024;
  const bloco = Buffer.from('ação\n');
  const repetido = Buffer.from('ação\n'.repeat(Math.floor(tamanho / bloco.length)));
  return Buffer.concat([repetido, Buffer.alloc(tamanho - repetido.length, 'a')]);
}

test('issue 171, parte F1, critério 1: um pedido de 300 KB chega inteiro pela entrada, e nenhum argumento o traz', { timeout: 30_000 }, async (t) => {
  const a = preparar(t);
  programa(a, '');
  const pedido = pedidoGrande();
  await chamar(a, { prompt: pedido.toString('utf8') });
  const recebido = fs.readFileSync(path.join(a.data, 'pedido'));
  assert.ok(recebido.equals(pedido), `o pedido chegou com ${recebido.length} bytes, e eram ${pedido.length}`);
  const argumentos: string[] = JSON.parse(lido(a, 'argumentos')!);
  assert.ok(argumentos.every((arg) => !arg.includes('ação')), 'o pedido não pode aparecer nos argumentos');
});

test('issue 171, parte F1, critério 1: a conversa nova abre com os argumentos de opencodeArgs, e a continuada com --session no fim', async (t) => {
  const a = preparar(t);
  programa(a, '');
  await chamar(a);
  assert.deepEqual(JSON.parse(lido(a, 'argumentos')!), opencodeArgs({ model: 'opencode/m' }));
  await chamar(a, { args: opencodeArgs({ model: 'opencode/m', session: 'ses_a1' }) });
  assert.deepEqual(JSON.parse(lido(a, 'argumentos')!), opencodeArgs({ model: 'opencode/m', session: 'ses_a1' }));
});

test('issue 171, parte F1, critério 1: a saída vai direto para o arquivo, e enquanto o programa trabalha ela já está lá', async (t) => {
  const a = preparar(t);
  const marca = { type: 'marca', sessionID: 'ses_a1' };
  programa(a, `diz(${JSON.stringify(marca)});\nawait dorme(1500);\ndiz(${JSON.stringify(fala(0.5))});`);
  let vista = false;
  const r = await chamar(a, { isCancelled: () => {
    if (!vista && saida(a).includes('"marca"')) vista = true;
    return false;
  } });
  assert.ok(vista, 'a marca precisa estar no arquivo antes de o programa terminar');
  assert.equal(saida(a), `${JSON.stringify(marca)}\n${JSON.stringify(fala(0.5))}\n`);
  assert.equal(r.turn.usd, 0.5);
});

test('issue 171, parte F1, critério 1: saindo com 3 e log vazio, o problema é saiu com 3, sem stop, e o tempo é maior que zero', async (t) => {
  const a = preparar(t);
  programa(a, 'process.exit(3);');
  const r = await chamar(a);
  assert.equal(r.problem, 'saiu com 3');
  assert.equal(r.stop, undefined);
  assert.ok(r.seconds > 0);
});

test('issue 171, parte F1, critério 1: escrevendo no stderr, o problema é a última linha do log', async (t) => {
  const a = preparar(t);
  programa(a, "fs.writeSync(2, 'linha de cima\\nerro final\\n');\nprocess.exit(2);");
  const r = await chamar(a);
  assert.equal(r.problem, 'erro final');
});

test('issue 171, parte F1, critério 1: a chamada seguinte apaga a saída da anterior e guarda o log dela', async (t) => {
  const a = preparar(t);
  fs.writeFileSync(a.saida, `${JSON.stringify(resposta('da chamada anterior'))}\n`);
  fs.writeFileSync(a.log, 'da chamada anterior\n');
  programa(a, `diz(${JSON.stringify(fala(1))});\nfs.writeSync(2, 'desta\\n');`);
  const r = await chamar(a);
  assert.equal(r.turn.answer, undefined, 'a resposta da chamada anterior não vale nesta');
  assert.equal(r.turn.usd, 1);
  assert.equal(fs.readFileSync(a.log, 'utf8'), 'da chamada anterior\ndesta\n');
});

test('issue 171, parte F1, critério 1: morrendo no meio de uma linha, contam as linhas inteiras e a metade não', async (t) => {
  const a = preparar(t);
  const cortada = JSON.stringify(fala(5)).slice(0, 30);
  programa(a, `diz(${JSON.stringify(fala(1))});\nfs.writeSync(1, ${JSON.stringify(cortada)});\nprocess.kill(process.pid, 'SIGKILL');`);
  const r = await chamar(a);
  assert.equal(r.turn.spoke, true);
  assert.equal(r.turn.usd, 1, 'a linha cortada não pode contar: o custo seria 6');
});

test('issue 171, parte F1, critério 1: morrendo logo depois de um JSON completo sem quebra de linha, esse JSON conta', async (t) => {
  const a = preparar(t);
  programa(a, `fs.writeSync(1, ${JSON.stringify(JSON.stringify(fala(2)))});\nprocess.kill(process.pid, 'SIGKILL');`);
  const r = await chamar(a);
  assert.equal(r.turn.usd, 2);
});

test('issue 171, parte F1, critério 1: durante a chamada há processos da caixa, e quando ela termina não resta nenhum', async (t) => {
  const a = preparar(t);
  programa(a, 'await dorme(1000);');
  let durante = false;
  await chamar(a, { isCancelled: () => {
    if (a.world.boxed().length > 0) durante = true;
    return false;
  } });
  assert.equal(durante, true, 'a caixa precisa estar aberta enquanto o programa roda');
  assert.deepEqual(a.world.boxed(), []);
});

test('issue 171, parte F1, critério 2: resposta aceita com a lista pedida recebe um SIGINT só, sai sem stop, e o desfecho é done', async (t) => {
  const a = preparar(t);
  programa(a, `diz(${JSON.stringify(resposta('feito'))});\nawait dorme(3000);\ndiz(${JSON.stringify(fala(0.25))});`);
  const r = await chamar(a);
  assert.equal(r.stop, undefined);
  assert.deepEqual(sinais(a), ['SIGINT']);
  assert.ok(!saida(a).includes('0.25'), 'a fala que viria depois do sinal não pode aparecer');
  assert.equal(motivo(r.turn, r.listed), 'done');
});

test('issue 171, parte F1, critério 2: o programa que ignora o SIGINT e deixa um filho vivo é encerrado à força entre 10 e 15 s, a resposta vale, e a caixa fica vazia', async (t) => {
  const a = preparar(t);
  programa(a, `aoSinal = () => {};\nrequire('node:child_process').spawn('node', ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });\ndiz(${JSON.stringify(resposta('feito'))});\nawait dorme(60000);`);
  const medida: { r?: CallResult } = {};
  const ms = await a.world.elapsed(async () => {
    medida.r = await chamar(a);
  });
  assert.ok(medida.r);
  assert.ok(ms >= 10_000 && ms <= 15_000, `o encerramento à força levou ${ms} ms, e tinha de estar entre 10 e 15 s`);
  assert.deepEqual(sinais(a), ['SIGINT'], 'um sinal só, por mais que ele demore');
  assert.equal(medida.r.stop, undefined);
  assert.equal(motivo(medida.r.turn, medida.r.listed), 'done');
  assert.deepEqual(a.world.boxed(), []);
});

test('issue 171, parte F1, critério 2: no SIGINT o programa escreve outra resposta aceita antes de sair, e vale a última', async (t) => {
  const a = preparar(t);
  programa(a, `diz(${JSON.stringify(resposta('primeira'))});\naoSinal = () => { diz(${JSON.stringify(resposta('segunda'))}); process.exit(0); };\nawait dorme(60000);`);
  const r = await chamar(a);
  const outcome = desfecho(r.turn, r.listed);
  assert.equal(outcome.kind === 'verdict' && outcome.summary, 'segunda');
});

test('issue 171, parte F1, critério 2: no SIGINT o programa escreve um erro e sai com 1, e a resposta vale do mesmo jeito', async (t) => {
  const a = preparar(t);
  programa(a, `diz(${JSON.stringify(resposta('feito'))});\naoSinal = () => { diz(${JSON.stringify(ERRO_PROVEDOR)}); process.exit(1); };\nawait dorme(60000);`);
  const r = await chamar(a);
  assert.equal(motivo(r.turn, r.listed), 'done');
});

test('issue 171, parte F1, critério 3: fala sem a lista recebe SIGINT, e a lista criada depois do sinal não muda o desvio', async (t) => {
  const a = preparar(t);
  programa(a, `aoSinal = () => { fs.writeFileSync(dados + '/listou', ''); process.exit(0); };\ndiz(${JSON.stringify(FALA)});\nawait dorme(60000);`);
  const r = await chamar(a, { listed: () => fs.existsSync(path.join(a.data, 'listou')) });
  assert.deepEqual(sinais(a), ['SIGINT']);
  assert.ok(fs.existsSync(path.join(a.data, 'listou')), 'o programa criou a lista depois do sinal');
  assert.equal(r.listed, false, 'a lista vale como estava quando a chamada decidiu encerrar');
  assert.equal(motivo(r.turn, r.listed), 'agent_broken');
});

test('issue 171, parte F1, critério 3: a fala depois da lista segue até o fim, sem SIGINT', async (t) => {
  const a = preparar(t);
  programa(a, `fs.writeFileSync(dados + '/listou', '');\ndiz(${JSON.stringify(fala(0.1))});\nawait dorme(700);`);
  const r = await chamar(a, { listed: () => fs.existsSync(path.join(a.data, 'listou')) });
  assert.equal(lido(a, 'sinais'), undefined, 'nenhum sinal pode ter chegado');
  assert.equal(r.stop, undefined);
  assert.equal(r.listed, true);
  assert.equal(r.turn.spoke, true);
  assert.equal(r.problem, 'saiu com 0', 'o programa precisa ter saído sozinho');
});

test('issue 171, parte F1, critério 3: pedir a lista e falar entre as duas leituras de uma volta não é desvio', async (t) => {
  const a = preparar(t);
  programa(a, `while (!fs.existsSync(dados + '/vai')) await dorme(10);\ndiz(${JSON.stringify(FALA)});\nawait dorme(700);`);
  let primeira = true;
  const r = await chamar(a, { listed: () => {
    if (!primeira) return true;
    primeira = false;
    // A lista ainda não foi pedida nesta leitura; antes da próxima, o programa já a pediu e falou.
    fs.writeFileSync(path.join(a.data, 'vai'), '');
    for (let volta = 0; volta < 1000 && !saida(a).includes('step_finish'); volta++) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
    return false;
  } });
  assert.equal(r.turn.spoke, true);
  assert.equal(lido(a, 'sinais'), undefined, 'nenhum sinal pode ter chegado');
  assert.equal(r.problem, 'saiu com 0');
});

test('issue 171, parte F1, critério 3: uma ferramenta fora da lista, aceita, recebe SIGINT, e o desfecho é agent_broken', async (t) => {
  const a = preparar(t);
  programa(a, `diz(${JSON.stringify(usa('bash', 'completed'))});\nawait dorme(60000);`);
  const r = await chamar(a);
  assert.equal(sinais(a).length, 1);
  assert.equal(r.turn.foreign, 'bash');
  assert.equal(motivo(r.turn, r.listed), 'agent_broken');
});

test('issue 171, parte F1, critério 3: uma ferramenta fora da lista, recusada, segue e sai sozinha, sem sinal', async (t) => {
  const a = preparar(t);
  programa(a, `diz(${JSON.stringify(usa('bash', 'error'))});\nawait dorme(700);`);
  const r = await chamar(a);
  assert.equal(saida(a), `${JSON.stringify(usa('bash', 'error'))}\n`, 'o programa precisa ter rodado e escrito o uso recusado');
  assert.equal(lido(a, 'sinais'), undefined);
  assert.equal(r.stop, undefined);
  assert.equal(r.turn.foreign, undefined);
  assert.equal(r.turn.events, true);
  assert.equal(r.problem, 'saiu com 0', 'o programa precisa ter saído sozinho');
});

test('issue 171, parte F1, critério 3: uma conversa trocada recebe SIGINT, e o desfecho é agent_broken', async (t) => {
  const a = preparar(t);
  programa(a, `diz(${JSON.stringify(FALA)});\ndiz(${JSON.stringify(OUTRA)});\nawait dorme(60000);`);
  const r = await chamar(a);
  assert.equal(sinais(a).length, 1);
  assert.equal(r.turn.switched, true);
  assert.equal(motivo(r.turn, r.listed), 'agent_broken');
});

test('issue 171, parte F1, critério 3: a resposta recusada e o erro do provedor não mandam SIGINT, e o programa sai sozinho', async (t) => {
  const a = preparar(t);
  programa(a, `diz(${JSON.stringify(usa('ovenbird_answer', 'error'))});\ndiz(${JSON.stringify(ERRO_PROVEDOR)});\nawait dorme(700);`);
  const r = await chamar(a);
  assert.equal(lido(a, 'sinais'), undefined, 'nenhum sinal pode ter chegado');
  assert.equal(r.stop, undefined);
  assert.ok(r.turn.error !== undefined, 'o erro do provedor fica no resumo');
  assert.equal(r.problem, 'saiu com 0', 'o programa precisa ter saído sozinho');
});

test('issue 171, parte F1, critério 4: cancelado, o programa que ignora o SIGINT sai entre 3 e 6 s depois, com morreu com SIGKILL', async (t) => {
  const a = preparar(t);
  programa(a, `aoSinal = () => {};\ndiz({ type: 'marca', sessionID: 'ses_a1' });\nawait dorme(60000);`);
  const medida: { r?: CallResult } = {};
  const ms = await a.world.elapsed(async () => {
    medida.r = await chamar(a, { isCancelled: () => saida(a).includes('"marca"') });
  });
  assert.ok(medida.r);
  assert.equal(medida.r.stop, 'cancelled');
  assert.equal(medida.r.problem, 'morreu com SIGKILL');
  // O cancelamento sai na primeira volta depois da marca, que vem logo no começo; a espera de 3 s conta depois dele.
  assert.ok(ms >= 3_000 && ms < 6_000, `a chamada levou ${ms} ms, e o cancelamento espera 3 s depois de pedido`);
});

test('issue 171, parte F1, critério 4: cancelado depois que a resposta já mandou encerrar, o fim vem bem antes dos 10 s', async (t) => {
  const a = preparar(t);
  programa(a, `aoSinal = () => {};\ndiz(${JSON.stringify(resposta('feito'))});\nawait dorme(60000);`);
  const medida: { r?: CallResult } = {};
  const ms = await a.world.elapsed(async () => {
    medida.r = await chamar(a, { isCancelled: () => lido(a, 'sinais') !== undefined });
  });
  assert.ok(medida.r);
  assert.equal(medida.r.stop, 'cancelled');
  assert.ok(ms < 6_000, `o cancelamento vale por cima da resposta, e a chamada levou ${ms} ms`);
});

test('issue 171, parte F1, critério 4: o tempo esgotado, com o programa que ignora o SIGINT, sai entre 11 e 16 s depois, com stop time_limit', async (t) => {
  const a = preparar(t);
  programa(a, `aoSinal = () => {};\nawait dorme(60000);`);
  const medida: { r?: CallResult } = {};
  const ms = await a.world.elapsed(async () => {
    medida.r = await chamar(a, { seconds: 1 });
  });
  assert.ok(medida.r);
  assert.equal(medida.r.stop, 'time_limit');
  assert.ok(ms >= 11_000 && ms <= 16_000, `o tempo esgotado levou ${ms} ms, e tinha de estar entre 11 e 16 s`);
});

test('issue 171, parte F1, critério 4: o tempo esgotado, com o programa que escreve a resposta no SIGINT, vale: o desfecho é done', async (t) => {
  const a = preparar(t);
  programa(a, `aoSinal = () => { diz(${JSON.stringify(resposta('feito'))}); process.exit(0); };\nawait dorme(60000);`);
  const r = await chamar(a, { seconds: 1 });
  assert.equal(r.stop, 'time_limit');
  assert.equal(motivo(r.turn, r.listed), 'done');
});
