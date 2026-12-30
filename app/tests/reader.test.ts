import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import type { News } from '../src/news.ts';
import { followBoard, readerEnvironment, splitLines, understand } from '../src/reader.ts';
import { REPOSITORY, writeRun } from './runs.ts';

const FEED = path.join(REPOSITORY, 'src/board-feed.ts');
const CARD = { run: 'aaaaa1', project: 'k1', title: 'T', column: 'you' };
const PROJECT = { key: 'k1', name: 'loja', cancelled: 0, old: 0 };
const BOARD = { v: 1, type: 'board', at: '2026-01-01T12:00:00.000Z', cards: [CARD], projects: [PROJECT] };
const line = (value: unknown): string => `${JSON.stringify(value)}\n`;

function folder(t: TestContext): string {
  const made = fs.mkdtempSync(path.join(os.tmpdir(), 'ovenbird-leitor-'));
  t.after(() => fs.rmSync(made, { recursive: true, force: true }));
  return made;
}

/** Abre um leitor escrito pelo teste, ou o de verdade, e devolve a primeira coisa que ele diz. */
function read(t: TestContext, script: string, env: NodeJS.ProcessEnv = process.env, node = process.execPath): Promise<News> {
  return new Promise((resolve) => {
    // Um leitor que não termina prenderia o teste para sempre.
    t.after(followBoard(node, script, env, resolve));
  });
}

function script(t: TestContext, code: string): string {
  const file = path.join(folder(t), 'leitor.mjs');
  fs.writeFileSync(file, code);
  return file;
}

test('critério 1: o leitor de verdade, com o Node da pessoa, traz as execuções de todos os projetos', async (t) => {
  const home = folder(t);
  writeRun(home, 'aaaaa1');
  writeRun(home, 'aaaaa2', { project: 'blog', title: 'Outro' });
  const { XDG_STATE_HOME: _, XDG_CONFIG_HOME: __, ...env } = process.env;
  const reading = await read(t, FEED, { ...env, HOME: home });
  assert.ok(typeof reading === 'object' && 'board' in reading, JSON.stringify(reading));
  assert.deepEqual(reading.board.cards.map(({ run, title, column }) => [run, title, column]).sort(), [['aaaaa1', 'T aaaaa1', 'you'], ['aaaaa2', 'Outro', 'you']]);
  assert.deepEqual(reading.board.projects.map(({ name }) => name).sort(), ['blog', 'loja']);
});

test('critério 1: a linha do quadro é entendida, com e sem os campos que podem faltar', () => {
  assert.deepEqual(understand(line(BOARD)), { board: BOARD });
  assert.deepEqual(understand(line({ ...BOARD, cards: [], projects: [] })), { board: { ...BOARD, cards: [], projects: [] } });
  for (const extra of [{ counted: false }, { review: 'Recusada', column: 'delivered' }]) {
    const board = { ...BOARD, cards: [{ ...CARD, ...extra }] };
    assert.deepEqual(understand(line(board)), { board: board });
  }
});

test('critério 1: uma linha que não é um quadro inteiro é recusada', () => {
  const card = (change: object): string => line({ ...BOARD, cards: [CARD, { ...CARD, ...change }] });
  const project = (change: object): string => line({ ...BOARD, projects: [{ ...PROJECT, ...change }] });
  const refused: Record<string, string> = {
    vazia: '', 'só a quebra': '\n', lixo: 'lixo\n', 'pela metade': line(BOARD).slice(0, 40), 'duas linhas': line(BOARD) + line(BOARD),
    nula: 'null\n', lista: '[]\n', 'outra versão': line({ ...BOARD, v: 2 }), 'outro tipo': line({ ...BOARD, type: 'outro' }), 'vivo, de outra versão': line({ v: 2, type: 'alive', at: 'x' }), 'vivo, sem hora': line({ v: 1, type: 'alive' }), 'sem hora': line({ ...BOARD, at: undefined }),
    'sem cartões': line({ ...BOARD, cards: undefined }), 'cartões num objeto': line({ ...BOARD, cards: {} }), 'sem projetos': line({ ...BOARD, projects: null }),
    'cartão nulo': line({ ...BOARD, cards: [null] }), 'sem execução': card({ run: undefined }), 'título número': card({ title: 1 }), 'projeto objeto': card({ project: {} }),
    'coluna nova': card({ column: 'outra' }), 'coluna herdada': card({ column: 'toString' }), 'counted texto': card({ counted: 'false' }), 'counted verdadeiro': card({ counted: true }), 'review nula': card({ review: null }),
    'projeto sem chave': project({ key: undefined }), 'nome lista': project({ name: ['loja'] }), 'conta texto': project({ old: '1' }), 'sem canceladas': project({ cancelled: undefined }),
  };
  for (const [name, text] of Object.entries(refused)) assert.equal(understand(text), undefined, name);
});

test('critério 1: o leitor que não abre, sai com erro ou responde outra coisa diz por quê, e não vira um quadro vazio', async (t) => {
  assert.deepEqual(await read(t, FEED, process.env, '/nao/existe/node'), { ended: 'spawn /nao/existe/node ENOENT' });
  const good = `process.stdout.write(${JSON.stringify(line(BOARD))});`;
  const cases: [string, string | undefined][] = [
    ['throw new Error("EACCES: sem permissão.");', 'EACCES: sem permissão'],
    ['throw new TypeError("quebrou");', 'quebrou'],
    ['console.error("uma coisa"); console.error("outra"); process.exitCode = 3;', 'outra'],
    ['process.exitCode = 3;', 'o leitor terminou com o código 3, sem dizer por quê'],
    ['process.kill(process.pid, "SIGKILL");', 'o leitor terminou com SIGKILL, sem dizer por quê'],
    ['console.log("oi");', undefined],
    ['', 'o leitor terminou com o código 0, sem dizer por quê'],
    // Uma linha que não acabou não é uma resposta, mesmo com o quadro inteiro nela.
    [`process.stdout.write(${JSON.stringify(JSON.stringify(BOARD))});`, 'o leitor terminou com o código 0, sem dizer por quê'],
  ];
  for (const [code, ended] of cases) assert.deepEqual(await read(t, script(t, code)), ended === undefined ? 'strange' : { ended }, code);
  assert.deepEqual(await read(t, script(t, good)), { board: BOARD });
});

test('critério 1: o leitor não herda variável que mude o Node, e recebe o resto', async (t) => {
  const env = { HOME: '/casa', PATH: '/bin', XDG_STATE_HOME: '/estado', NODE_OPTIONS: '--inspect', NODE_PATH: '/x', NODE_V8_COVERAGE: '/y', NODE_REDIRECT_WARNINGS: '/z' };
  assert.deepEqual(readerEnvironment(env), { HOME: '/casa', PATH: '/bin', XDG_STATE_HOME: '/estado' });
  // De verdade: com esta variável, o leitor nem começaria.
  const reading = await read(t, script(t, `process.stdout.write(${JSON.stringify(line(BOARD))});`), { ...process.env, NODE_OPTIONS: '--require /nao/existe.cjs' });
  assert.deepEqual(reading, { board: BOARD });
});

/** Abre um leitor escrito pelo teste e guarda tudo o que ele diz. */
function follow(t: TestContext, code: string): { said: News[]; stop: () => void; until: (count: number) => Promise<void> } {
  const said: News[] = [];
  const stop = followBoard(process.execPath, script(t, code), process.env, (news) => said.push(news));
  t.after(stop);
  const until = async (count: number): Promise<void> => {
    for (let i = 0; i < 500 && said.length < count; i++) await sleep(20);
    assert.ok(said.length >= count, `em 10 s, o leitor disse ${said.length} de ${count}`);
  };
  return { said, stop, until };
}
const OTHER = { ...BOARD, cards: [{ ...CARD, title: 'ação 🐦' }] };
const ALIVE = { v: 1, type: 'alive', at: '2026-01-01T12:00:05.000Z' };
const say = (text: string): string => `process.stdout.write(${JSON.stringify(text)});`;

test('critério 39: cada quadro é contado na hora, o sinal de vida também, e o fim do leitor é contado uma vez, por último', { timeout: 20_000 }, async (t) => {
  const { said, until } = follow(t, `${say(line(BOARD) + line(ALIVE) + line(OTHER) + line(OTHER))} process.stdin.resume(); setTimeout(() => { ${say(line(ALIVE))} process.exit(3); }, 1000);`);
  await until(4);
  assert.deepEqual(said, [{ board: BOARD }, 'alive', { board: OTHER }, { board: OTHER }]);
  await until(6);
  await sleep(200);
  assert.deepEqual(said.slice(4), ['alive', { ended: 'o leitor terminou com o código 3, sem dizer por quê' }]);
});

test('critério 39: uma linha que chega byte a byte, com caracteres de mais de um byte, é lida inteira', () => {
  const [lines, tooLong]: [string[], number[]] = [[], []];
  const read = splitLines(1000, (one) => lines.push(one), () => tooLong.push(1));
  for (const byte of Buffer.from(line(OTHER) + '\n' + line(ALIVE))) read(Buffer.from([byte]));
  read(Buffer.from('ab\ncd\nresto'));
  assert.deepEqual([lines, tooLong], [[JSON.stringify(OTHER), '', JSON.stringify(ALIVE), 'ab', 'cd'], []]);
});

test('critério 39: o limite de tamanho é de cada linha, e não da saída inteira', () => {
  const [lines, tooLong]: [string[], number[]] = [[], []];
  const read = splitLines(4, (one) => lines.push(one), () => tooLong.push(1));
  read(Buffer.from('1234\n12'));
  read(Buffer.from('34\n1234'));
  assert.deepEqual([lines, tooLong], [['1234', '1234'], []], 'com o tamanho exato, a linha vale');
  read(Buffer.from('5'));
  assert.deepEqual([lines, tooLong], [['1234', '1234'], [1]]);
});

test('critério 1: depois de uma linha que a janela não entende, o leitor é encerrado e nada mais é contado', { timeout: 20_000 }, async (t) => {
  const ended = path.join(folder(t), 'fim');
  const { said, until } = follow(t, `import fs from 'node:fs'; process.on('SIGTERM', () => { fs.writeFileSync(${JSON.stringify(ended)}, ''); process.exit(); });
    ${say(`${line(BOARD)}oi\n${line(OTHER)}`)} setInterval(() => {}, 1000);`);
  await until(2);
  for (let i = 0; i < 250 && !fs.existsSync(ended); i++) await sleep(20);
  assert.ok(fs.existsSync(ended), 'o leitor continuou vivo');
  await sleep(200);
  assert.deepEqual(said, [{ board: BOARD }, 'strange']);
});

test('critério 46: a entrada do leitor fica aberta, fecha quando quem o abriu o encerra, e depois disso nada é contado', { timeout: 20_000 }, async (t) => {
  const closed = path.join(folder(t), 'fechou');
  // Este ignora o pedido para terminar: só a entrada que fecha o encerra.
  const { said, stop, until } = follow(t, `import fs from 'node:fs'; process.on('SIGTERM', () => {});
    process.stdin.resume().on('end', () => { ${say(line(OTHER))} fs.writeFileSync(${JSON.stringify(closed)}, ''); process.exit(1); }); ${say(line(BOARD))}`);
  await until(1);
  await sleep(500);
  assert.equal(fs.existsSync(closed), false, 'a entrada fechou antes da hora');
  stop();
  for (let i = 0; i < 100 && !fs.existsSync(closed); i++) await sleep(20);
  assert.ok(fs.existsSync(closed), 'em 2 s, a entrada não fechou');
  await sleep(200);
  assert.deepEqual(said, [{ board: BOARD }]);
});

test('critério 39: o leitor de verdade conta uma execução que nasce e uma que some', { timeout: 20_000 }, async (t) => {
  const home = folder(t);
  writeRun(home, 'aaaaa1');
  const { XDG_STATE_HOME: _, XDG_CONFIG_HOME: __, ...env } = process.env;
  const seen: string[] = [];
  t.after(followBoard(process.execPath, FEED, { ...env, HOME: home }, (news) => {
    if (news !== 'alive') seen.push(typeof news === 'object' && 'board' in news ? news.board.cards.map(({ run }) => run).sort().join() : JSON.stringify(news));
  }));
  const until = async (want: string): Promise<void> => {
    for (let i = 0; i < 500 && seen.at(-1) !== want; i++) await sleep(20);
    assert.equal(seen.at(-1), want);
  };
  await until('aaaaa1');
  const dir = writeRun(home, 'aaaaa2');
  await until('aaaaa1,aaaaa2');
  fs.rmSync(dir, { recursive: true });
  await until('aaaaa1');
});

test('critério 1: a frase, os casos, o motivo e o pé são aceitos sozinhos, juntos, vazios e fora de Sua vez', () => {
  const rows = [{ label: '1ª', cases: [{ id: 'C1', mark: 'passed' }] }];
  const fields = [
    { line: 'Rodando.' }, { back: 'Voltou: x' }, { foot: '5 min' }, { rows }, { rows: [] }, { line: '', back: '', foot: '' },
    { line: 'a', back: 'b', foot: 'c', rows: [{ label: 'Hoje', cases: [{ id: 'C1', mark: 'failed' }, { id: 'C2', mark: 'unknown' }] }] },
    { rows: [{ label: '1ª', cases: [{ id: 'C1', mark: 'passed' }, { id: 'C2', mark: 'failed' }, { id: 'C3', mark: 'unknown' }] }] },
    {},
  ];
  for (const extra of fields) {
    const board = { ...BOARD, cards: [{ ...CARD, column: 'check', ...extra }] };
    assert.deepEqual(understand(line(board)), { board: board }, JSON.stringify(extra));
  }
});

test('critério 1: um campo novo com outro tipo recusa o quadro inteiro, mesmo com um cartão bom ao lado', () => {
  const good = { ...CARD, column: 'check', line: 'ok', rows: [{ label: '1ª', cases: [{ id: 'C1', mark: 'passed' }] }] };
  const bad: object[] = [
    { line: 1 }, { back: null }, { foot: {} }, { rows: 'x' }, { rows: {} }, { rows: null }, { rows: [null] },
    { rows: [{ label: '1ª' }] }, { rows: [{ label: '1ª', cases: {} }] }, { rows: [{ label: '1ª', cases: [null] }] },
    { rows: [{ label: 1, cases: [] }] }, { rows: [{ label: '1ª', cases: [{ id: 1, mark: 'passed' }] }] },
    { rows: [{ label: '1ª', cases: [{ id: 'C1' }] }] }, { rows: [{ label: '1ª', cases: [{ id: 'C1', mark: 'outra' }] }] },
    { rows: [{ label: '1ª', cases: [{ id: 'C1', mark: 'toString' }] }] },
    { rows: [{ label: '1ª', cases: [] }, { label: '2ª', cases: [{ id: 'C1', mark: 'passed' }, { id: 'C2', mark: 'outra' }] }] },
  ];
  for (const change of bad) {
    const board = line({ ...BOARD, cards: [good, { ...CARD, column: 'check', ...change }] });
    assert.equal(understand(board), undefined, JSON.stringify(change));
  }
});

test('critério 1: sem wait, ou com a pergunta e qualquer mistura de motivo, hora e tempo, o quadro é aceito e volta igual', () => {
  const waits: object[] = [{ question: 'q' }, { question: 'q', why: 'w' }, { question: 'q', since: 's' }, { question: 'q', ago: 'agora' }, { question: 'q', why: 'w', since: 's', ago: 'agora' }];
  for (const wait of waits) {
    const board = { ...BOARD, cards: [{ ...CARD, column: 'you', wait }] };
    assert.deepEqual(understand(line(board)), { board: board }, JSON.stringify(wait));
  }
  const without = { ...BOARD, cards: [{ ...CARD, column: 'you' }] };
  assert.deepEqual(understand(line(without)), { board: without }, 'sem wait');
});

test('critério 1: beside é aceito como texto ou ausente, e com outro tipo recusa o quadro inteiro, mesmo com um projeto bom ao lado', () => {
  for (const extra of [{}, { beside: 'ana' }, { beside: '' }]) {
    const board = { ...BOARD, projects: [{ ...PROJECT, ...extra }] };
    assert.deepEqual(understand(line(board)), { board: board }, JSON.stringify(extra));
  }
  for (const beside of [1, null, [], {}, false]) {
    const board = line({ ...BOARD, projects: [PROJECT, { ...PROJECT, key: 'k2', beside }] });
    assert.equal(understand(board), undefined, JSON.stringify(beside));
  }
});

test('critério 1: wait com outro tipo recusa o quadro inteiro, mesmo com um cartão bom ao lado', () => {
  const good = { ...CARD, column: 'you', wait: { question: 'q' } };
  const bad: unknown[] = ['q', null, [], {}, { question: 1 }, { question: 'q', why: 1 }, { question: 'q', since: 1 }, { question: 'q', ago: null }];
  for (const wait of bad) {
    const board = line({ ...BOARD, cards: [good, { ...CARD, column: 'you', wait }] });
    assert.equal(understand(board), undefined, JSON.stringify(wait));
  }
});

test('critérios 47, 48, 49 e 50: as vagas e o gasto de hoje são aceitos sozinhos, juntos ou ausentes, e o quadro volta igual', () => {
  const VAGAS = { agent: { busy: 2, total: 3 }, proof: { busy: 0, total: 1 } };
  const accepted: object[] = [{}, { slots: VAGAS }, { slots: { problem: 'x' } }, { today: { usd: 0 } }, { today: { usd: 4.25 } }, { today: { usd: 1, at_least: true } }, { slots: VAGAS, today: { usd: 1.5 } }];
  for (const extra of accepted) {
    const board = { ...BOARD, ...extra };
    assert.deepEqual(understand(line(board)), { board }, JSON.stringify(extra));
  }
});

test('critérios 47, 48, 49 e 50: as vagas ou o gasto com outro tipo recusam o quadro inteiro', () => {
  const OK = { agent: { busy: 2, total: 3 }, proof: { busy: 0, total: 1 } };
  const slots: unknown[] = [
    null, 'x', [], {}, { problem: 1 }, { problem: null }, { agent: OK.agent }, { proof: OK.proof },
    { ...OK, agent: { busy: '1', total: 3 } }, { ...OK, proof: { busy: 1.5, total: 2 } }, { agent: { busy: 1 }, proof: OK.proof }, { agent: null, proof: OK.proof },
  ];
  const today: unknown[] = [null, 1, [], {}, { usd: '1' }, { usd: -1 }, { usd: null }, { usd: 1, at_least: false }, { usd: 1, at_least: null }, { usd: 1, at_least: 'true' }];
  for (const value of slots) assert.equal(understand(line({ ...BOARD, slots: value })), undefined, JSON.stringify(value));
  for (const value of today) assert.equal(understand(line({ ...BOARD, today: value })), undefined, JSON.stringify(value));
  // Um número que passa de `Number.MAX_VALUE` vira infinito no JSON.parse, e não sai de `JSON.stringify`.
  const infinite = line({ ...BOARD, today: { usd: 12345 } }).replace('12345', '1e999');
  assert.equal(understand(infinite), undefined, 'usd infinito');
});
