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
  let fence = '';
  let inList = false;
  let folds = 0;
  let open = false;
  const lines = text.split('\n').map((line): TemplateLine => {
    // Um arquivo pode começar com uma marca invisível, que não é do texto.
    const bare = line.replace(/\r$/, '').replace(/^\uFEFF/, '');
    const plain = { text: line, comment: false, open: false, code: false, folded: folds > 0 };
    if (fence !== '') {
      if (new RegExp(`^${inList ? ' *' : ' {0,3}'}${fence[0]}{${fence.length},}\\s*$`).test(bare)) fence = '';
      return { ...plain, code: true };
    }
    if (open) {
      const end = bare.indexOf('-->');
      const after = end === -1 ? '' : bare.slice(end + 3);
      open = end === -1 || opensComment(after);
      return { ...plain, comment: visible(after) === '', open };
    }
    // Um bloco pode abrir na mesma linha do item de uma lista, e aí fecha recuado.
    const [, item = '', start = ''] = /^ {0,3}((?:(?:[-*+]|\d+[.)]) +)*)(`{3,}(?=[^`]*$)|~{3,})/.exec(bare) ?? [];
    if (start !== '') {
      fence = start;
      inList = item !== '';
      return { ...plain, code: true };
    }
    open = opensComment(bare);
    const seen = visible(bare);
    const tags = (tag: RegExp): number => (seen.replace(/(`+)(?!`)[^]*?(?<!`)\1(?!`)/g, '').match(tag) ?? []).length;
    folds = Math.max(0, folds + tags(/<details\b/gi) - tags(/<\/details\s*>/gi));
    if (seen === '' && bare.trim() !== '') return { ...plain, comment: true, open };
    const [, marks = '', heading = ''] = /^ {0,3}(#{1,6})(?:\s+(.*?))?(?:\s+#+)?\s*$/.exec(bare) ?? [];
    if (marks !== '') return { ...plain, open, title: heading, level: marks.length };
    const [, bold] = /^ {0,3}(?:\*\*|__)(?=\S)((?:(?!\*\*|__).)+)(?:\*\*|__):?\s*$/.exec(bare) ?? [];
    return { ...plain, open, ...(bold === undefined ? {} : { title: bold, level: BOLD }) };
  });
  const left = open ? 'um comentário' : fence !== '' ? 'um bloco de código' : folds > 0 ? 'um <details>' : undefined;
  return { lines, ...(left === undefined ? {} : { open: left }) };
}

/** O que se vê de um texto, sem os comentários dele. */
export function visible(text: string): string {
  return text.replace(/<!--[^]*?(-->|$)/g, '').trim();
}

/** Um `<!--` da linha ficou sem o `-->` dele? Entre crases ele é só texto. */
function opensComment(text: string): boolean {
  return /<!--/.test(text.replace(/<!--[^]*?-->|(`+)(?!`)[^]*?(?<!`)\1(?!`)/g, ''));
}
