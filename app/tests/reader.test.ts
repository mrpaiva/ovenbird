import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import type { News } from '../src/news.ts';
import { followBoard, readerEnvironment, splitLines, understand, understandRun } from '../src/reader.ts';
import { orderFrom } from '../src/order.ts';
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

test('janela, critério 2: act é aceito como approve, answer ou ausente, e outro valor recusa o quadro inteiro', () => {
  const withAct = (act: unknown): object => ({ ...BOARD, cards: [BOARD.cards[0], { ...BOARD.cards[0], act }] });
  for (const act of ['approve', 'answer']) assert.deepEqual(understand(line(withAct(act))), { board: withAct(act) });
  for (const act of ['toString', 'resume', '', 1, null, {}]) assert.equal(understand(line(withAct(act))), undefined, JSON.stringify(act));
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

// Janela, critérios 5, 6, 7 e 9: a linha do leitor do painel, conferida antes de ir para a página.
const RUN_FEED = path.join(REPOSITORY, 'src/run-feed.ts');
const MINIMAL = { v: 1, type: 'run', at: '2026-01-01T12:00:00.000Z', run: 'aaaaaa', seen: 9, project: 'loja', title: 'Frete', chips: [], steps: [] };
const COMPLETE = {
  ...MINIMAL,
  summary: 's',
  chips: ['5 min'],
  steps: [{ name: 'Aprovar', kind: 'person', state: 'done' }, { name: 'Planejar', kind: 'agent', state: 'now', time: '1 s', back: 'b', to: 0 }],
  ticket: { version: 2, path: '/x/t.md', whole: 'w', cases: [{ id: 'a', action: 'x', expected: '0' }], outside: 'o', limits: 'l', source: 'f', warnings: ['w'] },
  proof: { labels: ['Hoje', '1ª'], rows: [{ id: 'a', expected: '0', cells: [{ mark: '✕', text: '15' }, { mark: '–' }] }] },
};
const STEP = { name: 'Planejar', kind: 'agent', state: 'now' };
const CASE = { id: 'a', action: 'x', expected: '0' };
const ROW = { id: 'a', cells: [{ mark: '✓' }] };

/** A mínima com uma troca; um campo `undefined` some da linha, como se nunca tivesse existido. */
const run = (change: object): unknown => ({ ...MINIMAL, ...change });
const step = (change: object): object => ({ ...STEP, ...change });
const onlyStep = (change: object): unknown => run({ steps: [step(change)] });
const beside = (other: unknown): unknown => run({ steps: [STEP, other] });
const withTicket = (change: object): unknown => run({ ticket: change });
const proofRows = (...rows: unknown[]): unknown => run({ proof: { labels: ['Hoje'], rows } });

/** Diz que a janela aceita a mensagem, e que a devolve igual, sem copiar nem filtrar campos. */
function accepted(message: unknown, name: string): void {
  assert.deepEqual(understandRun(JSON.stringify(message)), { run: JSON.parse(JSON.stringify(message)) }, name);
}

/** Diz que a janela recusa a mensagem: nada volta. */
function refused(message: unknown, name: string): void {
  assert.equal(understandRun(JSON.stringify(message)), undefined, name);
}

/** Roda o leitor do painel de verdade, com o Node da pessoa, na pasta pessoal dada, e devolve o que ele escreveu. */
function readPanel(home: string, id: string): string {
  const { XDG_STATE_HOME: _, XDG_CONFIG_HOME: __, ...env } = process.env;
  const result = spawnSync(process.execPath, [RUN_FEED, id], { env: { ...env, HOME: home }, encoding: 'utf8', timeout: 20_000 });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

test('janela, critério 5: uma execução com a forma certa é entendida, e sai igual, com os campos que a janela não conhece', () => {
  accepted(MINIMAL, 'mínima');
  accepted(COMPLETE, 'completa');
  accepted(run({ novo: 1 }), 'com um campo novo');
  accepted(run({ summary: '' }), 'resumo vazio');
  for (const kind of ['person', 'agent', 'script']) accepted(onlyStep({ kind }), `tipo ${kind}`);
  for (const state of ['you', 'now', 'done', 'todo']) accepted(onlyStep({ state }), `estado ${state}`);
  accepted(run({ steps: [{ name: 'a', kind: 'script', state: 'todo' }] }), 'passo só com o obrigatório');
  accepted(onlyStep({ time: '1 s' }), 'tempo sozinho');
  accepted(onlyStep({ back: '' }), 'volta vazia');
  accepted(onlyStep({ to: 0 }), 'posição sozinha');
});

test('janela, critério 5: uma execução com campo que falta ou tem outro tipo é recusada', () => {
  const bad: [string, unknown][] = [
    ['at ausente', run({ at: undefined })], ['at número', run({ at: 1 })],
    ['run ausente', run({ run: undefined })], ['run número', run({ run: 1 })],
    ['project ausente', run({ project: undefined })], ['project número', run({ project: 1 })],
    ['title ausente', run({ title: undefined })], ['title número', run({ title: 1 })],
    ['seen ausente', run({ seen: undefined })], ['seen texto', run({ seen: '9' })], ['seen fracionado', run({ seen: 1.5 })],
    ['chips ausente', run({ chips: undefined })], ['chips objeto', run({ chips: {} })], ['chips com número', run({ chips: [1] })], ['chips com nulo', run({ chips: ['a', null] })],
    ['steps ausente', run({ steps: undefined })], ['steps objeto', run({ steps: {} })], ['steps nulo', run({ steps: null })],
    ['summary número', run({ summary: 1 })], ['summary nulo', run({ summary: null })],
  ];
  for (const [name, message] of bad) refused(message, name);
});

test('janela, critério 5: um passo com outra forma tira a execução inteira, mesmo com um passo bom ao lado', () => {
  const bad: [string, unknown][] = [
    ['passo nulo', null], ['sem nome', step({ name: undefined })], ['nome número', step({ name: 1 })],
    ['sem tipo', step({ kind: undefined })], ['tipo novo', step({ kind: 'outro' })], ['tipo herdado', step({ kind: 'toString' })], ['tipo numa lista', step({ kind: ['agent'] })],
    ['sem estado', step({ state: undefined })], ['estado novo', step({ state: 'outro' })], ['estado herdado', step({ state: 'toString' })], ['estado numa lista', step({ state: ['now'] })],
    ['tempo número', step({ time: 1 })], ['tempo nulo', step({ time: null })],
    ['volta número', step({ back: 1 })], ['volta nula', step({ back: null })],
    ['posição texto', step({ to: '0' })], ['posição fracionada', step({ to: 1.5 })], ['posição nula', step({ to: null })],
  ];
  for (const [name, other] of bad) refused(beside(other), name);
});

test('janela, critério 6: os casos e a prova são aceitos com as formas que o painel escreve', () => {
  accepted(withTicket({ cases: [] }), 'sem casos');
  accepted(withTicket({ cases: [CASE] }), 'um caso');
  accepted(run({ proof: { labels: [], rows: [] } }), 'prova vazia');
  accepted(run({ proof: { labels: ['Hoje'], rows: [] } }), 'prova sem linhas');
  for (const mark of ['✓', '✕', '–']) {
    accepted(proofRows({ id: 'a', cells: [{ mark }] }), `marca ${mark}`);
    accepted(proofRows({ id: 'a', cells: [{ mark, text: 't' }] }), `marca ${mark} com texto`);
  }
  accepted(proofRows({ id: 'a', expected: '0', cells: [{ mark: '✓' }] }), 'com o que tem que dar');
});

test('janela, critério 6: casos e prova com outra forma são recusados, com uma linha boa antes', () => {
  const bad: [string, unknown][] = [
    ['casos objeto', withTicket({ cases: {} })], ['casos nulos', withTicket({ cases: null })], ['caso nulo', withTicket({ cases: [null] })],
    ['prova nula', run({ proof: null })], ['prova lista', run({ proof: [] })],
    ['sem labels', run({ proof: { rows: [] } })], ['labels com número', run({ proof: { labels: [1], rows: [] } })],
    ['sem rows', run({ proof: { labels: ['Hoje'] } })], ['rows objeto', run({ proof: { labels: ['Hoje'], rows: {} } })], ['rows com nulo', run({ proof: { labels: ['Hoje'], rows: [null] } })],
  ];
  for (const [name, message] of bad) refused(message, name);
  for (const field of [undefined, 1]) refused(withTicket({ cases: [CASE, { ...CASE, id: field }] }), `caso com id ${field}`);
  for (const field of ['action', 'expected']) {
    for (const value of [undefined, 1]) refused(withTicket({ cases: [CASE, { ...CASE, [field]: value }] }), `caso com ${field} ${value}`);
  }
  const rows: [string, unknown][] = [
    ['linha sem id', { id: undefined, cells: [{ mark: '✓' }] }], ['id número', { id: 1, cells: [{ mark: '✓' }] }],
    ['expected número', { ...ROW, expected: 1 }], ['expected nulo', { ...ROW, expected: null }],
    ['sem cells', { id: 'a' }], ['cells objeto', { id: 'a', cells: {} }],
    ['uma célula a menos', { id: 'a', cells: [] }], ['uma célula a mais', { id: 'a', cells: [{ mark: '✓' }, { mark: '✓' }] }],
    ['célula nula', { id: 'a', cells: [null] }], ['célula sem marca', { id: 'a', cells: [{ text: 'x' }] }],
    ['marca x', { id: 'a', cells: [{ mark: 'x' }] }], ['marca herdada', { id: 'a', cells: [{ mark: 'toString' }] }], ['marca numa lista', { id: 'a', cells: [{ mark: ['✓'] }] }],
    ['texto número', { id: 'a', cells: [{ mark: '✓', text: 1 }] }], ['texto nulo', { id: 'a', cells: [{ mark: '✓', text: null }] }],
  ];
  for (const [name, row] of rows) refused(proofRows(ROW, row), name);
});

test('janela, critério 7: o ticket com um só campo, ou sem nenhum, é aceito', () => {
  accepted(withTicket({}), 'ticket vazio');
  for (const field of [{ version: 2 }, { path: 'p' }, { whole: 'w' }, { outside: 'o' }, { limits: 'l' }, { source: 's' }, { warnings: [] }, { warnings: ['w'] }]) {
    accepted(withTicket(field), JSON.stringify(field));
  }
});

test('janela, critério 7: o ticket com outro tipo, num campo só, é recusado', () => {
  const bad: [string, unknown][] = [['ticket nulo', run({ ticket: null })], ['ticket lista', run({ ticket: [] })], ['ticket texto', run({ ticket: 'x' })]];
  for (const value of ['2', 1.5, null]) bad.push([`version ${JSON.stringify(value)}`, withTicket({ version: value })]);
  for (const field of ['path', 'whole', 'outside', 'limits', 'source']) {
    for (const value of [1, null]) bad.push([`${field} ${value}`, withTicket({ [field]: value })]);
  }
  for (const value of ['x', null, [1], ['a', null]]) bad.push([`warnings ${JSON.stringify(value)}`, withTicket({ warnings: value })]);
  for (const [name, message] of bad) refused(message, name);
});

test('janela, critério 9: o problema e o sinal de vida são aceitos com as formas que o leitor escreve', () => {
  accepted({ v: 1, type: 'problem', text: 't' }, 'problema');
  accepted({ v: 1, type: 'problem', text: 't', why: 'w' }, 'problema com motivo');
  assert.equal(understandRun(JSON.stringify({ v: 1, type: 'alive', at: 'x' })), 'alive');
});

test('janela, critério 9: o problema, o sinal de vida e a linha que não se entende são recusados', () => {
  const bad: [string, unknown][] = [
    ['problema sem texto', { v: 1, type: 'problem' }], ['texto número', { v: 1, type: 'problem', text: 1 }],
    ['motivo número', { v: 1, type: 'problem', text: 't', why: 1 }], ['motivo nulo', { v: 1, type: 'problem', text: 't', why: null }],
    ['problema de outra versão', { v: 2, type: 'problem', text: 't' }],
    ['vivo sem hora', { v: 1, type: 'alive' }], ['hora número', { v: 1, type: 'alive', at: 1 }], ['vivo de outra versão', { v: 2, type: 'alive', at: 'x' }],
    ['versão 2', run({ v: 2 })], ['sem versão', run({ v: undefined })], ['tipo board', run({ type: 'board' })],
    ['tipo herdado', run({ type: 'toString' })], ['sem tipo', run({ type: undefined })],
  ];
  for (const [name, message] of bad) refused(message, name);
  const texts: [string, string][] = [
    ['vazia', ''], ['lixo', 'lixo'], ['null', 'null'], ['lista', '[]'], ['pela metade', JSON.stringify(MINIMAL).slice(0, 40)],
  ];
  for (const [name, text] of texts) assert.equal(understandRun(text), undefined, name);
});

test('janela, critérios 5, 6 e 7: o leitor do painel de verdade, com uma execução com ticket, diz o que a janela confere', (t) => {
  const home = folder(t);
  const dir = writeRun(home, 'aaaaaa');
  const text = '# Frete grátis\n\n## Problem\n\nPaga frete.\n\n## Cases\n\n### um\n- criterion: 1\n- level: command\n- action: pedir\n- expected: ok\n- uses: none\n';
  const source = path.join(home, 'ticket.md');
  fs.writeFileSync(path.join(dir, 'ticket.md'), text);
  fs.writeFileSync(path.join(dir, 'runtime.json'), JSON.stringify({ version: 1, roles: {}, limits: { usd: 5, minutes: 30 } }));
  const events = [
    { type: 'run_created', project: 'loja', flow: 'f', ticket: { version: 1, sha256: createHash('sha256').update(text).digest('hex'), found: {}, source } },
    { type: 'asked', step: 'approve', question: 'q', options: [] },
  ];
  fs.writeFileSync(path.join(dir, 'events.jsonl'), events.map((event, i) => `${JSON.stringify({ v: 1, seq: i + 1, at: '2026-01-01T12:00:00.000Z', ...event })}\n`).join(''));
  const out = readPanel(home, 'aaaaaa');
  assert.deepEqual(understandRun(out), { run: JSON.parse(out) });
  const message = JSON.parse(out);
  assert.equal(message.type, 'run');
  assert.equal(message.summary, 'Paga frete.');
  assert.equal(message.ticket.version, 1);
  assert.equal(message.ticket.path, source);
  assert.equal(message.ticket.source, `Do arquivo ${source}.`);
  assert.equal(message.ticket.limits, 'US$ 5,00 e 30 min de trabalho. Se passar, eu paro e pergunto.');
  assert.deepEqual(message.ticket.cases, [{ id: 'um', action: 'pedir', expected: 'ok' }]);
  assert.ok(message.steps.length > 0, 'a lista de passos não veio');
});

test('janela, critério 17: o leitor do painel de verdade, com uma execução à espera da aprovação, oferece respostas que a janela aceita', (t) => {
  const home = folder(t);
  const dir = writeRun(home, 'aaaaaa');
  const text = '# Frete grátis\n\n## Problem\n\nPaga frete.\n\n## Cases\n\n### um\n- criterion: 1\n- level: command\n- action: pedir\n- expected: ok\n- uses: none\n';
  const source = path.join(home, 'ticket.md');
  fs.writeFileSync(path.join(dir, 'ticket.md'), text);
  const events = [
    { type: 'run_created', project: 'loja', flow: 'f', ticket: { version: 1, sha256: createHash('sha256').update(text).digest('hex'), found: {}, source } },
    { type: 'asked', step: 'approve', question: 'q', options: [] },
  ];
  fs.writeFileSync(path.join(dir, 'events.jsonl'), events.map((event, i) => `${JSON.stringify({ v: 1, seq: i + 1, at: '2026-01-01T12:00:00.000Z', ...event })}\n`).join(''));
  const out = readPanel(home, 'aaaaaa');
  const message = JSON.parse(out);
  assert.deepEqual(understandRun(out), { run: message });
  assert.equal(message.type, 'run');
  assert.ok(message.stop, 'a caixa de aprovação não veio');
  assert.ok(message.stop.options.length > 0, 'a caixa não oferece nenhuma resposta');
  for (const { verdict } of message.stop.options) {
    const answer = { run: 'aaaaaa', seen: message.seen, verb: 'answer', option: verdict };
    assert.deepEqual(orderFrom(answer, message), answer, verdict);
  }
});

test('janela, critério 9: o leitor do painel de verdade, com uma execução que não existe, diz que ela não existe', (t) => {
  const out = readPanel(folder(t), 'zzzzzz');
  assert.deepEqual(understandRun(out), { run: { v: 1, type: 'problem', text: 'Esta execução não existe mais.' } });
});

const GOOD_OPTION = { verdict: 'approved', title: 'Completo' };
const STOP = {
  act: 'approve',
  question: 'Aprova este caso?',
  since: '2026-01-01T11:00:00.000Z',
  ago: '1 h',
  options: [{ verdict: 'approved_short', title: 'Curto', help: 'h' }, GOOD_OPTION],
  paths: { chosen: 'short', locked: false, line: 'l', why: 'w' },
};
/** A mínima com a caixa de aprovação dada, com uma troca na caixa. Um campo `undefined` some da linha. */
const withStop = (change: object): unknown => run({ stop: { ...STOP, ...change } });
const RESUME = { act: 'resume', question: 'q', resume: { label: 'Retomar', line: 'l' } };
const CANCEL = { title: 't', line: 'l', points: ['p'], button: 'b' };
const USAGE = { minutes: 31, of_minutes: 60, usd: 1.12, of_usd: 2, at_least: true };
const withPaths = (change: object): unknown => withStop({ paths: { ...STOP.paths, ...change } });

test('janela, critério 17: a caixa com a forma certa é aceita, e a mensagem sai igual', () => {
  accepted(run({ heading: 'Aprovar', intro: 'i' }), 'cabeçalho e introdução');
  accepted(run({ heading: '', intro: '' }), 'cabeçalho e introdução vazios');
  accepted(run({ heading: 'Aprovar' }), 'só o cabeçalho');
  accepted(run({ intro: 'i' }), 'só a introdução');
  accepted(withStop({}), 'caixa completa');
  for (const act of ['approve', 'answer', 'terminal']) accepted(run({ stop: { act, question: 'q' } }), `ato ${act}`);
  accepted(run({ stop: RESUME }), 'ato resume');
  accepted(run({ stop: { ...RESUME, why: 'w', since: 's', ago: 'agora' } }), 'retomar com o motivo e a espera');
  accepted(run({ stop: { act: 'terminal', question: 'q', hint: 'h' } }), 'comando do terminal');
  for (const stop of [STOP, { ...STOP, act: 'answer' }, RESUME, { act: 'terminal', question: 'q' }]) accepted(run({ stop: { ...stop, cancel: CANCEL } }), `cancelar em ${stop.act}`);
  accepted(withStop({ cancel: { ...CANCEL, points: undefined } }), 'cancelar sem itens');
  accepted(run({ stop: RESUME, usage: USAGE }), 'gasto completo');
  accepted(run({ stop: RESUME, usage: { minutes: 0, usd: 0 } }), 'gasto sem limites');
  accepted(withStop({ since: 's', ago: undefined }), 'espera só com a hora');
  accepted(withStop({ since: undefined, ago: 'agora' }), 'espera só com o tempo');
  accepted(run({ stop: { act: 'approve', question: 'q', options: [] } }), 'sem respostas');
  accepted(run({ stop: { act: 'approve', question: 'q', options: [{ verdict: 'v', title: 't' }] } }), 'resposta sem ajuda');
  accepted(withStop({ options: [GOOD_OPTION] }), 'uma resposta sem ajuda');
  for (const chosen of ['short', 'full']) {
    for (const locked of [true, false]) {
      accepted(withPaths({ chosen, locked, why: undefined }), `caminho ${chosen} trancado ${locked} sem porquê`);
      accepted(withPaths({ chosen, locked, why: 'w' }), `caminho ${chosen} trancado ${locked} com porquê`);
    }
  }
  accepted(withStop({ act: 'answer', why: 'w', reason: 'r', tried: ['t'], textGoesTo: 'v' }), 'pergunta completa');
  accepted(withStop({ act: 'answer', tried: [] }), 'nada tentado');
  accepted(withStop({ errors: [] }), 'erros vazios');
  accepted(withStop({ errors: ['e'] }), 'erro com texto');
  accepted(withStop({ novo: 1, options: [{ ...GOOD_OPTION, novo: 1 }], paths: { ...STOP.paths, novo: 1 } }), 'campos que a janela não conhece');
});

test('janela, critério 17: a caixa com outra forma recusa a linha inteira', () => {
  const bad: [string, unknown][] = [
    ['heading número', run({ heading: 1 })], ['heading nulo', run({ heading: null })],
    ['intro número', run({ intro: 1 })], ['intro nula', run({ intro: null })],
    ['stop nulo', run({ stop: null })], ['stop lista', run({ stop: [] })], ['stop texto', run({ stop: 'x' })],
    ['ato ausente', withStop({ act: undefined })], ['ato novo', withStop({ act: 'outro' })],
    ['ato herdado', withStop({ act: 'toString' })], ['ato numa lista', withStop({ act: ['approve'] })],
    ['pergunta ausente', withStop({ question: undefined })], ['pergunta número', withStop({ question: 1 })],
    ['hora número', withStop({ since: 1 })], ['hora nula', withStop({ since: null })],
    ['tempo número', withStop({ ago: 1 })], ['tempo nulo', withStop({ ago: null })],
    ['respostas objeto', withStop({ options: {} })], ['respostas nulas', withStop({ options: null })], ['resposta nula', withStop({ options: [null] })],
    ['resposta sem veredito', withStop({ options: [GOOD_OPTION, { title: 't' }] })], ['veredito número', withStop({ options: [GOOD_OPTION, { verdict: 1, title: 't' }] })],
    ['resposta sem título', withStop({ options: [GOOD_OPTION, { verdict: 'v' }] })], ['título número', withStop({ options: [GOOD_OPTION, { verdict: 'v', title: 1 }] })],
    ['ajuda número', withStop({ options: [GOOD_OPTION, { verdict: 'v', title: 't', help: 1 }] })], ['ajuda nula', withStop({ options: [GOOD_OPTION, { verdict: 'v', title: 't', help: null }] })],
    ['caminho nulo', withStop({ paths: null })], ['caminho lista', withStop({ paths: [] })],
    ['caminho ausente com trancado', withPaths({ chosen: undefined })], ['caminho outro', withPaths({ chosen: 'outro' })],
    ['caminho herdado', withPaths({ chosen: 'toString' })], ['caminho numa lista', withPaths({ chosen: ['short'] })],
    ['trancado ausente', withPaths({ locked: undefined })], ['trancado texto', withPaths({ locked: 'false' })],
    ['linha ausente', withPaths({ line: undefined })], ['linha número', withPaths({ line: 1 })],
    ['porquê número', withPaths({ why: 1 })], ['porquê nulo', withPaths({ why: null })],
    ['resumo número', withStop({ why: 1 })], ['motivo nulo', withStop({ reason: null })], ['destino do texto lista', withStop({ textGoesTo: ['v'] })],
    ['tentativas texto', withStop({ tried: 't' })], ['tentativa número', withStop({ tried: ['t', 1] })],
    ['retomar sem o botão', run({ stop: { act: 'resume', question: 'q' } })], ['botão nulo', run({ stop: { ...RESUME, resume: null } })],
    ['botão sem nome', run({ stop: { ...RESUME, resume: { line: 'l' } } })], ['botão sem linha', run({ stop: { ...RESUME, resume: { label: 'Retomar' } } })],
    ['nome do botão número', run({ stop: { ...RESUME, resume: { label: 1, line: 'l' } } })], ['botão de retomar numa aprovação', withStop({ resume: RESUME.resume })],
    ['cancelar nulo', withStop({ cancel: null })], ['cancelar sem título', withStop({ cancel: { ...CANCEL, title: undefined } })], ['cancelar sem frase', withStop({ cancel: { ...CANCEL, line: 1 } })],
    ['cancelar sem botão', withStop({ cancel: { ...CANCEL, button: undefined } })], ['item de cancelar número', withStop({ cancel: { ...CANCEL, points: [1] } })],
    ['comando número', run({ stop: { act: 'terminal', question: 'q', hint: 1 } })], ['gasto nulo', run({ usage: null })], ['gasto lista', run({ usage: [] })],
    ['gasto sem minutos', run({ usage: { ...USAGE, minutes: undefined } })], ['gasto sem dinheiro', run({ usage: { ...USAGE, usd: undefined } })],
    ['minutos texto', run({ usage: { ...USAGE, minutes: '31' } })], ['minutos negativos', run({ usage: { ...USAGE, minutes: -1 } })],
    ['limite de minutos nulo', run({ usage: { ...USAGE, of_minutes: null } })], ['limite de dinheiro texto', run({ usage: { ...USAGE, of_usd: '2' } })],
    ['ao menos falso', run({ usage: { ...USAGE, at_least: false } })],
    ['erros texto', withStop({ errors: 'e' })], ['erros nulos', withStop({ errors: null })],
    ['erro número', withStop({ errors: [1] })], ['erro nulo entre textos', withStop({ errors: ['e', null] })],
  ];
  for (const [name, message] of bad) refused(message, name);
});
