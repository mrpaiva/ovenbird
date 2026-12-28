import fs from 'node:fs';
import path from 'node:path';
import { type Comment, fitIssue, type Issue, MAX_ISSUE } from './draft.ts';
import { oneLine, Refused } from './errors.ts';
import { originSlug, personal } from './publishing.ts';
import { sha256 } from './versions.ts';

/** O pedido que a pessoa apontou. `key` é o começo do nome dos arquivos dele. */
export type IssueRef = { key: string } & ({ slug: string; number: number } | { file: string });

/** `25`, da issue do `origin`; `dono/repo#25`; ou um arquivo. */
export function findIssue(given: string, repository: string): IssueRef {
  const [, slug, digits] = /^(?:([\w.-]+\/[\w.-]+)?#)?([1-9]\d*)$/.exec(given) ?? [];
  if (digits !== undefined) {
    const origin = originSlug(repository);
    if (slug === undefined && origin === undefined) throw new Refused(`o origin de ${repository} não é um repositório do GitHub; diga qual é: dono/repositório#${digits}`);
    const isOrigin = slug === undefined || slug.toLowerCase() === origin?.toLowerCase();
    return { key: isOrigin ? digits : `${slug.replace('/', '-').toLowerCase()}-${digits}`, slug: isOrigin ? origin! : slug, number: Number(digits) };
  }
  if (fs.statSync(given, { throwIfNoEntry: false })?.isFile() !== true) throw new Refused(`não entendi a issue ${oneLine(given)}: use um número, dono/repositório#25 ou um arquivo que existe`);
  const name = path.basename(given).replace(/\.[^.]+$/, '').normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '');
  if (name === '') throw new Refused(`não dá para tirar um nome de ticket deste arquivo: ${given}`);
  // O lugar do arquivo entra no nome: dois `pedido.md` em pastas diferentes, ou um `25.md`, são outros pedidos.
  const file = fs.realpathSync(given);
  return { key: `arquivo-${name}-${sha256(file).slice(0, 6)}`, file };
}

function checkSize(text: string, what: string): void {
  if (text.length > MAX_ISSUE) throw new Refused(`${what} tem ${text.length} letras, e quem escreve o ticket recebe até ${MAX_ISSUE}; resuma o pedido num arquivo`);
}

/** Quantos comentários o GitHub devolve por vez, no máximo. */
const PAGE = 100;

/** Só lê: cada chamada é um GET, com o login da pessoa. */
export function readIssue(ref: IssueRef, repository: string): Issue {
  if ('file' in ref) {
    const text = fs.readFileSync(ref.file, 'utf8');
    if (text.trim() === '') throw new Refused(`o arquivo está vazio: ${ref.file}`);
    checkSize(text, `o arquivo ${ref.file}`);
    return fitIssue({ name: path.basename(ref.file), title: '', text, closed: false, comments: [] });
  }
  const { slug, number } = ref;
  const name = `issue ${number} de ${slug}`;
  const get = (what: string): unknown => {
    const { status, out, err, missing } = personal('gh', ['api', '--method', 'GET', `repos/${slug}/issues/${number}${what}`], repository);
    if (missing) throw new Refused('falta o gh, o programa do GitHub que lê a issue; instale por https://cli.github.com');
    if (status === 0) {
      try {
        return JSON.parse(out);
      } catch {
        throw new Refused(`não entendi a resposta do GitHub sobre a ${name}`);
      }
    }
    if (/HTTP 40[14]|gh auth login/.test(err)) throw new Refused(`não achei a ${name}, ou o seu gh não tem acesso a ela; confira com: gh auth status`);
    throw new Refused(`não consegui ler a ${name}: ${oneLine(err) || `o gh saiu com ${status}`}`);
  };
  const say = (value: unknown): string => (typeof value === 'string' ? value : '');
  const issue = get('') as Record<string, unknown>;
  if (issue.pull_request !== undefined) throw new Refused(`${number} é um PR de ${slug}, e não uma issue`);
  checkSize(say(issue.body), `a ${name}`);
  const comments: Comment[] = [];
  for (let page = 1; page <= Math.ceil(Number(issue.comments ?? 0) / PAGE); page++) {
    for (const { user, author_association: role, created_at: at, body } of get(`/comments?per_page=${PAGE}&page=${page}`) as Record<string, unknown>[]) {
      comments.push({ author: say((user as { login?: unknown } | null)?.login) || 'alguém', role: say(role), at: say(at), text: say(body) });
    }
  }
  return fitIssue({ name, title: say(issue.title), text: say(issue.body), closed: issue.state === 'closed', comments });
}
