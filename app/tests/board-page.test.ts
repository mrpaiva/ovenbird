// A página do quadro, gerada em HTML pelo Node: a mesma página que a janela desenha, sem a janela. As cores e as medidas vêm do CSS, lido aqui.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { build } from 'esbuild';
import type { Board, Card } from '../../src/board/index.ts';
import { type Chosen, lanesOf, projectsOf } from '../src/page/view.ts';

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
      import { BoardPage, BoardView } from './src/page/board-page.tsx';
      export const draw = (board, error, stale) => renderToStaticMarkup(<BoardPage board={board} error={error} stale={stale} />);
      export const drawChosen = (board, chosen, isMenuHidden) => renderToStaticMarkup(<BoardView board={board} chosen={chosen} isMenuHidden={isMenuHidden} choose={() => {}} />);`,
    resolveDir: APP, sourcefile: 'case.tsx', loader: 'tsx',
  },
  outfile, bundle: true, platform: 'node', format: 'cjs', jsx: 'automatic',
  loader: { '.png': 'file', '.woff2': 'dataurl', '.css': 'empty' }, logLevel: 'silent',
});
const { draw, drawChosen } = requireFrom(outfile) as {
  draw: (board: unknown, error?: string, stale?: string) => string;
  drawChosen: (board: unknown, chosen?: Chosen, isMenuHidden?: boolean) => string;
};

type Entry = Partial<Omit<Card, 'column' | 'counted'>> & { title: string; column: string; counted?: boolean };
/** Um quadro como `src/board/board.ts` o monta. Sem `projects`, há um só, `loja`, com a chave `k1`, sem nada fora do quadro: `cancelled` e `old` são 0. */
const quadro = (cards: Entry[], projects: { key: string; name: string; beside?: string; cancelled?: number; old?: number }[] = [{ key: 'k1', name: 'loja' }]) => ({
  v: 1, type: 'board', at: '2026-01-01T12:00:00.000Z',
  cards: cards.map((card, index) => ({ run: `r${index + 1}`, project: 'k1', ...card })),
  projects: projects.map((project) => ({ cancelled: 0, old: 0, ...project })),
});

const SEIS_CARDS: Entry[] = [
  { title: 'a', column: 'delivered' }, { title: 'b', column: 'you' }, { title: 'c', column: 'queue' }, { title: 'd', column: 'code' },
  { title: 'e', column: 'code' }, { title: 'f', column: 'you', counted: false }, { title: 'g', column: 'check' }, { title: 'h', column: 'delivered' },
];
const SEIS = quadro(SEIS_CARDS);

/** Um cartão com todos os campos novos, em `check`: a frase, os casos, o motivo e o pé. */
const ORDEM = {
  title: 'Botão some', line: 'O revisor relê a 2ª tentativa.',
  rows: [{ label: '1ª', cases: [{ id: 'C1', mark: 'passed' as const }] }],
  back: 'Voltou: C1: esperado 4,5, veio 4,1', foot: '5 min · US$ 0,41',
};
const FULL: Entry = { ...ORDEM, column: 'check' };

/** A espera completa de um cartão de Sua vez: a hora, o tempo, a pergunta e o motivo. */
const WAIT = { since: '2026-01-01T11:43:00.000Z', ago: 'há 17 min', question: 'Como seguir?', why: 'um resumo' };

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

/** O primeiro cartão da página, com a marca dele. */
const cardOf = (html: string): string => html.match(/<article[\s\S]*?<\/article>/)?.[0] ?? '';
/** Cada marca de abertura, na ordem: a tag, e os atributos como estão no HTML. */
type Tag = { tag: string; attrs: string };
function tagsOf(html: string): Tag[] {
  return [...html.matchAll(/<(\w+)((?:\s[^\s>=]+(?:="[^"]*")?)*)\s*\/?>/g)].map(([, tag, attrs]) => ({ tag: tag ?? '', attrs: attrs ?? '' }));
}
/** A tag, e `tag.classe` quando a marca tem classe: a forma do trecho. */
const labelOf = ({ tag, attrs }: Tag): string => {
  const klass = /\sclass="([^"]*)"/.exec(attrs)?.[1];
  return klass === undefined ? tag : `${tag}.${klass}`;
};
const shape = (html: string): string[] => tagsOf(html).map(labelOf);
/** O valor de um atributo da marca, com as entidades trocadas. */
function attr(tagHtml: string, name: string): string | undefined {
  const value = new RegExp(`\\s${name}="([^"]*)"`).exec(tagHtml)?.[1];
  return value === undefined ? undefined : decode(value);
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

test('critério 2 e janela, critérios 1 e 2: o article recebe o foco, sem link nem campo, e só em Sua vez tem botão, um; não tem role fora de img; só o h3 e o motivo têm title, e em Sua vez também o projeto e a pergunta, e o CSS não tem cursor, nem :hover fora do que se clica', () => {
  const html = draw(quadro([...SEIS_CARDS, FULL, { title: 'w', column: 'you', wait: WAIT }]));
  const articles = html.match(/<article[\s\S]*?<\/article>/g) ?? [];
  assert.equal(articles.length, 10);
  for (const one of articles) {
    assert.doesNotMatch(one, /<a[\s>]|<input|<textarea|<select|cursor/);
    assert.match(one, /^<article tabindex="0" data-run="r\d+">/);
    assert.equal(one.match(/tabindex/g)?.length, 1);
    for (const [, role] of one.matchAll(/role="([^"]*)"/g)) assert.equal(role, 'img', `role=${role}`);
  }
  const titledIn = (body: string): string[] => tagsOf(body).filter(({ attrs }) => /\stitle="/.test(attrs)).map(labelOf);
  for (const lane of lanes(html)) {
    const titled = titledIn(lane.body);
    for (const one of inside(lane.body, 'article')) assert.equal(one.match(/<button/g)?.length ?? 0, lane.klass === 'you' ? 1 : 0, lane.klass);
    if (lane.klass === 'you') {
      // Os cartões de Sua vez na ordem recebida: b, f (counted falso) e w, o único com espera.
      assert.deepEqual(titled, ['p.project', 'h3', 'p.project', 'h3', 'p.project', 'h3', 'p.question', 'p.why'], 'Sua vez');
    } else {
      assert.ok(titled.every((name) => name === 'h3' || name === 'p.back'), `${lane.klass} tem title em ${titled.join(', ')}`);
      assert.equal(titled.filter((name) => name === 'h3').length, inside(lane.body, 'article').length, `${lane.klass}: um h3 com title por cartão`);
    }
  }
  assert.deepEqual(lanes(html).flatMap((lane) => titledIn(lane.body)).filter((name) => name === 'p.back'), ['p.back']);
  for (const sheet of [CLARO, ESCURO]) {
    for (const [selector, decls] of sheet) {
      assert.equal(decls.has('cursor'), false, `${selector} tem cursor`);
      if (selector.includes(':hover')) assert.ok(['header button:hover', 'nav button:hover', '.tabs button:hover', 'article:hover', 'article button:hover', '.sheet-actions button:hover:enabled'].includes(selector), `${selector} tem :hover fora dos botões`);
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
    ['body', 'grid-template', '40px auto minmax(0, 1fr) / 244px minmax(0, 1fr)'],
    ['body', 'font', "13px/1.4 'Inter Variable', sans-serif"],
    ['.brand', 'height', '36px'],
    ['.brand', 'padding-left', '18px'],
    ['nav img', 'width', '22px'],
    ['nav p', 'font-size', '12px'],
    ['nav p', 'margin', '8px 18px 0'],
    ['.board', 'grid-template-columns', 'repeat(4, minmax(168px, 320px)) minmax(280px, 440px) minmax(168px, 320px)'],
    ['.board', 'gap', '8px'],
    ['.board', 'padding', '0 0 12px'],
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
  assert.equal(style('claro', '.scroll', 'scrollbar-color'), '#5d5f7b transparent');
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

test('janela, critério 40: o vermelho de um botão é só o do que cancela, e o violeta é só o dos botões de ação', () => {
  const using = (color: string): string[] => [...CLARO].filter(([, decls]) => [...decls.values()].some((value) => value.includes(`var(${color})`))).map(([selector]) => selector);
  assert.deepEqual(using('--alert').sort(), ['.run-alert', '.run-danger']);
  assert.equal(CLARO.get('.run-danger')?.get('color'), 'var(--error)');
  for (const name of ['.run-act', '.run-plain', '.run-option']) assert.equal(using('--error').includes(name), false, name);
  assert.equal(CLARO.get('.run-act')?.get('background'), 'var(--accent)');
  for (const name of ['.run-danger', '.run-plain', '.run-option']) assert.equal(using('--accent').includes(name), false, name);
  for (const color of ['--alert', '--accent']) assert.equal([...ESCURO.values()].some((decls) => [...decls.values()].some((value) => value.includes(`var(${color})`))), false, 'o tema escuro só troca o valor das cores');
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
  const html = draw(undefined, 'Não li: uma\n<b>coisa</b> \u202Eoutra. Tentando de novo.');
  assert.equal(visible(html), 'ovenbird Não li: uma <b>coisa</b> <U+202E>outra. Tentando de novo.');
  assert.equal(lanes(html).length, 0);
  assert.doesNotMatch(html, /<b>/);
});

test('critério 43: o aviso de quadro velho fica no alto, antes do quadro inteiro, num lugar que o leitor de tela anuncia e que existe também sem aviso', () => {
  const html = draw(SEIS, undefined, 'Sem notícias.');
  assert.ok(html.includes('<main><div class="stale" role="status">Sem notícias.</div><h1>'));
  assert.equal(lanes(html).length, 6);
  assert.ok(draw(SEIS).includes('<main><div class="stale" role="status"></div><h1>'));
});

// critério 22
test('critério 22: o cartão mostra o projeto, o título, a frase, os casos, o motivo e o pé, nesta ordem, fora de Sua vez', () => {
  for (const column of ['queue', 'proof', 'code', 'check', 'delivered']) {
    const card = cardOf(draw(quadro([{ ...ORDEM, column }])));
    assert.equal(visible(card), 'loja Botão some O revisor relê a 2ª tentativa. 1ª Voltou: C1: esperado 4,5, veio 4,1 5 min · US$ 0,41', column);
  }
});

test('critério 22: cada campo sozinho só põe os elementos dele, e campo vazio ou sem caso não deixa elemento', () => {
  const only = (extra: object) => shape(cardOf(draw(quadro([{ title: 'T', column: 'queue', ...extra }]))));
  const base = ['article', 'p', 'h3'];
  assert.deepEqual(only({}), base);
  assert.deepEqual(only({ line: 'L' }), [...base, 'p.line']);
  assert.deepEqual(only({ back: 'B' }), [...base, 'p.back']);
  assert.deepEqual(only({ foot: 'F' }), [...base, 'p']);
  assert.deepEqual(only({ rows: [{ label: '1ª', cases: [{ id: 'C1', mark: 'passed' }] }] }), [...base, 'div', 'div.row', 'span', 'span.marks', 'svg.passed', 'path']);
  for (const empty of [{ line: '', back: '', foot: '' }, { line: '\n', back: ' \t', foot: '\u2028' }, { rows: [] }]) {
    assert.deepEqual(only(empty), base, JSON.stringify(empty));
  }
});

test('critério 22: um cartão em Sua vez não mostra a frase, os casos, o motivo da volta nem o pé, mesmo com todos os campos', () => {
  const card = cardOf(draw(quadro([{ ...ORDEM, column: 'you' }])));
  assert.deepEqual(shape(card), ['article', 'div.head', 'p.project', 'h3', 'button']);
  assert.equal(visible(card), 'loja Botão some Ver a parada');
});

// critério 23
test('critério 23: a frase tem 12 px, linha de 17 px, na cor de apoio nos dois temas, e não é cortada', () => {
  assert.equal(style('claro', 'article p', 'font-size'), '12px');
  assert.equal(style('claro', '.line', 'line-height'), '17px');
  assert.equal(style('claro', 'article p', 'color'), '#5d5f7b');
  assert.equal(style('escuro', 'article p', 'color'), '#9a9db4');
  for (const sheet of [CLARO, ESCURO]) {
    assert.equal(sheet.get('.line')?.has('-webkit-line-clamp') ?? false, false);
    assert.equal(sheet.get('.line')?.has('overflow') ?? false, false);
  }
  assert.doesNotMatch(cardOf(draw(quadro([{ title: 'x', column: 'queue', line: 'L' }]))), /<p class="line"[^>]*title=/);
});

// critério 26
test('critério 26: o pé é um p sem classe, com as medidas de article p, sem corte e sem white-space', () => {
  const card = cardOf(draw(quadro([{ title: 'x', column: 'queue', foot: '1 min' }])));
  assert.match(card, /<p>1 min<\/p>/);
  assert.equal(style('claro', 'article p', 'font-size'), '12px');
  assert.equal(style('claro', 'article p', 'line-height'), '16px');
  assert.equal(style('claro', 'article p', 'color'), '#5d5f7b');
  assert.equal(style('escuro', 'article p', 'color'), '#9a9db4');
  assert.equal(CLARO.get('article p')?.has('-webkit-line-clamp') ?? false, false);
  assert.equal(CLARO.get('article p')?.has('overflow') ?? false, false);
  for (const sheet of [CLARO, ESCURO]) {
    for (const [selector, decls] of sheet) assert.equal(decls.has('white-space'), false, `${selector} tem white-space`);
  }
  assert.equal(style('claro', 'article', 'overflow-wrap'), 'anywhere');
});

// critério 24
test('critério 24: cada linha de casos é um img com o total de certos, e o singular segue o total', () => {
  const P = 'M20 6 9 17l-5-5';
  const F = 'M18 6 6 18M6 6l12 12';
  const U = 'M5 12h14';
  const card = cardOf(draw(quadro([{ title: 'a', column: 'check', rows: [
    { label: '1ª', cases: [{ id: 'C1', mark: 'passed' }, { id: 'C2', mark: 'failed' }, { id: 'C3', mark: 'passed' }] },
    { label: '2ª', cases: [{ id: 'C1', mark: 'passed' }] },
    { label: '3ª', cases: [{ id: 'C1', mark: 'failed' }] },
    { label: '4ª', cases: [{ id: 'C1', mark: 'unknown' }, { id: 'C2', mark: 'passed' }] },
  ] }])));
  const rows = [...card.matchAll(/<div class="row"[^>]*>/g)].map(([tag]) => attr(tag, 'aria-label'));
  assert.deepEqual(rows, ['1ª: 2 de 3 casos certos', '2ª: 1 de 1 caso certo', '3ª: 0 de 1 caso certo', '4ª: 1 de 2 casos certos']);
  assert.deepEqual([...card.matchAll(/<path d="([^"]*)"/g)].map(([, d]) => d), [P, F, P, P, F, U, P]);
  const svgs = card.match(/<svg[^>]*>/g) ?? [];
  assert.equal(svgs.length, 7);
  for (const svg of svgs) {
    assert.match(svg, /width="12" height="12" viewBox="0 0 24 24"/);
    assert.match(svg, /stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/);
    assert.match(svg, /aria-hidden="true"/);
  }
});

test('critério 24: doze casos ficam num só .marks, separado do rótulo, e quebram sem cortar', () => {
  const cases = Array.from({ length: 12 }, (_, index) => ({ id: `C${index + 1}`, mark: 'passed' as const }));
  const card = cardOf(draw(quadro([{ title: 'a', column: 'check', rows: [{ label: '1ª', cases }] }])));
  const marks = /<span class="marks">([\s\S]*?)<\/span>/.exec(card)?.[1] ?? '';
  assert.equal(marks.match(/<svg/g)?.length, 12);
  assert.equal(marks.includes('1ª'), false);
  assert.match(card, /<span>1ª<\/span>/);
  assert.equal(card.match(/class="marks"/g)?.length, 1);
});

test('critério 24: a linha tem rótulo de 30 px, 16 px no mínimo, 12 px, cor de apoio, 3 px e sem margem; os desenhos quebram com 3 px', () => {
  assert.equal(style('claro', '.row', 'grid-template-columns'), '30px minmax(0, 1fr)');
  assert.equal(style('claro', '.row', 'min-height'), '16px');
  assert.equal(style('claro', '.row', 'font-size'), '12px');
  assert.equal(style('claro', '.row', 'line-height'), '16px');
  assert.equal(style('claro', '.row', 'color'), '#5d5f7b');
  assert.equal(style('escuro', '.row', 'color'), '#9a9db4');
  assert.equal(style('claro', '.row', 'gap'), '3px');
  assert.equal(CLARO.get('.row')?.has('margin') ?? false, false);
  assert.equal(style('claro', '.marks', 'flex-wrap'), 'wrap');
  assert.equal(style('claro', '.marks', 'gap'), '3px');
  assert.equal(CLARO.get('.marks')?.has('overflow') ?? false, false);
});

test('critério 24: certo, xis e traço têm a cor deles no claro e no escuro; o traço herda a cor de apoio', () => {
  assert.equal(style('claro', '.passed', 'color'), '#007756');
  assert.equal(style('escuro', '.passed', 'color'), '#00ffcc');
  assert.equal(style('claro', '.failed', 'color'), '#c52525');
  assert.equal(style('escuro', '.failed', 'color'), '#ff7c64');
  assert.equal(CLARO.has('.unknown') || ESCURO.has('.unknown'), false);
});

// critério 25
test('critério 25: o motivo tem 12 px, linha de 16 px e a cor de erro, no claro e no escuro', () => {
  assert.equal(style('claro', 'article p', 'font-size'), '12px');
  assert.equal(style('claro', 'article p', 'line-height'), '16px');
  assert.equal(style('claro', '.back', 'color'), '#c52525');
  assert.equal(style('escuro', '.back', 'color'), '#ff7c64');
});

// critério 27
test('critério 27: o h3 e o motivo levam o texto inteiro no title, curto, longo e com os do caso texto-inteiro', () => {
  const long = 'Voltou: um motivo bem comprido '.repeat(12).trim();
  const card = cardOf(draw(quadro([{ title: long, column: 'check', back: long }])));
  assert.equal(attr(card.match(/<h3[^>]*>/)?.[0] ?? '', 'title'), long);
  assert.equal(attr(card.match(/<p class="back"[^>]*>/)?.[0] ?? '', 'title'), long);
  const short = cardOf(draw(quadro([{ title: 'curto', column: 'queue', back: 'Voltou: x' }])));
  assert.equal(attr(short.match(/<h3[^>]*>/)?.[0] ?? '', 'title'), 'curto');
  assert.equal(attr(short.match(/<p class="back"[^>]*>/)?.[0] ?? '', 'title'), 'Voltou: x');
  const special = cardOf(draw(quadro([{ title: '<b>título</b>', column: 'code', back: 'Voltou: um "motivo"' }])));
  assert.equal(attr(special.match(/<h3[^>]*>/)?.[0] ?? '', 'title'), '<b>título</b>');
  assert.equal(attr(special.match(/<p class="back"[^>]*>/)?.[0] ?? '', 'title'), 'Voltou: um "motivo"');
});

test('critério 27: o h3 e o motivo cortam em 3 linhas com reticências, pelo -webkit-line-clamp', () => {
  const clamp = 'h3, .back';
  assert.equal(style('claro', clamp, '-webkit-line-clamp'), '3');
  assert.equal(style('claro', clamp, '-webkit-box-orient'), 'vertical');
  assert.equal(style('claro', clamp, 'display'), '-webkit-box');
  assert.equal(style('claro', clamp, 'overflow'), 'hidden');
});

// critério 17
test('critério 17: HTML, quebra de linha e \\u202e em frase, motivo, pé e rótulo saem como texto, também no title e no aria-label, sem elemento novo', () => {
  const card = cardOf(draw(quadro([{
    title: 't', column: 'check', line: '<img src=x>\nfim', back: '<b>voltou</b>\u202e', foot: '<i>1 min</i>',
    rows: [{ label: '<b>1ª</b>\u2028', cases: [{ id: 'C1', mark: 'passed' }] }],
  }])));
  assert.deepEqual(shape(card), ['article', 'p', 'h3', 'p.line', 'div', 'div.row', 'span', 'span.marks', 'svg.passed', 'path', 'p.back', 'p']);
  assert.equal(visible(card), 'loja t <img src=x> fim <b>1ª</b> <b>voltou</b><U+202E> <i>1 min</i>');
  assert.equal(attr(card.match(/<p class="back"[^>]*>/)?.[0] ?? '', 'title'), '<b>voltou</b><U+202E>');
  assert.equal(attr(card.match(/<div class="row"[^>]*>/)?.[0] ?? '', 'aria-label'), '<b>1ª</b>: 1 de 1 caso certo');
});

// critério 5
test('critério 5: o texto da avaliação sai no cartão de Entregue, com o desenho de certo quando começa por ✓', () => {
  const html = draw(quadro([
    { title: 'a', column: 'delivered', foot: '1 min', review: '✓ Aceita' },
    { title: 'b', column: 'delivered', foot: '1 min', review: 'Falta avaliar' },
    { title: 'c', column: 'delivered', foot: '1 min' },
  ]));
  const seen = (html.match(/<article[\s\S]*?<\/article>/g) ?? []).map((one) => [visible(one), (one.match(/<svg/g) ?? []).length]);
  assert.deepEqual(seen, [['loja a Aceita 1 min', 1], ['loja b Falta avaliar 1 min', 0], ['loja c 1 min', 0]]);
});

test('critério 5: o cartão de ✓ Aceita tem o desenho de certo, sem classe, 12 × 12, aria-hidden, e nenhum ✓ no HTML', () => {
  const card = cardOf(draw(quadro([{ title: 'a', column: 'delivered', review: '✓ Aceita' }])));
  assert.deepEqual(shape(card), ['article', 'p', 'h3', 'p.review', 'svg', 'path', 'span']);
  const svg = card.match(/<svg[^>]*>/)?.[0] ?? '';
  assert.match(svg, /^<svg width="12" height="12" viewBox="0 0 24 24"/);
  assert.match(svg, /aria-hidden="true"/);
  assert.doesNotMatch(svg, /\sclass=/);
  assert.equal(attr(card.match(/<path[^>]*>/)?.[0] ?? '', 'd'), 'M20 6 9 17l-5-5');
  assert.equal(card.includes('✓'), false);
  assert.equal(text(inside(card, 'span')[0]), 'Aceita');
});

test('critério 5: Falta avaliar, Aceita com ajuste, Aceita, com defeito depois e Recusada saem inteiros, sem desenho', () => {
  for (const review of ['Falta avaliar', 'Aceita com ajuste', 'Aceita, com defeito depois', 'Recusada']) {
    const card = cardOf(draw(quadro([{ title: 'a', column: 'delivered', review }])));
    assert.deepEqual(shape(card), ['article', 'p', 'h3', 'p.review', 'span'], review);
    assert.equal(text(inside(card, 'span')[0]), review);
    assert.equal(card.includes('<svg'), false, review);
  }
});

test('critério 5: sem review, ou com review vazio ou só quebra de linha, a avaliação não deixa elemento', () => {
  for (const extra of [{}, { review: '' }, { review: '\n' }]) {
    const card = cardOf(draw(quadro([{ title: 'a', column: 'delivered', ...extra }])));
    assert.deepEqual(shape(card), ['article', 'p', 'h3'], JSON.stringify(extra));
  }
});

test('critério 5: a avaliação tem 5 px entre o desenho e o texto, a medida e a cor de article p, e não corta nem põe cor própria', () => {
  assert.equal(style('claro', '.review', 'gap'), '5px');
  assert.equal(style('claro', 'article p', 'font-size'), '12px');
  assert.equal(style('claro', 'article p', 'line-height'), '16px');
  assert.equal(style('claro', 'article p', 'color'), '#5d5f7b');
  assert.equal(style('escuro', 'article p', 'color'), '#9a9db4');
  for (const sheet of [CLARO, ESCURO]) {
    for (const selector of ['.review', '.review svg']) {
      for (const prop of ['color', 'overflow', '-webkit-line-clamp']) {
        assert.equal(sheet.get(selector)?.has(prop) ?? false, false, `${selector} tem ${prop}`);
      }
    }
  }
});

// critério 6
/** O texto do pé de Entregue, ou null quando a página não tem pé. */
const outsideOf = (html: string): string | null => {
  const found = /<p class="outside">([\s\S]*?)<\/p>/.exec(html);
  return found ? text(found[1]) : null;
};

test('critério 6: o pé soma as entregas antigas e as canceladas de todos os projetos, com singular e plural', () => {
  const casos: [[number, number], [number, number], string | null][] = [
    [[1, 0], [0, 1], 'Fora do quadro: 1 entrega antiga e 1 cancelada'],
    [[2, 1], [0, 2], 'Fora do quadro: 2 entregas antigas e 3 canceladas'],
    [[0, 3], [0, 0], 'Fora do quadro: 3 canceladas'],
    [[0, 0], [0, 0], null],
  ];
  for (const [loja, blog, expected] of casos) {
    const html = draw(quadro([], [
      { key: 'k1', name: 'loja', old: loja[0], cancelled: loja[1] },
      { key: 'k2', name: 'blog', old: blog[0], cancelled: blog[1] },
    ]));
    assert.equal(outsideOf(html), expected, JSON.stringify([loja, blog]));
  }
  assert.equal(draw(quadro([], [{ key: 'k1', name: 'loja', old: 1 }])).includes('class="outside"'), true);
  assert.equal(outsideOf(draw(quadro([], [{ key: 'k1', name: 'loja', old: 1 }]))), 'Fora do quadro: 1 entrega antiga');
  assert.equal(draw(quadro([], [{ key: 'k1', name: 'loja' }])).includes('class="outside"'), false);
});

test('critério 6: o pé aparece com a coluna vazia e com cartões, uma vez só na página, só em Entregue, logo depois de .cards', () => {
  const projects = [{ key: 'k1', name: 'loja', old: 1 }];
  const cardsOf: Entry[][] = [[], [{ title: 'x', column: 'delivered' }]];
  for (const cards of cardsOf) {
    const html = draw(quadro(cards, projects));
    assert.equal(html.match(/class="outside"/g)?.length, 1);
    for (const lane of lanes(html)) {
      if (lane.klass === 'delivered') assert.match(lane.body, /<\/div><p class="outside">Fora do quadro: 1 entrega antiga<\/p>$/);
      else assert.equal(lane.body.includes('outside'), false, lane.klass);
    }
  }
});

test('critério 6: o pé tem padding 8px 6px 6px, 12 px, linha de 16 px, flex none, e a cor de apoio nos dois temas', () => {
  assert.equal(style('claro', '.outside', 'padding'), '8px 6px 6px');
  assert.equal(style('claro', '.outside', 'font-size'), '12px');
  assert.equal(style('claro', '.outside', 'line-height'), '16px');
  assert.equal(style('claro', '.outside', 'flex'), 'none');
  assert.equal(style('claro', '.outside', 'color'), '#5d5f7b');
  assert.equal(style('escuro', '.outside', 'color'), '#9a9db4');
});

// critério 22
test('critério 22: a avaliação vem depois do motivo da volta e antes do tempo, e em Sua vez não aparece', () => {
  const card = cardOf(draw(quadro([{ ...ORDEM, column: 'delivered', review: 'Falta avaliar' }])));
  assert.equal(visible(card), 'loja Botão some O revisor relê a 2ª tentativa. 1ª Voltou: C1: esperado 4,5, veio 4,1 Falta avaliar 5 min · US$ 0,41');
  const you = cardOf(draw(quadro([{ ...ORDEM, column: 'you', review: 'Falta avaliar' }])));
  assert.deepEqual(shape(you), ['article', 'div.head', 'p.project', 'h3', 'button']);
  assert.equal(visible(you), 'loja Botão some Ver a parada');
});

// critério 17
test('critério 17: HTML, quebra de linha e \\u202e na avaliação saem como texto, sem elemento novo além de p.review e span', () => {
  const card = cardOf(draw(quadro([{ title: 't', column: 'delivered', review: '<b>Aceita</b>\ncom\u202e' }])));
  assert.deepEqual(shape(card), ['article', 'p', 'h3', 'p.review', 'span']);
  assert.equal(text(inside(card, 'span')[0]), '<b>Aceita</b> com<U+202E>');
});

/** O atributo title da primeira marca que casa com a expressão, ou nada se ela não existe. */
const titleOfTag = (html: string, opening: RegExp): string | undefined => attr(html.match(opening)?.[0] ?? '', 'title');

// critério 29
test('critério 29: a ordem e o texto do cartão de Sua vez, como o caso ordem', () => {
  const card = cardOf(draw(quadro([{ title: 'Foto some', column: 'you', run: 'aaaaa1', wait: WAIT }])));
  assert.deepEqual(shape(card), ['article', 'div.head', 'p.ago', 'span', 'p.project', 'h3', 'p.question', 'p.why', 'button']);
  assert.equal(visible(card), 'há 17 min loja Foto some Como seguir? um resumo Ver a parada');
});

test('critério 29: sem why nada no lugar; sem wait só o projeto, o título e o botão; os mesmos campos num cartão de código não mudam o HTML dele', () => {
  const noWhy = cardOf(draw(quadro([{ title: 'T', column: 'you', wait: { question: 'q', ago: 'há 1 min' } }])));
  assert.deepEqual(shape(noWhy), ['article', 'div.head', 'p.ago', 'span', 'p.project', 'h3', 'p.question', 'button']);
  assert.equal(visible(noWhy), 'há 1 min loja T q Ver a parada');
  const bare = cardOf(draw(quadro([{ title: 'T', column: 'you' }])));
  assert.deepEqual(shape(bare), ['article', 'div.head', 'p.project', 'h3', 'button']);
  assert.equal(visible(bare), 'loja T Ver a parada');
  const code = cardOf(draw(quadro([{ title: 'T', column: 'code', wait: WAIT }])));
  assert.equal(code, cardOf(draw(quadro([{ title: 'T', column: 'code' }]))));
});

// critério 30
test('critério 30: com ago, p.ago começa por um span vazio com aria-hidden e o texto é a espera; sem ago, não há p.ago nem aria-hidden', () => {
  const withAgo = cardOf(draw(quadro([{ title: 'T', column: 'you', wait: WAIT }])));
  assert.match(withAgo, /<p class="ago"><span aria-hidden="true"><\/span>há 17 min<\/p>/);
  const noAgo = cardOf(draw(quadro([{ title: 'T', column: 'you', wait: { question: 'q', why: 'w' } }])));
  assert.equal(noAgo.includes('class="ago"'), false);
  assert.equal(noAgo.includes('aria-hidden'), false);
});

// critério 28
test('critério 28: os cartões de Sua vez saem na ordem recebida, e a contagem deixa de fora o de counted falso', () => {
  const html = draw(quadro([
    { title: 'z', column: 'you', wait: { question: 'q', ago: 'há 10 min' } },
    { title: 'x', column: 'you', counted: false },
    { title: 'y', column: 'you', wait: { question: 'q', ago: 'há 2 min' } },
  ]));
  const you = laneNamed(html, 'you');
  assert.deepEqual(titlesOf(you), ['z', 'x', 'y']);
  assert.equal(headOf(you), 'Sua vez2');
});

// critério 32
test('critério 32 e janela, critério 2: o cartão de Sua vez termina no botão do que a pessoa vai fazer, sem a linha do terminal', () => {
  const says = (act?: 'approve' | 'answer', wait: Card['wait'] | undefined = WAIT): string => {
    const card = cardOf(draw(quadro([{ title: 'T', column: 'you', wait, ...(act === undefined ? {} : { act }) }])));
    assert.match(card, /<button type="button">[^<]+<\/button><\/article>$/);
    assert.doesNotMatch(card, /No terminal|ovenbird status|<code/);
    return text(inside(card, 'button')[0]);
  };
  assert.deepEqual([says('approve'), says('answer'), says()], ['Ler e aprovar', 'Ler e responder', 'Ver a parada']);
});

test('janela, critério 2: o botão tem as medidas e as cores das telas aprovadas', () => {
  for (const [prop, expected] of [['height', '24px'], ['padding', '0 8px'], ['border-radius', '6px'], ['font-size', '12px'], ['font-weight', '500'], ['line-height', '16px'], ['justify-self', 'start']] as const) {
    assert.equal(style('claro', 'article button', prop), expected, prop);
  }
  assert.deepEqual([style('claro', 'article button', 'background'), style('escuro', 'article button', 'background')], ['#d9dff4', '#272346']);
  assert.deepEqual([style('claro', 'article button', 'color'), style('escuro', 'article button', 'color')], ['#0d0b1e', '#f0f4ff']);
});

// critério 27
test('critério 27: projeto, título, pergunta e motivo levam o texto inteiro no title, mesmo longo', () => {
  const long = 'Uma pergunta bem comprida, que passa de seis linhas e precisa ficar inteira no atributo. '.repeat(10).trim();
  const card = cardOf(draw(quadro([{ title: long, column: 'you', wait: { question: long, why: long } }], [{ key: 'k1', name: long }])));
  assert.equal(titleOfTag(card, /<p class="project"[^>]*>/), long);
  assert.equal(titleOfTag(card, /<h3[^>]*>/), long);
  assert.equal(titleOfTag(card, /<p class="question"[^>]*>/), long);
  assert.equal(titleOfTag(card, /<p class="why"[^>]*>/), long);
});

test('critério 27: os textos do caso texto-inteiro chegam inteiros ao title, com entidades trocadas', () => {
  const card = cardOf(draw(quadro([{ title: '<b>t</b>', column: 'you', wait: { question: 'uma "pergunta"', why: 'um <i>motivo</i>' } }])));
  assert.deepEqual(
    [titleOfTag(card, /<p class="project"[^>]*>/), titleOfTag(card, /<h3[^>]*>/), titleOfTag(card, /<p class="question"[^>]*>/), titleOfTag(card, /<p class="why"[^>]*>/)],
    ['loja', '<b>t</b>', 'uma "pergunta"', 'um <i>motivo</i>'],
  );
});

// critério 17
test('critério 17: HTML, quebra de linha e \\u202e na pergunta, no motivo, na espera, e no projeto saem como texto, também no title, sem elemento novo', () => {
  const card = cardOf(draw(quadro(
    [{ title: 't', column: 'you', run: '<b>r1</b>\u202e', wait: { question: '<img src=x>\nfim', why: '<b>voltou</b>\u202e', since: '<s>', ago: '<i>há</i>\u2028 1 min' } }],
    [{ key: 'k1', name: '<b>loja</b>\n' }],
  )));
  assert.deepEqual(shape(card), ['article', 'div.head', 'p.ago', 'span', 'p.project', 'h3', 'p.question', 'p.why', 'button']);
  assert.equal(visible(card), '<i>há</i> 1 min <b>loja</b> t <img src=x> fim <b>voltou</b><U+202E> Ver a parada');
  assert.equal(titleOfTag(card, /<p class="question"[^>]*>/), '<img src=x> fim');
  assert.equal(titleOfTag(card, /<p class="why"[^>]*>/), '<b>voltou</b><U+202E>');
  assert.equal(titleOfTag(card, /<p class="project"[^>]*>/), '<b>loja</b>');
});

// critério 30, no CSS
test('critério 30: .you .ago tem o magenta nos dois temas, 6 px de distância e não encolhe; o ponto tem 6 px', () => {
  assert.equal(style('claro', '.you .ago', 'color'), '#c3005f');
  assert.equal(style('escuro', '.you .ago', 'color'), '#ff2a85');
  assert.equal(style('claro', '.you .ago', 'gap'), '6px');
  assert.equal(style('claro', '.you .ago', 'flex'), 'none');
  assert.equal(style('claro', '.you .ago span', 'width'), '6px');
  assert.equal(style('claro', '.you .ago span', 'height'), '6px');
  assert.equal(style('claro', '.you .ago span', 'border-radius'), '50%');
});

// critério 29, no CSS
test('critério 29: o título de Sua vez tem 12 px, linha de 16 px, peso 400 e a cor de apoio; a pergunta, 13 px, 19 px, peso 500 e a cor do texto; o motivo e o terminal, 12 px, 16 px e a cor de apoio', () => {
  assert.equal(style('claro', '.you h3', 'font-size'), '12px');
  assert.equal(style('claro', '.you h3', 'line-height'), '16px');
  assert.equal(style('claro', '.you h3', 'font-weight'), '400');
  assert.equal(style('claro', '.you h3', 'color'), '#5d5f7b');
  assert.equal(style('escuro', '.you h3', 'color'), '#9a9db4');
  assert.equal(style('claro', '.you .question', 'font-size'), '13px');
  assert.equal(style('claro', '.you .question', 'line-height'), '19px');
  assert.equal(style('claro', '.you .question', 'font-weight'), '500');
  assert.equal(style('claro', '.you .question', 'color'), '#0d0b1e');
  assert.equal(style('escuro', '.you .question', 'color'), '#f0f4ff');
  assert.equal(style('claro', 'article p', 'font-size'), '12px');
  assert.equal(style('claro', 'article p', 'line-height'), '16px');
  assert.equal(style('claro', 'article p', 'color'), '#5d5f7b');
  assert.equal(style('escuro', 'article p', 'color'), '#9a9db4');
  assert.equal(CLARO.get('.you .why')?.has('font-size') ?? false, false);
});

// critério 27, no CSS
test('critério 27: a pergunta corta em 6 linhas, o motivo em 3 e o projeto em 1, com -webkit-box, vertical e hidden', () => {
  assert.equal(style('claro', '.you .question', '-webkit-line-clamp'), '6');
  assert.equal(style('claro', '.you .why', '-webkit-line-clamp'), '3');
  assert.equal(style('claro', '.you .project', '-webkit-line-clamp'), '1');
  // Sem isto, um nome sem espaço some inteiro na primeira linha, em vez de cortar com reticências.
  assert.equal(style('claro', '.you .project', 'word-break'), 'break-all');
  const common = '.you .project, .you .question, .you .why';
  assert.equal(style('claro', common, 'display'), '-webkit-box');
  assert.equal(style('claro', common, '-webkit-box-orient'), 'vertical');
  assert.equal(style('claro', common, 'overflow'), 'hidden');
});

// critério 32, no CSS
test('critério 32: nenhum seletor tem user-select nem pointer-events, e o texto do cartão pode ser copiado', () => {
  assert.doesNotMatch(SHEET.light + SHEET.dark, /user-select|pointer-events/);
});

// critérios 33, 35 e 38: o menu lateral
/** O menu: o conteúdo do primeiro nav, sem a marca dele. */
const menuOf = (html: string): string => inside(html, 'nav')[0] ?? '';
/** Cada item do menu, na ordem, sem a marca `li`. */
const itemsOf = (html: string): string[] => [...menuOf(html).matchAll(/<li>([\s\S]*?)<\/li>/g)].map(([, body]) => body ?? '');
const DOT = '<span class="dot" style="color:var(--you)" aria-hidden="true"></span>';

// critério 33
test('critério 33: o menu mostra Sua vez, Quadro, Projetos e os projetos com cartão, nesta ordem, com as contagens', () => {
  const projects = [{ key: 'k1', name: 'loja' }, { key: 'k2', name: 'Água' }, { key: 'k3', name: 'blog' }, { key: 'k4', name: 'vazio' }];
  const html = draw(quadro([
    { title: 't1', column: 'you', project: 'k1' },
    { title: 't2', column: 'you', project: 'k1', counted: false },
    { title: 't3', column: 'code', project: 'k1' },
    { title: 't4', column: 'delivered', project: 'k2' },
    { title: 't5', column: 'delivered', project: 'k2' },
    { title: 't6', column: 'you', project: 'k3', counted: false },
  ], projects));
  assert.equal(visible(menuOf(html)), 'ovenbird Sua vez 1 Quadro 6 Projetos Água 2 blog 1 loja 3');
  assert.equal(headOf(laneNamed(html, 'you')), 'Sua vez1');
});

// critério 33
test('critério 33: o ponto só aparece em Sua vez com 1 ou mais e no projeto com cartão contado em you, antes do número e aria-hidden', () => {
  const projects = [{ key: 'k1', name: 'loja' }, { key: 'k2', name: 'blog' }, { key: 'k3', name: 'ana' }];
  const cards = (withWaiting: boolean): Entry[] => [
    { title: 'x', column: 'you', project: 'k1', counted: false },
    { title: 'y', column: 'code', project: 'k2' },
    ...(withWaiting ? [{ title: 'z', column: 'you', project: 'k3' }] : []),
  ];
  /** Cada item: o texto, se tem ponto, se o ponto vem antes do número, e se o número é magenta. */
  const shown = (html: string) => itemsOf(html).map((body) => [
    visible(body),
    body.includes(DOT),
    body.includes('<span class="dot"') ? body.indexOf('<span class="dot"') < body.indexOf('class="number"') : true,
    body.includes('<span class="number" style="color:var(--you)">'),
  ]);
  const withWaiting = draw(quadro(cards(true), projects));
  assert.deepEqual(shown(withWaiting), [
    ['Sua vez 1', true, true, true],
    ['Quadro 3', false, true, false],
    ['ana 1', true, true, false],
    ['blog 1', false, true, false],
    ['loja 1', false, true, false],
  ]);
  assert.equal(menuOf(withWaiting).split(DOT).length - 1, 2, 'um ponto em Sua vez e um no projeto');
  // Dois pontos (Sua vez e ana) e o número de Sua vez, que é o único número magenta.
  assert.equal(menuOf(withWaiting).match(/style="color:var\(--you\)"/g)?.length, 3, 'magenta só no ponto e no número de Sua vez');

  const without = draw(quadro(cards(false), projects));
  assert.deepEqual(shown(without), [
    ['Sua vez 0', false, true, false],
    ['Quadro 2', false, true, false],
    ['blog 1', false, true, false],
    ['loja 1', false, true, false],
  ]);
  assert.equal(menuOf(without).includes('var(--you)'), false, 'sem Sua vez, nada de magenta no menu');
});

// critério 33
test('critério 33: os projetos vêm em ordem alfabética do português, sem diferenciar maiúsculas nem acentos, e no empate pelo beside', () => {
  const projects = [
    { key: 'k1', name: 'zebra' }, { key: 'k2', name: 'Água' }, { key: 'k3', name: 'abacate' },
    { key: 'k4', name: 'Blog' }, { key: 'k5', name: 'loja', beside: 'bia' }, { key: 'k6', name: 'loja', beside: 'ana' },
  ];
  const html = draw(quadro(projects.map(({ key }) => ({ title: key, column: 'queue', project: key })), projects));
  assert.equal(visible(menuOf(html)), 'ovenbird Sua vez 0 Quadro 6 Projetos abacate 1 Água 1 Blog 1 loja (ana) 1 loja (bia) 1 zebra 1');
  // Só a maiúscula difere: quem decide é o beside.
  const pair = [{ key: 'k1', name: 'loja', beside: 'bia' }, { key: 'k2', name: 'Loja', beside: 'ana' }];
  const tied = draw(quadro(pair.map(({ key }) => ({ title: key, column: 'queue', project: key })), pair));
  assert.equal(visible(menuOf(tied)), 'ovenbird Sua vez 0 Quadro 2 Projetos Loja (ana) 1 loja (bia) 1');
});

// critério 33
test('critério 33: sem projeto com cartão não há Projetos nem lista; Nenhum projeto ainda só com projects vazia; sem quadro, ou com erro, só o logo', () => {
  const menus = [
    visible(menuOf(draw(quadro([], [{ key: 'k1', name: 'loja' }])))),
    visible(menuOf(draw(quadro([], [])))),
    visible(menuOf(draw(undefined))),
    visible(menuOf(draw(undefined, 'x'))),
  ];
  assert.deepEqual(menus, ['ovenbird Sua vez 0 Quadro 0', 'ovenbird Sua vez 0 Quadro 0 Nenhum projeto ainda', 'ovenbird', 'ovenbird']);
  assert.equal(menuOf(draw(quadro([], [{ key: 'k1', name: 'loja' }]))).includes('class="list"'), false);
});

// critério 35
test('critério 35: o projeto com beside sai como loja (ana) no menu, no cartão e no title de Sua vez, e sem beside, com \'\' ou com \'\\n\' não tem parênteses', () => {
  const html = draw(quadro(
    [{ title: 'a', column: 'you', project: 'k1' }, { title: 'b', column: 'queue', project: 'k1' }],
    [{ key: 'k1', name: 'loja', beside: 'ana' }],
  ));
  assert.equal(visible(menuOf(html)), 'ovenbird Sua vez 1 Quadro 2 Projetos loja (ana) 2');
  const you = cardOf(laneNamed(html, 'you').body);
  assert.equal(you.match(/<p class="project"[^>]*>([^<]*)<\/p>/)?.[1], 'loja (ana)');
  assert.equal(attr(you.match(/<p class="project"[^>]*>/)?.[0] ?? '', 'title'), 'loja (ana)');
  for (const beside of [undefined, '', '\n']) {
    const plain = draw(quadro([{ title: 'a', column: 'queue', project: 'k1' }], [{ key: 'k1', name: 'loja', beside }]));
    assert.equal(visible(menuOf(plain)), 'ovenbird Sua vez 0 Quadro 1 Projetos loja 1', JSON.stringify(beside));
    assert.equal(menuOf(plain).includes('('), false, JSON.stringify(beside));
  }
});

// critério 17
test('critério 17: HTML, quebra de linha e \\u202e no nome e no beside saem como texto no menu, também no title, sem elemento novo', () => {
  const html = draw(quadro([{ title: 'a', column: 'queue', project: 'k1' }], [{ key: 'k1', name: '<b>loja</b>\n', beside: '<i>ana</i>\u202e' }]));
  const menu = menuOf(html);
  assert.equal(visible(menu), 'ovenbird Sua vez 0 Quadro 1 Projetos <b>loja</b> (<i>ana</i><U+202E>) 1');
  assert.deepEqual([...menu.matchAll(/<span class="label"[^>]*>/g)].map(([tag]) => attr(tag, 'title')), [undefined, undefined, '<b>loja</b> (<i>ana</i><U+202E>)']);
  assert.deepEqual([...new Set(tagsOf(menu).map(({ tag }) => tag))].sort(), ['button', 'div', 'img', 'li', 'p', 'path', 'span', 'svg', 'ul']);
});

// critério 38
test('critério 38: no menu só há botões, sem link nem campo, e a página não cita o que ainda não funciona', () => {
  const menu = draw(SEIS);
  assert.doesNotMatch(menuOf(menu), /<(a|input|select|textarea|section|article|h2|h3)[\s>]|tabindex|role=/);
  assert.equal(menuOf(menu).match(/<button/g)?.length, 3, 'Sua vez, Quadro e loja');
  for (const word of ['Menu do aplicativo', 'Voltar', 'Avançar', 'Buscar', 'Novo pedido', 'Entregas', 'Conversar', 'Ajustes', 'Avaliar']) {
    assert.equal(menu.includes(word), false, word);
  }
});

// critério 33
test('critério 33: as medidas e as cores do menu, no claro e no escuro', () => {
  const MEDIDAS: [string, string, string][] = [
    ['nav button', 'height', '28px'],
    ['nav li', 'margin', '0 12px'],
    ['nav button', 'padding', '0 8px'],
    ['nav button', 'gap', '8px'],
    ['nav button', 'font-size', '13px'],
    ['nav button', 'font-weight', '500'],
    ['nav ul', 'margin', '8px 0 0'],
    ['nav ul', 'gap', '1px'],
    ['.number', 'font-size', '12px'],
    ['.dot', 'width', '6px'],
    ['.dot', 'height', '6px'],
    ['.dot', 'border-radius', '50%'],
    ['nav .projects', 'margin', '20px 20px 6px'],
    ['nav .projects', 'line-height', '16px'],
    ['nav p', 'font-size', '12px'],
  ];
  for (const [selector, prop, expected] of MEDIDAS) {
    assert.equal(style('claro', selector, prop), expected, `${selector} ${prop}`);
  }
  assert.equal(style('claro', '.dot', 'background'), 'currentColor');
  for (const [theme, support] of [['claro', '#5d5f7b'], ['escuro', '#9a9db4']] as const) {
    assert.equal(style(theme, 'nav svg', 'color'), support, `desenho do menu, ${theme}`);
    assert.equal(style(theme, '.number', 'color'), support, `número do menu, ${theme}`);
    assert.equal(style(theme, 'nav p', 'color'), support, `Projetos, ${theme}`);
  }
  assert.equal(fs.readFileSync(path.join(APP, 'src/page/board-page.tsx'), 'utf8').split('var(--you)').length - 1, 1);
});

// critério 33
test('critério 33: os desenhos do menu têm 16 × 16, viewBox 0 0 24 24, traço de 2, pontas redondas e aria-hidden', () => {
  const svgs = menuOf(draw(quadro([{ title: 'x', column: 'queue', project: 'k1' }]))).match(/<svg[\s\S]*?<\/svg>/g) ?? [];
  assert.equal(svgs.length, 3);
  for (const svg of svgs) {
    assert.match(svg, /^<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="[^"]+"(?:\/>|><\/path>)<\/svg>$/);
  }
  assert.equal(new Set(svgs.map((svg) => /<path d="([^"]*)"/.exec(svg)?.[1])).size, 3);
});

// critério 33
test('critério 33: o nome comprido corta com reticências e vai inteiro no title, o número nunca corta, e só a lista de projetos rola', () => {
  const long = 'Um nome de projeto bem comprido, que não cabe na linha do menu '.repeat(4).trim();
  const html = draw(quadro([{ title: 'x', column: 'queue', project: 'k1' }], [{ key: 'k1', name: long }]));
  assert.deepEqual([...menuOf(html).matchAll(/<span class="label"[^>]*>/g)].map(([tag]) => attr(tag, 'title')), [undefined, undefined, long]);
  // O escuro não redefine estas regras: o claro é o que vale nos dois temas.
  assert.equal(style('claro', '.label', '-webkit-line-clamp'), '1');
  assert.equal(style('claro', '.label', 'overflow'), 'hidden');
  assert.equal(style('claro', '.label', 'min-width'), '0');
  assert.equal(style('claro', '.number', 'flex'), 'none');
  assert.equal(CLARO.get('.number')?.has('overflow') ?? false, false);
  assert.equal(CLARO.get('.number')?.has('-webkit-line-clamp') ?? false, false);
  assert.equal(CLARO.get('nav ul')?.has('overflow-y') ?? false, false);
  assert.equal(CLARO.get('nav')?.has('overflow-y') ?? false, false);
  assert.equal(style('claro', 'nav .list', 'overflow-y'), 'auto');
  assert.equal(style('claro', 'nav .list', 'min-height'), '0');
});

/** Três projetos: `loja`, com quem espera a pessoa; `blog`, sem ninguém em `Sua vez`; e `vazio`, só com o que ficou fora do quadro. */
const PROJETOS = [
  { key: 'k1', name: 'loja', beside: 'ana', cancelled: 1, old: 2 }, { key: 'k2', name: 'blog', cancelled: 0, old: 1 }, { key: 'k3', name: 'vazio', cancelled: 4, old: 0 },
];
const VARIOS = quadro([
  { title: 'a', column: 'you' }, { title: 'b', column: 'you', counted: false }, { title: 'c', column: 'code' },
  { title: 'd', column: 'code', project: 'k2' }, { title: 'e', column: 'delivered', project: 'k2' },
], PROJETOS);
const LOJA: Chosen = PROJETOS[0]!;
const BLOG: Chosen = PROJETOS[1]!;
/** Cada coluna com algo a contar: a classe, os títulos, a contagem e o pé. */
const counted = (board: unknown, chosen?: Chosen) =>
  lanesOf(board as Board, chosen).filter(({ cards, outside }) => cards.length > 0 || outside !== '').map(({ column, cards, count, outside }) => [column, cards.map(({ title }) => title).join(''), count, outside]);
/** As abas: o conteúdo da faixa, e cada botão com o texto e se está apertado. */
const stripOf = (html: string): string => /<div class="tabs"[^>]*>([\s\S]*?)<\/div>/.exec(html)?.[1] ?? '';
const tabsOf = (html: string) => [...stripOf(html).matchAll(/<button([^>]*)>([\s\S]*?)<\/button>/g)].map(([, attrs, body]) => [visible(body!), attr(attrs!, 'aria-pressed')]);
const currentOf = (html: string): string[] => itemsOf(html).filter((body) => body.includes('aria-current="true"')).map(visible);

// critério 34
test('critério 34: as contas de um projeto só têm os cartões, as contagens e o pé dele; sem escolha, são as de todos', () => {
  assert.deepEqual(counted(VARIOS), [['code', 'cd', 2, ''], ['you', 'ab', 1, ''], ['delivered', 'e', 1, 'Fora do quadro: 3 entregas antigas e 5 canceladas']]);
  assert.deepEqual(counted(VARIOS, LOJA), [['code', 'c', 1, ''], ['you', 'ab', 1, ''], ['delivered', '', 0, 'Fora do quadro: 2 entregas antigas e 1 cancelada']]);
  assert.deepEqual(counted(VARIOS, BLOG), [['code', 'd', 1, ''], ['delivered', 'e', 1, 'Fora do quadro: 1 entrega antiga']]);
  assert.deepEqual(lanesOf(VARIOS as Board, BLOG).map(({ column }) => column), KLASSES, 'as seis colunas continuam');
});

// critério 34
test('critério 34: o projeto escolhido fica marcado no menu e nas abas, e o nome dele, com o beside, vai para o cabeçalho', () => {
  const html = drawChosen(VARIOS, LOJA);
  assert.deepEqual(tabsOf(html), [['Todos 5', 'false'], ['blog 2', 'false'], ['loja (ana) 3', 'true']]);
  assert.deepEqual(currentOf(html), ['loja (ana) 3']);
  assert.equal(visible(inside(html, 'h1')[0]!), 'Quadro loja (ana)');
  assert.equal(headOf(laneNamed(html, 'code')), 'Código1');
  assert.equal(outsideOf(html), 'Fora do quadro: 2 entregas antigas e 1 cancelada');
});

// critério 34, linhas de "Todos" e de abrir
test('critério 34: ao abrir, o filtro é Todos, marcado nas abas, com Quadro marcado no menu e Todos os projetos no cabeçalho', () => {
  const html = draw(VARIOS);
  assert.deepEqual(tabsOf(html), [['Todos 5', 'true'], ['blog 2', 'false'], ['loja (ana) 3', 'false']]);
  assert.deepEqual(currentOf(html), ['Quadro 5']);
  assert.equal(visible(inside(html, 'h1')[0]!), 'Quadro Todos os projetos');
  // Antes dela, só o lugar dos avisos, vazio.
  assert.equal(html.replace('<div class="notices" role="status"></div>', ''), drawChosen(VARIOS));
});

test('critério 34: o menu conta sempre todos os projetos, e as abas têm os mesmos, na mesma ordem, com o mesmo número e ponto', () => {
  const html = drawChosen(VARIOS, BLOG);
  assert.equal(visible(menuOf(html)), 'ovenbird Sua vez 1 Quadro 5 Projetos blog 2 loja (ana) 3');
  const dots = (parts: string[]): boolean[] => parts.map((part) => part.includes(DOT));
  assert.deepEqual(dots(inside(stripOf(html), 'button')), [false, false, true]);
  assert.deepEqual(dots(itemsOf(html).slice(2)), [false, true]);
});

test('critério 34: sem quadro não há cabeçalho nem abas; sem projeto, só a aba Todos', () => {
  for (const html of [draw(undefined), draw(undefined, 'x')]) assert.deepEqual([inside(html, 'h1'), html.includes('class="tabs"')], [[], false]);
  assert.deepEqual(tabsOf(draw(quadro([], []))), [['Todos 0', 'true']]);
});

// critério 31
test('critério 31: com um projeto escolhido sem ninguém em Sua vez, o texto fala deste projeto', () => {
  const texts = (html: string): string[] => inside(laneNamed(html, 'you').body, 'p').map(text);
  assert.deepEqual(texts(drawChosen(VARIOS, BLOG)), ['Nada espera você aqui', 'Quando um ticket deste projeto parar para perguntar, ele aparece nesta coluna.']);
});

// critério 37
test('critério 37: o projeto escolhido que fica sem cartão, ou some da lista, continua escolhido, com 0 e as colunas vazias', () => {
  const cards = VARIOS.cards.filter(({ project }) => project !== 'k1');
  for (const [projects, foot] of [[VARIOS.projects, 'Fora do quadro: 2 entregas antigas e 1 cancelada'], [VARIOS.projects.slice(1), null]] as const) {
    const html = drawChosen({ ...VARIOS, cards, projects }, LOJA);
    assert.deepEqual(tabsOf(html), [['Todos 2', 'false'], ['blog 2', 'false'], ['loja (ana) 0', 'true']]);
    assert.deepEqual(currentOf(html), ['loja (ana) 0']);
    assert.equal(visible(inside(html, 'h1')[0]!), 'Quadro loja (ana)');
    assert.deepEqual(lanes(html).map((lane) => [headOf(lane).replace(/\D/g, ''), inside(lane.body, 'article').length]), Array(6).fill(['0', 0]));
    assert.equal(outsideOf(html), foot);
  }
  // Sem a escolha, quem não tem cartão não aparece.
  assert.deepEqual(projectsOf({ ...VARIOS, cards } as Board).map(({ name }) => name), ['blog']);
  const alone = drawChosen(quadro([], []), LOJA);
  assert.equal(visible(menuOf(alone)), 'ovenbird Sua vez 0 Quadro 0 Projetos loja (ana) 0', 'com um projeto à vista, a frase Nenhum projeto ainda mentiria');
});

test('critério 37: se o quadro novo traz o projeto com outro nome, vale o do quadro', () => {
  const html = drawChosen(quadro([{ title: 'x', column: 'code' }], [{ key: 'k1', name: 'loja nova' }]), LOJA);
  assert.equal(visible(inside(html, 'h1')[0]!), 'Quadro loja nova');
  assert.deepEqual(tabsOf(html), [['Todos 1', 'false'], ['loja nova 1', 'true']]);
});

// critério 36
test('critério 36: recolhido, o menu some e o quadro vai de borda a borda, com o filtro como estava', () => {
  const [open, hidden] = [drawChosen(VARIOS, LOJA), drawChosen(VARIOS, LOJA, true)];
  assert.ok(open.includes('<nav>') && hidden.includes('<nav hidden="">'));
  assert.equal(hidden.replace('<nav hidden="">', '<nav>'), open);
  assert.equal(style('claro', 'nav[hidden]', 'display'), 'none');
  assert.equal(style('claro', 'nav[hidden] + main', 'grid-column'), '1 / -1');
  assert.equal(style('claro', 'nav[hidden] + main', 'margin-left'), '8px');
});

// critério 17
test('critério 17: HTML, quebra de linha e \\u202e no nome saem como texto na aba e no cabeçalho, inteiros no title', () => {
  const odd = { key: 'k1', name: '<b>loja</b>\n', beside: '<i>ana</i>\u202e' };
  const html = drawChosen(quadro([{ title: 'a', column: 'queue' }], [odd]), odd);
  const shown = '<b>loja</b> (<i>ana</i><U+202E>)';
  assert.deepEqual(tabsOf(html)[1], [`${shown} 1`, 'true']);
  assert.equal(visible(inside(html, 'h1')[0]!), `Quadro ${shown}`);
  for (const part of [stripOf(html), inside(html, 'h1')[0]!]) {
    assert.deepEqual([...part.matchAll(/<span class="label"[^>]*>/g)].map(([tag]) => attr(tag, 'title')).filter(Boolean), [shown]);
    assert.doesNotMatch(part, /<[bi]>/);
  }
});

// critério 34
test('critério 34: o cabeçalho e as abas têm as medidas e as cores das telas aprovadas, no claro e no escuro', () => {
  const MEDIDAS: [string, string, string][] = [
    ['h1', 'height', '44px'], ['h1', 'padding', '0 16px'], ['h1', 'gap', '6px'], ['h1', 'font-size', '13px'], ['h1', 'font-weight', '500'],
    ['.tabs', 'height', '44px'], ['.tabs', 'flex', 'none'], ['.tabs', 'padding', '8px 16px 0'], ['.tabs', 'gap', '6px'], ['.tabs', 'overflow', 'auto hidden'],
    ['.tabs button', 'height', '28px'], ['.tabs button', 'padding', '0 10px'], ['.tabs button', 'border-radius', '6px'], ['.tabs button', 'font-size', '12px'], ['.tabs button', 'max-width', '240px'],
  ];
  for (const [selector, prop, expected] of MEDIDAS) assert.equal(style('claro', selector, prop), expected, `${selector} ${prop}`);
  for (const [theme, line, tab, chosen, item, support, main] of [
    ['claro', '#dfe3f2', '#eaeefa', '#d9dff4', '#d9dff6', '#5d5f7b', '#0d0b1e'], ['escuro', '#201e36', '#18162d', '#272346', '#201c3d', '#9a9db4', '#f0f4ff'],
  ] as const) {
    assert.equal(style(theme, 'h1', 'border-bottom'), `1px solid ${line}`);
    assert.deepEqual([style(theme, '.tabs button', 'background'), style(theme, '.tabs button', 'color')], [tab, support]);
    assert.deepEqual([style(theme, ".tabs [aria-pressed='true']", 'background'), style(theme, ".tabs [aria-pressed='true']", 'color')], [chosen, main]);
    assert.equal(style(theme, 'nav button[aria-current]', 'background'), item);
  }
});

// critérios 47 a 50 e 33: o pé do menu, com as vagas e o gasto de hoje
const VAGAS = { agent: { busy: 2, total: 3 }, proof: { busy: 1, total: 2 } };
const DICA = 'Gasto dos agentes, estimado a preço de API. O trecho que está rodando entra quando termina.';
const comPe = (slots?: object, today?: object) => ({ ...quadro([]), ...(slots === undefined ? {} : { slots }), ...(today === undefined ? {} : { today }) });
/** O conteúdo do pé: cada linha é um `div`, e ele é o único `footer` do menu. */
const footerOf = (html: string): string => inside(menuOf(html), 'footer')[0] ?? '';
/** O pé inteiro, com a marca dele, como o HTML o põe. */
const footerTag = (html: string): string => html.match(/<footer[\s\S]*?<\/footer>/)?.[0] ?? '';
/** O `title` de cada `div` do pé, na ordem, ou `undefined` quando a linha não tem. */
const titlesOfFooter = (html: string): (string | undefined)[] => [...footerOf(html).matchAll(/<div[^>]*>/g)].map(([tag]) => attr(tag, 'title'));

// critérios 47 e 49
test('critérios 47 e 49: o pé tem uma linha por tipo de vaga e uma para o gasto, com o texto escrito à mão', () => {
  const html = draw(comPe(VAGAS, { usd: 4.25 }));
  assert.equal(visible(footerOf(html)), 'Agentes: 2 de 3 vagas Provas: 1 de 2 vagas US$ 4,25 hoje');
  assert.deepEqual(inside(footerOf(html), 'div').map(text), ['Agentes: 2 de 3 vagas', 'Provas: 1 de 2 vagas', 'US$ 4,25 hoje']);
});

test('critério 47: com total 1, a vaga fica no singular, e com 0 ocupadas, o pé diz 0', () => {
  assert.deepEqual(inside(footerOf(draw(comPe({ agent: { busy: 0, total: 1 }, proof: { busy: 1, total: 1 } }))), 'div').map(text), ['Agentes: 0 de 1 vaga', 'Provas: 1 de 1 vaga']);
  assert.equal(visible(footerOf(draw(comPe({ agent: { busy: 0, total: 3 }, proof: { busy: 0, total: 2 } })))), 'Agentes: 0 de 3 vagas Provas: 0 de 2 vagas');
});

test('critérios 47 e 49: só as vagas ou só o gasto deixam só a linha que veio, e sem nenhum dos dois não há pé', () => {
  assert.equal(visible(footerOf(draw(comPe(VAGAS)))), 'Agentes: 2 de 3 vagas Provas: 1 de 2 vagas');
  assert.equal(visible(footerOf(draw(comPe(undefined, { usd: 4.25 })))), 'US$ 4,25 hoje');
  for (const html of [draw(quadro([])), draw(undefined), draw(undefined, 'x')]) assert.equal(html.includes('<footer'), false);
});

// critério 49
test('critério 49: o gasto tem duas casas, vírgula e sem separador de milhar, e o title é o texto do ticket', () => {
  for (const [usd, shown] of [[4.25, 'US$ 4,25 hoje'], [0, 'US$ 0,00 hoje'], [1234.5, 'US$ 1234,50 hoje']] as const) {
    const html = draw(comPe(undefined, { usd }));
    assert.equal(visible(footerOf(html)), shown, String(usd));
    assert.deepEqual(titlesOfFooter(html), [DICA], String(usd));
  }
});

// critério 50
test('critério 50: com at_least, o gasto diz ao menos, com o mesmo title', () => {
  const html = draw(comPe(undefined, { usd: 4.25, at_least: true }));
  assert.equal(visible(footerOf(html)), 'ao menos US$ 4,25 hoje');
  assert.deepEqual(titlesOfFooter(html), [DICA]);
  assert.equal(visible(footerOf(draw(comPe(undefined, { usd: 0.004, at_least: true })))), 'ao menos US$ 0,00 hoje');
});

// critérios 48 e 49
test('critérios 48 e 49: com problem, as duas linhas de vagas viram uma, com o erro inteiro no title, e a linha do gasto continua', () => {
  const problem = '/a/machine.json: "x"';
  const html = draw(comPe({ problem }));
  assert.equal(visible(footerOf(html)), 'Vagas: machine.json tem um erro');
  assert.deepEqual(titlesOfFooter(html), [problem]);
  assert.doesNotMatch(footerOf(html), /Agentes|Provas/);
  assert.equal(visible(footerOf(draw(comPe({ problem }, { usd: 4.25 })))), 'Vagas: machine.json tem um erro US$ 4,25 hoje');
});

// critérios 17 e 48
test('critérios 17 e 48: o erro do machine.json sai como texto limpo no title, e o pé continua só com divs', () => {
  const html = draw(comPe({ problem: '<b>x</b>\n\u202e' }));
  assert.deepEqual(titlesOfFooter(html), ['<b>x</b> <U+202E>']);
  assert.deepEqual(shape(footerOf(html)), ['div']);
});

// critério 33
test('critério 33: o pé é a última coisa do menu, aparece uma vez, sem botão, link, campo, role, tabindex nem classe', () => {
  const withSlots = { ...VARIOS, slots: VAGAS, today: { usd: 4.25 } };
  const html = draw(withSlots);
  assert.equal(html.split('<footer').length - 1, 1);
  assert.ok(html.includes('</footer></nav>'), 'o pé precisa ser o último elemento do menu');
  const tag = footerTag(html);
  assert.ok(tag.startsWith('<footer>'), 'o pé não tem atributo');
  assert.doesNotMatch(tag, /<button|<a[\s>]|<input|<select|<textarea|tabindex|role=|class=/);
  assert.equal(footerTag(drawChosen(withSlots, BLOG)), tag);
  assert.equal(footerTag(drawChosen(withSlots, LOJA)), tag);
});

test('critério 33: o pé tem as medidas e as cores do CSS, no claro e no escuro, e só nav footer as tem', () => {
  for (const [theme, support] of [['claro', '#5d5f7b'], ['escuro', '#9a9db4']] as const) {
    assert.equal(style(theme, 'nav footer', 'color'), support, theme);
  }
  for (const [prop, expected] of [['font-size', '12px'], ['line-height', '18px'], ['padding', '0 20px 8px'], ['flex', 'none'], ['margin-top', 'auto']] as const) {
    assert.equal(style('claro', 'nav footer', prop), expected, prop);
  }
  assert.deepEqual(style('claro', 'nav .list', 'flex'), '0 1 auto');
  assert.equal(style('claro', 'nav .list', 'min-height'), '0');
  assert.equal(style('claro', 'nav .list', 'overflow-y'), 'auto');
  assert.deepEqual([...new Set([...CLARO.keys(), ...ESCURO.keys()].filter((selector) => selector.includes('footer')))], ['nav footer']);
});
