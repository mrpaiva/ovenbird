import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RunPanel } from '../../src/window/index.ts';
import type { Outcome } from '../src/order.ts';
import { type Box, type BoxEvent, nextBox, openBox } from '../src/page/box.ts';

const TEXT = '{"v":1,"type":"run","at":"2026-01-01T12:00:00.000Z","run":"aaaaaa","seen":2,"project":"loja","title":"Frete","chips":[],"steps":[],"stop":{"act":"approve","question":"Aprova este caso?","options":[]}}';
const UNKNOWN = 'Não sei se o pedido foi gravado: caiu. Confira abaixo como a execução ficou.';
const WAITING = 'Ainda estou esperando o motor. Não precisa clicar de novo.';
const CHANGED = 'A execução mudou.';
const SAVED = 'Gravado. O Ovenbird segue daqui.';
const REFUSED = 'O Ovenbird não aceitou:';

/** A leitura N, com `stop`: a mensagem que espera a pessoa. */
const reading = (seen: number, more: Record<string, unknown> = {}): RunPanel => ({ ...JSON.parse(TEXT), seen, ...more }) as RunPanel;
/** A leitura N andando: a mesma, sem `stop`. */
function walking(seen: number, more: Record<string, unknown> = {}): RunPanel {
  const run = { ...JSON.parse(TEXT), seen, ...more } as Record<string, unknown>;
  delete run.stop;
  return run as RunPanel;
}
/** A caixa depois de aplicar os eventos um a um. */
const after = (box: Box, ...events: BoxEvent[]): Box => events.reduce(nextBox, box);
/** O resumo de uma caixa, como o critério pede. */
const summary = (box: Box) => [box.run.seen, box.latest.seen, box.isOff, box.canLook, box.sending, box.notes];

const sent = (option: string): BoxEvent => ({ type: 'sent', option });
const read = (run: RunPanel): BoxEvent => ({ type: 'read', run });
const answered = (outcome: Outcome): BoxEvent => ({ type: 'answered', outcome });
const SLOW: BoxEvent = { type: 'slow' };
const LOOK: BoxEvent = { type: 'look' };

test('janela, critério 18: a recusa sai com as linhas como vieram, e os botões voltam quando a execução não mudou', () => {
  const lines = ['  um  ', 'dois: “x” ; \t', 'três\u00a0'];
  const box = after(openBox(reading(2)), sent('approved'), answered({ refused: lines }));
  assert.deepEqual(summary(box), [2, 2, false, false, null, [REFUSED, ...lines]]);
});

test('janela, critério 18: uma recusa troca a frase de espera, que já não vale', () => {
  const box = after(openBox(reading(2)), sent('approved'), SLOW, answered({ refused: ['um'] }));
  assert.deepEqual(box.notes, [REFUSED, 'um']);
});

test('janela, critério 18: com latest de mesmo seen e outro title, a recusa põe esse título em run', () => {
  const box = after(openBox(reading(2)), sent('approved'), read(reading(2, { title: 'Novo' })), answered({ refused: ['um'] }));
  assert.equal(box.run.title, 'Novo');
  assert.equal(box.isOff, false);
});

test('janela, critério 18: com latest de outro seen, a recusa trava a caixa com a frase de mudança', () => {
  const box = after(openBox(reading(2)), sent('approved'), read(reading(3)), answered({ refused: ['um'] }));
  assert.deepEqual(summary(box), [2, 3, true, true, null, [REFUSED, 'um', CHANGED]]);
});

test('janela, critério 18: depois de uma recusa, duas leituras de outro seen deixam um só "A execução mudou."', () => {
  const box = after(openBox(reading(2)), sent('approved'), answered({ refused: ['um'] }), read(reading(3)), read(reading(4)));
  assert.deepEqual(summary(box), [2, 4, true, true, null, [REFUSED, 'um', CHANGED]]);
});

test('janela, critério 18: um pedido novo depois da recusa esvazia as frases de antes', () => {
  const box = after(openBox(reading(2)), sent('approved'), answered({ refused: ['um'] }), sent('approved'));
  assert.deepEqual(summary(box), [2, 2, true, false, 'approved', []]);
});

test('janela, critério 19: um segundo pedido com a caixa desligada devolve a mesma caixa', () => {
  const box = after(openBox(reading(2)), sent('approved'));
  assert.equal(nextBox(box, sent('approved_short')), box);
});

test('janela, critério 19: os 10 s sem resposta põem só a frase de espera', () => {
  const box = after(openBox(reading(2)), sent('approved'), SLOW);
  assert.deepEqual(box.notes, [WAITING]);
});

test('janela, critério 19: uma leitura com o pedido a caminho só troca latest', () => {
  const box = after(openBox(reading(2)), sent('approved'), read(walking(3)));
  assert.deepEqual(summary(box), [2, 3, true, false, 'approved', []]);
});

test('janela, critério 19: com "Gravado", uma leitura de mesmo seen mantém a frase e os botões desligados', () => {
  const box = after(openBox(reading(2)), sent('approved'), answered({ done: true }), read(reading(2, { title: 'Novo' })));
  assert.equal(box.run.title, 'Novo');
  assert.deepEqual(summary(box), [2, 2, true, false, null, [SAVED]]);
});

test('janela, critério 19: com "Gravado", uma leitura andando e outra à espera, de mesmo seen, não religam os botões; só outro seen abre a caixa', () => {
  const box = after(openBox(reading(2)), sent('approved'), answered({ done: true }), read(walking(2)));
  assert.deepEqual(summary(box), [2, 2, true, false, null, [SAVED]]);
  const waiting = after(box, read(reading(2)));
  assert.deepEqual(summary(waiting), [2, 2, true, false, null, [SAVED]]);
  assert.equal(nextBox(waiting, sent('approved')), waiting);
  assert.deepEqual(after(waiting, read(reading(3))), openBox(reading(3)));
});

test('janela, critério 19: com "Gravado", a caixa vira a de openBox com uma leitura de outro seen que chegou antes', () => {
  const box = after(openBox(reading(2)), sent('approved'), read(reading(3)), answered({ done: true }));
  assert.deepEqual(box, openBox(reading(3)));
});

test('janela, critério 20: sem resposta, a frase tem o texto inteiro e os botões seguem desligados', () => {
  const box = after(openBox(reading(2)), sent('approved'), answered({ unknown: 'caiu' }));
  assert.deepEqual(summary(box), [2, 2, true, false, null, [UNKNOWN]]);
});

test('janela, critério 20: os botões seguem desligados mesmo com uma leitura de outro seen antes da resposta', () => {
  const box = after(openBox(reading(2)), sent('approved'), read(walking(3)), answered({ unknown: 'caiu' }));
  assert.deepEqual(summary(box), [2, 3, true, false, null, [UNKNOWN]]);
});

test('janela, critério 20: uma leitura de mesmo seen libera os botões e mantém a frase', () => {
  const box = after(openBox(reading(2)), sent('approved'), answered({ unknown: 'caiu' }), read(reading(2)));
  assert.deepEqual(summary(box), [2, 2, false, false, null, [UNKNOWN]]);
});

test('janela, critério 20: uma leitura que não espera a pessoa libera os botões e mantém a frase', () => {
  const box = after(openBox(reading(2)), sent('approved'), answered({ unknown: 'caiu' }), read(walking(3)));
  assert.deepEqual(summary(box), [3, 3, false, false, null, [UNKNOWN]]);
});

test('janela, critério 20: a frase some quando a execução, já andando, para em outra pergunta', () => {
  const walked = after(openBox(reading(2)), sent('approved'), answered({ unknown: 'caiu' }), read(walking(3)));
  assert.deepEqual(after(walked, read(reading(4))), openBox(reading(4)));
});

test('janela, critério 20: uma leitura com outra pergunta trava a caixa, com a frase e "A execução mudou."', () => {
  const box = after(openBox(reading(2)), sent('approved'), answered({ unknown: 'caiu' }), read(reading(4)));
  assert.deepEqual(summary(box), [2, 4, true, true, null, [UNKNOWN, CHANGED]]);
});

test('janela, critério 20: um pedido novo apaga a frase de falta de resposta', () => {
  const box = after(openBox(reading(2)), sent('approved'), answered({ unknown: 'caiu' }), read(reading(2)), sent('approved'));
  assert.deepEqual(summary(box), [2, 2, true, false, 'approved', []]);
});

test('janela, critério 21: uma leitura de outro seen trava a caixa, com e sem stop', () => {
  assert.deepEqual(summary(after(openBox(reading(2)), read(walking(3)))), [2, 3, true, true, null, [CHANGED]]);
  assert.deepEqual(summary(after(openBox(reading(2)), read(reading(3)))), [2, 3, true, true, null, [CHANGED]]);
});

test('janela, critério 21: travada, outra leitura, também a de mesmo seen, só troca latest', () => {
  const box = after(openBox(reading(2)), read(walking(3)), read(reading(2)));
  assert.deepEqual(summary(box), [2, 2, true, true, null, [CHANGED]]);
});

test('janela, critério 21: travada, um pedido devolve a mesma caixa', () => {
  const box = after(openBox(reading(2)), read(walking(3)));
  assert.equal(nextBox(box, sent('approved')), box);
});

test('janela, critério 21: "Ver o que mudou" dá exatamente openBox com a última leitura', () => {
  const box = after(openBox(reading(2)), read(walking(3)));
  assert.deepEqual(nextBox(box, LOOK), openBox(walking(3)));
});

test('janela, critério 21: uma leitura andando segue andando, e uma que espera abre caixa nova', () => {
  const box = after(openBox(walking(2)), read(walking(3)));
  assert.deepEqual(summary(box), [3, 3, false, false, null, []]);
  assert.deepEqual(nextBox(box, read(reading(4))), openBox(reading(4)));
});

test('janela, critérios 18 a 21: os eventos que não se aplicam devolvem a mesma caixa', () => {
  const fresh = openBox(reading(2));
  assert.equal(nextBox(fresh, SLOW), fresh);
  assert.equal(nextBox(fresh, answered({ done: true })), fresh);
  assert.equal(nextBox(fresh, answered({ refused: ['um'] })), fresh);
  assert.equal(nextBox(fresh, answered({ unknown: 'caiu' })), fresh);
  assert.equal(nextBox(fresh, LOOK), fresh);
  const walkingBox = openBox(walking(2));
  assert.equal(nextBox(walkingBox, sent('approved')), walkingBox);
});

test('janela, critérios 18 a 21: nextBox não muda a caixa, o evento nem a mensagem', () => {
  const message = reading(2);
  const messageBefore = structuredClone(message);
  const boxes = [openBox(message), after(openBox(reading(2)), sent('approved')), after(openBox(reading(2)), read(walking(3)))];
  const events: BoxEvent[] = [read(reading(3)), sent('approved'), SLOW, answered({ done: true }), answered({ refused: ['um'] }), answered({ unknown: 'caiu' }), LOOK];
  for (const box of boxes) {
    for (const event of events) {
      const before = structuredClone([box, event]);
      nextBox(box, event);
      assert.deepEqual([box, event], before);
    }
  }
  assert.deepEqual(message, messageBefore);
});
