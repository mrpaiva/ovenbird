import { type Changed, ERASES_LINE, ERASES_POSIX, isUnsure, speaksOfAccess } from './attention.ts';
import type { Project } from './flow.ts';
import { branchPrefixes, commitStyle, type Habits, linksOf, mergedBranch, pickRules, RECENT, resolveLink, ruleFiles, type TreeFile } from './habits.ts';
import type { Prefixes } from './results.ts';
import { citedFile, isQuoted } from './rules.ts';
import { findTemplate, readTemplate } from './template.ts';
import { type Copy, git, gitList, isText, lineCounts, readChanges, toText } from './worktree.ts';

/** O que um commit do repositório tem. Quem diz o que isto quer dizer é `habits`: aqui só se lê. */
export function readTree(repository: string, commit: string): TreeFile[] {
  const entries = gitList(['ls-tree', '-r', '-z', '--full-tree', commit], { cwd: repository }).flatMap((line) => {
    const [, mode, id, file] = /^(\d+) blob ([0-9a-f]+)\t([^]*)$/.exec(line) ?? [];
    return file === undefined ? [] : [{ file: toText(file), id: id!, isLink: mode === '120000' }];
  });
  const targets = readBlobs(repository, entries.filter(({ isLink }) => isLink).map(({ id }) => id));
  return entries.map(({ file, id, isLink }) => ({ file, id, ...(isLink ? { link: targets.get(id)!.toString('utf8') } : {}) }));
}

/** O conteúdo de cada objeto, numa chamada só do git. */
export function readBlobs(repository: string, ids: readonly string[]): Map<string, Buffer> {
  const found = new Map<string, Buffer>();
  if (ids.length === 0) return found;
  const out = git.raw(['cat-file', '--batch'], { cwd: repository, input: Buffer.from(`${[...new Set(ids)].join('\n')}\n`) });
  for (let at = 0; at < out.length; ) {
    const end = out.indexOf('\n', at);
    const [id = '', , size] = out.toString('latin1', at, end).split(' ');
    const start = end + 1;
    found.set(id, out.subarray(start, start + Number(size)));
    at = start + Number(size) + 1;
  }
  return found;
}

/** O jeito do repositório no commit de partida: o que um agente mude depois não conta. */
export function readHabits(repository: string, commit: string, tree = readTree(repository, commit)): Habits {
  const template = findTemplate(tree);
  const blob = template === undefined || 'problem' in template ? undefined : tree.find(({ file }) => file === template.file)!.id;
  const usable = template === undefined || blob === undefined ? template as Habits['template'] : readTemplate(template.file, readBlobs(repository, [blob]).get(blob)!);
  return {
    rules: ruleFiles(tree),
    commits: commitStyle(lines(repository, ['log', '--no-merges', `--max-count=${RECENT}`, '--format=%s', commit])),
    ...(usable === undefined ? {} : { template: usable }),
  };
}

/**
 * Confere cada trecho que um agente citou no commit de partida, e troca o nome do arquivo pelo de verdade. O que ele cita
 * pode não existir, ou ter nascido da própria mudança: aí a regra continua à vista, com a marca de que não foi achada.
 */
export function checkQuotes<T extends { text: string; at: string }>(repository: string, commit: string, rules: readonly T[], tree?: readonly TreeFile[]): (T & { unfound?: true })[] {
  if (rules.length === 0) return [];
  const files = tree ?? readTree(repository, commit);
  const links = linksOf(files);
  const real = new Map(files.flatMap(({ file, id, link }) => (link === undefined ? [[file, id] as const] : [])));
  const cited = rules.map(({ at }) => [at, citedFile(at)].map((name) => resolveLink(links, name)).find((name) => name !== undefined && real.has(name)));
  const contents = readBlobs(repository, cited.flatMap((file) => (file === undefined ? [] : [real.get(file)!])));
  return rules.map((rule, i) => {
    const file = cited[i];
    const found = file !== undefined && isQuoted(rule.text, contents.get(real.get(file)!)!.toString('utf8'));
    return { ...rule, at: file ?? rule.at, ...(found ? {} : { unfound: true as const }) };
  });
}

/** Cada arquivo que a mudança toca, com o que pede cuidado nele e quantas linhas entraram e saíram. */
export function readChanged(copy: Copy, { repository }: Project, base: string, tree: string, start = readTree(repository, base)): (Changed & { lines: number })[] {
  const lines = lineCounts(copy, tree);
  const changes = readChanges(copy, tree, { posix: ERASES_POSIX, line: ERASES_LINE, unsure: isUnsure, signs: speaksOfAccess });
  return markRules(changes, start).map((change) => ({ ...change, lines: lines.get(change.file) ?? 0 }));
}

/** O mesmo, de arquivos que ainda vão mudar: o que há neles no commit de partida. */
export function readPlanned(repository: string, base: string, files: readonly string[]): Changed[] {
  const start = readTree(repository, base);
  const ids = new Map(start.filter(({ file }) => isUnsure(file) && files.includes(file)).map(({ file, id }) => [file, id]));
  const contents = readBlobs(repository, [...ids.values()]);
  return markRules(files.map((file) => {
    const content = contents.get(ids.get(file) ?? '');
    const access = isUnsure(file) && (speaksOfAccess(file) || (content !== undefined && (!isText(content) || speaksOfAccess(content.toString('utf8')))));
    return { file, erases: false, ...(access ? { access: true as const } : {}) };
  }), start);
}

function markRules<T extends Changed>(changes: readonly T[], tree: readonly TreeFile[]): T[] {
  const rules = new Set(pickRules(changes.map(({ file }) => file), tree, { readme: false }));
  return changes.map((change) => (rules.has(change.file) ? { ...change, rule: true } : change));
}

/** Quantas junções, no máximo, dizem que nomes de branch o repositório já teve. */
const MERGES = 300;

/** O costume de nome de branch: o das que existem aqui e o das que o GitHub já juntou, mesmo as apagadas. */
export function readPrefixes(repository: string, commit: string): Prefixes | undefined {
  const heads = lines(repository, ['for-each-ref', '--format=%(refname:lstrip=2)', 'refs/heads']);
  const remotes = lines(repository, ['for-each-ref', '--format=%(refname:lstrip=3)', 'refs/remotes']);
  const merged = lines(repository, ['log', '--merges', `--max-count=${MERGES}`, '--extended-regexp', '--grep=^Merge pull request #[0-9]+ from ', '--format=%s', commit]).flatMap((subject) => mergedBranch(subject) ?? []);
  // Uma branch `fix` que só está no remoto também conta: ela não impede criar `fix/a` aqui, mas impede enviá-la.
  return branchPrefixes([...heads, ...remotes, ...merged], [...heads, ...remotes]);
}

function lines(repository: string, args: string[]): string[] {
  // Um commit sem assunto também conta. A pessoa pode ter mandado o git mostrar a assinatura de cada um.
  return git(args[0] === 'log' ? ['log', '--no-show-signature', ...args.slice(1)] : args, { cwd: repository }).split('\n').slice(0, -1);
}
