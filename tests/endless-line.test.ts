import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { type TestContext, test } from 'node:test';
import { exitProblem, follow, hasSession, readStream } from '../src/claude.ts';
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

const count = (seen: string[], line: string): void => void seen.push(line.length > 20 ? `${line.length} letras` : line);

test('linha sem fim: a que passa de 32 MB não conta, e as seguintes contam', (t) => {
  const reader = follow(long(t, LIMIT + 1, '\numa\nduas'), [] as string[], count);
  assert.deepEqual(reader.read(), ['uma']);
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
  assert.deepEqual(reader.read(), []);
  fs.appendFileSync(file, ' da linha\numa\n');
  assert.deepEqual(reader.read(), ['uma']);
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
