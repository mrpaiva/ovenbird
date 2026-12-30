import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import type { Reading } from '../src/controls.ts';
import { readBoard, readerEnvironment, understand } from '../src/reader.ts';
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

/** Abre um leitor escrito pelo teste, ou o de verdade. */
function read(t: TestContext, script: string, env: NodeJS.ProcessEnv = process.env, node = process.execPath): Promise<Reading> {
  return new Promise((resolve) => {
    // Um leitor que não termina prenderia o teste para sempre.
    t.after(readBoard(node, script, env, resolve));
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
  assert.ok('board' in reading, JSON.stringify(reading));
  assert.deepEqual(reading.board.cards.map(({ run, title, column }) => [run, title, column]).sort(), [['aaaaa1', 'T aaaaa1', 'you'], ['aaaaa2', 'Outro', 'you']]);
  assert.deepEqual(reading.board.projects.map(({ name }) => name).sort(), ['blog', 'loja']);
});

test('critério 1: a linha do quadro é entendida, com e sem os campos que podem faltar', () => {
  assert.deepEqual(understand(line(BOARD)), BOARD);
  assert.deepEqual(understand(line({ ...BOARD, cards: [], projects: [] })), { ...BOARD, cards: [], projects: [] });
  for (const extra of [{ counted: false }, { review: 'Recusada', column: 'delivered' }]) {
    const board = { ...BOARD, cards: [{ ...CARD, ...extra }] };
    assert.deepEqual(understand(line(board)), board);
  }
});

test('critério 1: uma linha que não é um quadro inteiro é recusada', () => {
  const card = (change: object): string => line({ ...BOARD, cards: [CARD, { ...CARD, ...change }] });
  const project = (change: object): string => line({ ...BOARD, projects: [{ ...PROJECT, ...change }] });
  const refused: Record<string, string> = {
    vazia: '', 'só a quebra': '\n', lixo: 'lixo\n', 'pela metade': line(BOARD).slice(0, 40), 'sem a quebra': JSON.stringify(BOARD), 'duas linhas': line(BOARD) + line(BOARD),
    nula: 'null\n', lista: '[]\n', 'outra versão': line({ ...BOARD, v: 2 }), 'outro tipo': line({ ...BOARD, type: 'alive' }), 'sem hora': line({ ...BOARD, at: undefined }),
    'sem cartões': line({ ...BOARD, cards: undefined }), 'cartões num objeto': line({ ...BOARD, cards: {} }), 'sem projetos': line({ ...BOARD, projects: null }),
    'cartão nulo': line({ ...BOARD, cards: [null] }), 'sem execução': card({ run: undefined }), 'título número': card({ title: 1 }), 'projeto objeto': card({ project: {} }),
    'coluna nova': card({ column: 'outra' }), 'coluna herdada': card({ column: 'toString' }), 'counted texto': card({ counted: 'false' }), 'counted verdadeiro': card({ counted: true }), 'review nula': card({ review: null }),
    'projeto sem chave': project({ key: undefined }), 'nome lista': project({ name: ['loja'] }), 'conta texto': project({ old: '1' }), 'sem canceladas': project({ cancelled: undefined }),
  };
  for (const [name, text] of Object.entries(refused)) assert.equal(understand(text), undefined, name);
});

test('critério 1: o leitor que não abre, sai com erro ou responde outra coisa diz por quê, e não vira um quadro vazio', async (t) => {
  assert.deepEqual(await read(t, FEED, process.env, '/nao/existe/node'), { error: 'spawn /nao/existe/node ENOENT' });
  const good = `process.stdout.write(${JSON.stringify(line(BOARD))});`;
  const cases: [string, string][] = [
    ['throw new Error("EACCES: sem permissão.");', 'EACCES: sem permissão'],
    ['throw new TypeError("quebrou");', 'quebrou'],
    ['console.error("uma coisa"); console.error("outra"); process.exitCode = 3;', 'outra'],
    ['process.exitCode = 3;', 'o leitor terminou com o código 3, sem dizer por quê'],
    ['process.kill(process.pid, "SIGKILL");', 'o leitor terminou com SIGKILL, sem dizer por quê'],
    ['console.log("oi");', 'a resposta do leitor não foi entendida'],
    ['', 'a resposta do leitor não foi entendida'],
    // Um quadro inteiro de quem depois falhou não vale.
    [`${good} process.exitCode = 1;`, 'o leitor terminou com o código 1, sem dizer por quê'],
  ];
  for (const [code, error] of cases) assert.deepEqual(await read(t, script(t, code)), { error }, code);
  assert.deepEqual(await read(t, script(t, good)), { board: BOARD });
});

test('critério 1: o leitor não herda variável que mude o Node, e recebe o resto', async (t) => {
  const env = { HOME: '/casa', PATH: '/bin', XDG_STATE_HOME: '/estado', NODE_OPTIONS: '--inspect', NODE_PATH: '/x', NODE_V8_COVERAGE: '/y', NODE_REDIRECT_WARNINGS: '/z' };
  assert.deepEqual(readerEnvironment(env), { HOME: '/casa', PATH: '/bin', XDG_STATE_HOME: '/estado' });
  // De verdade: com esta variável, o leitor nem começaria.
  const reading = await read(t, script(t, `process.stdout.write(${JSON.stringify(line(BOARD))});`), { ...process.env, NODE_OPTIONS: '--require /nao/existe.cjs' });
  assert.deepEqual(reading, { board: BOARD });
});

test('critério 16: a entrada do leitor já vem fechada, e quem o abriu pode encerrá-lo', { timeout: 20_000 }, async (t) => {
  assert.deepEqual(await read(t, script(t, `process.stdin.resume().on('end', () => process.stdout.write(${JSON.stringify(line(BOARD))}));`)), { board: BOARD });
  const endless = script(t, 'setInterval(() => {}, 1000);');
  const reading = await new Promise<Reading>((resolve) => {
    const stop = readBoard(process.execPath, endless, process.env, resolve);
    t.after(stop);
    setTimeout(stop, 200);
  });
  assert.deepEqual(reading, { error: 'o leitor terminou com SIGTERM, sem dizer por quê' });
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
    assert.deepEqual(understand(line(board)), board, JSON.stringify(extra));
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
    assert.deepEqual(understand(line(board)), board, JSON.stringify(wait));
  }
  const without = { ...BOARD, cards: [{ ...CARD, column: 'you' }] };
  assert.deepEqual(understand(line(without)), without, 'sem wait');
});

test('critério 1: beside é aceito como texto ou ausente, e com outro tipo recusa o quadro inteiro, mesmo com um projeto bom ao lado', () => {
  for (const extra of [{}, { beside: 'ana' }, { beside: '' }]) {
    const board = { ...BOARD, projects: [{ ...PROJECT, ...extra }] };
    assert.deepEqual(understand(line(board)), board, JSON.stringify(extra));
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
