import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { type TestContext, test } from 'node:test';
import { emptyStream, exitProblem, follow, hasSession, readLine, readStream } from '../src/agent/claude.ts';
import { emptyTurn, readTurnLine } from '../src/agent/opencode.ts';
import { World } from './world.ts';

// O condutor lê o que os programas dos agentes escrevem. Uma linha que nunca termina não pode ocupar a memória dele.
// 600 MB passam do maior texto que o Node guarda: quem lê o arquivo inteiro, ou junta a linha toda, falha com erro.

const HUGE = 600 * 1024 * 1024;
const LIMIT = 32 * 1024 * 1024;

/** Um arquivo que começa com uma linha de `size` bytes, quase sem ocupar o disco, seguida de `after`. */
function long(t: TestContext, size: number, after: string | Buffer, name = 'saida'): string {
  const file = new World(t).path(name);
  fs.writeFileSync(file, '');
  fs.truncateSync(file, size);
  fs.appendFileSync(file, after);
  return file;
}

/** Lê, volta a volta como o condutor, até o arquivo acabar. Uma volta para no tempo dela, que depende da máquina. */
function readAll<T>(reader: { read: () => T }): T {
  for (let turn = 0; turn < 200; turn++) reader.read();
  return reader.read();
}

const count = (seen: string[], line: string): void => void seen.push(line.length > 20 ? `${line.length} letras` : line);

test('linha sem fim: a que passa de 32 MB não conta, e as seguintes contam', (t) => {
  const reader = follow(long(t, LIMIT + 1, '\numa\nduas'), [] as string[], count);
  assert.deepEqual(readAll(reader), ['uma']);
  assert.deepEqual(reader.end(), ['uma', 'duas']);
  reader.close();
  // Uma letra pela metade no fim também é sobra da linha grande.
  const half = follow(long(t, LIMIT + 1, Buffer.from([0xc3])), [] as string[], count);
  assert.deepEqual(half.end(), []);
  half.close();
});

test('linha sem fim: a de exatos 32 MB conta, no meio da saída e no fim dela', (t) => {
  const middle = follow(long(t, LIMIT, '\numa\n'), [] as string[], count);
  assert.deepEqual(middle.end(), [`${LIMIT} letras`, 'uma']);
  middle.close();
  const last = follow(long(t, LIMIT, ''), [] as string[], count);
  assert.deepEqual(last.end(), [`${LIMIT} letras`]);
  last.close();
});

test('linha sem fim: 600 MB sem quebra são lidos sem erro, e o pedaço que sobra não conta', (t) => {
  const file = long(t, HUGE, 'resto');
  const reader = follow(file, [] as string[], count);
  assert.deepEqual(readAll(reader), []);
  const before = reader.lineAt();
  fs.appendFileSync(file, ' da linha\numa\n');
  assert.deepEqual(reader.read(), ['uma']);
  assert.ok(reader.lineAt() > before);
  assert.deepEqual(reader.end(), ['uma']);
  reader.close();
});

test('linha sem fim: a saída gravada e a conversa guardada são lidas depois de uma linha de 600 MB', (t) => {
  const result = { type: 'result', subtype: 'success', total_cost_usd: 1 };
  assert.equal(readStream(long(t, HUGE, `\n${JSON.stringify(result)}`)).result?.total_cost_usd, 1);
  const talk = long(t, HUGE, '\n{"type":"user"}\n', 'a.jsonl');
  const sessions = path.join(path.dirname(talk), 'conversas');
  fs.mkdirSync(path.join(sessions, 'projeto'), { recursive: true });
  fs.renameSync(talk, path.join(sessions, 'projeto', 'a.jsonl'));
  assert.equal(hasSession(sessions, 'a'), true);
});

test('linha sem fim: o motivo da falha é a última linha do log, mesmo com 600 MB antes dela', (t) => {
  assert.equal(exitProblem(long(t, HUGE, '\núltima linha\n\n'), { code: 1, signal: null }), 'última linha');
});

test('linha sem fim: o fim da linha que não conta também é sinal de vida', (t) => {
  const file = long(t, LIMIT + 1, '');
  const reader = follow(file, [] as string[], count);
  readAll(reader);
  const before = reader.lineAt();
  fs.appendFileSync(file, '\n');
  assert.deepEqual(reader.read(), []);
  assert.ok(reader.lineAt() > before);
  reader.close();
});

test('saída sem fim: uma leitura para depois de 100 ms e deixa o resto para a próxima, e a do fim lê tudo', (t) => {
  // Cada linha leva 60 ms, e cada uma vem num bloco de 1 MB: a volta para depois da segunda, ou da primeira, numa máquina ocupada.
  const block = 1024 * 1024;
  const file = new World(t).path('saida');
  fs.writeFileSync(file, `${' '.repeat(block - 1)}\n`.repeat(5));
  const slow = (seen: string[], line: string): void => {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60);
    count(seen, line);
  };
  const reader = follow(file, [] as string[], slow);
  const first = reader.read().length;
  assert.ok(first === 1 || first === 2, `leu ${first} linhas numa volta`);
  assert.equal(reader.end().length, 5);
  reader.close();
});

test('saída sem fim: uma linha que não começa como um evento é recusada sem o custo de tentar lê-la', () => {
  const stream = emptyStream();
  const turn = emptyTurn();
  const parse = JSON.parse;
  let tried = 0;
  JSON.parse = (...args) => {
    tried++;
    return parse(...args);
  };
  try {
    for (const line of ['', 'y', '[1]', '"{}"', 'null']) {
      readLine(stream, line);
      readTurnLine(turn, line);
    }
    assert.equal(tried, 0);
    readLine(stream, ' \t{"type":"result","total_cost_usd":2}');
    readTurnLine(turn, ' \t{"type":"nada"}');
  } finally {
    JSON.parse = parse;
  }
  assert.equal(stream.result?.total_cost_usd, 2, 'o espaço antes da chave continua valendo');
  assert.equal(turn.events, true);
});

/** Um pedido de ferramenta, como o modelo o faz. */
const use = (id: string, name = 'Read', model = 'm'): string => JSON.stringify({ type: 'assistant', message: { model, content: [{ type: 'tool_use', id, name }] } });

test('saída sem fim: o resumo guarda ids e nomes de até 200 letras, 401 pedidos e 20 modelos', () => {
  const stream = emptyStream();
  const [fits, over] = ['a'.repeat(200), 'a'.repeat(201)];
  for (const line of [use(fits), use(over), use('b', over), use('c', fits), use('d', 'Read', fits), use('e', 'Read', over)]) readLine(stream, line);
  assert.deepEqual([...stream.used], [fits, 'c', 'd', 'e']);
  assert.deepEqual([...stream.asked.keys()], [fits, 'c', 'd', 'e']);
  assert.deepEqual(stream.models, ['m', fits]);
  for (let i = 0; i < 1000; i++) readLine(stream, use(`u${i}`, 'Read', `m${i}`));
  assert.equal(stream.used.size, 401, 'o suficiente para passar do limite de 400');
  assert.equal(stream.asked.size, 401);
  assert.equal(stream.models.length, 20);
  readLine(stream, JSON.stringify({ type: 'result', modelUsage: { outro: {} } }));
  assert.equal(stream.models.length, 20);
});

test('saída sem fim: um link no lugar da conversa guardada não é lido', (t) => {
  const sessions = new World(t).path('conversas');
  fs.mkdirSync(path.join(sessions, 'projeto'), { recursive: true });
  const real = path.join(sessions, 'projeto', 'b.jsonl');
  fs.writeFileSync(real, '{"type":"user"}\n');
  fs.symlinkSync(real, path.join(sessions, 'projeto', 'a.jsonl'));
  // Um arquivo solto na pasta das conversas também não é um projeto.
  fs.writeFileSync(path.join(sessions, 'solto'), '');
  assert.deepEqual([hasSession(sessions, 'a'), hasSession(sessions, 'b')], [false, true]);
  // Nem uma pasta que é um link: ela levaria para fora das conversas.
  const outside = path.join(path.dirname(sessions), 'fora');
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'c.jsonl'), '{"type":"user"}\n');
  fs.symlinkSync(outside, path.join(sessions, 'atalho'));
  assert.equal(hasSession(sessions, 'c'), false);
});

test('linha sem fim: a última linha do log maior que o trecho lido sai com [cortado]', (t) => {
  const tail = (size: number, before: string): string => {
    const file = new World(t).path('log');
    fs.writeFileSync(file, `${before}${'x'.repeat(size)}`);
    return exitProblem(file, { code: 1, signal: null });
  };
  assert.equal(tail(70_000, ''), `[cortado] ${'x'.repeat(500)}`);
  assert.equal(tail(60_000, `${'y'.repeat(20_000)}\n`), 'x'.repeat(500));
  assert.equal(tail(700, 'antes\n'), 'x'.repeat(500));
  assert.equal(tail(700, ''), 'x'.repeat(500), 'uma linha só, que coube inteira');
});

test('saída sem fim: conversa ou pasta sem permissão de leitura é como se não existisse', (t) => {
  const sessions = new World(t).path('conversas');
  for (const name of ['fechada', 'aberta']) {
    fs.mkdirSync(path.join(sessions, name), { recursive: true });
    fs.writeFileSync(path.join(sessions, name, `${name}.jsonl`), '{"type":"user"}\n');
  }
  assert.deepEqual([hasSession(sessions, 'fechada'), hasSession(sessions, 'aberta')], [true, true]);
  fs.chmodSync(path.join(sessions, 'fechada'), 0);
  try {
    assert.deepEqual([hasSession(sessions, 'fechada'), hasSession(sessions, 'aberta')], [false, true]);
  } finally {
    // Sem a permissão de volta, a pasta do teste não pode ser apagada.
    fs.chmodSync(path.join(sessions, 'fechada'), 0o755);
  }
  fs.chmodSync(path.join(sessions, 'aberta', 'aberta.jsonl'), 0);
  assert.equal(hasSession(sessions, 'aberta'), false);
});

test('saída sem fim: ler uma saída gravada não deixa o arquivo aberto', (t) => {
  const file = new World(t).path('saida');
  fs.writeFileSync(file, '{}\n');
  const open = (): number => fs.readdirSync('/proc/self/fd').length;
  const before = open();
  for (let i = 0; i < 20; i++) readStream(file);
  assert.equal(open(), before);
});
