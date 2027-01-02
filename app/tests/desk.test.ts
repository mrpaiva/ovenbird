// O que a janela guarda dos pedidos quando a pessoa fecha o painel ou abre outro: funções puras, sem Electron.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PanelStop, RunPanel } from '../../src/window/index.ts';
import { CANCEL } from '../src/page/box.ts';
import { type Desk, type DeskEvent, draftOf, EMPTY_DESK, nextDesk } from '../src/page/desk.ts';

const STOP: PanelStop = { act: 'approve', question: 'Aprova este caso?', options: [{ verdict: 'approved', title: 'Aprovar e começar' }] };
let hour = 0;
/** Uma leitura nova: cada uma tem a sua hora. */
const read = (run: string, seen = 2, stop: PanelStop | undefined = STOP): RunPanel => ({ v: 1, type: 'run', at: `hora ${++hour}`, run, seen, project: 'loja', title: `T ${run}`, chips: [], steps: [], ...(stop === undefined ? {} : { stop }) });
const news = (run: RunPanel, stale?: string): DeskEvent => ({ type: 'news', id: run.run, reading: { run, ...(stale === undefined ? {} : { stale }) } });
const after = (...events: DeskEvent[]): Desk => events.reduce(nextDesk, EMPTY_DESK);
const open = (run: string): DeskEvent => ({ type: 'open', run });
const sent = (run: string): DeskEvent => ({ type: 'sent', run, option: 'approved' });
const REFUSED = { refused: ['a execução a mudou', 'veja de novo'] };
const refused = (run: string): DeskEvent => ({ type: 'answered', run, outcome: REFUSED });
const done = (run: string): DeskEvent => ({ type: 'answered', run, outcome: { done: true } });
const unknown = (run: string): DeskEvent => ({ type: 'answered', run, outcome: { unknown: 'caiu' } });

test('janela, critério 18: com o painel aberto, a recusa fica na caixa, e não vira aviso', () => {
  const desk = after(open('a'), news(read('a')), sent('a'), refused('a'));
  assert.deepEqual(desk.boxes.get('a')!.notes, ['O Ovenbird não aceitou:', 'a execução a mudou', 'veja de novo']);
  assert.equal(desk.boxes.get('a')!.isOff, false);
  assert.deepEqual(desk.notices, []);
});

test('janela, critério 20: com o painel fechado ou em outra execução, a recusa e a falta de resposta viram aviso com o título do ticket, e o sim não diz nada', () => {
  for (const away of [{ type: 'close' } as const, open('b')]) {
    const sentAway = [open('a'), news(read('a')), sent('a'), away];
    assert.deepEqual(after(...sentAway, refused('a')).notices, [{ id: 0, title: 'T a', lines: ['O Ovenbird não aceitou:', 'a execução a mudou', 'veja de novo'] }]);
    assert.deepEqual(after(...sentAway, unknown('a')).notices, [{ id: 0, title: 'T a', lines: ['Não sei se o pedido foi gravado: caiu. Confira abaixo como a execução ficou.'] }]);
    for (const answer of [done, refused, unknown]) assert.equal(after(...sentAway, answer('a')).boxes.has('a'), false);
    assert.deepEqual(after(...sentAway, done('a')).notices, []);
  }
});

test('janela, critério 20: o aviso fica até a pessoa o fechar, e fechar um não tira o outro', () => {
  const two = after(open('a'), news(read('a')), sent('a'), open('b'), news(read('b')), sent('b'), { type: 'close' }, refused('a'), refused('b'));
  assert.deepEqual(two.notices.map(({ title }) => title), ['T a', 'T b']);
  const opened = [open('a'), news(read('a'))].reduce(nextDesk, two);
  assert.equal(opened.notices.length, 2);
  const one = nextDesk(opened, { type: 'dismiss', id: two.notices[0]!.id });
  assert.deepEqual(one.notices.map(({ title }) => title), ['T b']);
});

test('janela, critério 19: outro painel pode ser aberto e pedir enquanto um pedido anda, e voltar mostra o pedido que anda', () => {
  const both = after(open('a'), news(read('a')), sent('a'), open('b'), news(read('b')), sent('b'));
  assert.deepEqual([...both.boxes].map(([run, box]) => [run, box.sending]), [['a', 'approved'], ['b', 'approved']]);
  const back = [open('a'), news(read('a'))].reduce(nextDesk, both);
  assert.deepEqual([back.boxes.get('a')!.sending, back.boxes.get('a')!.isOff], ['approved', true]);
  assert.deepEqual(nextDesk(back, done('a')).boxes.get('a')!.notes, ['Gravado. O Ovenbird segue daqui.']);
});

test('janela, critério 19: sem pedido a caminho, a caixa não sobrevive ao painel', () => {
  const desk = after(open('a'), news(read('a')), { type: 'close' });
  assert.equal(desk.boxes.size, 0);
  assert.equal(desk.opened, undefined);
  assert.equal(after(open('a'), news(read('a')), open('b')).reading, undefined);
});

test('janela, critério 20: sem saber a resposta, só uma leitura nova libera os botões, e não a mesma com outro aviso de velha', () => {
  const first = read('a');
  const lost = after(open('a'), news(first), sent('a'), unknown('a'));
  assert.equal(lost.boxes.get('a')!.isOff, true);
  const same = nextDesk(lost, news(first, 'pode estar velho'));
  assert.equal(same.boxes.get('a')!.isOff, true);
  assert.deepEqual(same.reading, { run: first, stale: 'pode estar velho' });
  assert.equal(nextDesk(same, news(read('a'))).boxes.get('a')!.isOff, false);
});

test('janela, critério 21: a execução que mudou por fora trava a caixa, e "Ver o que mudou" traz a nova', () => {
  const locked = after(open('a'), news(read('a', 2)), news(read('a', 5)));
  assert.deepEqual([locked.boxes.get('a')!.run.seen, locked.boxes.get('a')!.isOff, locked.boxes.get('a')!.canLook], [2, true, true]);
  const seen = nextDesk(locked, { type: 'look' });
  assert.deepEqual([seen.boxes.get('a')!.run.seen, seen.boxes.get('a')!.isOff], [5, false]);
});

test('janela, critério 19: a notícia de outra execução, e a resposta de um pedido que já não existe, não mudam nada', () => {
  const desk = after(open('a'), news(read('a')));
  assert.equal(nextDesk(desk, news(read('b'))), desk);
  assert.equal(nextDesk(desk, refused('b')), desk);
  assert.equal(nextDesk(desk, { type: 'slow', run: 'b' }), desk);
});

test('janela, critério 20: um problema na leitura não apaga a caixa do pedido que anda', () => {
  const desk = after(open('a'), news(read('a')), sent('a'), { type: 'news', id: 'a', reading: { run: { v: 1, type: 'problem', text: 'Não consigo ler esta execução.' } } });
  assert.equal(desk.boxes.get('a')!.sending, 'approved');
  assert.deepEqual(desk.reading, { run: { v: 1, type: 'problem', text: 'Não consigo ler esta execução.' } });
});

/** A caixa de uma pergunta, com a resposta que os pedidos destes testes mandam. */
const ASK: PanelStop = { ...STOP, act: 'answer' };
const typed = (run: string, text: string, seen = 2): DeskEvent => ({ type: 'typed', run, seen, text });

test('janela, critérios 29 e 30: o texto fica com a recusa, sem resposta e com o painel fechado, e só o sim o apaga', () => {
  const at = { run: 'a', seen: 2 };
  const start = [open('a'), news(read('a', 2, ASK)), typed('a', 'meu'), sent('a')];
  assert.deepEqual(draftOf(after(...start), at), { seen: 2, text: 'meu' });
  for (const answer of [refused('a'), unknown('a')]) {
    assert.equal(draftOf(after(...start, answer), at).text, 'meu');
    assert.equal(draftOf(after(...start, { type: 'close' }, answer), at).text, 'meu');
  }
  assert.equal(draftOf(after(...start, done('a')), at).text, '');
  assert.equal(draftOf(after(...start, { type: 'close' }, done('a')), at).text, '');
  assert.equal(draftOf(after(...start), { run: 'b', seen: 2 }).text, '', 'o de uma execução não aparece em outra');
});

test('janela, critério 21: na pergunta seguinte, o campo começa vazio, e o texto de antes continua à parte, também depois de outro ser escrito', () => {
  const first = after(open('a'), news(read('a')), typed('a', 'de antes'));
  assert.deepEqual(draftOf(first, { run: 'a', seen: 5 }), { seen: 5, text: '', before: 'de antes' });
  const second = nextDesk(first, typed('a', 'novo', 5));
  assert.deepEqual(draftOf(second, { run: 'a', seen: 5 }), { seen: 5, text: 'novo', before: 'de antes' });
  const blank = nextDesk(second, typed('a', ' ', 5));
  assert.deepEqual(draftOf(blank, { run: 'a', seen: 7 }), { seen: 7, text: '', before: 'de antes' }, 'um campo vazio não apaga o que havia');
  assert.deepEqual(draftOf(second, { run: 'a', seen: 7 }), { seen: 7, text: '', before: 'novo' });
});

test('janela, critério 21: o texto de uma pergunta que virou aprovação continua à vista, e o sim da aprovação não o apaga', () => {
  const approving = after(open('a'), news(read('a', 2, ASK)), typed('a', 'de antes'), news(read('a', 5)), { type: 'look' }, sent('a'));
  assert.deepEqual(draftOf(approving, { run: 'a', seen: 5 }), { seen: 5, text: '', before: 'de antes' });
  assert.equal(draftOf(nextDesk(approving, done('a')), { run: 'a', seen: 7 }).before, 'de antes');
});

test('janela, critério 21: o texto de uma pergunta que virou parada continua à vista, e o sim de retomar não o apaga', () => {
  const halt = { act: 'resume', question: 'Retomo?', resume: { label: 'Retomar', line: 'l' } } as const;
  const resuming = after(open('a'), news(read('a', 2, ASK)), typed('a', 'de antes'), news({ ...read('a', 5), stop: halt }), { type: 'look' }, sent('a'));
  assert.equal(draftOf(nextDesk(resuming, done('a')), { run: 'a', seen: 7 }).before, 'de antes');
});

test('janela, critério 37: cancelada a execução, o painel fecha; recusado o pedido, ele fica; e em outro painel nada fecha', () => {
  const cancel: DeskEvent = { type: 'sent', run: 'a', option: CANCEL };
  const start = [open('a'), news(read('a')), typed('a', 'meu'), cancel];
  const closed = after(...start, done('a'));
  assert.equal(closed.opened, undefined);
  assert.equal(closed.boxes.size, 0);
  assert.deepEqual(closed.notices, []);
  const kept = after(...start, refused('a'));
  assert.equal(kept.opened, 'a');
  assert.equal(kept.boxes.get('a')!.isOff, false);
  assert.equal(after(...start, open('b'), done('a')).opened, 'b');
  assert.equal(after(open('a'), news(read('a')), sent('a'), done('a')).opened, 'a', 'só o sim de cancelar fecha o painel');
  assert.equal(after(open('a'), news(read('a')), { type: 'sent', run: 'a', option: 'cancel' }, done('a')).opened, 'a', 'uma resposta chamada cancel é só uma resposta');
});
