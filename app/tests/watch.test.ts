import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Board } from '../../src/board/index.ts';
import type { Reading } from '../src/controls.ts';
import type { News } from '../src/news.ts';
import { watch } from '../src/watch.ts';

const BOARD = { v: 1, type: 'board', at: '2026-01-01T12:00:00.000Z', cards: [], projects: [] } as Board;

/** Vigia leitores que só dizem o que `script` manda, um item por leitor aberto. */
function watched(t: TestContext, ...script: News[][]) {
  const [opened, stopped, seen]: [number[], number[], Reading[]] = [[], [], []];
  const start = performance.now();
  const stop = watch((tell) => {
    const index = opened.push(performance.now() - start) - 1;
    const timer = setTimeout(() => script[index]?.forEach(tell), 10);
    return () => {
      clearTimeout(timer);
      stopped.push(index);
    };
  }, (reading) => seen.push(reading));
  t.after(stop);
  return { opened, stopped, seen, stop };
}

// Passa de 5 s pelo que prova: o intervalo entre as tentativas é de 5 s, e o teste precisa vê-lo inteiro.
test('critérios 44 e 45: outro leitor abre 5 s depois do fim, mesmo que o anterior morra logo; nenhum abre com a janela fechada, nem depois de uma linha estranha', { timeout: 20_000 }, async (t) => {
  const back = watched(t, [{ ended: 'caiu' }], [{ board: BOARD }]);
  const closed = watched(t, [{ ended: 'caiu' }], [{ board: BOARD }]);
  const strange = watched(t, [{ board: BOARD }, 'strange'], [{ board: BOARD }]);
  await sleep(300);
  closed.stop();
  assert.deepEqual([back.opened.length, closed.opened.length, strange.opened.length], [1, 1, 1]);
  await sleep(5700);
  assert.deepEqual([back.opened.length, closed.opened.length, strange.opened.length], [2, 1, 1]);
  assert.ok(back.opened[1]! >= 5000 && back.opened[1]! < 5500, `${back.opened[1]} ms`);
  assert.deepEqual(back.seen, [{ error: 'Não consegui ler as execuções: caiu. Tentando de novo.' }, { board: BOARD }]);
  assert.equal(strange.seen.length, 2);
});

test('critério 43: um quadro ou um aviso igual ao que a página já mostra não é mandado de novo', async (t) => {
  const { seen, stop, stopped } = watched(t, [{ board: BOARD }, 'alive', { board: { ...BOARD } }, { board: { ...BOARD, at: 'x' } }]);
  await sleep(100);
  assert.deepEqual(seen, [{ board: BOARD }, { board: { ...BOARD, at: 'x' } }]);
  stop();
  assert.deepEqual(stopped, [0]);
});
