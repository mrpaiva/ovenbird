import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Board } from '../../src/board/index.ts';
import { type Facts, hear, type News, RUN_WORDS, shown } from '../src/news.ts';

const BOARD = { v: 1, type: 'board', at: '2026-01-01T12:00:00.000Z', cards: [], projects: [] } as Board;
const OTHER = { ...BOARD, at: '2026-01-01T12:00:09.000Z' };
const DIFFERENT = { error: 'A janela e o motor são de versões diferentes. Feche, rode npm run build em app/ e abra de novo.' };
const stale = (hour: string, board = BOARD) => ({ board, stale: `Sem notícias do Ovenbird desde ${hour}. O quadro pode estar velho.` });

/** O que se sabe depois das notícias, cada uma na hora dada em segundos. O relógio do computador marca 09:05 no zero. */
function after(...news: [number, News][]): Facts {
  return news.reduce<Facts>((facts, [second, one]) => hear(facts, one, { clock: second * 1000, wall: new Date(2026, 0, 1, 9, 5, second) }), {});
}

test('critério 43: com 10 s exatos sem notícia não há aviso; depois disso há, com a hora da última notícia, e o quadro fica', () => {
  const facts = after([0, { board: BOARD }]);
  assert.deepEqual(shown(facts, 0), { board: BOARD });
  assert.deepEqual(shown(facts, 10_000), { board: BOARD });
  assert.deepEqual(shown(facts, 10_001), stale('09:05'));
  assert.deepEqual(shown(facts, 86_400_000), stale('09:05'));
});

test('critério 43: um sinal de vida também é notícia, e a primeira que chega tira o aviso', () => {
  const alive = after([0, { board: BOARD }], [60, 'alive']);
  assert.deepEqual(shown(alive, 70_000), { board: BOARD });
  assert.deepEqual(shown(alive, 70_001), stale('09:06'));
  assert.deepEqual(shown(after([0, { board: BOARD }], [60, { board: OTHER }]), 60_000), { board: OTHER });
});

test('critério 43: mudar a hora do computador não cria nem esconde o aviso', () => {
  const at = (wall: Date): Facts => hear({}, { board: BOARD }, { clock: 0, wall });
  for (const wall of [new Date(2020, 0, 1, 23, 59), new Date(2040, 0, 1, 0, 0)]) {
    assert.deepEqual(shown(at(wall), 10_000), { board: BOARD });
    assert.notDeepEqual(shown(at(wall), 10_001), { board: BOARD });
  }
});

test('critério 44: o fim do leitor mostra o aviso na hora, com a última notícia, e só outra notícia o tira', () => {
  const ended = after([0, { board: BOARD }], [60, 'alive'], [125, { ended: 'caiu' }]);
  assert.deepEqual(shown(ended, 60_001), stale('09:06'), 'na hora, sem esperar 10 s, e com a hora da última notícia, e não a do fim');
  const again = hear(ended, { ended: 'caiu de novo' }, { clock: 130_000, wall: new Date(2026, 0, 1, 9, 7, 10) });
  assert.deepEqual(shown(again, 130_000), stale('09:06'));
  assert.deepEqual(shown(hear(again, { board: OTHER }, { clock: 135_000, wall: new Date(2026, 0, 1, 9, 7, 15) }), 135_000), { board: OTHER });
});

test('critério 44: sem nenhum quadro, o fim do leitor diz o erro, o do último, e que a janela tenta de novo', () => {
  assert.equal(shown({}, 0), undefined);
  assert.equal(shown(after([1, 'alive']), 60_000), undefined);
  const failed = after([1, { ended: 'EACCES: sem permissão' }]);
  assert.deepEqual(shown(failed, 1000), { error: 'Não consegui ler as execuções: EACCES: sem permissão. Tentando de novo.' });
  assert.deepEqual(shown(hear(failed, { ended: 'outro' }, { clock: 6000, wall: new Date() }), 6000), { error: 'Não consegui ler as execuções: outro. Tentando de novo.' });
  assert.deepEqual(shown(hear(failed, { board: BOARD }, { clock: 6000, wall: new Date() }), 6000), { board: BOARD });
});

test('critério 45: uma linha que a janela não entende tira o quadro, e nada do que vem depois o traz de volta', () => {
  assert.deepEqual(shown(after([0, 'strange']), 0), DIFFERENT);
  const strange = after([0, { board: BOARD }], [1, 'strange']);
  assert.deepEqual(shown(strange, 1000), DIFFERENT);
  for (const news of [{ board: OTHER }, 'alive', { ended: 'x' }] as News[]) assert.deepEqual(shown(hear(strange, news, { clock: 2000, wall: new Date() }), 60_000), DIFFERENT);
});

test('janela, critério 8: no painel, os 10 s e a hora são os mesmos do quadro, e as frases são as dele', () => {
  const run = { v: 1 as const, type: 'problem' as const, text: 'x' };
  const now = { clock: 0, wall: new Date(2026, 0, 1, 9, 5) };
  const facts = hear({}, { run }, now);
  assert.deepEqual(shown(facts, 10_000, RUN_WORDS), { run });
  assert.deepEqual(shown(facts, 10_001, RUN_WORDS), { run, stale: 'Sem notícias do Ovenbird desde 09:05. O painel pode estar velho.' });
  assert.deepEqual(shown(hear({}, { ended: 'caiu' }, now), 0, RUN_WORDS), { error: 'Não consegui ler a execução: caiu. Tentando de novo.' });
});
