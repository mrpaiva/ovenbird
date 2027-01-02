// A caixa de "Sua vez" de uma aprovação, gerada em HTML pelo Node: o que `app/src/page/stop-box.tsx` desenha, sem a janela.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { build } from 'esbuild';
import type { PanelCancel, PanelStop, RunPanel } from '../../src/window/index.ts';
import { type Box, CANCEL as CHOSEN_CANCEL, type BoxEvent, nextBox, openBox } from '../src/page/box.ts';
import type { Draft, Notice } from '../src/page/desk.ts';

const APP = path.join(import.meta.dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ovenbird-caixa-'));
after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
const outfile = path.join(dir, 'caixa.cjs');
await build({
  stdin: {
    contents: `
      import { renderToStaticMarkup } from 'react-dom/server';
      import { Notices } from './src/page/board-page.tsx';
      import { PanelView } from './src/page/run-panel.tsx';
      import { Confirm } from './src/page/stop-box.tsx';
      const nothing = () => {};
      export const draw = (box, reading = { run: box.latest }, draft = { seen: box.run.seen, text: '' }) => renderToStaticMarkup(<PanelView reading={reading} turn={{ box, draft, type: nothing, send: nothing, look: nothing }} open={nothing} close={nothing} />);
      export const drawConfirm = (cancel) => renderToStaticMarkup(<Confirm cancel={cancel} isOff={false} confirm={nothing} close={nothing} />);
      export const drawNotices = (notices) => renderToStaticMarkup(<Notices notices={notices} dismiss={nothing} />);`,
    resolveDir: APP, sourcefile: 'case.tsx', loader: 'tsx',
  },
  outfile, bundle: true, platform: 'node', format: 'cjs', jsx: 'automatic',
  loader: { '.png': 'file', '.woff2': 'dataurl', '.css': 'empty' }, logLevel: 'silent',
});
const { draw, drawConfirm, drawNotices } = createRequire(import.meta.url)(outfile) as { drawConfirm: (cancel: PanelCancel) => string; draw: (box: Box, reading?: unknown, draft?: Draft) => string; drawNotices: (notices: Notice[]) => string };

const FULL = { verdict: 'approved', title: 'Completo', help: 'planeja antes' };
const SHORT = { verdict: 'approved_short', title: 'Curto', help: 'vai direto ao código' };
const AGAIN = { verdict: 'change_ticket', title: 'Ler o ticket de novo', help: 'Para mudar o ticket, edite /x/t.md e clique aqui.' };
const PATHS = { chosen: 'short' as const, locked: false, line: 'Sugiro o curto: 1 caso.', why: 'O completo planeja antes.' };
const INTRO = 'Você confere o que tem que dar. Depois do sim, isso não muda sem você.';
const asking = (stop: Partial<PanelStop> = {}): RunPanel => ({
  v: 1, type: 'run', at: 'agora', run: 'aaaaaa', seen: 2, project: 'loja', title: 'Frete', chips: [], steps: [{ name: 'Aprovar', kind: 'person', state: 'you' }], heading: 'Aprovar', intro: INTRO,
  stop: { act: 'approve', question: 'Aprova estes 2 casos?', ago: 'há 17 min', options: [{ ...FULL, title: 'Aprovar e começar' }, AGAIN], ...stop },
});

/** A caixa depois destes acontecimentos. */
const then = (box: Box, ...events: BoxEvent[]): Box => events.reduce(nextBox, box);

const text = (html: string): string => html.replace(/<[^>]*>/g, ' ').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
/** A caixa, do começo dela ao fim do painel. */
const turnOf = (html: string): string => html.slice(html.indexOf('<div class="run-turn"'));
/** Cada botão da caixa, com o nome e se está desligado. */
const buttons = (html: string): [string, boolean][] => [...turnOf(html).matchAll(/<button([^>]*)>(.*?)<\/button>/g)].map(([, attributes, name]) => [text(name!), attributes!.includes('disabled=""')]);
/** Cada escolha do caminho: o texto, se está marcada e se está desligada. */
const choices = (html: string): [string, boolean, boolean][] => [...html.matchAll(/<label[^>]*>(<input[^>]*>)(.*?)<\/label>/g)].map(([, input, name]) => [text(name!), input!.includes('checked=""'), input!.includes('disabled=""')]);

test('janela, critério 13: sem caminho curto, a caixa traz a espera, a pergunta, aprovar e ler o ticket de novo', () => {
  const html = draw(openBox(asking()));
  assert.equal(text(turnOf(html)), 'Sua vez, há 17 min Aprova estes 2 casos? Aprovar e começar Para mudar o ticket, edite /x/t.md e clique aqui. Ler o ticket de novo');
  assert.deepEqual(buttons(html), [['Aprovar e começar', false], ['Ler o ticket de novo', false]]);
  assert.ok(text(html).includes(`Aprovar ${INTRO}`));
  assert.equal(html.includes('No terminal'), false);
});

test('janela, critério 13: sem a espera, a caixa diz só Sua vez', () => {
  assert.match(text(turnOf(draw(openBox(asking({ ago: undefined }))))), /^Sua vez Aprova estes/);
});

test('janela, critério 14: com os dois caminhos, o sugerido vem marcado, com a etiqueta e o motivo', () => {
  const both = { options: [FULL, SHORT, AGAIN] };
  const html = draw(openBox(asking({ ...both, paths: PATHS })));
  assert.ok(text(html).includes('Caminho. Sugiro o curto: 1 caso.'));
  assert.deepEqual(choices(html), [['Completo planeja antes', false, false], ['Curto Sugerido vai direto ao código', true, false]]);
  assert.ok(text(html).includes('O completo planeja antes. Aprovar e começar'));
  const full = draw(openBox(asking({ ...both, paths: { ...PATHS, chosen: 'full' } })));
  assert.deepEqual(choices(full), [['Completo Sugerido planeja antes', true, false], ['Curto vai direto ao código', false, false]]);
});

test('janela, critério 14: trancado, o curto aparece desligado com o motivo, e vai o completo', () => {
  const html = draw(openBox(asking({ options: [FULL, AGAIN], paths: { chosen: 'full', locked: true, line: 'Só o completo: o risco é alto.', why: 'O ticket diz risk: high.' } })));
  assert.deepEqual(choices(html), [['Curto O ticket diz risk: high.', false, true], ['Completo planeja antes', true, false]]);
  assert.equal(text(html).split('O ticket diz risk: high.').length, 2, 'o motivo aparece uma vez só');
  assert.equal(html.includes('Sugerido'), false);
});

test('janela, critérios 14 e 25: com erros, eles ficam no lugar de aprovar, e só resta ler o ticket de novo', () => {
  const html = draw(openBox(asking({ options: [AGAIN], errors: ['falta a seção ## Cases', 'critério 2 sem caso'] })));
  assert.match(text(turnOf(html)), /Aprova estes 2 casos\? falta a seção ## Cases critério 2 sem caso Para mudar o ticket/);
  assert.deepEqual(buttons(html), [['Ler o ticket de novo', false]]);
  assert.deepEqual(choices(html), []);
});

test('janela, critério 19: com um pedido a caminho, tudo se desliga, e Enviando… fica só no que foi clicado', () => {
  const open = openBox(asking({ options: [FULL, SHORT, AGAIN], paths: PATHS }));
  const approving = draw(nextBox(open, { type: 'sent', option: 'approved' }));
  assert.deepEqual(buttons(approving), [['Enviando…', true], ['Ler o ticket de novo', true]]);
  assert.deepEqual(choices(approving).map(([, isChosen, isOff]) => [isChosen, isOff]), [[true, true], [false, true]], 'a marcada é a que foi mandada, e não a sugerida');
  assert.deepEqual(buttons(draw(nextBox(open, { type: 'sent', option: 'change_ticket' }))), [['Aprovar e começar', true], ['Enviando…', true]]);
});

test('janela, critérios 18 e 21: as frases ficam num lugar que o leitor de tela anuncia, e Ver o que mudou é o único botão ligado de uma caixa travada', () => {
  const open = openBox(asking());
  assert.ok(draw(open).includes('<div class="run-notes" role="status"></div>'));
  const refused = draw(then(open, { type: 'sent', option: 'approved' }, { type: 'answered', outcome: { refused: ['a\u001bb', 'c'] } }));
  assert.match(refused, /<div class="run-notes" role="status"><p>O Ovenbird não aceitou:<\/p><p>a b<\/p><p>c<\/p><\/div>/);
  const changed = draw(nextBox(open, { type: 'read', run: { ...asking({ question: 'Aprova a versão 2?' }), seen: 5, title: 'Outro título' } }));
  assert.deepEqual(buttons(changed), [['Ver o que mudou', false], ['Aprovar e começar', true], ['Ler o ticket de novo', true]]);
  assert.ok(text(changed).includes('Aprova estes 2 casos?'));
  assert.equal(text(changed).includes('Outro título') || text(changed).includes('versão 2'), false, 'nada da versão nova aparece antes do clique');
});

test('janela, critério 20: quando a execução já não espera aprovação, as frases do pedido ficam no alto, e a caixa sai', () => {
  const coding: RunPanel = { ...asking(), seen: 3, heading: undefined, intro: undefined, stop: undefined, steps: [{ name: 'Planejar', kind: 'agent', state: 'now' }] };
  const unsure = then(openBox(asking()), { type: 'sent', option: 'approved' }, { type: 'answered', outcome: { unknown: 'caiu' } }, { type: 'read', run: coding });
  const html = draw(unsure);
  assert.equal(html.includes('run-turn'), false);
  assert.ok(text(html).includes('Não sei se o pedido foi gravado: caiu. Confira abaixo como a execução ficou.'));
});

test('janela, critério 20: com a leitura em erro, as frases do pedido continuam à vista, sem o botão que não teria o que mostrar', () => {
  const unsure = then(openBox(asking()), { type: 'sent', option: 'approved' }, { type: 'answered', outcome: { unknown: 'caiu' } });
  const broken = { error: 'Não consegui ler a execução: EACCES. Tentando de novo.' };
  const html = text(draw(unsure, broken));
  assert.ok(html.includes('Não sei se o pedido foi gravado: caiu.'));
  assert.ok(html.includes('Não consegui ler a execução: EACCES. Tentando de novo.'));
  assert.equal(draw(openBox(asking()), broken).includes('run-notes'), false);
});

test('janela, critério 20: o aviso no alto traz o título, as linhas e o botão que o fecha, e sem aviso o lugar fica vazio', () => {
  assert.equal(drawNotices([]), '<div class="notices" role="status"></div>');
  assert.equal(text(drawNotices([{ id: 0, title: 'Frete', lines: ['O Ovenbird não aceitou:', 'mudou'] }])), 'Frete O Ovenbird não aceitou: mudou Fechar o aviso');
});

const FIX = { verdict: 'fix', title: 'Continuar', help: 'o próximo passo é Planejar' };
const ACCEPT = { verdict: 'accept', title: 'Aceitar sem prova', help: 'a entrega registra o que não foi provado' };
const question = (stop: Partial<PanelStop> = {}): RunPanel => ({
  ...asking(), heading: 'Decidir o que apareceu', intro: '1 de 2 casos passaram na 2ª tentativa.',
  stop: { act: 'answer', question: 'Isto ficou sem prova. Aceita assim?', ago: 'há 4 min', options: [ACCEPT, FIX], textGoesTo: 'fix', ...stop },
});
const field = (html: string): string => html.slice(html.indexOf('<textarea'), html.indexOf('</textarea>'));

test('janela, critério 26: a pergunta mostra, na ordem, os casos que passaram, o resumo do último passo, o motivo e o que já foi tentado', () => {
  const html = text(draw(openBox(question({ why: 'Mudei o frete.', reason: 'O aviso diz o contrário.', tried: ['mudar o texto', 'mudar a conta'] }))));
  const order = ['Decidir o que apareceu 1 de 2 casos passaram na 2ª tentativa.', 'Mudei o frete.', 'O aviso diz o contrário.', 'Já tentei:', 'mudar o texto', 'mudar a conta', 'Sua vez, há 4 min', 'Isto ficou sem prova. Aceita assim?'];
  assert.deepEqual(order.map((part) => html.indexOf(part)).toSorted((a, b) => a - b), order.map((part) => html.indexOf(part)));
  assert.equal(html.includes('No terminal:'), false);
  assert.ok(order.every((part) => html.includes(part)));
  assert.equal(text(draw(openBox(question()))).includes('Já tentei:'), false);
});

test('janela, critério 27: uma linha por resposta, na ordem do motor, com o título, o apoio e a tecla, até a nona', () => {
  assert.deepEqual(buttons(draw(openBox(question()))), [['Aceitar sem prova a entrega registra o que não foi provado 1', false], ['Continuar o próximo passo é Planejar 2', false], ['Enviar', true]]);
  const many = Array.from({ length: 10 }, (_, i) => ({ verdict: `v${i}`, title: `Seguir ${i}`, help: 'x' }));
  const named = buttons(draw(openBox(question({ options: many })))).map(([name]) => name);
  assert.deepEqual(named.slice(8), ['Seguir 8 x 9', 'Seguir 9 x']);
});

test('janela, critério 29: o campo diz com que resposta "Enviar" vai, e ele só se liga com texto; sem resposta para o texto, não há campo', () => {
  const draft = (written: string): Draft => ({ seen: 2, text: written });
  const isOff = (written: string): boolean => buttons(draw(openBox(question()), undefined, draft(written))).at(-1)![1];
  assert.ok(text(draw(openBox(question()))).includes('O texto vai junto com a opção que você clicar. Enviar usa “Continuar”.'));
  assert.deepEqual([isOff(''), isOff(' \n '), isOff('assim')], [true, true, false]);
  assert.ok(field(draw(openBox(question()))).includes('maxLength="10000"'));
  const none = draw(openBox(question({ textGoesTo: undefined })));
  assert.equal(none.includes('<textarea'), false);
  assert.equal(none.includes('Enviar'), false);
});

test('janela, critérios 19 e 30: com o pedido a caminho, o texto fica e não muda; recusado, a recusa aparece, e ele volta a poder mudar', () => {
  const draft: Draft = { seen: 2, text: 'o meu texto' };
  const sent = then(openBox(question()), { type: 'sent', option: 'fix' });
  const going = draw(sent, undefined, draft);
  assert.ok(field(going).includes('readOnly=""') && field(going).endsWith('o meu texto'));
  assert.deepEqual(buttons(going).map(([, isOff]) => isOff), [true, true, true]);
  assert.ok(text(going).includes('Enviando…'));
  const refused = draw(then(sent, { type: 'answered', outcome: { refused: ['a resposta não aceita texto'] } }), undefined, draft);
  assert.ok(text(refused).includes('O Ovenbird não aceitou: a resposta não aceita texto'));
  assert.ok(field(refused).endsWith('o meu texto') && !field(refused).includes('readOnly'));
  assert.deepEqual(buttons(refused).map(([, isOff]) => isOff), [false, false, false]);
});

test('janela, critério 21: o que foi escrito para outra pergunta fica acima do campo, como texto, e não dentro dele', () => {
  const html = draw(openBox(question()), undefined, { seen: 2, text: '', before: 'o de <b>antes</b>' });
  assert.ok(html.includes('<p>Você tinha escrito:</p><pre>o de &lt;b&gt;antes&lt;/b&gt;</pre>'));
  assert.equal(field(html).includes('antes'), false);
  assert.ok(html.indexOf('Você tinha escrito:') < html.indexOf('<textarea'));
});

test('janela, critério 21: uma aprovação também mostra o que foi escrito para a pergunta de antes', () => {
  assert.ok(text(draw(openBox(asking()), undefined, { seen: 2, text: '', before: 'de antes' })).includes('Você tinha escrito: de antes'));
  assert.equal(draw(openBox(asking())).includes('Você tinha escrito:'), false);
});

test('janela, critério 29: com 10.000 caracteres, o campo avisa que o resto não entra; com 9.999, não', () => {
  const says = (size: number): boolean => text(draw(openBox(question()), undefined, { seen: 2, text: 'a'.repeat(size) })).includes('O texto chegou ao limite de 10.000 caracteres');
  assert.deepEqual([says(9_999), says(10_000)], [false, true]);
});

test('janela, critério 27: uma pergunta sem resposta que a janela possa dar fica com a linha do terminal', () => {
  const html = draw(openBox(question({ options: [] })));
  assert.equal(html.includes('run-turn'), false);
  assert.ok(text(html).includes('No terminal: ovenbird status aaaaaa'));
});

const RESUME = { label: 'Retomar com mais 30 min', line: 'Retomar continua a mesma conversa, de onde parou, com um limite igual ao primeiro.' };
const STEP = { label: 'Retomar deste passo', line: 'Retomar não abre limite novo: o gasto e o tempo continuam de onde estavam.' };
/** Uma parada, com a frase de abertura, a caixa e o gasto que se quiser. */
const halted = (stop: RunPanel['stop'], more: Partial<RunPanel> = {}): RunPanel => ({ ...asking(), heading: 'Implementar', intro: undefined, ...more, stop });
const limit = (usage: RunPanel['usage']): RunPanel =>
  halted({ act: 'resume', question: 'O tempo acabou no meio de Implementar. Continuo?', ago: 'há 6 min', resume: RESUME }, { intro: 'Parei no limite de tempo. O que já foi feito está guardado.', usage });
/** O quadro do tempo e do gasto: o texto, a largura de cada barra e quantas estão cheias. */
const meters = (html: string): [string, string[], number] => {
  const part = html.slice(html.indexOf('<div class="run-usage"'), html.indexOf('<div class="run-turn"'));
  return [text(part), [...part.matchAll(/width:([^"]+)"/g)].map(([, width]) => width!), part.split('data-over').length - 1];
};

test('janela, critério 31: a parada por limite mostra a frase, o tempo e o gasto contra o que foi liberado, e o botão que diz o que libera', () => {
  const html = draw(openBox(limit({ minutes: 30, of_minutes: 30, usd: 1.12, of_usd: 2 })));
  assert.ok(text(html).includes('Implementar Parei no limite de tempo. O que já foi feito está guardado. Tempo de trabalho 30 min de 30 min Gasto US$ 1,12 de US$ 2,00'));
  assert.deepEqual(meters(html).slice(1), [['100%', '56.00000000000001%'], 1]);
  assert.equal(html.includes('run-alert'), false);
  assert.equal(text(turnOf(html)), `Sua vez, há 6 min O tempo acabou no meio de Implementar. Continuo? ${RESUME.line} Retomar com mais 30 min`);
  assert.deepEqual(buttons(html), [['Retomar com mais 30 min', false]]);
});

test('janela, critério 31: depois de retomar o limite soma; com gasto perdido, "ao menos"; sem limite, sem o "de" e sem barra; passado do limite, a barra para no fim', () => {
  const cases: [NonNullable<RunPanel['usage']>, string, string[], number][] = [
    [{ minutes: 31, of_minutes: 62, usd: 20.08, of_usd: 20 }, 'Tempo de trabalho 31 min de 62 min Gasto US$ 20,08 de US$ 20,00', ['50%', '100%'], 1],
    [{ minutes: 3, of_minutes: 3, usd: 0.5, at_least: true }, 'Tempo de trabalho ao menos 3 min de 3 min Gasto ao menos US$ 0,50', ['100%'], 1],
    [{ minutes: 0, of_minutes: 0.5, usd: 0, of_usd: 0 }, 'Tempo de trabalho 0 min de 0,5 min Gasto US$ 0,00 de US$ 0,00', ['0%', '100%'], 1],
    [{ minutes: 7, usd: 2, of_usd: 4 }, 'Tempo de trabalho 7 min Gasto US$ 2,00 de US$ 4,00', ['50%'], 0],
  ];
  for (const [usage, ...seen] of cases) assert.deepEqual(meters(draw(openBox(limit(usage)))), seen);
});

test('janela, critério 32: no limite do plano, a caixa traz a hora da volta, e não há aviso nem gasto', () => {
  const html = draw(openBox(halted({ act: 'resume', question: 'O limite do seu plano acabou no meio de Implementar. Continuo?', why: 'Ele volta às 15:04.', resume: { label: 'Retomar', line: 'Retomar tenta de novo.' } })));
  assert.equal(text(turnOf(html)), 'Sua vez O limite do seu plano acabou no meio de Implementar. Continuo? Ele volta às 15:04. Retomar tenta de novo. Retomar');
  assert.equal(/run-alert|run-usage/.test(html), false);
});

test('janela, critério 33: a queda e a falha mostram no aviso o que houve e o porquê, uma vez só, e a caixa retoma deste passo', () => {
  for (const [intro, question, why] of [['O Ovenbird caiu às 14:32', 'A execução parou sem terminar. Retomo?', 'Parou em Provar a mudança.'], ['A execução falhou em Implementar.', 'Retomo?', 'claude: <b>erro</b>']] as const) {
    const html = draw(openBox(halted({ act: 'resume', question, why, resume: STEP }, { intro })));
    const alert = html.slice(html.indexOf('<div class="run-alert"'), html.indexOf('<div class="run-turn"'));
    assert.equal(text(alert).replaceAll('&lt;', '<').replaceAll('&gt;', '>'), `${intro} ${why}`);
    assert.equal(text(html).split(intro).length, 2, 'a frase sai uma vez');
    assert.equal(text(turnOf(html)), `Sua vez ${question} ${STEP.line} Retomar deste passo`);
  }
  const plain = draw(openBox(halted({ act: 'resume', question: 'Retomo?', resume: STEP }, { intro: 'A execução falhou em Implementar.' })));
  assert.ok(text(plain).includes('A execução falhou em Implementar. Sua vez'), 'sem o detalhe, só a frase');
  const noHour = draw(openBox(halted({ act: 'resume', question: 'Retomo?', why: 'Parou em Revisar.', resume: STEP })));
  assert.ok(text(turnOf(noHour)).includes('Parou em Revisar.'), 'sem a hora, o lugar fica na caixa');
});

test('janela, critérios 19 e 34: com o pedido a caminho, o botão se desliga e diz Enviando…; recusado, ele volta', () => {
  const sent = then(openBox(limit(undefined)), { type: 'sent', option: 'resume' });
  assert.deepEqual(buttons(draw(sent)), [['Enviando…', true]]);
  const refused = then(sent, { type: 'answered', outcome: { refused: ['ela já voltou'] } });
  assert.deepEqual(buttons(draw(refused)), [['Retomar com mais 30 min', false]]);
  assert.ok(text(turnOf(draw(refused))).includes('O Ovenbird não aceitou: ela já voltou'));
});

test('janela, critério 35: o que só o terminal resolve mostra a pergunta, o motivo e os comandos, sem botão de pedido', () => {
  const stuck = halted({ act: 'terminal', question: 'A fila está presa. O que faço?', why: 'O machine.json não pode ser lido.', hint: 'Para cancelar: ovenbird cancel aaaaaa' });
  const html = draw(openBox(stuck));
  assert.equal(text(turnOf(html)), 'Sua vez A fila está presa. O que faço? O machine.json não pode ser lido. No terminal: ovenbird status aaaaaa Para cancelar: ovenbird cancel aaaaaa');
  assert.ok(html.includes('<code>ovenbird cancel aaaaaa</code>'));
  assert.deepEqual(buttons(html), []);
  assert.equal(text(html).split('No terminal:').length, 2);
  const unknown = draw(openBox(halted({ act: 'terminal', question: 'Parou.' })));
  assert.equal(text(turnOf(unknown)), 'Sua vez Parou. No terminal: ovenbird status aaaaaa');
  // A execução muda por fora: a caixa antiga fica, e só o clique traz a nova.
  const locked = then(openBox(stuck), { type: 'read', run: { ...stuck, seen: 3 } });
  assert.deepEqual(buttons(draw(locked)), [['Ver o que mudou', false]]);
});

test('janela, critério 21: uma parada também mostra o que foi escrito para a pergunta de antes', () => {
  for (const run of [limit(undefined), halted({ act: 'terminal', question: 'Parou.' })]) {
    const html = draw(openBox(run), undefined, { seen: 2, text: '', before: 'uma linha só' });
    assert.ok(text(turnOf(html)).includes('Você tinha escrito: uma linha só'));
  }
});

const CANCEL = { title: 'Cancelar esta execução?', line: '“Frete” sai do quadro.', points: ['O ticket fica guardado.', 'O gasto, US$ 0,47, continua contado.'], button: 'Cancelar a execução' };

test('janela, critérios 36 e 38: o botão de cancelar aparece em toda caixa que traz a confirmação, com o nome que o motor dá, e só nela', () => {
  const stops: [string, RunPanel['stop'], string[]][] = [
    ['aprovação', asking().stop, ['Aprovar e começar', 'Cancelar a execução', 'Ler o ticket de novo']],
    ['aprovação com erro', asking({ options: [AGAIN], errors: ['e'] }).stop, ['Cancelar a execução', 'Ler o ticket de novo']],
    ['pergunta', question().stop, []],
    ['parada', limit(undefined).stop, ['Retomar com mais 30 min', 'Cancelar a execução']],
  ];
  for (const [name, stop, names] of stops) {
    const html = draw(openBox({ ...asking(), stop: { ...stop!, cancel: CANCEL } as RunPanel['stop'] }));
    assert.ok(buttons(html).some(([one, isOff]) => one === 'Cancelar a execução' && !isOff), name);
    if (names.length > 0) assert.deepEqual(buttons(html).map(([one]) => one), names, name);
    assert.equal(html.includes('<dialog'), false, 'a confirmação só abre com o clique');
    assert.equal(draw(openBox({ ...asking(), stop })).includes('Cancelar a execução'), false, `${name}, sem a confirmação`);
  }
  const half = { act: 'terminal' as const, question: 'A nova prova parou no meio.', cancel: { title: 't', line: 'l', button: 'Abandonar a nova prova' } };
  assert.deepEqual(buttons(draw(openBox(halted(half)))), [['Abandonar a nova prova', false]]);
});

test('janela, critérios 36 e 40: a confirmação traz os textos do motor, o foco em Voltar, e o vermelho só no botão que cancela', () => {
  const html = drawConfirm(CANCEL);
  assert.equal(text(html), `${CANCEL.title} ${CANCEL.line} ${CANCEL.points.join(' ')} Voltar Cancelar a execução`);
  assert.match(html, /<button[^>]*autofocus=""[^>]*>Voltar</);
  assert.match(html, /<button[^>]*class="run-danger"[^>]*>Cancelar a execução</);
  assert.equal(html.split('run-danger').length, 2);
  const noPoints = drawConfirm({ title: 'Abandonar a nova prova?', line: 'l', button: 'Abandonar a nova prova' });
  assert.equal(noPoints.includes('<ul'), false);
  assert.equal(draw(openBox({ ...asking(), stop: { ...asking().stop!, cancel: CANCEL } as RunPanel['stop'] })).includes('run-danger'), false, 'na caixa, o botão que só abre a confirmação não é vermelho');
});

test('janela, critério 19: com o cancelar a caminho, Enviando… fica só nele, e tudo se desliga', () => {
  for (const stop of [asking().stop, question().stop, limit(undefined).stop]) {
    const html = draw(then(openBox({ ...asking(), stop: { ...stop!, cancel: CANCEL } as RunPanel['stop'] }), { type: 'sent', option: CHOSEN_CANCEL }));
    assert.equal(buttons(html).filter(([one]) => one === 'Enviando…').length, 1);
    assert.ok(buttons(html).every(([, isOff]) => isOff));
    assert.equal(html.includes('Cancelar a execução'), false);
  }
});
