import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mock, test } from 'node:test';
import { Journal, parseJournal, UnreadableJournal } from '../src/run/journal.ts';

const line = (seq: number, extra = {}) =>
  JSON.stringify({ v: 1, seq, at: '2026-12-23T21:40:00.000Z', type: 'resumed', step: 'a', reason: 'x', ...extra }) + '\n';

test('7: append só volta depois de gravar e chamar fsync, nessa ordem', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ovenbird-journal-'));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  const journal = new Journal(path.join(dir, 'events.jsonl'));
  const calls: string[] = [];
  const write = fs.writeFileSync;
  const sync = fs.fsyncSync;
  mock.method(fs, 'writeFileSync', (...args: Parameters<typeof write>) => { calls.push('write'); write(...args); });
  mock.method(fs, 'fsyncSync', (fd: number) => { calls.push('fsync'); sync(fd); });
  t.after(() => mock.restoreAll());
  journal.append({ type: 'step_finished', step: 'prove', verdict: 'failed', failure: 'case-2', summary: '...' });
  assert.deepEqual(calls, ['write', 'fsync']);
  const event = JSON.parse(fs.readFileSync(journal.path, 'utf8'));
  assert.match(event.at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  assert.deepEqual({ ...event, at: '' }, {
    v: 1, seq: 1, at: '', type: 'step_finished', step: 'prove', verdict: 'failed', failure: 'case-2', summary: '...',
  });
});

test('25: a última linha incompleta é separada do que é íntegro', () => {
  const good = line(1) + line(2);
  for (const torn of ['{"v":1,"se', '{"v":1,"se\n', line(3).trimEnd()]) {
    const parsed = parseJournal(Buffer.from(good + torn));
    assert.equal(parsed.events.length, 2);
    assert.equal(parsed.goodBytes, good.length);
    assert.equal(parsed.torn, torn.trimEnd());
  }
});

test('25: linha do meio ilegível, seq faltando ou evento desconhecido tornam o registro ilegível', () => {
  for (const content of [
    line(1) + '{"v":1,"se\n' + line(3),
    line(1) + line(3),
    line(1) + '\n' + line(2),
    line(2),
    line(1) + line(2, { type: 'novidade' }),
    line(1) + line(2, { v: 2 }),
  ]) {
    assert.throws(() => parseJournal(Buffer.from(content)), UnreadableJournal);
  }
});
