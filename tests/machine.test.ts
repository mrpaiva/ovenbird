import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { bwrapProblem, checkIsolation, freeBytes, freeSpaceProblem, runInBox } from '../src/system/machine.ts';
import { acquireLock, waitForLock } from '../src/system/lock.ts';
import { World } from './world.ts';

const FUNCTIONS = /^(?:export )?(?:async )?function (?:freeBytes|freeSpaceProblem|checkIsolation|runInBox)\(/gm;

test('módulos, critério 14: a conferência do disco e da caixa fica em src/system/machine.ts', (t) => {
  const world = new World(t);
  const saved = process.env.PATH;
  t.after(() => {
    process.env.PATH = saved;
  });
  assert.equal(freeSpaceProblem(2147483648, '/x'), undefined);
  assert.equal(freeSpaceProblem(2147483647, '/x'), 'há 2.0 GiB livres em /x, e uma execução pede ao menos 2; libere espaço nesse disco');

  const empty = world.path('vazio');
  fs.mkdirSync(empty);
  process.env.PATH = empty;
  assert.equal(bwrapProblem(), 'não achei o bwrap; instale com: sudo apt install bubblewrap');

  const fake = world.path('falso');
  fs.mkdirSync(fake);
  fs.writeFileSync(path.join(fake, 'bwrap'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  process.env.PATH = fake;
  assert.equal(bwrapProblem(), undefined);

  assert.equal(typeof freeBytes, 'function');
  assert.equal(typeof checkIsolation, 'function');
  assert.equal(typeof runInBox, 'function');

  // A busca precisa achar as quatro funções em src/system/machine.ts, e nenhuma em src/agent/preflight.ts, ou não prova nada.
  const count = (file: string) => (fs.readFileSync(path.join(import.meta.dirname, '..', 'src', file), 'utf8').match(FUNCTIONS) ?? []).length;
  assert.equal(count('system/machine.ts'), 4);
  assert.equal(count('agent/preflight.ts'), 0);
});

test('módulos, critério 14: waitForLock recusa a trava ocupada sem deixar o arquivo aberto, e pega a livre', (t) => {
  const world = new World(t);
  const file = world.path('trava');
  const held = acquireLock(file);
  assert.notEqual(held, undefined);
  let second: number | undefined;
  try {
    const openBefore = fs.readdirSync('/proc/self/fd').length;
    assert.throws(() => waitForLock(file, false, { PATH: process.env.PATH! }), { message: 'o flock saiu com 1' });
    assert.equal(fs.readdirSync('/proc/self/fd').length, openBefore);

    fs.closeSync(held!);
    second = waitForLock(file, true, { PATH: process.env.PATH! });
    assert.equal(typeof second, 'number');
    assert.equal(acquireLock(file), undefined);
  } finally {
    if (second !== undefined) fs.closeSync(second);
  }
});
