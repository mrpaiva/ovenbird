// O painel de uma execução, gerado em HTML pelo Node: o `RunView` de `app/src/page/run-page.tsx`, sem a janela. As cores e as medidas vêm do CSS, lido aqui.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { build } from 'esbuild';
import type { PanelProblem, RunPanel } from '../../src/panel.ts';
import { arrowsOf } from '../src/page/view.ts';

const APP = path.join(import.meta.dirname, '..');
const requireFrom = createRequire(import.meta.url);

// Compila o painel uma vez. O `RunView` é o de `src/page/`, e o React é o de `app/`.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ovenbird-painel-'));
after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
const outfile = path.join(dir, 'painel.cjs');
await build({
  stdin: {
    contents: `
      import { renderToStaticMarkup } from 'react-dom/server';
      import { RunView } from './src/page/run-page.tsx';
      export const draw = (run) => renderToStaticMarkup(<RunView run={run} />);`,
    resolveDir: APP, sourcefile: 'case.tsx', loader: 'tsx',
  },
  outfile, bundle: true, platform: 'node', format: 'cjs', jsx: 'automatic',
  loader: { '.png': 'file', '.woff2': 'dataurl', '.css': 'empty' }, logLevel: 'silent',
});
const { draw } = requireFrom(outfile) as { draw: (run: unknown) => string };

// A mensagem completa do ticket, e o que ela tem de sair.
const FULL = JSON.parse('{"v":1,"type":"run","at":"2026-01-01T12:00:00.000Z","run":"aaaaaa","seen":9,"project":"loja","title":"Frete grátis","summary":"Quem compra R$ 100 não paga.","chips":["2ª tentativa","5 min"],"steps":[{"name":"Aprovar","kind":"person","state":"done"},{"name":"Planejar","kind":"agent","state":"done","time":"1 min 12 s","back":"faltou um"},{"name":"Implementar","kind":"agent","state":"done","time":"1 min 7 s"},{"name":"Provar a mudança","kind":"script","state":"done","time":"59 s","to":1},{"name":"Decidir o que apareceu","kind":"person","state":"you"},{"name":"Entregar","kind":"script","state":"todo"}]}') as RunPanel;
const ORDEM_FULL = 'loja Frete grátis Quem compra R$ 100 não paga. 2ª tentativa 5 min Passos Aprovar Planejar 1 min 12 s faltou um Implementar 1 min 7 s Provar a mudança 59 s Decidir o que apareceu Entregar No terminal: ovenbird status aaaaaa';
const ORDEM_SEM_RESUMO = 'loja Frete grátis';

const ENTITY: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#x27;': "'" };
/** As entidades que o React escreve, trocadas pelos caracteres. */
const decode = (html: string): string => html.replace(/&(?:amp|lt|gt|quot|#x27);/g, (entity) => ENTITY[entity] ?? entity);
/** O que a pessoa lê: cada marca vira espaço, as entidades viram caracteres, e cada sequência de espaços vira um só. */
const visible = (html: string): string => decode(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
/** Cada `li` do painel, sem a marca de fechamento. */
const items = (html: string): string[] => html.split('<li ').slice(1).map((chunk) => chunk.split('</li>')[0] ?? '');
/** A marca de abertura de um trecho. */
const openTag = (chunk: string): string => chunk.slice(0, chunk.indexOf('>') + 1);
/** O valor de um atributo numa marca, ou `null` se ela não o tem. */
const attr = (tag: string, name: string): string | null => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? null;
/** Um `steps` com `to` só no passo `index`, com `length` passos; `to` `undefined` é a volta que não existe. */
const withTo = (index: number, to: number | undefined, length = 6): { to?: number }[] => Array.from({ length }, (_, i) => (i === index ? { to } : {}));
/** A mensagem completa, com os passos trocados. */
const withSteps = (steps: unknown[]): unknown => ({ ...FULL, steps });

// O CSS de `app/src/page/page.css`, sem comentários e sem `@import`, com cada seletor e as declarações dele.
const CSS = fs.readFileSync(path.join(APP, 'src/page/page.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/@import[^;]*;/g, '');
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
const SHEET = rules(CSS);
/** O valor cru de uma propriedade num seletor. Falha se o seletor ou a propriedade não existir. */
function value(selector: string, prop: string): string {
  const found = SHEET.get(selector)?.get(prop);
  assert.notEqual(found, undefined, `o CSS não tem ${prop} em ${selector}`);
  return found ?? '';
}
/** As variáveis que `:root` define no claro, e que o escuro só redefine. */
const ROOT = new Set(SHEET.get(':root')?.keys());
/** As regras do painel: as que têm `.run-` no seletor. */
const RUN = [...SHEET].filter(([selector]) => selector.includes('.run-'));
/** As propriedades que levam cor. */
const COLOR = /^(color|background|border.*|outline.*|fill|stroke|scrollbar-color|box-shadow)$/;
/** Os valores que não são cor e podem ir numa propriedade de cor. */
const PLAIN = /^(0|none|solid|dashed|transparent|currentcolor|[\d.]+(px|%))$/i;

test('janela, critério 5: a mensagem completa sai na ordem do ticket, e sem resumo e sem passos também', () => {
  assert.equal(visible(draw(FULL)), ORDEM_FULL);
  assert.equal(visible(draw({ ...FULL, summary: undefined, chips: [], steps: [] })), ORDEM_SEM_RESUMO);
});

test('janela, critério 5: cada li tem o nome, depois o tempo, e o motivo por último; só os passos são li', () => {
  const html = draw(FULL);
  assert.equal(html.match(/<li[\s>]/g)?.length, FULL.steps.length);
  const planning = items(html)[1] ?? '';
  const name = planning.indexOf('run-name');
  const time = planning.indexOf('run-time');
  const back = planning.indexOf('run-back');
  assert.ok(name > -1 && name < time && time < back, 'a ordem dentro do li está errada');
  assert.equal(visible(planning.slice(openTag(planning).length)), 'Planejar 1 min 12 s faltou um');
});

test('janela, critério 5: o que não veio ou ficou vazio depois do clean não deixa elemento', () => {
  const html = draw({ ...FULL, summary: undefined });
  assert.ok(!html.includes('class="run-summary"'), 'sem resumo, não há p de resumo');
  assert.ok(html.includes('class="run-chips"'), 'as etiquetas continuam');
  assert.ok(!draw({ ...FULL, chips: [] }).includes('run-chips'), 'sem etiquetas, não há caixa delas');
  assert.ok(!draw({ ...FULL, chips: ['', '  ', '\n'] }).includes('class="run-chip"'), 'etiqueta vazia depois do clean não deixa elemento');
  assert.ok(!draw({ ...FULL, title: '' }).includes('run-title'), 'sem título, não há h2');
  assert.ok(!draw({ ...FULL, project: '\n' }).includes('run-project'), 'projeto vazio não deixa elemento');
  const noTime = draw(withSteps(FULL.steps.map((step) => ({ ...step, time: undefined }))));
  assert.ok(!noTime.includes('class="run-time"'), 'sem tempo, não há span de tempo');
  for (const back of ['', '\n']) {
    const html = draw(withSteps(FULL.steps.map((step) => ({ ...step, back }))));
    assert.ok(!html.includes('class="run-back"'), `o motivo ${JSON.stringify(back)} não deixa elemento`);
  }
});

test('janela, critério 5: steps vazio não deixa a palavra Passos nem a lista', () => {
  const html = draw({ ...FULL, steps: [] });
  assert.ok(!html.includes('Passos'));
  assert.ok(!html.includes('<ol'));
});

test('janela, critério 5: com um passo em you, a última coisa do painel é a linha do terminal; sem ele, a linha não vem', () => {
  assert.ok(draw(FULL).endsWith('<p class="run-terminal">No terminal: <code>ovenbird status aaaaaa</code></p></div></div></div>'));
  const now = draw(withSteps(FULL.steps.map((step) => (step.state === 'you' ? { ...step, state: 'now' } : step))));
  assert.ok(!now.includes('run-terminal'));
  assert.ok(!now.includes('No terminal'));
});

test('janela, critério 5: campos que a página não conhece não mudam o HTML', () => {
  assert.equal(draw({ ...FULL, ticket: { titulo: 'x' }, tabela: [1, 2], extra: true }), draw(FULL));
});

test('janela, critério 5: cada li tem data-kind, data-state, data-arrow e aria-current, como no caso passos', () => {
  const marks = items(draw(FULL)).map((chunk) => openTag(chunk));
  const got = marks.map((tag) => ['data-kind', 'data-state', 'data-arrow', 'aria-current'].map((name) => attr(tag, name)));
  assert.deepEqual(got, [
    ['person', 'done', null, null],
    ['agent', 'done', 'end', null],
    ['agent', 'done', 'middle', null],
    ['script', 'done', 'start', null],
    ['person', 'you', null, 'step'],
    ['script', 'todo', null, null],
  ]);
});

test('janela, critério 5: aria-current vale step só no passo em now ou you, e em nenhum se não há atual', () => {
  const now = items(draw(withSteps(FULL.steps.map((step) => (step.state === 'you' ? { ...step, state: 'now' } : step))))).map((chunk) => attr(openTag(chunk), 'aria-current'));
  assert.deepEqual(now, [null, null, null, null, 'step', null]);
  const none = items(draw(withSteps(FULL.steps.map((step) => ({ ...step, state: step.state === 'you' ? 'todo' : step.state }))))).map((chunk) => attr(openTag(chunk), 'aria-current'));
  assert.deepEqual(none, [null, null, null, null, null, null]);
});

test('janela, critério 5: arrowsOf com to 1 no passo 3 marca 1 como end, 2 como middle e 3 como start', () => {
  assert.deepEqual(arrowsOf(withTo(3, 1)), [undefined, 'end', 'middle', 'start', undefined, undefined]);
});

test('janela, critério 5: arrowsOf com to no vizinho de cima põe end e start, e nenhum middle', () => {
  assert.deepEqual(arrowsOf(withTo(3, 2)), [undefined, undefined, 'end', 'start', undefined, undefined]);
});

test('janela, critério 5: arrowsOf com to 0 no passo 4 põe end no 0, middle nos três do meio e start no 4', () => {
  assert.deepEqual(arrowsOf(withTo(4, 0)), ['end', 'middle', 'middle', 'middle', 'start', undefined]);
});

test('janela, critério 5: to igual à própria posição, maior, depois do fim, -1, 1.5 ou sem to não marca nenhum passo', () => {
  const none = [undefined, undefined, undefined, undefined, undefined, undefined];
  for (const to of [3, 4, 6, -1, 1.5, undefined]) {
    assert.deepEqual(arrowsOf(withTo(3, to)), none, `to ${to}`);
    assert.ok(!draw(withSteps(FULL.steps.map((step, i) => (i === 3 ? { ...step, to } : step)))).includes('data-arrow'), `to ${to} no HTML`);
  }
});

test('janela, critério 5: os três tipos de passo têm desenhos diferentes, sem texto e com aria-hidden', () => {
  const html = draw(FULL);
  const paths = [0, 1, 3].map((index) => items(html)[index]?.match(/<path d="([^"]*)"/)?.[1]);
  assert.equal(new Set(paths).size, 3, 'os três desenhos são iguais');
  for (const index of [0, 1, 3]) {
    const svg = items(html)[index]?.match(/<svg[\s\S]*?<\/svg>/)?.[0] ?? '';
    assert.match(svg, /^<svg[^>]*aria-hidden="true"/);
    assert.ok(!/>[^<]+</.test(svg), 'o desenho tem texto');
  }
});

test('janela, critério 5: o ponto de Sua vez só aparece no passo you, e a ponta só no passo end', () => {
  assert.equal(draw(FULL).split('style="color:var(--you)"').length - 1, 1);
  assert.equal(draw(withSteps(FULL.steps.map((step) => ({ ...step, state: 'todo' })))).includes('style="color:var(--you)"'), false);
  assert.equal(items(draw(FULL)).findIndex((chunk) => chunk.includes('run-tip')), 1);
});

test('janela, critério 9: sem mensagem, o texto é só Lendo a execução…, sem título, lista nem botão', () => {
  const html = draw(undefined);
  assert.equal(visible(html), 'Lendo a execução…');
  assert.equal(/<(h2|li|button|a|input)[\s>]/.test(html), false);
});

test('janela, critério 9: com problem, só o texto num p; com why, dois p na ordem; com why vazio, um p só', () => {
  const only: PanelProblem = { v: 1, type: 'problem', text: 'Esta execução não existe mais.' };
  assert.equal(visible(draw(only)), 'Esta execução não existe mais.');
  assert.equal(draw(only).split('<p>').length - 1, 1);

  const why: PanelProblem = { v: 1, type: 'problem', text: 'Não consigo ler esta execução.', why: 'o arquivo sumiu' };
  const html = draw(why);
  assert.equal(html.split('<p>').length - 1, 2);
  assert.ok(html.indexOf('Não consigo') < html.indexOf('o arquivo sumiu'));
  assert.equal(visible(html), 'Não consigo ler esta execução. o arquivo sumiu');

  const empty = draw({ ...why, why: '' });
  assert.equal(empty.split('<p>').length - 1, 1);
  for (const shown of [html, empty, draw(only)]) assert.equal(/<(h2|li|button|a|input)[\s>]/.test(shown), false);
});

test('janela, critério 10: HTML em projeto, título, resumo, etiqueta, nome, tempo, motivo, run e texto sai como texto', () => {
  const hostile = {
    ...FULL, project: '<a href="x">loja</a>', title: '<button>Aprovar</button>', summary: '<b>resumo</b>', chips: ['<b>1</b>'], run: '<input>',
    steps: [{ name: '<textarea>n</textarea>', kind: 'agent', state: 'you', time: '<select>t</select>', back: '<b>volta</b>' }],
  };
  for (const html of [draw(hostile), draw({ v: 1, type: 'problem', text: '<button>x</button>', why: '<a>y</a>' })]) {
    assert.equal(/<(button|a|b|input|textarea|select)[\s>/]/.test(html), false, 'saiu um elemento');
  }
  const html = draw(hostile);
  for (const text of ['<a href="x">loja</a>', '<button>Aprovar</button>', '<b>resumo</b>', '<b>1</b>', '<textarea>n</textarea>', '<select>t</select>', '<b>volta</b>', 'ovenbird status <input>']) {
    assert.ok(decode(html).includes(text), `o texto ${text} não apareceu`);
  }
});

test('janela, critério 10: quebra de linha vira um espaço e \\u202e vira <U+202E>, também no title', () => {
  const html = draw({ ...FULL, title: 'Frete\ngrátis\u202e' });
  assert.ok(html.includes('title="Frete grátis&lt;U+202E&gt;"'));
  assert.equal(html.includes('\u202e'), false);
  assert.equal(visible(html).includes('Frete grátis<U+202E>'), true);
});

test('janela, critério 10: título, resumo e motivo longos estão inteiros no title', () => {
  const long = Array.from({ length: 120 }, (_, i) => `palavra${i}`).join(' ');
  const html = draw({ ...FULL, title: long, summary: long, steps: FULL.steps.map((step, i) => (i === 1 ? { ...step, back: long } : step)) });
  assert.equal(html.split(`title="${long}"`).length - 1, 3);
});

test('janela, critério 5: as medidas do painel estão no CSS, como no ticket', () => {
  const MEDIDAS: [string, string, string][] = [
    ['.run-head', 'height', '44px'],
    ['.run-head', 'font-size', '13px'],
    ['.run-head', 'font-weight', '500'],
    ['.run-head', 'border-bottom', '1px solid var(--card-edge)'],
    ['.run-title', 'font-size', '13px'],
    ['.run-title', 'font-weight', '500'],
    ['.run-title', '-webkit-line-clamp', '1'],
    ['.run-project', '-webkit-line-clamp', '1'],
    ['.run-columns', 'display', 'flex'],
    ['.run-side', 'width', '288px'],
    ['.run-side', 'padding', '16px 12px'],
    ['.run-side', 'border-right', '1px solid var(--card-edge)'],
    ['.run-side', 'overflow-y', 'auto'],
    ['.run-main', 'padding', '24px'],
    ['.run-main', 'overflow-y', 'auto'],
    ['.run-summary', 'font-size', '13px'],
    ['.run-summary', 'line-height', '20px'],
    ['.run-summary', 'color', 'var(--icon)'],
    ['.run-summary', '-webkit-line-clamp', '6'],
    ['.run-chip', 'height', '24px'],
    ['.run-chip', 'font-size', '12px'],
    ['.run-chip', 'padding', '0 8px'],
    ['.run-chip', 'border', '1px solid var(--card-edge-you)'],
    ['.run-chip', 'border-radius', '6px'],
    ['.run-chip', 'color', 'var(--support)'],
    ['.run-chips', 'gap', '6px'],
    ['.run-chips', 'flex-wrap', 'wrap'],
    ['.run-heading', 'height', '28px'],
    ['.run-heading', 'font-size', '12px'],
    ['.run-heading', 'color', 'var(--support)'],
    ['.run-step', 'min-height', '32px'],
    ['.run-step', 'border-radius', '8px'],
    ['.run-mark', 'width', '20px'],
    ['.run-mark', 'height', '20px'],
    ['.run-mark', 'border', '1px solid var(--card-edge-you)'],
    ['.run-name', 'font-size', '13px'],
    ['.run-name', 'font-weight', '450'],
    ['.run-time', 'font-size', '12px'],
    ['.run-time', 'color', 'var(--support)'],
    ['.run-project', 'color', 'var(--support)'],
    ['.run-step', 'color', 'var(--icon)'],
    ['.run-step[aria-current]', 'color', 'var(--text)'],
    ['.run-step[aria-current]', 'background', 'var(--hover)'],
    ['.run-step[aria-current]', 'color', 'var(--text)'],
    ['.run-step[aria-current] .run-name', 'font-weight', '500'],
    ['.run-dot', 'width', '6px'],
    ['.run-dot', 'height', '6px'],
    [".run-step[data-state='todo'] .run-mark", 'border-style', 'dashed'],
    [".run-step[data-state='todo']", 'color', 'var(--support)'],
    ['.run-back', 'font-size', '12px'],
    ['.run-back', 'line-height', '16px'],
    ['.run-back', 'color', 'var(--error)'],
    ['.run-back', '-webkit-line-clamp', '3'],
    ['.run-step:not(:last-child)::before', 'border-left', '1px solid var(--card-edge-you)'],
    [".run-step:has(+ [data-state='todo'])::before", 'border-left-style', 'dashed'],
    ['.run-step[data-arrow]::after', 'border', '0 dashed var(--error)'],
    ['.run-step[data-arrow]::after', 'border-left-width', '1.25px'],
  ];
  for (const [selector, prop, expected] of MEDIDAS) assert.equal(value(selector, prop), expected, `${selector} ${prop}`);
});

test('janela, critério 5: os quatro textos cortados têm -webkit-box, vertical e overflow hidden', () => {
  for (const selector of ['.run-title', '.run-summary', '.run-back', '.run-project']) {
    assert.equal(value(selector, 'display'), '-webkit-box', selector);
    assert.equal(value(selector, '-webkit-box-orient'), 'vertical', selector);
    assert.equal(value(selector, 'overflow'), 'hidden', selector);
  }
});

test('janela, critério 5: as regras do painel existem, e toda cor delas é uma variável de :root, transparent ou currentColor', () => {
  assert.ok(RUN.length > 0, 'nenhuma regra com .run- no CSS');
  for (const [selector, decls] of RUN) {
    for (const [prop, raw] of decls) {
      if (!COLOR.test(prop)) continue;
      for (const token of raw.split(/\s+/)) {
        const variable = /^var\((--[\w-]+)\)$/.exec(token)?.[1];
        const ok = variable === undefined ? PLAIN.test(token) : ROOT.has(variable);
        assert.ok(ok, `${selector} ${prop}: ${token} não é cor do CSS`);
      }
      assert.equal(raw.includes('--you'), false, `${selector} usa --you`);
    }
  }
});

test('janela, critério 5: as outras propriedades das regras do painel não usam #, rgb, hsl nem oklch', () => {
  for (const [selector, decls] of RUN) {
    for (const [prop, raw] of decls) {
      if (COLOR.test(prop)) continue;
      assert.equal(/#|rgb|hsl|oklch/i.test(raw), false, `${selector} ${prop}: ${raw}`);
    }
  }
});

test('janela, critério 5: as regras do painel não usam white-space, cursor, :hover, user-select, pointer-events nem um seletor com footer', () => {
  for (const [selector, decls] of RUN) {
    for (const banned of ['white-space', 'cursor', 'user-select', 'pointer-events']) assert.equal(decls.has(banned), false, `${selector} ${banned}`);
    assert.equal(/:hover|footer/.test(selector), false, selector);
  }
});
