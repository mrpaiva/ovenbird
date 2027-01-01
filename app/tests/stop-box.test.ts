// A caixa de "Sua vez" de uma aprovação, gerada em HTML pelo Node: o que `app/src/page/stop-box.tsx` desenha, sem a janela.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { build } from 'esbuild';
import type { PanelStop, RunPanel } from '../../src/panel.ts';
import { type Box, type BoxEvent, nextBox, openBox } from '../src/page/box.ts';
import type { Notice } from '../src/page/desk.ts';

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
      const nothing = () => {};
      export const draw = (box, reading = { run: box.latest }) => renderToStaticMarkup(<PanelView reading={reading} turn={{ box, send: nothing, look: nothing }} open={nothing} close={nothing} />);
      export const drawNotices = (notices) => renderToStaticMarkup(<Notices notices={notices} dismiss={nothing} />);`,
    resolveDir: APP, sourcefile: 'case.tsx', loader: 'tsx',
  },
  outfile, bundle: true, platform: 'node', format: 'cjs', jsx: 'automatic',
  loader: { '.png': 'file', '.woff2': 'dataurl', '.css': 'empty' }, logLevel: 'silent',
});
const { draw, drawNotices } = createRequire(import.meta.url)(outfile) as { draw: (box: Box, reading?: unknown) => string; drawNotices: (notices: Notice[]) => string };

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

test('janela, critério 13: uma parada que a janela ainda não resolve continua com a linha do terminal', () => {
  const html = draw(openBox(asking({ act: 'answer' })));
  assert.equal(html.includes('run-turn'), false);
  assert.ok(text(html).includes('No terminal: ovenbird status aaaaaa'));
});

test('janela, critério 20: o aviso no alto traz o título, as linhas e o botão que o fecha, e sem aviso o lugar fica vazio', () => {
  assert.equal(drawNotices([]), '<div class="notices" role="status"></div>');
  assert.equal(text(drawNotices([{ id: 0, title: 'Frete', lines: ['O Ovenbird não aceitou:', 'mudou'] }])), 'Frete O Ovenbird não aceitou: mudou Fechar o aviso');
});
