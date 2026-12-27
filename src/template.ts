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

/**
 * Lê o modelo linha a linha, como o Markdown faz: dentro de um comentário ou de um bloco de código nada é título. `open`
 * diz o que não termina, e que esconderia o que viesse depois.
 */
export function scan(text: string): { lines: TemplateLine[]; open?: 'um comentário' | 'um bloco de código' | 'um <details>' } {
  let fence: { mark: string; at: number } | undefined;
  // Onde começa o texto de cada item de lista aberto, um dentro do outro.
  const items: number[] = [];
  let folds = 0;
  let inText = false;
  let open = false;
  const countFolds = (part: string): void => {
    const tags = visible(part).replace(/(`+)(?!`)[^]*?(?<!`)\1(?!`)/g, '').match(/<\/?details\b/gi) ?? [];
    folds = tags.reduce((sum, tag) => Math.max(0, sum + (tag.startsWith('</') ? -1 : 1)), folds);
  };
  const lines = text.split('\n').map((line): TemplateLine => {
    // Um arquivo pode começar com uma marca invisível, que não é do texto.
    const bare = line.replace(/\r$/, '').replace(/^\uFEFF/, '');
    const plain = { text: line, comment: false, open: false, code: false, folded: folds > 0 };
    const wide = widen(bare);
    const indent = wide.search(/\S/);
    // Um bloco de código aberto num item de lista acaba com o item, mesmo sem a linha que o fecha.
    if (fence !== undefined && indent !== -1 && indent < fence.at) fence = undefined;
    if (fence !== undefined) {
      const { mark, at } = fence;
      inText = false;
      if (new RegExp(`^ {0,3}${mark[0]}{${mark.length},}\\s*$`).test(wide.slice(at))) fence = undefined;
      return { ...plain, code: true };
    }
    // Um texto logo abaixo de outro continua o parágrafo dele, mesmo com menos recuo: o item não acaba ali.
    const isText = indent !== -1 && !STARTS_BLOCK.test(wide.slice(indent));
    const goesOn = inText && isText;
    if (open) {
      const end = bare.indexOf('-->');
      const after = end === -1 ? '' : bare.slice(end + 3);
      open = end === -1 || opensComment(after);
      countFolds(after);
      return { ...plain, comment: visible(after) === '', open };
    }
    const rest = goesOn ? wide.trimStart() : enterItems(items, wide, indent);
    inText = rest.trim() !== '' && !STARTS_BLOCK.test(rest.trimStart());
    const [, mark] = /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/.exec(rest) ?? [];
    if (mark !== undefined) {
      fence = { mark, at: items.at(-1) ?? 0 };
      return { ...plain, code: true };
    }
    open = opensComment(bare);
    countFolds(bare);
    if (visible(bare) === '' && bare.trim() !== '') return { ...plain, comment: true, open };
    const [, marks = '', heading = ''] = /^ {0,3}(#{1,6})(?:\s+(.*?))?(?:\s+#+)?\s*$/.exec(bare) ?? [];
    if (marks !== '') return { ...plain, open, title: heading, level: marks.length };
    // Em negrito logo abaixo de um item, sem linha em branco, é o resto do texto dele.
    if (goesOn && items.length > 0) return { ...plain, open };
    const [, bold] = /^ {0,3}(?:\*\*|__)(?=\S)((?:(?!\*\*|__).)+)(?:\*\*|__):?\s*$/.exec(bare) ?? [];
    return { ...plain, open, ...(bold === undefined ? {} : { title: bold, level: BOLD }) };
  });
  const left = open ? 'um comentário' : fence !== undefined && fence.at === 0 ? 'um bloco de código' : folds > 0 ? 'um <details>' : undefined;
  return { lines, ...(left === undefined ? {} : { open: left }) };
}

/** O começo de uma linha que não é texto corrido: título, bloco de código, citação, HTML, lista ou traço. */
const STARTS_BLOCK = /^(?:#{1,6}(?:\s|$)|`{3}|~{3}|[>|<]|[-*+](?:\s|$)|\d{1,9}[.)](?:\s|$)|([-*_])(?:\s*\1){2,}\s*$)/;

/** A linha com cada tabulação do começo trocada pelos espaços que ela vale. */
function widen(line: string): string {
  const [start] = /^[ \t]*/.exec(line)!;
  return [...start].reduce((spaces, letter) => spaces + (letter === '\t' ? ' '.repeat(4 - (spaces.length % 4)) : ' '), '') + line.slice(start.length);
}

/** Fecha os itens de lista que acabam nesta linha, abre os que começam nela, e devolve o que sobra depois das marcas deles. */
function enterItems(items: number[], line: string, indent: number): string {
  if (indent === -1) return '';
  while (indent < (items.at(-1) ?? 0)) items.pop();
  for (;;) {
    const at = items.at(-1) ?? 0;
    const [, mark = '', gap = ''] = /^( {0,3}(?:[-*+]|\d{1,9}[.)]))( +)(?=\S)/.exec(line.slice(at)) ?? [];
    if (mark === '') return line.slice(at);
    items.push(at + mark.length + (gap.length > 4 ? 1 : gap.length));
  }
}

/** O que se vê de um texto, sem os comentários dele. */
export function visible(text: string): string {
  return text.replace(/<!--[^]*?(-->|$)/g, '').trim();
}

/** Um `<!--` da linha ficou sem o `-->` dele? Entre crases ele é só texto. */
function opensComment(text: string): boolean {
  return /<!--/.test(text.replace(/<!--[^]*?-->|(`+)(?!`)[^]*?(?<!`)\1(?!`)/g, ''));
}
