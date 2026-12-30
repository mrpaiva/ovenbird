// A página do quadro, gerada em HTML pelo Node: a mesma página que a janela desenha, sem a janela. As cores e as medidas vêm do CSS, lido aqui.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { build } from 'esbuild';

const APP = path.join(import.meta.dirname, '..');
const requireFrom = createRequire(import.meta.url);

// Compila a página uma vez. O `BoardPage` é o de `src/page/`, e o React é o de `app/`.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ovenbird-pagina-'));
after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
const outfile = path.join(dir, 'pagina.cjs');
await build({
  stdin: {
    contents: `
      import { renderToStaticMarkup } from 'react-dom/server';
      import { BoardPage } from './src/page/board-page.tsx';
      export const draw = (board, error) => renderToStaticMarkup(<BoardPage board={board} error={error} />);`,
    resolveDir: APP, sourcefile: 'case.tsx', loader: 'tsx',
  },
  outfile, bundle: true, platform: 'node', format: 'cjs', jsx: 'automatic',
  loader: { '.png': 'file', '.woff2': 'dataurl', '.css': 'empty' }, logLevel: 'silent',
});
const { draw } = requireFrom(outfile) as { draw: (board: unknown, error?: string) => string };

type Entry = { title: string; column: string; counted?: boolean; project?: string };
/** Um quadro como `src/board.ts` o monta. Sem `projects`, há um só, `loja`, com a chave `k1`. */
const quadro = (cards: Entry[], projects = [{ key: 'k1', name: 'loja' }]) => ({
  v: 1, type: 'board', at: '2026-01-01T12:00:00.000Z',
  cards: cards.map((card, index) => ({ run: `r${index + 1}`, project: 'k1', ...card })), projects,
});

const SEIS = quadro([
  { title: 'a', column: 'delivered' }, { title: 'b', column: 'you' }, { title: 'c', column: 'queue' }, { title: 'd', column: 'code' },
  { title: 'e', column: 'code' }, { title: 'f', column: 'you', counted: false }, { title: 'g', column: 'check' }, { title: 'h', column: 'delivered' },
]);

const ENTITY: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#x27;': "'" };
const decode = (value: string): string => value.replace(/&(?:amp|lt|gt|quot|#x27);/g, (entity) => ENTITY[entity] ?? entity);
/** O texto de um trecho, sem as marcas e com as entidades trocadas. */
const text = (html: string | undefined): string => decode((html ?? '').replace(/<[^>]*>/g, ''));
/** O que a pessoa lê: cada marca vira espaço, e cada sequência de espaços vira um só. */
const visible = (html: string): string => decode(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
/** O conteúdo de cada elemento com essa marca, na ordem. */
function inside(html: string, tag: string): string[] {
  return [...html.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'g'))].map(([, body]) => body ?? '');
}

type Lane = { klass: string; body: string };
/** As colunas, na ordem: a classe de cada `section` e o que ela tem dentro. */
const lanes = (html: string): Lane[] =>
  [...html.matchAll(/<section class="([^"]*)">([\s\S]*?)<\/section>/g)].map(([, klass, body]) => ({ klass: klass ?? '', body: body ?? '' }));
const laneNamed = (html: string, klass: string): Lane => {
  const found = lanes(html).find((lane) => lane.klass === klass);
  assert.ok(found, `falta a coluna ${klass}`);
  return found;
};
const headOf = (lane: Lane): string => text(inside(lane.body, 'h2')[0]);
const titlesOf = (lane: Lane): string[] => inside(lane.body, 'article').map((one) => text(inside(one, 'h3')[0]));
const NAMES = ['Na fila', 'Prova', 'Código', 'Conferência', 'Sua vez', 'Entregue'];
const KLASSES = ['queue', 'proof', 'code', 'check', 'you', 'delivered'];

// O CSS de `app/src/page/page.css`: o claro, o bloco do escuro, e cada propriedade por seletor.
const CSS = fs.readFileSync(path.join(APP, 'src/page/page.css'), 'utf8');

/** Tira comentários e `@import`, e separa o bloco `@media (prefers-color-scheme: dark)` do resto. */
function themes(css: string): { light: string; dark: string } {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@import[^;]*;/g, '');
  const marker = '@media (prefers-color-scheme: dark) {';
  const start = clean.indexOf(marker);
  assert.notEqual(start, -1, 'falta o bloco do escuro');
  const open = start + marker.length - 1;
  let depth = 0;
  let close = open;
  for (; close < clean.length; close++) {
    if (clean[close] === '{') depth++;
    if (clean[close] === '}' && --depth === 0) break;
  }
  return { light: clean.slice(0, start) + clean.slice(close + 1), dark: clean.slice(open + 1, close) };
}

/** As declarações de cada seletor, juntas: se um seletor aparece duas vezes, vale a última. */
function rules(css: string): Map<string, Map<string, string>> {
  const found = new Map<string, Map<string, string>>();
  for (const [, selector, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const key = (selector ?? '').trim().replace(/\s+/g, ' ');
    const decls = found.get(key) ?? new Map<string, string>();
    for (const decl of (body ?? '').split(';')) {
      const at = decl.indexOf(':');
      if (at >= 0) decls.set(decl.slice(0, at).trim(), decl.slice(at + 1).trim());
    }
    found.set(key, decls);
  }
  return found;
}

const SHEET = themes(CSS);
const CLARO = rules(SHEET.light);
const ESCURO = rules(SHEET.dark);
type Theme = 'claro' | 'escuro';

/** A variável no tema: o escuro cai no claro quando não redefine a variável. */
function variable(theme: Theme, name: string): string {
  const value = (theme === 'escuro' ? ESCURO.get(':root')?.get(name) : undefined) ?? CLARO.get(':root')?.get(name);
  if (value === undefined) throw new Error(`o CSS não define ${name} em :root`);
  return value;
}

/** O valor de uma propriedade num seletor, no tema, com cada `var(--x)` trocado pelo valor dele. Falha se o seletor ou a propriedade não existir. */
function style(theme: Theme, selector: string, prop: string): string {
  const own = theme === 'escuro' ? ESCURO.get(selector)?.get(prop) : undefined;
  const value = own ?? CLARO.get(selector)?.get(prop);
  if (value === undefined) throw new Error(`o CSS não tem ${prop} em ${selector}`);
  return value.replace(/var\((--[\w-]+)\)/g, (_whole, name: string) => variable(theme, name));
}

/** Um svg de dentro do `h2` da coluna. */
function drawingOf(html: string, klass: string): string {
  const svg = inside(laneNamed(html, klass).body, 'h2')[0]?.match(/<svg[\s\S]*?<\/svg>/)?.[0];
  assert.ok(svg, `falta o desenho de ${klass}`);
  return svg;
}

// critério 2
test('critério 2: as seis colunas na ordem, com os oito cartões do caso seis-colunas', () => {
  const found = lanes(draw(SEIS));
  assert.equal(found.length, 6);
  assert.deepEqual(found.map((lane) => lane.klass), KLASSES);
  assert.deepEqual(found.map(headOf), ['Na fila1', 'Prova0', 'Código2', 'Conferência1', 'Sua vez1', 'Entregue2']);
  assert.deepEqual(found.map(titlesOf), [['c'], [], ['d', 'e'], ['g'], ['b', 'f'], ['a', 'h']]);
});

test('critério 2: coluna vazia mostra 0 e continua no lugar, e o quadro vazio tem as seis', () => {
  const found = lanes(draw(quadro([])));
  assert.deepEqual(found.map(headOf), NAMES.map((name) => `${name}0`));
  assert.deepEqual(found.map(titlesOf), [[], [], [], [], [], []]);
});

test('critério 2: cada h2 tem um svg com aria-hidden e só o nome e a contagem como texto', () => {
  for (const lane of lanes(draw(SEIS))) {
    const head = inside(lane.body, 'h2')[0] ?? '';
    assert.match(head, /^<svg[^>]*aria-hidden="true"/, `o desenho de ${lane.klass} não é aria-hidden`);
    const rest = head.replace(/<svg[\s\S]*?<\/svg>/, '');
    // Além do desenho, só dois `span`: o nome e a contagem.
    assert.deepEqual(rest.match(/<[a-z]+/g), ['<span', '<span'], `h2 de ${lane.klass} tem outra marca`);
    assert.match(text(head), /^[^\d]+\d+$/, `h2 de ${lane.klass} não tem nome e contagem`);
  }
});

test('critério 2: counted false aparece e não entra na contagem; counted true entra', () => {
  const found = lanes(draw(quadro([{ title: 'x', column: 'code' }, { title: 'y', column: 'code', counted: false }, { title: 'z', column: 'code', counted: true }])));
  const code = found.find((lane) => lane.klass === 'code')!;
  assert.equal(headOf(code), 'Código2');
  assert.deepEqual(titlesOf(code), ['x', 'y', 'z']);
});

test('critério 2: cada cartão é um article com o projeto no p e o título no h3, na ordem recebida', () => {
  const html = draw(quadro([{ title: 'a', column: 'proof', project: 'k2' }, { title: 'b', column: 'proof', project: 'k1' }], [{ key: 'k1', name: 'loja' }, { key: 'k2', name: 'blog' }]));
  const proof = laneNamed(html, 'proof');
  assert.deepEqual(inside(proof.body, 'article').map((one) => [text(inside(one, 'p')[0]), text(inside(one, 'h3')[0])]), [['blog', 'a'], ['loja', 'b']]);
});

test('critério 2: um projeto que não está na lista aparece como projeto desconhecido', () => {
  const html = draw(quadro([{ title: 'a', column: 'proof', project: 'sumiu' }]));
  assert.deepEqual(inside(laneNamed(html, 'proof').body, 'article').map((one) => text(inside(one, 'p')[0])), ['projeto desconhecido']);
});

test('critério 2: o article não tem botão, link, role, tabindex nem title, e o CSS não tem cursor nem :hover em article ou .cards', () => {
  const html = draw(SEIS);
  for (const one of inside(html, 'article')) assert.doesNotMatch(one, /<button|<a[\s>]|role=|tabindex|title=/);
  for (const sheet of [CLARO, ESCURO]) {
    for (const [selector, decls] of sheet) {
      if (!/article|\.cards/.test(selector)) continue;
      assert.equal(decls.has('cursor'), false, `${selector} tem cursor`);
      assert.equal(selector.includes(':hover'), false, `${selector} tem :hover`);
    }
  }
});

// critério 8
test('critério 8: sem quadro, nenhuma coluna, e o texto da página é ovenbird seguido de Lendo as execuções…', () => {
  const html = draw(undefined);
  assert.equal(lanes(html).length, 0);
  assert.equal(visible(html), 'ovenbird Lendo as execuções…');
  assert.ok(html.includes('<nav') && html.includes('class="scroll"') && html.includes('class="board"'));
  const board = html.slice(html.indexOf('class="board"'));
  assert.ok(board.includes('Lendo as execuções…'), 'a frase precisa estar dentro de .board');
  assert.match(html, /<img src="[^"]*logo[^"]*"/, 'o primeiro img precisa ser o logo');
  assert.deepEqual([...html.matchAll(/<span class="name">([^<]*)<\/span>/g)].map(([, name]) => name), ['ovenbird']);
  assert.equal(html.includes('Nenhum projeto ainda'), false);
});

test('critério 8: sem execução e sem projeto, seis colunas e Nenhum projeto ainda embaixo do logo', () => {
  const html = draw(quadro([], []));
  assert.equal(lanes(html).length, 6);
  const nav = html.slice(html.indexOf('<nav'), html.indexOf('</nav>'));
  assert.ok(nav.includes('Nenhum projeto ainda'));
  assert.ok(nav.indexOf('class="name"') < nav.indexOf('Nenhum projeto ainda'), 'a frase precisa vir depois do logo');
});

test('critério 8: com um projeto e nenhum cartão, a frase Nenhum projeto ainda não aparece', () => {
  assert.equal(draw(quadro([])).includes('Nenhum projeto ainda'), false);
});

// critério 17
test('critério 17: título com HTML sai como texto, sem elemento novo; o projeto também', () => {
  const html = draw(quadro([{ title: '<img src=x onerror=alert(1)>\nfim', column: 'queue' }], [{ key: 'k1', name: '<b>loja</b>' }]));
  const article = inside(html, 'article')[0] ?? '';
  assert.equal(text(inside(article, 'h3')[0]), '<img src=x onerror=alert(1)> fim');
  assert.equal(text(inside(article, 'p')[0]), '<b>loja</b>');
  assert.deepEqual([...article.matchAll(/<([a-z0-9]+)/gi)].map(([, tag]) => tag), ['p', 'h3']);
});

test('critério 17: quebras de linha e caracteres de controle viram um espaço só', () => {
  const html = draw(quadro([{ title: 'a\r\n\t\u0000b', column: 'queue' }, { title: 'a\u2028b', column: 'queue' }]));
  assert.deepEqual(titlesOf(laneNamed(html, 'queue')), ['a b', 'a b']);
});

test('critério 17: o caractere que inverte o texto aparece pelo código, e a ponta não tem espaço', () => {
  const titles = ['a\u202eb', '\u2066a\u2069', '\u200ea\u200f', '\na\n'];
  const html = draw(quadro(titles.map((title) => ({ title, column: 'queue' }))));
  assert.deepEqual(titlesOf(laneNamed(html, 'queue')), ['a<U+202E>b', '<U+2066>a<U+2069>', '<U+200E>a<U+200F>', 'a']);
});

test('critério 17: dangerouslySetInnerHTML não aparece em nenhum arquivo de app/src/, e a busca olhou a página do quadro', () => {
  const files = (fs.readdirSync(path.join(APP, 'src'), { recursive: true }) as string[]).filter((file) => /\.(ts|tsx|css|html)$/.test(file));
  assert.ok(files.includes(path.join('page', 'board-page.tsx')), 'a busca precisa olhar src/page/board-page.tsx, ou não prova nada');
  for (const file of files) {
    assert.equal(fs.readFileSync(path.join(APP, 'src', file), 'utf8').includes('dangerouslySetInnerHTML'), false, file);
  }
});

// critério 31
test('critério 31: Sua vez sem cartão mostra o ninho e os dois textos, e nenhuma outra coluna mostra', () => {
  const html = draw(quadro([]));
  const found = lanes(html);
  const you = laneNamed(html, 'you');
  assert.match(you.body, /<img src="[^"]*ninho[^"]*"/);
  assert.deepEqual(inside(you.body, 'p').map(text), ['Nada espera você aqui', 'Quando um ticket parar para perguntar, ele aparece nesta coluna.']);
  for (const lane of found.filter((one) => one.klass !== 'you')) assert.doesNotMatch(lane.body, /ninho|Nada espera/);
});

test('critério 31: com um cartão, e também com um só de counted false, Sua vez não mostra o ninho', () => {
  for (const cards of [[{ title: 'x', column: 'you' }], [{ title: 'x', column: 'you', counted: false }]]) {
    const you = laneNamed(draw(quadro(cards)), 'you');
    assert.doesNotMatch(you.body, /ninho|Nada espera/);
  }
});

test('critério 31: com todos os projetos à vista, a coluna Sua vez continua sendo a do quadro', () => {
  const html = draw(quadro([{ title: 'x', column: 'you' }], [{ key: 'k1', name: 'loja' }, { key: 'k2', name: 'blog' }]));
  assert.equal(lanes(html).filter((lane) => lane.klass === 'you').length, 1);
  assert.equal(html.includes('Nenhum projeto ainda'), false);
});

test('critério 31: o ninho está no pacote compilado, em dist/page/ninho.png', () => {
  assert.ok(fs.existsSync(path.join(APP, 'dist/page/ninho.png')), 'rode npm run build em app/');
});

// critério 9
test('critério 9: os desenhos das colunas têm os atributos da spec', () => {
  const html = draw(quadro([]));
  for (const klass of KLASSES) {
    const svg = drawingOf(html, klass);
    assert.match(svg, /^<svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true"/, klass);
  }
  for (const klass of ['queue', 'proof', 'code', 'check', 'you']) {
    assert.match(drawingOf(html, klass), /<circle cx="7" cy="7" r="6" stroke="currentColor" stroke-width="1\.5"/, klass);
  }
  const queue = drawingOf(html, 'queue');
  assert.match(queue, /<circle cx="7" cy="7" r="6"/);
  assert.match(queue, /stroke-width="1\.5"/);
  assert.match(queue, /stroke-dasharray="1\.4 1\.74"/);
  assert.match(queue, /stroke-dashoffset="-0\.7"/);
  assert.equal(drawingOf(html, 'proof').includes('d="M7 7V3a4 4 0 0 1 4 4z"'), true);
  assert.equal(drawingOf(html, 'proof').includes('stroke-dasharray'), false);
  assert.equal(drawingOf(html, 'code').includes('d="M7 3a4 4 0 0 1 0 8z"'), true);
  assert.equal(drawingOf(html, 'check').includes('d="M7 7V3a4 4 0 1 1-4 4z"'), true);
  assert.match(drawingOf(html, 'you'), /<circle cx="7" cy="7" r="2\.5" fill="currentColor"/);
  const delivered = drawingOf(html, 'delivered');
  assert.match(delivered, /<circle cx="7" cy="7" r="7" fill="currentColor"/);
  assert.match(delivered, /<path class="tick" d="M4\.2 7\.2l1\.9 1\.9l3\.7-4" stroke-width="1\.6"/);
});

test('critério 9: as medidas da barra, do menu, das colunas, dos cartões, das letras e do ninho', () => {
  const MEDIDAS: [string, string, string][] = [
    ['body', 'grid-template', '40px minmax(0, 1fr) / 244px minmax(0, 1fr)'],
    ['body', 'font', "13px/1.4 'Inter Variable', sans-serif"],
    ['.brand', 'height', '36px'],
    ['.brand', 'padding-left', '18px'],
    ['nav img', 'width', '22px'],
    ['nav p', 'font-size', '12px'],
    ['nav p', 'margin', '8px 18px 0'],
    ['.board', 'grid-template-columns', 'repeat(4, minmax(168px, 320px)) minmax(280px, 440px) minmax(168px, 320px)'],
    ['.board', 'gap', '8px'],
    ['.board', 'padding', '12px 0'],
    ['.board', 'min-width', '1160px'],
    ['section', 'padding', '0 6px 6px'],
    ['section', 'border-radius', '10px'],
    ['h2', 'height', '36px'],
    ['h2', 'font-size', '13px'],
    ['h2', 'font-weight', '500'],
    ['h2', 'gap', '8px'],
    ['h2', 'padding', '0 6px'],
    ['.count', 'font-weight', '450'],
    ['.you .count', 'font-weight', '500'],
    ['.cards', 'margin-top', '6px'],
    ['.cards', 'gap', '6px'],
    ['article', 'padding', '10px 12px'],
    ['article', 'border-radius', '8px'],
    ['article', 'gap', '6px'],
    ['article', 'overflow-wrap', 'anywhere'],
    ['.board', 'grid-template-rows', 'minmax(0, 1fr)'],
    ['.board', 'height', '100%'],
    ['.tick', 'stroke', '#eff2fc'],
    ['article p', 'font-size', '12px'],
    ['article p', 'line-height', '16px'],
    ['h3', 'font-size', '13px'],
    ['h3', 'font-weight', '500'],
    ['h3', 'line-height', '18px'],
    ['.empty', 'padding-top', '28px'],
    ['.empty', 'text-align', 'center'],
    ['.empty img', 'width', '72px'],
    ['.empty img', 'height', '72px'],
    ['.empty img', 'margin-bottom', '6px'],
    ['.empty p', 'font-size', '12px'],
    ['.empty .calm', 'font-size', '13px'],
    ['.empty .calm', 'font-weight', '500'],
  ];
  for (const [selector, prop, expected] of MEDIDAS) {
    assert.equal(style('claro', selector, prop), expected, `${selector} ${prop}`);
  }
});

test('critério 9: o quadro rola na horizontal, e a lista de cada coluna rola sozinha', () => {
  assert.equal(style('claro', '.scroll', 'overflow-x'), 'auto');
  assert.equal(CLARO.get('.cards')?.get('overflow-y'), 'auto');
  assert.equal(CLARO.get('.cards')?.get('scrollbar-width'), 'thin');
  assert.equal(CLARO.get('.cards')?.get('scrollbar-color'), 'var(--support) transparent');
  assert.equal(CLARO.get('.cards')?.get('flex'), '1');
});

test('critério 9: o magenta só aparece em Sua vez: uma vez no CSS, em --you, e nunca no componente', () => {
  for (const color of ['#ff2a85', '#c3005f']) {
    assert.equal(CSS.toLowerCase().split(color).length - 1, 1, `${color} aparece mais de uma vez no CSS`);
  }
  const component = fs.readFileSync(path.join(APP, 'src/page/board-page.tsx'), 'utf8').toLowerCase();
  assert.equal(component.includes('ff2a85') || component.includes('c3005f'), false);
  for (const sheet of [CLARO, ESCURO]) {
    for (const [selector, decls] of sheet) {
      if ([...decls.values()].some((value) => value.includes('var(--you)'))) {
        assert.ok(selector.startsWith('.you '), `${selector} usa var(--you) sem começar por .you`);
      }
    }
  }
  // A classe `you` é a da coluna Sua vez, e só ela: as outras são `queue`, `proof`, `code`, `check` e `delivered`.
  const html = draw(quadro([{ title: 'x', column: 'you' }]));
  assert.equal(html.match(/class="you"/g)?.length, 1);
  assert.equal(laneNamed(html, 'you').body.includes('<article'), true);
});

// critério 10
const COLORS = [
  { use: 'fundo da coluna', selector: 'section', prop: 'background', light: '#eff2fc', dark: '#110f23' },
  { use: 'fundo do cartão', selector: 'article', prop: 'background', light: '#ffffff', dark: '#16142a' },
  { use: 'contorno do cartão', selector: 'article', prop: 'border', light: '1px solid #dfe3f2', dark: '1px solid #201e36' },
  { use: 'contorno do cartão em Sua vez', selector: '.you article', prop: 'border-color', light: '#ccd2e6', dark: '#2c2a46' },
  { use: 'nome da coluna e título do cartão', selector: 'body', prop: 'color', light: '#0d0b1e', dark: '#f0f4ff' },
  { use: 'projeto no cartão', selector: 'article p', prop: 'color', light: '#5d5f7b', dark: '#9a9db4' },
  { use: 'contagem', selector: '.count', prop: 'color', light: '#5d5f7b', dark: '#9a9db4' },
  { use: 'desenho da coluna', selector: 'h2 svg', prop: 'color', light: '#5d5f7b', dark: '#9a9db4' },
  { use: 'textos de apoio', selector: '.empty p', prop: 'color', light: '#5d5f7b', dark: '#9a9db4' },
  { use: 'nenhum projeto ainda', selector: 'nav p', prop: 'color', light: '#5d5f7b', dark: '#9a9db4' },
  { use: 'desenho de Sua vez', selector: '.you h2 svg', prop: 'color', light: '#c3005f', dark: '#ff2a85' },
  { use: 'contagem de Sua vez', selector: '.you .count', prop: 'color', light: '#c3005f', dark: '#ff2a85' },
];

test('critério 10: cada linha da tabela de cores, no claro e no escuro', () => {
  for (const { use, selector, prop, light, dark } of COLORS) {
    assert.equal(style('claro', selector, prop), light, `claro: ${use}`);
    assert.equal(style('escuro', selector, prop), dark, `escuro: ${use}`);
  }
});

test('critério 10: o nome da coluna e o título herdam a cor do corpo, sem cor própria', () => {
  assert.equal(CLARO.get('h2')?.has('color'), false);
  assert.equal(CLARO.get('h3')?.has('color'), false);
  assert.equal(style('claro', 'body', 'color'), '#0d0b1e');
});

test('critério 10: o escuro redefine as cores das variáveis e não mexe no resto', () => {
  assert.equal(style('escuro', 'section', 'background'), '#110f23');
  assert.equal(style('claro', 'section', 'background'), '#eff2fc');
  assert.equal(style('escuro', 'h2', 'font-size'), '13px');
});

// critério 12
test('critério 12: a grade de seis colunas, com 8 px entre elas e 1160 px de largura mínima', () => {
  assert.equal(style('claro', '.board', 'grid-template-columns'), 'repeat(4, minmax(168px, 320px)) minmax(280px, 440px) minmax(168px, 320px)');
  assert.equal(style('claro', '.board', 'gap'), '8px');
  assert.equal(style('claro', '.board', 'min-width'), '1160px');
});

test('critério 12: a coluna e a lista de cartões encolhem, e a lista rola sozinha', () => {
  assert.equal(style('claro', 'section', 'min-height'), '0');
  assert.equal(style('claro', '.cards', 'min-height'), '0');
  assert.equal(style('claro', '.cards', 'overflow-y'), 'auto');
  assert.equal(style('claro', '.scroll', 'overflow-x'), 'auto');
});

test('critério 12: o nome e a contagem ficam fora de .cards, antes da lista', () => {
  for (const lane of lanes(draw(SEIS))) {
    assert.ok(lane.body.startsWith('<h2>'), `${lane.klass} começa por outra coisa`);
    assert.ok(lane.body.indexOf('<h2>') < lane.body.indexOf('class="cards"') || !lane.body.includes('class="cards"'));
  }
});

test('critérios 1 e 17: o erro do leitor aparece como texto, limpo, no lugar do quadro', () => {
  const html = draw(undefined, 'uma\n<b>coisa</b> \u202Eoutra');
  assert.equal(visible(html), 'ovenbird Não consegui ler as execuções: uma <b>coisa</b> <U+202E>outra.');
  assert.equal(lanes(html).length, 0);
  assert.doesNotMatch(html, /<b>/);
});
