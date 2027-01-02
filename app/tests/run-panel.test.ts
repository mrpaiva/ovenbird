// O painel sobre o quadro, gerado em HTML pelo Node: o lugar da execução no quadro, os botões e os avisos. Abrir, fechar e rolar são do Electron, em `window.ts`.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { build } from 'esbuild';
import type { Board, Card } from '../../src/board/index.ts';
import type { RunReading } from '../src/controls.ts';
import { type Place, placeOf } from '../src/page/view.ts';

const APP = path.join(import.meta.dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ovenbird-sobre-o-quadro-'));
after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
const outfile = path.join(dir, 'painel.cjs');
await build({
  stdin: {
    contents: `
      import { renderToStaticMarkup } from 'react-dom/server';
      import { BoardView } from './src/page/board-page.tsx';
      import { PanelView } from './src/page/run-panel.tsx';
      const nothing = () => {};
      export const draw = (reading, place) => renderToStaticMarkup(<PanelView reading={reading} place={place} open={nothing} close={nothing} />);
      export const cover = (board, isCovered) => renderToStaticMarkup(<BoardView board={board} choose={nothing}>{isCovered ? <i>painel</i> : undefined}</BoardView>);`,
    resolveDir: APP, sourcefile: 'case.tsx', loader: 'tsx',
  },
  outfile, bundle: true, platform: 'node', format: 'cjs', jsx: 'automatic', loader: { '.png': 'file', '.woff2': 'dataurl', '.css': 'empty' }, logLevel: 'silent',
});
const { draw, cover } = createRequire(import.meta.url)(outfile) as { draw: (reading?: RunReading['reading'], place?: Place) => string; cover: (board: Board, isCovered: boolean) => string };

const visible = (html: string): string => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
/** Os botões, na ordem: o nome, e se está desligado. */
const buttons = (html: string): [string, boolean][] => [...html.matchAll(/<button([^>]*)>/g)].map(([, attrs]) => [/aria-label="([^"]*)"/.exec(attrs!)![1]!, attrs!.includes('disabled')]);

const card = (run: string, column: Card['column'], project = 'k1'): Card => ({ run, project, title: run, column });
const BOARD: Board = {
  v: 1, type: 'board', at: '2026-01-01T12:00:00.000Z',
  cards: [card('a', 'you'), card('b', 'you', 'k2'), card('c', 'code'), { ...card('d', 'you'), counted: false }],
  projects: ['k1', 'k2'].map((key) => ({ key, name: key, cancelled: 0, old: 0 })),
};
const RUN = { run: { v: 1, type: 'run', at: 'x', run: 'a', seen: 3, project: 'loja', title: 'Frete', chips: [], steps: [] } } as RunReading['reading'];

test('janela, critério 4: o lugar segue a ordem da coluna, com todos os cartões dela, e o filtro do quadro', () => {
  const you = { column: 'you', name: 'Sua vez' };
  assert.deepEqual(placeOf(BOARD, 'a'), { ...you, turn: { at: 1, of: 3, previous: undefined, next: 'b' } });
  assert.deepEqual(placeOf(BOARD, 'b'), { ...you, turn: { at: 2, of: 3, previous: 'a', next: 'd' } });
  assert.deepEqual(placeOf(BOARD, 'd'), { ...you, turn: { at: 3, of: 3, previous: 'b', next: undefined } });
  assert.deepEqual(placeOf(BOARD, 'd', { key: 'k1', name: 'k1' }), { ...you, turn: { at: 2, of: 2, previous: 'a', next: undefined } });
  assert.deepEqual(placeOf(BOARD, 'c'), { column: 'code', name: 'Código' });
  assert.equal(placeOf(BOARD, 'b', { key: 'k1', name: 'k1' }), undefined);
  assert.equal(placeOf(BOARD, 'sumiu'), undefined);
});

test('janela, critério 4: em Sua vez, o painel diz qual é e leva às vizinhas; nas pontas, o botão fica desligado', () => {
  const middle = draw(RUN, placeOf(BOARD, 'b'));
  assert.equal(visible(middle), 'loja Frete Sua vez, 2 de 3');
  assert.deepEqual(buttons(middle), [['Pergunta anterior', false], ['Próxima pergunta', false], ['Fechar o painel', false]]);
  assert.deepEqual(buttons(draw(RUN, placeOf(BOARD, 'a'))), [['Pergunta anterior', true], ['Próxima pergunta', false], ['Fechar o painel', false]]);
  assert.deepEqual(buttons(draw(RUN, placeOf(BOARD, 'd'))), [['Pergunta anterior', false], ['Próxima pergunta', true], ['Fechar o painel', false]]);
});

test('janela, critério 4: fora de Sua vez, o painel mostra o nome da coluna, e só o botão de fechar; fora do quadro, só o botão', () => {
  const code = draw(RUN, placeOf(BOARD, 'c'));
  assert.equal(visible(code), 'loja Frete Código');
  assert.deepEqual(buttons(code), [['Fechar o painel', false]]);
  const gone = draw(RUN);
  assert.equal(visible(gone), 'loja Frete');
  assert.deepEqual(buttons(gone), [['Fechar o painel', false]]);
});

test('janela, critérios 1 e 9: lendo, com erro do leitor ou com um problema, o painel diz o que houve e continua a poder fechar', () => {
  assert.equal(visible(draw()), 'Lendo a execução…');
  assert.equal(visible(draw({ error: 'Não consegui ler a execução: caiu. Tentando de novo.' })), 'Não consegui ler a execução: caiu. Tentando de novo.');
  assert.equal(visible(draw({ run: { v: 1, type: 'problem', text: 'Não consigo ler esta execução.', why: 'EACCES' } })), 'Não consigo ler esta execução. EACCES');
  for (const html of [draw(), draw({ error: 'x' }), draw({ run: { v: 1, type: 'problem', text: 'x' } })]) assert.deepEqual(buttons(html), [['Fechar o painel', false]]);
});

test('janela, critério 8: o aviso de painel velho fica no alto, num lugar que o leitor de tela conhece e que existe também sem aviso', () => {
  assert.ok(draw({ ...RUN, stale: 'Sem notícias.' } as RunReading['reading']).startsWith('<div class="stale" role="status">Sem notícias.</div>'));
  for (const html of [draw(RUN), draw(), draw({ error: 'x' })]) assert.ok(html.startsWith('<div class="stale" role="status"></div>'));
});

test('janela, critério 1: com o painel aberto, o quadro inteiro deixa de responder, e o painel e o menu, não', () => {
  const open = cover(BOARD, true);
  assert.equal(open.match(/inert=""/g)?.length, 3);
  for (const start of ['<h1 inert="">', '<div class="tabs" role="group" aria-label="Projetos" inert="">', '<div class="scroll" inert="">']) assert.ok(open.includes(start), start);
  assert.ok(open.endsWith('</div></div><i>painel</i></main>'));
  assert.doesNotMatch(cover(BOARD, false), /inert/);
});

test('janela, critérios 1 e 12: o quadro escurece, e o painel tem a largura das telas aprovadas e cabe numa janela menor', () => {
  const css = fs.readFileSync(path.join(APP, 'src/page/page.css'), 'utf8');
  const rule = (selector: string): string => css.split(`\n${selector} {\n`)[1]?.split('\n}')[0] ?? '';
  assert.match(rule('.sheet-scrim'), /position: absolute;\s+inset: 0;\s+background: var\(--scrim\);/);
  assert.match(rule('.sheet'), /top: 8px;\s+right: 8px;\s+bottom: 8px;/);
  assert.match(rule('.sheet'), /width: min\(940px, calc\(100% - 16px\)\);/);
  assert.deepEqual([...css.matchAll(/--scrim: ([^;]+);/g)].map(([, value]) => value), ['rgba(13, 11, 30, 0.28)', 'rgba(3, 2, 10, 0.56)']);
});
