import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { oneLine } from './errors.ts';
import type { Project } from './flow.ts';
import { findOnPath } from './sandbox.ts';
import type { RunDir } from './store.ts';

/** A cópia de trabalho não pôde ser usada. Nunca é culpa do agente nem do ticket. */
export class BrokenCopy extends Error {}

/** Um problema da cópia, ou do disco em que ela está. Para a execução, com o motivo, em vez de matar o condutor. */
export function isCopyProblem(error: unknown): error is Error {
  return error instanceof BrokenCopy || typeof (error as NodeJS.ErrnoException).code === 'string';
}

/** A cópia do projeto em que os agentes trabalham, e onde o git guarda o que é dela. */
export type Copy = {
  dir: string;
  repository: string;
  base: string;
  /** Pasta do git desta cópia, dentro do repositório da pessoa. Nunca é lida do que está na cópia. */
  gitDir: string;
  commonDir: string;
  objects: string;
  protects: (file: string) => boolean;
  /** Caminhos de `readonly`: o `bwrap` cria um arquivo ou pasta vazia no lugar deles. */
  placeholders: string[];
};

type GitOptions = { copy?: Copy; index?: string; cwd?: string; stdout?: number; input?: string; ok?: number[] };

/**
 * O que muda na configuração da pessoa para o git não rodar programa nenhum nem depender do gosto dela:
 * um agente escolhe o que está na cópia, e um gancho ou filtro rodaria aquilo fora da caixa.
 */
const SAFE_CONFIG: Record<string, string> = {
  'core.hooksPath': '/dev/null',
  'core.fsmonitor': 'false',
  'core.untrackedCache': 'false',
  'core.excludesFile': '/dev/null',
  'core.attributesFile': '/dev/null',
  'core.sparseCheckout': 'false',
  'core.safecrlf': 'false',
  'core.fsync': 'loose-object',
  'submodule.recurse': 'false',
  'apply.whitespace': 'nowarn',
  'worktree.useRelativePaths': 'false',
};

function git(args: string[], { copy, index, cwd, stdout, input, ok = [0] }: GitOptions, config = safeConfig(copy?.repository ?? cwd!)): string {
  // Chamado de dentro de um gancho do git, as variáveis dele apontariam para outro repositório.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  env.PATH = (env.PATH ?? '').split(':').filter((dir) => path.isAbsolute(dir)).join(':');
  Object.assign(env, { LC_ALL: 'C', GIT_TERMINAL_PROMPT: '0', GIT_ATTR_NOSYSTEM: '1' });
  const pairs = Object.entries(config);
  env.GIT_CONFIG_COUNT = String(pairs.length);
  pairs.forEach(([key, value], i) => Object.assign(env, { [`GIT_CONFIG_KEY_${i}`]: key, [`GIT_CONFIG_VALUE_${i}`]: value }));
  if (copy !== undefined) {
    const alternate = path.join(copy.commonDir, 'objects');
    Object.assign(env, {
      GIT_DIR: copy.gitDir,
      GIT_WORK_TREE: copy.dir,
      GIT_INDEX_FILE: index ?? path.join(copy.objects, 'index'),
      GIT_OBJECT_DIRECTORY: copy.objects,
      GIT_ALTERNATE_OBJECT_DIRECTORIES: /[:"]/.test(alternate) ? JSON.stringify(alternate) : alternate,
    });
  }
  const result = spawnSync(findOnPath('git') ?? 'git', args, {
    cwd: cwd ?? copy!.dir, env, input: input ?? '', encoding: 'utf8', maxBuffer: 2 ** 30, stdio: ['pipe', stdout ?? 'pipe', 'pipe'],
  });
  if (result.error) throw new BrokenCopy(`não consegui usar o git: ${result.error.message}`);
  if (!ok.includes(result.status ?? -1)) throw new BrokenCopy(`git ${args[0]}: ${oneLine(result.stderr) || `saiu com ${result.status}`}`);
  return result.stdout ?? '';
}

const configs = new Map<string, Record<string, string>>();

/** Um filtro de `.gitattributes` também é um programa, e o nome dele só se sabe perguntando. */
function safeConfig(repository: string): Record<string, string> {
  let config = configs.get(repository);
  if (config === undefined) {
    const names = git(['config', '-z', '--name-only', '--get-regexp', '^filter\\.'], { cwd: repository, ok: [0, 1] }, SAFE_CONFIG);
    config = { ...SAFE_CONFIG };
    for (const name of names.split('\0').filter((name) => name !== '')) config[name] = name.endsWith('.required') ? 'false' : '';
    configs.set(repository, config);
  }
  return config;
}

/** A cópia é sempre do repositório inteiro: uma pasta de dentro dele deixaria `protected` apontando para o lugar errado. */
export function isRoot(repository: string): boolean {
  return git(['rev-parse', '--show-prefix'], { cwd: repository }).trim() === '';
}

/** O commit de onde a cópia vai partir, ou o motivo de não haver um. */
export function resolveBase(repository: string, base: string): string {
  return git(['rev-parse', '--verify', '--end-of-options', `${base}^{commit}`], { cwd: repository }).trim();
}

/** `*` e `?` ficam dentro de uma pasta, `**` atravessa, e um padrão que casa com uma pasta vale para tudo o que há nela. */
export function matcher(patterns: readonly string[]): (file: string) => boolean {
  const parts = patterns.map((pattern) =>
    pattern.replace(/\/$/, '').replace(/\*\*\/|\*\*|\*|\?|[^*?]+/g, (token) =>
      token === '**/' ? '(?:.*/)?' : token === '**' ? '.*' : token === '*' ? '[^/]*' : token === '?' ? '[^/]' : token.replace(/[\\^$.+()[\]{}|]/g, '\\$&'),
    ),
  );
  if (parts.length === 0) return () => false;
  const all = new RegExp(`^(?:${parts.join('|')})(?:/.*)?$`, 's');
  return (file) => all.test(file);
}

/** A pasta do git do repositório, também quando ele já é uma worktree de outro. */
export function findCommonDir(repository: string): string {
  return path.resolve(repository, git(['rev-parse', '--git-common-dir'], { cwd: repository }).trimEnd());
}

function describeCopy(run: RunDir, version: number, base: string, project: Project): Omit<Copy, 'gitDir'> {
  return {
    dir: run.copy(version),
    repository: project.repository,
    base,
    commonDir: findCommonDir(project.repository),
    objects: run.objects,
    protects: matcher(project.protected ?? []),
    placeholders: Object.keys(project.readonly ?? {}).map((file) => file.replace(/\/$/, '')),
  };
}

/** A pasta que o git guarda para esta cópia, achada pelo lado do repositório: o `.git` da cópia não é de confiança. */
function findGitDir(commonDir: string, dir: string): string | undefined {
  const root = path.join(commonDir, 'worktrees');
  if (!fs.existsSync(root)) return undefined;
  // O git grava o caminho sem links, e a pasta pessoal pode passar por um.
  const pointer = path.join(fs.realpathSync(path.dirname(dir)), path.basename(dir), '.git');
  return fs.readdirSync(root).map((name) => path.join(root, name)).find((candidate) => {
    try {
      return fs.readFileSync(path.join(candidate, 'gitdir'), 'utf8').trimEnd() === pointer;
    } catch {
      return false;
    }
  });
}

/** Cria a cópia no commit de partida. O que houver de uma tentativa que caiu no meio é apagado antes. */
export function createCopy(run: RunDir, version: number, base: string, project: Project): Copy {
  const copy = describeCopy(run, version, base, project);
  dropCopy(copy.dir, copy.commonDir);
  fs.mkdirSync(run.objects, { recursive: true });
  git(['worktree', 'add', '--quiet', '--detach', copy.dir, base], { cwd: project.repository });
  return { ...copy, gitDir: findGitDir(copy.commonDir, copy.dir)! };
}

export function openCopy(run: RunDir, version: number, base: string, project: Project): Copy {
  const copy = describeCopy(run, version, base, project);
  const gitDir = findGitDir(copy.commonDir, copy.dir);
  if (gitDir === undefined || !fs.existsSync(copy.dir)) throw new BrokenCopy(`a cópia de trabalho sumiu: ${copy.dir}`);
  return { ...copy, gitDir };
}

/** O nome que uma cópia ganha enquanto é apagada. */
const DROPPING = '.apagando';

/**
 * Apaga a cópia e a linha dela em `git worktree list`. Não usa o git, que recusaria uma cópia estragada.
 * Ela troca de nome antes: uma queda no meio não deixa uma cópia incompleta com cara de inteira.
 */
export function dropCopy(dir: string, commonDir: string): void {
  const dropping = dir + DROPPING;
  if (fs.existsSync(dir)) {
    removeTree(dropping);
    fs.renameSync(dir, dropping);
  }
  const gitDir = findGitDir(commonDir, dir);
  if (gitDir !== undefined) {
    fs.rmSync(gitDir, { recursive: true, force: true });
    const root = path.dirname(gitDir);
    if (fs.readdirSync(root).length === 0) fs.rmdirSync(root);
  }
  removeTree(dropping);
}

function removeTree(dir: string): void {
  if (!fs.existsSync(dir)) return;
  walk(dir, () => {});
  fs.rmSync(dir, { recursive: true, force: true });
}

/** As cópias que existem na pasta de uma execução, inteiras, e as que uma queda deixou meio apagadas. */
export function listCopies(run: RunDir): { whole: string[]; dropping: string[] } {
  const names = fs.readdirSync(run.dir).filter((name) => /^worktree-\d+(\.apagando)?$/.test(name)).sort();
  const full = (name: string): string => path.join(run.dir, name);
  return {
    whole: names.filter((name) => !name.endsWith(DROPPING)).map(full),
    dropping: names.filter((name) => name.endsWith(DROPPING)).map((name) => full(name.slice(0, -DROPPING.length))),
  };
}

/** Percorre a cópia sem seguir links, abrindo o que o agente fechou para leitura. `visit` devolve `false` para não entrar. */
function walk(root: string, visit: (file: string, entry: fs.Dirent) => boolean | void): void {
  // Com uma lista, e não com recursão: um agente pode deixar pastas dentro de pastas até estourar a pilha.
  const dirs = [''];
  for (let dir = dirs.pop(); dir !== undefined; dir = dirs.pop()) {
    const full = path.join(root, dir);
    if ((fs.lstatSync(full).mode & 0o700) !== 0o700) fs.chmodSync(full, 0o700);
    for (const entry of fs.readdirSync(full, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (visit(file, entry) !== false && entry.isDirectory()) dirs.push(file);
    }
  }
}

/**
 * Deixa a cópia num estado que o git pode ler: apaga qualquer `.git` plantado, que o faria seguir a configuração
 * dele, e os vazios que o `bwrap` cria. Devolve os plantados.
 */
export function clean(copy: Copy): string[] {
  const planted: string[] = [];
  walk(copy.dir, (file, entry) => {
    if (file === '.git') return false;
    const full = path.join(copy.dir, file);
    // O git recusa o nome com qualquer mistura de maiúsculas.
    if (entry.name.toLowerCase() === '.git') {
      planted.push(file);
      if (entry.isDirectory()) walk(full, () => {});
      fs.rmSync(full, { recursive: true, force: true });
      return false;
    }
    if (entry.isFile()) {
      const { mode, size } = fs.lstatSync(full);
      if ((mode & 0o400) === 0) fs.chmodSync(full, mode | 0o400);
      if (size === 0 && copy.placeholders.includes(file) && !isTracked(copy, file)) fs.rmSync(full);
    }
    return true;
  });
  return planted.sort();
}

function isTracked(copy: Copy, file: string): boolean {
  return git(['ls-tree', '-z', copy.base, '--', file], { copy }) !== '';
}

/** Grava a árvore do git com o que está na cópia agora, sem os ignorados. O índice nasce de novo a cada vez, para nada passar por igual. */
export function snapshot(copy: Copy): string {
  git(['read-tree', copy.base], { copy });
  git(['add', '--all', '--', '.'], { copy });
  return git(['write-tree'], { copy }).trim();
}

/** A árvore do commit de partida. */
export function baseTree(copy: Copy): string {
  return git(['rev-parse', `${copy.base}^{tree}`], { copy }).trim();
}

/** Arquivos ignorados pelo git. Uma pasta inteira vem como uma linha só. */
export function ignoredFiles(copy: Copy): string[] {
  git(['read-tree', copy.base], { copy });
  return list(git(['ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--directory', '--no-empty-directory'], { copy }));
}

export function dropIgnored(copy: Copy): void {
  git(['read-tree', copy.base], { copy });
  git(['clean', '-ffdqX'], { copy });
}

/** Devolve a cópia à árvore dada, sem nada além dela. */
export function restore(copy: Copy, tree: string): void {
  clean(copy);
  const now = snapshot(copy);
  git(['read-tree', tree], { copy });
  git(['clean', '-ffdqx'], { copy });
  checkout(copy, changedFiles(copy, now, tree));
}

/** Os arquivos que diferem entre duas árvores. */
function changedFiles(copy: Copy, from: string, to: string): string[] {
  return list(git(['diff-tree', '-r', '-z', '--name-only', '--no-renames', from, to], { copy }));
}

/** Traz do índice os arquivos que existem nele e apaga os outros. */
function checkout(copy: Copy, files: string[]): void {
  if (files.length === 0) return;
  const known = new Set(list(git(['ls-files', '-z'], { copy })));
  for (const file of files) if (!known.has(file)) fs.rmSync(path.join(copy.dir, file), { recursive: true, force: true });
  const wanted = files.filter((file) => known.has(file));
  if (wanted.length > 0) git(['checkout-index', '--force', '-z', '--stdin'], { copy, input: wanted.join('\0') + '\0' });
}

/** Desfaz o que mudou nos arquivos protegidos, inclusive os que o git ignora, e diz quais foram. */
export function undoProtected(copy: Copy): string[] {
  const tree = snapshot(copy);
  const kept = new Set(protectedFiles(copy));
  const changed = new Set(changedFiles(copy, copy.base, tree).filter(copy.protects));
  walk(copy.dir, (file, entry) => {
    if (file === '.git') return false;
    if (!entry.isDirectory() && copy.protects(file) && !kept.has(file)) changed.add(file);
    return true;
  });
  git(['read-tree', copy.base], { copy });
  checkout(copy, [...changed]);
  return [...changed].sort();
}

function protectedFiles(copy: Copy): string[] {
  return list(git(['ls-tree', '-r', '-z', '--name-only', copy.base], { copy })).filter(copy.protects);
}

/** O `bwrap` aceita poucos milhares de opções. O que passar disso ainda é conferido depois do passo. */
const MAX_LOCKED = 2000;

/** Os caminhos que a caixa prende só para leitura. Uma pasta protegida por inteiro é presa de uma vez. */
export function lockedPaths(copy: Copy): string[] {
  const locked: string[] = [];
  walk(copy.dir, (file, entry) => {
    if (file === '.git') return false;
    if (!copy.protects(file) || entry.isSymbolicLink()) return true;
    locked.push(file);
    return false;
  });
  return locked.slice(0, MAX_LOCKED);
}

/** Opções que anulam o gosto da pessoa, para o arquivo servir em qualquer lugar. */
const DIFF = ['diff', '--no-ext-diff', '--no-textconv', '--no-color', '--submodule=short', '--src-prefix=a/', '--dst-prefix=b/'];

/** A mudança em texto, para um agente ler, ou `undefined` se ela passa de `limit` bytes. */
export function readDiff(copy: Copy, tree: string, limit: number): string | undefined {
  const text = git([...DIFF, '-U3', copy.base, tree], { copy });
  return Buffer.byteLength(text) > limit ? undefined : text;
}

/** Uma linha por arquivo mudado, com quantas linhas entraram e saíram. */
export function diffSummary(copy: Copy, tree: string): string {
  return git([...DIFF, '--stat=200,150', '--stat-count=1000', copy.base, tree], { copy });
}

/**
 * Grava em `target` a mudança inteira e confere que aplicá-la no commit de partida dá a mesma árvore.
 * Devolve `false` se não há mudança. Só volta depois que o arquivo está em disco.
 */
export function saveChanges(copy: Copy, target: string): boolean {
  clean(copy);
  undoProtected(copy);
  const tree = snapshot(copy);
  fs.rmSync(target, { force: true });
  if (tree === baseTree(copy)) return false;
  const draft = `${target}.new`;
  const fd = fs.openSync(draft, 'w');
  try {
    git([...DIFF, '-U3', '--binary', '--full-index', copy.base, tree], { copy, stdout: fd });
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  const index = path.join(copy.objects, 'check-index');
  git(['read-tree', copy.base], { copy, index });
  git(['apply', '--cached', draft], { copy, index });
  if (git(['write-tree'], { copy, index }).trim() !== tree) throw new BrokenCopy('a mudança gravada não dá o mesmo resultado que a cópia');
  fs.renameSync(draft, target);
  return true;
}

function list(output: string): string[] {
  return output.split('\0').filter((item) => item !== '');
}
