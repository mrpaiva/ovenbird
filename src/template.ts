import { compare, reachable, type TreeFile } from './habits.ts';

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
  if (content.includes(0) || !Buffer.from(text).equals(content)) return { file, problem: 'ele não é um texto' };
  if (text.trim() === '') return undefined;
  if ([...text].length > MAX_TEMPLATE) return { file, problem: 'ele passa de 20 mil letras' };
  if (scan(text).open) return { file, problem: 'ele abre um comentário ou um bloco de código e não o fecha' };
  return { file, text };
}

/** Uma linha do modelo. `title` é o texto dela quando é um título; `level`, a altura dele, com 7 para uma linha em negrito. */
export type TemplateLine = { text: string; comment: boolean; code: boolean; title?: string; level?: number };

/**
 * Lê o modelo linha a linha, como o Markdown faz: dentro de um comentário ou de um bloco de código nada é título. `open`
 * diz que um deles não termina, e o que viesse depois sumiria ou viraria código.
 */
export function scan(text: string): { lines: TemplateLine[]; open: boolean } {
  let fence = '';
  let inComment = false;
  const lines = text.split('\n').map((line): TemplateLine => {
    const bare = line.replace(/\r$/, '');
    if (fence !== '') {
      if (new RegExp(`^ {0,3}${fence[0]}{${fence.length},}\\s*$`).test(bare)) fence = '';
      return { text: line, comment: false, code: true };
    }
    if (inComment) {
      const end = bare.indexOf('-->');
      if (end !== -1) inComment = opensComment(bare.slice(end + 3));
      // Depois do fim do comentário pode vir texto na mesma linha: aí ela não é só comentário.
      return { text: line, comment: end === -1 || bare.slice(end + 3).trim() === '' || inComment, code: false };
    }
    const [, start = ''] = /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/.exec(bare) ?? [];
    if (start !== '') {
      fence = start;
      return { text: line, comment: false, code: true };
    }
    inComment = opensComment(bare);
    const visible = bare.replace(/<!--[^]*?(-->|$)/g, '').trim();
    if (visible === '' && bare.trim() !== '') return { text: line, comment: true, code: false };
    const [, marks = '', heading] = /^ {0,3}(#{1,6})(?:\s+(.*?))?(?:\s+#+)?\s*$/.exec(bare) ?? [];
    if (marks !== '') return { text: line, comment: false, code: false, title: heading ?? '', level: marks.length };
    const [, bold] = /^\s{0,3}(?:\*\*|__)(?=\S)((?:(?!\*\*|__).)+)(?:\*\*|__):?\s*$/.exec(bare) ?? [];
    return { text: line, comment: false, code: false, ...(bold === undefined ? {} : { title: bold, level: 7 }) };
  });
  return { lines, open: fence !== '' || inComment };
}

/** Um `<!--` da linha ficou sem o `-->` dele? */
function opensComment(text: string): boolean {
  return /<!--/.test(text.replace(/<!--[^]*?-->/g, ''));
}
