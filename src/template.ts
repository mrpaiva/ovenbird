import { compare, reachable, type TreeFile } from './habits.ts';
import { isText } from './worktree.ts';

/** O modelo de PR do commit de partida, ou por que ele não serve. */
export type Template = { file: string; text: string } | { file: string; problem: string };

const PLACES = ['.github/', '', 'docs/'];

/** Que arquivo é o modelo de PR: o do primeiro lugar que tem um, ou o único de uma pasta deles. Com vários, ninguém escolhe. */
export function findTemplate(tree: readonly TreeFile[]): { file: string } | { file: string; problem: string } | undefined {
  const found = reachable(tree, (name) => /(^|\/)pull_request_template(\.md$|\/[^/]+\.md$)/i.test(name)).sort((a, b) => compare(a.name, b.name));
  const inside = (start: string): typeof found => found.filter(({ name }) => name.toLowerCase().startsWith(start));
  for (const place of PLACES) {
    const [first] = inside(`${place}pull_request_template.md`);
    if (first !== undefined) return { file: first.file };
  }
  for (const place of PLACES) {
    const all = inside(`${place}pull_request_template/`);
    if (all.length === 1) return { file: all[0]!.file };
    const folder = all[0]?.name.replace(/\/[^/]*$/, '');
    if (folder !== undefined) return { file: folder, problem: `há ${all.length} modelos em ${folder}, e quem escolhe é você` };
  }
  return undefined;
}

const MAX_TEMPLATE = 20_000;

/** O modelo com o texto dele, ou por que ele não pode ser usado. Nada, se ele não diz nada. */
export function readTemplate(file: string, content: Buffer): Template | undefined {
  const text = content.toString('utf8');
  if (!isText(content)) return { file, problem: 'ele não é um texto' };
  if (text.trim() === '') return undefined;
  if ([...text].length > MAX_TEMPLATE) return { file, problem: 'ele passa de 20 mil letras' };
  const { open } = scan(text);
  if (open !== undefined) return { file, problem: `ele abre ${open} e não o fecha` };
  return { file, text };
}

/**
 * Uma linha do modelo. `comment`: não mostra nada além de um comentário; `open`: ele segue na linha de baixo. `title` é o
 * texto de um título, e `level`, a altura dele: uma linha em negrito fica abaixo de todas. `folded`: está dentro de um
 * `<details>`, que quem lê só vê se abrir.
 */
export type TemplateLine = { text: string; comment: boolean; open: boolean; code: boolean; folded: boolean; title?: string; level?: number };
const BOLD = 7;

/** O que está aberto numa linha e segue na de baixo. `at` é onde começa o texto do item de lista em que ele está. */
type Block = { at: number } & ({ kind: 'code'; mark: string } | { kind: 'comment'; inText: boolean } | { kind: 'html'; hides: boolean });

/**
 * Lê o modelo linha a linha, como o CommonMark faz: dentro de um comentário, de um bloco de código, de HTML ou de um item de
 * lista nada é título. `open` diz o que não termina, e que esconderia o que viesse depois.
 */
export function scan(text: string): { lines: TemplateLine[]; open?: 'um comentário' | 'um bloco de código' | 'um <details>' } {
  let block: Block | undefined;
  // Onde começa o texto de cada item de lista aberto, um dentro do outro.
  const items: number[] = [];
  let folds = 0;
  let inText = false;
  // Um comentário que acaba com o item, ou com o HTML em volta dele, continua aberto na página: o `-->` de baixo já é texto.
  let isLost = false;
  const countFolds = (part: string): void => {
    const tags = visible(part).match(/<\/?details\b/gi) ?? [];
    folds = tags.reduce((sum, tag) => Math.max(0, sum + (tag.startsWith('</') ? -1 : 1)), folds);
  };
  const leave = (): void => {
    isLost ||= block?.kind === 'comment' && !block.inText || block?.kind === 'html' && block.hides;
    block = undefined;
  };
  const lines = text.split('\n').map((line): TemplateLine => {
    // Um arquivo pode começar com uma marca invisível, que não é do texto.
    const bare = line.replace(/\r$/, '').replace(/^\uFEFF/, '');
    const plain = { text: line, comment: false, open: false, code: false, folded: folds > 0 };
    const wide = widen(bare);
    const indent = wide.search(/\S/);
    const isText = indent !== -1 && !STARTS_BLOCK.test(wide.slice(indent));
    if (block?.kind === 'comment' && block.inText) {
      // Um comentário no meio de um parágrafo só existe se acaba nele.
      if (!isText) block = undefined;
    } else if (block !== undefined && indent !== -1 && indent < block.at) leave();
    if (block?.kind === 'html' && indent === -1) leave();

    if (block?.kind === 'code') {
      const { mark, at } = block;
      if (new RegExp(`^ {0,3}${mark[0]}{${mark.length},}\\s*$`).test(wide.slice(at))) block = undefined;
      return { ...plain, code: true };
    }
    if (block?.kind === 'comment') {
      const end = bare.indexOf('-->');
      const after = end === -1 ? '' : bare.slice(end + 3);
      countFolds(after);
      const isOpen = end === -1 || opens(after);
      if (isOpen && end !== -1 && !block.inText) leave();
      inText = !isOpen && block?.kind === 'comment' && block.inText;
      if (!isOpen) block = undefined;
      return { ...plain, comment: visible(after) === '', open: isOpen };
    }
    if (block?.kind === 'html') {
      countFolds(block.hides ? bare.replace(/^[^]*?(-->|$)/, '') : bare);
      block.hides = opens(block.hides ? `<!--${bare}` : bare);
      return { ...plain, comment: visible(bare) === '' };
    }

    // Um texto logo abaixo de outro continua o parágrafo dele, mesmo com menos recuo: o item não acaba ali.
    const goesOn = inText && isText;
    const rest = goesOn ? wide.trimStart() : enterItems(items, wide, indent, inText);
    const wasText = inText;
    const at = items.at(-1) ?? 0;
    inText = rest.trim() !== '' && !STARTS_BLOCK.test(rest.trimStart());
    const [, mark] = /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/.exec(rest) ?? [];
    if (mark !== undefined) {
      block = { kind: 'code', mark, at };
      return { ...plain, code: true };
    }
    if (/^ {0,3}<!--/.test(rest)) {
      countFolds(rest);
      const isOpen = opens(rest);
      block = { kind: 'comment', at, inText: false };
      if (!isOpen) block = undefined;
      else if (rest.includes('-->')) leave();
      return { ...plain, comment: visible(bare) === '', open: isOpen };
    }
    if (STARTS_HTML.test(rest) || !wasText && LONE_TAG.test(rest)) {
      countFolds(rest);
      block = { kind: 'html', at, hides: opens(rest) };
      return plain;
    }
    const written = rest.replace(CODE, (all, tick?: string) => (tick === undefined ? all : ''));
    countFolds(written);
    if (visible(bare) === '' && bare.trim() !== '') return { ...plain, comment: true };
    const [, marks = '', heading = ''] = /^ {0,3}(#{1,6})(?:\s+(.*?))?(?:\s+#+)?\s*$/.exec(rest) ?? [];
    // Um título dentro de um item de lista é do item, e um texto nosso ali o cortaria ao meio.
    if (marks !== '') return items.length > 0 ? plain : { ...plain, title: heading, level: marks.length };
    const isOpen = opens(written);
    if (isOpen) block = { kind: 'comment', at, inText: true };
    const [, bold] = /^ {0,3}(?:\*\*|__)(?=\S)((?:(?!\*\*|__).)+)(?:\*\*|__):?\s*$/.exec(rest) ?? [];
    return { ...plain, open: isOpen, ...(bold === undefined || items.length > 0 ? {} : { title: bold, level: BOLD }) };
  });
  if (block?.kind !== 'code') leave();
  const left = isLost ? 'um comentário' : block?.kind === 'code' && block.at === 0 ? 'um bloco de código' : folds > 0 ? 'um <details>' : undefined;
  return { lines, ...(left === undefined ? {} : { open: left }) };
}

/** Um `<!--` do texto ficou sem o `-->` dele? */
const opens = (text: string): boolean => /<!--/.test(text.replace(/<!--[^]*?-->/g, ''));
/** O que vier primeiro: um comentário inteiro, ou um trecho entre crases, em que nada conta. */
const CODE = /<!--[^]*?-->|(`+)(?!`)[^]*?(?<!`)\1(?!`)/g;
/** Estas marcas começam um pedaço de HTML que vai até a próxima linha em branco. As outras, só se estão sozinhas na linha. */
const STARTS_HTML = /^ {0,3}<\/?(?:address|article|aside|blockquote|body|center|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|h[1-6]|header|hr|html|iframe|legend|li|link|main|menu|nav|ol|option|p|section|summary|table|tbody|td|tfoot|th|thead|title|tr|ul)(?:\s|\/?>|$)/i;
const LONE_TAG = /^ {0,3}<\/?[a-z][a-z0-9-]*(?:\s[^<>]*)?\/?>\s*$/i;

/** O começo de uma linha que não é texto corrido: título, bloco de código, citação, HTML, lista ou traço. */
const STARTS_BLOCK = /^(?:#{1,6}(?:\s|$)|`{3}|~{3}|[>|<]|[-*+](?:\s|$)|\d{1,9}[.)](?:\s|$)|([-*_])(?:\s*\1){2,}\s*$)/;
/** Um traço de lado a lado, que também se escreve com as marcas de uma lista. */
const IS_RULER = /^([-*_])(?:\s*\1){2,}$/;

/** A linha com cada tabulação do começo trocada pelos espaços que ela vale. */
function widen(line: string): string {
  const [start] = /^[ \t]*/.exec(line)!;
  return [...start].reduce((spaces, letter) => spaces + (letter === '\t' ? ' '.repeat(4 - (spaces.length % 4)) : ' '), '') + line.slice(start.length);
}

/** Fecha os itens de lista que acabam nesta linha, abre os que começam nela, e devolve o que sobra depois das marcas deles. */
function enterItems(items: number[], line: string, indent: number, afterText: boolean): string {
  if (indent === -1) return '';
  let isBelow = afterText;
  while (indent < (items.at(-1) ?? 0)) {
    items.pop();
    isBelow = false;
  }
  for (;;) {
    const at = items.at(-1) ?? 0;
    const rest = line.slice(at);
    const [, mark = '', gap = ''] = (IS_RULER.test(rest.trim()) ? null : /^( {0,3}(?:[-*+]|\d{1,9}[.)]))(\s+(?=\S)|\s*$)/.exec(rest)) ?? [];
    // Uma marca sozinha logo abaixo de um texto não abre um item: é um sublinhado, ou parte dele.
    if (mark === '' || (isBelow && gap.trim() === '' && rest.trim() === mark.trim())) return rest;
    items.push(at + mark.length + (gap.length > 4 || gap === '' ? 1 : gap.length));
  }
}

/** O que se vê de um texto, sem os comentários dele. */
export function visible(text: string): string {
  return text.replace(/<!--[^]*?(-->|$)/g, '').trim();
}
