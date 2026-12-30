import { isUtf8 } from 'node:buffer';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { oneLine } from './errors.ts';
import type { Project } from './flow.ts';
import { PROOF_DIR } from './proof.ts';
import { findOnPath } from './sandbox.ts';
import type { RunDir } from './store.ts';
import { sha256 } from './versions.ts';

/** A cópia de trabalho não pôde ser usada. Nunca é culpa do agente nem do ticket. */
export class BrokenCopy extends Error {}

/** A cópia já não é o que a prova julgou. */
export class ChangedAfterProof extends Error {}

/**
 * Um erro do sistema enquanto se mexe na cópia para a execução com o motivo, em vez de matar o condutor. Só o que
 * mexe nela passa por aqui: um evento que não pôde ser gravado, por exemplo, não é problema da cópia.
 */
export function onCopy<T>(work: () => T): T {
  try {
    return work();
  } catch (error) {
    if (error instanceof BrokenCopy || typeof (error as NodeJS.ErrnoException).code !== 'string') throw error;
    throw new BrokenCopy((error as Error).message, { cause: error });
  }
}

/** A cópia do projeto em que os agentes trabalham, e onde o git guarda o que é dela. */
export type Copy = {
  dir: string;
  repository: string;
  base: string;
  /** A mudança com que esta cópia nasceu, se a base mudou: o que está nela conta, mesmo que a base nova o ignore. */
  start?: string;
  /** Pasta do git desta cópia, dentro do repositório da pessoa. Nunca é lida do que está na cópia. */
  gitDir: string;
  commonDir: string;
  objects: string;
  protects: (file: string) => boolean;
  /** Caminhos de `readonly`: o `bwrap` cria um arquivo ou pasta vazia no lugar deles. */
  placeholders: string[];
  /** O fluxo prova a mudança: `.ovenbird` é o lugar da prova, e nunca faz parte dela. */
  proves: boolean;
  /** Arquivos que o git diz mudados na cópia recém-criada, com o resumo do conteúdo de cada um no disco. */
  untouched: Map<string, string>;
};

type GitOptions = {
  copy?: Pick<Copy, 'dir' | 'gitDir' | 'commonDir' | 'objects'>; index?: string; cwd?: string; stdout?: number; input?: Buffer; ok?: number[];
  /** Configuração só desta chamada, por cima da segura. */
  extra?: Record<string, string>;
  env?: Record<string, string>;
};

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
  'core.splitIndex': 'false',
  'core.safecrlf': 'false',
  'core.fsync': 'loose-object',
  'merge.default': 'text',
  'i18n.commitEncoding': 'UTF-8',
  'submodule.recurse': 'false',
  'apply.whitespace': 'nowarn',
  'worktree.useRelativePaths': 'false',
};

export function git(args: string[], options: GitOptions, config?: Record<string, string>): string {
  return runGit(args, options, config).toString('utf8');
}

/** O mesmo, sem ler a saída como texto. */
git.raw = (args: string[], options: GitOptions): Buffer => runGit(args, options);

/**
 * Uma lista de arquivos do git, com cada byte do nome numa letra (latin1): um nome pode não ser UTF-8, e lido como
 * texto ele não voltaria a ser o mesmo arquivo. Assim são os nomes dentro deste módulo; `toText` os mostra.
 */
export function gitList(args: string[], options: GitOptions): string[] {
  return runGit(args, options).toString('latin1').split('\0').filter((item) => item !== '');
}

export function toText(file: string): string {
  return Buffer.from(file, 'latin1').toString('utf8');
}

/** O caminho de um arquivo da cópia, para as funções do Node. */
function locate(root: string, file: string): Buffer {
  return Buffer.concat([Buffer.from(root), Buffer.from(file === '' ? '' : `/${file}`, 'latin1')]);
}

function runGit(args: string[], { copy, index, cwd, stdout, input, ok = [0], extra = {}, env: more = {} }: GitOptions, config = safeConfig(copy === undefined ? { cwd: cwd! } : { copy })): Buffer {
  const env = personEnv();
  Object.assign(env, { LC_ALL: 'C', GIT_TERMINAL_PROMPT: '0', GIT_ATTR_NOSYSTEM: '1' }, more);
  const pairs = Object.entries({ ...config, ...extra });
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
  // O git começa fora da cópia, e só depois de carregado entra nela: nada ali pode ser tomado por parte dele.
  const result = spawnSync(findOnPath('git') ?? 'git', ['-C', cwd ?? copy!.dir, ...args], {
    cwd: '/', env, input: input ?? '', maxBuffer: 2 ** 30, stdio: ['pipe', stdout ?? 'pipe', 'pipe'],
  });
  if (result.error) throw new BrokenCopy(`não consegui usar o git: ${result.error.message}`);
  if (!ok.includes(result.status ?? -1)) throw new BrokenCopy(`git ${args[0]}: ${oneLine(result.stderr.toString('utf8')) || `saiu com ${result.status}`}`);
  return result.stdout ?? Buffer.alloc(0);
}

/**
 * Do ambiente da pessoa, o git recebe só onde ficam os programas e a configuração dela. O resto pode trazer para
 * dentro dele algo da cópia: um trecho vazio em `LD_LIBRARY_PATH`, por exemplo, quer dizer a pasta atual.
 */
function personEnv(): Record<string, string> {
  const env: Record<string, string> = { PATH: (process.env.PATH ?? '').split(':').filter((dir) => path.isAbsolute(dir)).join(':') };
  for (const name of ['HOME', 'XDG_CONFIG_HOME']) if (path.isAbsolute(process.env[name] ?? '')) env[name] = process.env[name]!;
  return env;
}

/**
 * Um filtro ou um programa de juntar arquivos também é um programa, e o nome dele só se sabe perguntando. A pergunta é feita antes
 * de cada uso e no mesmo lugar: a pessoa pode ter um que só vale nesta cópia, ou criar um com a execução andando.
 */
function safeConfig(where: Pick<GitOptions, 'copy' | 'cwd'>): Record<string, string> {
  const names = git(['config', '-z', '--name-only', '--get-regexp', '^(filter|hook)\\.|^merge\\..*\\.driver$'], { ...where, ok: [0, 1] }, SAFE_CONFIG);
  const config = { ...SAFE_CONFIG };
  for (const name of names.split('\0').filter((name) => name !== '')) {
    // Ganchos escritos na configuração não dependem de `core.hooksPath`.
    if (name.startsWith('merge.')) config[name] = 'false';
    else if (name.startsWith('hook.')) config[name.replace(/\.[^.]*$/, '.enabled')] = 'false';
    else config[name] = name.endsWith('.required') ? 'false' : '';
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

/** O conteúdo de um arquivo num commit, pelo nome que o git dá a ele. Nada, se ali não há um arquivo com esse caminho. */
export function blobAt(repository: string, commit: string, file: string): string | undefined {
  return readEntry(git(['ls-tree', '-z', commit, '--', `./${file}`], { cwd: repository }), file);
}

/** O mesmo, num commit com a mudança de uma entrega aplicada. Nada, se ela não toca no arquivo. */
export function patchedBlob(repository: string, commit: string, patch: string, file: string): string | undefined {
  let objects: string | undefined;
  try {
    const commonDir = findCommonDir(repository);
    objects = onCopy(() => fs.mkdtempSync(path.resolve(os.tmpdir(), 'ovenbird-patch-')));
    const copy = { dir: repository, gitDir: commonDir, commonDir, objects };
    git(['read-tree', commit], { copy });
    git(['apply', '--cached', patch], { copy });
    const tree = git(['write-tree'], { copy }).trim();
    const after = readEntry(git(['ls-tree', '-z', tree, '--', `./${file}`], { copy }), file);
    return after === blobAt(repository, commit, file) ? undefined : after;
  } finally {
    if (objects !== undefined) fs.rmSync(objects, { recursive: true, force: true });
  }
}

/** Um link simbólico também é um `blob`, e não é o arquivo que ele aponta. */
function readEntry(listed: string, file: string): string | undefined {
  const [, type, blob, name] = /^100\d+ (\w+) ([0-9a-f]+)\t([^\0]*)\0$/.exec(listed) ?? [];
  return type === 'blob' && name === file ? blob : undefined;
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
    untouched: new Map(),
    placeholders: Object.keys(project.readonly ?? {}).map((file) => file.replace(/\/$/, '')),
    // O `run` exige `checks` num fluxo que prova, e o recusa nos outros.
    proves: project.checks !== undefined,
  };
}

/**
 * Só para juntar e conferir uma mudança entre os objetos da execução, sem cópia de trabalho. Nada pode chamar `freeze`,
 * `clean` ou `layTree` com ela: `dir` é o repositório da pessoa, e ninguém deve escrever ali por esta via.
 */
export function openObjects(run: RunDir, project: Project, base: string): Copy {
  return { ...describeCopy(run, 1, base, project), ...openStore(run, project), dir: project.repository };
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
  dropIndexes(run);
  oneAtATime(copy.commonDir, () => git(['worktree', 'add', '--quiet', '--detach', '--no-checkout', copy.dir, base], { cwd: project.repository }));
  const created = { ...copy, gitDir: findGitDir(copy.commonDir, copy.dir)! };
  // Os arquivos saem com a mesma configuração com que serão comparados: um filtro que só valesse aqui pareceria mudança do agente.
  git(['read-tree', base], { copy: created });
  git(['checkout-index', '--all', '--force'], { copy: created });
  for (const entry of listEntries(created, base, snapshot(created))) {
    const raw = rawId(created, entry);
    if (raw !== undefined) created.untouched.set(entry.file, raw);
  }
  fs.writeFileSync(untouchedPath(run, version), JSON.stringify([...created.untouched]), { flush: true });
  return created;
}

export function openCopy(run: RunDir, version: number, base: string, project: Project, start?: string): Copy {
  const copy = { ...describeCopy(run, version, base, project), ...(start === undefined ? {} : { start }) };
  const gitDir = findGitDir(copy.commonDir, copy.dir);
  if (gitDir === undefined || !fs.existsSync(copy.dir)) throw new BrokenCopy(`a cópia de trabalho sumiu: ${copy.dir}`);
  dropIndexes(run);
  const noted = untouchedPath(run, version);
  if (fs.existsSync(noted)) for (const [file, raw] of JSON.parse(fs.readFileSync(noted, 'utf8')) as [string, string][]) copy.untouched.set(file, raw);
  return { ...copy, gitDir };
}

const untouchedPath = ({ objects }: RunDir, version: number): string => path.join(objects, `untouched-${version}.json`);

/** O índice nasce de novo a cada uso. Se um git morreu no meio, a trava que ele deixou recusaria todos os seguintes. */
function dropIndexes({ objects }: RunDir): void {
  for (const name of ['index', 'check-index']) for (const ending of ['', '.lock']) fs.rmSync(path.join(objects, name + ending), { force: true });
}

/** O nome que uma cópia ganha enquanto é apagada. */
const DROPPING = '.apagando';

/**
 * Apaga a cópia e a linha dela em `git worktree list`. Não usa o git, que recusaria uma cópia estragada.
 * Ela troca de nome antes: uma queda no meio não deixa uma cópia incompleta com cara de inteira.
 */
export function dropCopy(dir: string, commonDir: string, wait = true): void {
  if (fs.existsSync(dir)) {
    removeTree(dir + DROPPING);
    fs.renameSync(dir, dir + DROPPING);
  }
  finishDrop(dir, commonDir, wait);
}

/**
 * Termina de apagar uma cópia que já trocou de nome. Se há uma inteira no lugar dela, essa fica como está. Sem `wait`, uma
 * trava ocupada é um erro, e a cópia fica para depois, com a pasta e o registro: a pasta é o que a próxima limpeza acha.
 */
export function finishDrop(dir: string, commonDir: string, wait = true): void {
  if (!fs.existsSync(dir)) {
    oneAtATime(commonDir, () => {
      const gitDir = findGitDir(commonDir, dir);
      if (gitDir === undefined) return;
      fs.rmSync(gitDir, { recursive: true, force: true });
      const root = path.dirname(gitDir);
      if (fs.readdirSync(root).length === 0) fs.rmdirSync(root);
    }, wait);
  }
  removeTree(dir + DROPPING);
}

/**
 * Uma vez de cada vez por repositório: criar e apagar uma cópia mexem no registro do git, e um não pode tirar o que o outro
 * acabou de pôr. Os arquivos do projeto ficam de fora, para um repositório grande não fazer os outros esperarem.
 */
function oneAtATime<T>(commonDir: string, work: () => T, wait = true): T {
  const lock = waitTurn(commonDir, wait);
  try {
    return work();
  } finally {
    fs.closeSync(lock);
  }
}

/**
 * Espera a vez e devolve o descritor da trava. A trava é do kernel: cai com o processo, até num `kill -9`. O Node abre o
 * arquivo sem deixá-lo passar aos filhos, então um git que sobreviva à queda não a segura. O `realpathSync` faz dois
 * caminhos do mesmo repositório darem a mesma trava. O arquivo nunca é apagado, porque apagá-lo deixaria dois processos
 * com travas diferentes. Quem está com a trava não pode pedi-la de novo, porque esperaria por si mesmo.
 */
function waitTurn(commonDir: string, wait: boolean): number {
  let fd: number | undefined;
  try {
    const locks = path.join(os.homedir(), '.local', 'state', 'ovenbird', 'locks');
    fs.mkdirSync(locks, { recursive: true, mode: 0o700 });
    fd = fs.openSync(path.join(locks, `copies-${sha256(fs.realpathSync(commonDir)).slice(0, 16)}`), 'a');
    // Sem `wait` (só a limpeza do início usa), a trava ocupada e a que não pode ser usada dão o mesmo erro.
    const { status, error, stderr } = spawnSync(findOnPath('flock') ?? 'flock', wait ? ['3'] : ['-n', '3'], {
      cwd: '/', env: personEnv(), stdio: ['ignore', 'ignore', 'pipe', fd], encoding: 'utf8',
    });
    if (error) throw error;
    if (status !== 0) throw new Error(oneLine(stderr) || `o flock saiu com ${status}`);
    return fd;
  } catch (error) {
    if (fd !== undefined) fs.closeSync(fd);
    throw new BrokenCopy(`não consegui usar a trava das cópias: ${(error as Error).message}`, { cause: error });
  }
}

function removeTree(dir: string): void {
  if (fs.lstatSync(dir, { throwIfNoEntry: false })?.isDirectory() === true) walk(dir, () => {});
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
function walk(root: string, visit: (file: string, entry: fs.Dirent) => boolean | void, start = ''): void {
  // Com uma lista, e não com recursão: um agente pode deixar pastas dentro de pastas até estourar a pilha.
  const dirs = [start];
  for (let dir = dirs.pop(); dir !== undefined; dir = dirs.pop()) {
    const full = locate(root, dir);
    if ((fs.lstatSync(full).mode & 0o700) !== 0o700) fs.chmodSync(full, 0o700);
    for (const entry of fs.readdirSync(full, { withFileTypes: true, encoding: 'latin1' })) {
      const file = dir === '' ? entry.name : `${dir}/${entry.name}`;
      if (visit(file, entry) !== false && entry.isDirectory()) dirs.push(file);
    }
  }
}

/**
 * Deixa a cópia num estado que o git pode ler: apaga qualquer `.git` plantado, que o faria seguir a configuração
 * dele, e os vazios que o `bwrap` cria. Devolve os plantados, e antes de apagá-los os diz a `announce`.
 */
export function clean(copy: Copy, announce: (planted: string[]) => void = () => {}): string[] {
  if (copy.proves) removeInside(copy, PROOF_DIR);
  const planted: string[] = [];
  walk(copy.dir, (file, entry) => {
    if (file === '.git') return false;
    const full = locate(copy.dir, file);
    // O git recusa o nome com qualquer mistura de maiúsculas.
    if (entry.name.toLowerCase() === '.git') {
      planted.push(file);
      return false;
    }
    if (entry.isFile()) {
      const { mode, size } = fs.lstatSync(full);
      if ((mode & 0o400) === 0) fs.chmodSync(full, mode | 0o400);
      if (size === 0 && copy.placeholders.includes(toText(file)) && !isTracked(copy, toText(file))) fs.rmSync(full);
    }
    return true;
  });
  const names = planted.map(toText).sort();
  if (names.length > 0) announce(names);
  for (const file of planted) removeInside(copy, file);
  return names;
}

function removeInside(copy: Copy, file: string): void {
  const full = locate(copy.dir, file);
  if (fs.lstatSync(full, { throwIfNoEntry: false })?.isDirectory() === true) walk(copy.dir, () => {}, file);
  fs.rmSync(full, { recursive: true, force: true });
}

function isTracked(copy: Copy, file: string): boolean {
  return git(['ls-tree', '-z', copy.base, '--', file], { copy }) !== '';
}

/** Grava a árvore do git com o que está na cópia agora, sem os ignorados. O índice nasce de novo a cada vez, para nada passar por igual. */
export function snapshot(copy: Copy): string {
  git(['read-tree', copy.start ?? copy.base], { copy });
  git(['add', '--all', '--', '.'], { copy });
  const tree = git(['write-tree'], { copy }).trim();
  const same = listEntries(copy, copy.base, tree).filter((entry) => isUntouched(copy, entry));
  if (same.length === 0) return tree;
  git(['update-index', '-z', '--index-info'], { copy, input: Buffer.from(same.map(({ file, before }) => `${before}\t${file}\0`).join(''), 'latin1') });
  return git(['write-tree'], { copy }).trim();
}

/**
 * O conteúdo no disco ainda é o do commit de partida, ou o que o git pôs ali ao criar a cópia? O git compara depois de
 * converter: com um arquivo salvo com CRLF e marcado como texto, ele vê mudança onde não há e não vê a de quem tira o CR.
 */
function isUntouched(copy: Copy, entry: Entry): boolean {
  const raw = rawId(copy, entry);
  return raw !== undefined && (raw === entry.before.split(' ')[1] || raw === copy.untouched.get(entry.file));
}

/** O nome que o git daria a este conteúdo sem converter nada. Só de um arquivo comum que continua comum, com a mesma permissão. */
function rawId(copy: Copy, { file, before, now }: Entry): string | undefined {
  const [mode, id = ''] = before.split(' ');
  if (!mode!.startsWith('100') || !now.startsWith(`${mode} `)) return undefined;
  // Aos pedaços, porque o Node não lê de uma vez um arquivo de mais de 2 GiB.
  const fd = fs.openSync(locate(copy.dir, file), 'r');
  try {
    const hash = createHash(id.length === 64 ? 'sha256' : 'sha1').update(`blob ${fs.fstatSync(fd).size}\0`);
    const buffer = Buffer.allocUnsafe(64 * 1024);
    for (let size = fs.readSync(fd, buffer); size > 0; size = fs.readSync(fd, buffer)) hash.update(buffer.subarray(0, size));
    return hash.digest('hex');
  } finally {
    fs.closeSync(fd);
  }
}

type Entry = { file: string; before: string; now: string };

/** Os arquivos que diferem entre duas árvores, com o modo e o conteúdo de antes e de agora. */
function listEntries(copy: Copy, from: string, to: string): Entry[] {
  const items = gitList(['diff-tree', '-r', '-z', '--raw', '--no-abbrev', '--no-renames', from, to], { copy });
  return Array.from({ length: items.length / 2 }, (_, i) => {
    const [mode, newMode, id, newId] = items[2 * i]!.slice(1).split(' ');
    return { file: items[2 * i + 1]!, before: `${mode} ${id}`, now: `${newMode} ${newId}` };
  });
}

/** A árvore do commit de partida. */
export function baseTree(copy: Store & Pick<Copy, 'dir' | 'base'>): string {
  return git(['rev-parse', `${copy.base}^{tree}`], { copy }).trim();
}

/** Arquivos ignorados pelo git. Uma pasta inteira vem como uma linha só. */
export function ignoredFiles(copy: Copy): string[] {
  git(['read-tree', copy.start ?? copy.base], { copy });
  return gitList(['ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--directory', '--no-empty-directory'], { copy }).map(toText);
}

/**
 * Escreve em `target`, a partir do git, só o que `changes.patch` leva, e devolve a árvore. Quem julga a mudança usa essa
 * pasta: nela não há o que o git ignora, nem um CR que ele tira ao guardar, e a cópia do agente nunca é tocada.
 */
export function exportDeliverable(copy: Copy, target: string): string {
  clean(copy);
  const tree = snapshot(copy);
  exportTree(copy, tree, target);
  return tree;
}

/** De onde sai uma pasta escrita do git, sem precisar da cópia de trabalho. */
export type Store = Pick<Copy, 'gitDir' | 'commonDir' | 'objects'>;

export function openStore(run: RunDir, { repository }: Project): Store {
  const commonDir = findCommonDir(repository);
  fs.mkdirSync(run.objects, { recursive: true });
  dropIndexes(run);
  return { gitDir: commonDir, commonDir, objects: run.objects };
}

/** Escreve uma árvore do git numa pasta só dela, no lugar do que houver ali. */
export function exportTree(store: Store, tree: string, target: string): void {
  discard(target);
  fs.mkdirSync(target);
  // Daqui o git só vê a pasta nova: um `.gitattributes` que o agente deixou e o git ignora não vai no patch, nem vale nela.
  const { gitDir, commonDir, objects } = store;
  const written = { gitDir, commonDir, objects, dir: target };
  git(['read-tree', tree], { copy: written });
  git(['checkout-index', '--all', '--force'], { copy: written });
}

/** A árvore de um commit do repositório. */
export function treeOf(repository: string, commit: string): string {
  return git(['rev-parse', '--verify', '--end-of-options', `${commit}^{tree}`], { cwd: repository }).trim();
}

/** Há algo com este nome na raiz do commit? */
export function hasEntry(repository: string, commit: string, name: string): boolean {
  return git(['ls-tree', '-z', commit, '--', name], { cwd: repository }) !== '';
}

/** A árvore que `changes.patch` levaria agora: sem o que é proibido, que é desfeito e dito a `announce`. */
export function freeze(copy: Copy, announce: (undone: string[]) => void = () => {}): string {
  clean(copy, announce);
  undoProtected(copy, announce);
  return snapshot(copy);
}

/** Apaga a pasta de um script. Se ele deixou algo que não dá para apagar, ela sai do lugar, e a execução segue. */
export function discard(dir: string): void {
  try {
    removeTree(dir);
  } catch {
    if (fs.existsSync(dir)) fs.renameSync(dir, `${dir}-${Date.now()}`);
  }
}

/** O que procurar em cada arquivo mudado. `posix` é a mesma procura de `line`, para o git; `unsure`, de que arquivos ler o conteúdo inteiro. */
export type Search = { posix: string; line: RegExp; unsure: (file: string) => boolean; signs: (text: string) => boolean };
const MAX_READ = 1_000_000;

/**
 * Os arquivos que a mudança cria, altera ou apaga. `erases` diz se alguma linha nova casa com `line`; `access`, se o caminho
 * ou o conteúdo, antes ou depois, tem um dos sinais. O que não dá para ler conta como se tivesse.
 */
export function readChanges(copy: Copy, tree: string, { posix, line, unsure, signs }: Search): { file: string; erases: boolean; state?: 'new' | 'deleted'; access?: true }[] {
  // Um `.gitattributes` da mudança poderia dizer que um arquivo é binário, para ninguém olhar dentro dele.
  const listed = new Set(gitList([...DIFF, '--raw', '--no-abbrev', '--no-renames', '--text', '-z', `-G${posix}`, copy.base, tree], { copy }));
  const hasSign = (entry: string): boolean => {
    const [mode, id] = entry.split(' ') as [string, string];
    if (/^0+$/.test(id)) return false;
    if (mode === '160000' || Number(git(['cat-file', '-s', id], { copy })) > MAX_READ) return true;
    const content = git.raw(['cat-file', 'blob', id], { copy });
    return !isText(content) || signs(content.toString('utf8'));
  };
  return listEntries(copy, copy.base, tree).map(({ file, before, now }) => {
    const [old, id] = [before, now].map((entry) => entry.split(' ')[1]!);
    const isSuspect = listed.has(file) && !/^0+$/.test(id!) && !now.startsWith('160000');
    const state = /^0+$/.test(old!) ? { state: 'new' as const } : /^0+$/.test(id!) ? { state: 'deleted' as const } : {};
    const name = toText(file);
    const access = unsure(name) && (signs(name) || hasSign(before) || hasSign(now)) ? { access: true as const } : {};
    return { file: name, erases: isSuspect && newLines(copy, old!, id!).some((text) => line.test(text)), ...state, ...access };
  });
}

/** Sem byte nulo e em UTF-8. */
export function isText(content: Buffer): boolean {
  return !content.includes(0) && isUtf8(content);
}

/**
 * Os arquivos que a mudança cria ou altera e que passam por um filtro do git, como o do LFS, com o nome dele. Valem os
 * atributos do commit de partida, os da própria mudança e os do repositório: nenhum programa roda, só se pergunta.
 */
export function filteredChanges(copy: Copy, tree: string): { file: string; filter: string }[] {
  const written = listEntries(copy, copy.base, tree).filter(({ before, now }) => now.startsWith('100') && before.split(' ')[1] !== now.split(' ')[1]).map(({ file }) => file);
  if (written.length === 0) return [];
  const index = path.join(copy.objects, 'check-index');
  const found = new Map<string, string>();
  for (const from of [copy.base, tree]) {
    git(['read-tree', from], { copy, index });
    const answers = gitList(['check-attr', '--cached', '-z', '--stdin', 'filter'], { copy, index, input: Buffer.from(`${written.join('\0')}\0`, 'latin1') });
    for (let i = 0; i < answers.length; i += 3) if (!['unspecified', 'unset', 'set'].includes(answers[i + 2]!)) found.set(answers[i]!, answers[i + 2]!);
  }
  return [...found].map(([file, filter]) => ({ file: toText(file), filter: toText(filter) })).sort((a, b) => a.file.localeCompare(b.file));
}

/** Os filtros que os atributos de um commit, ou os do próprio repositório, põem em algum arquivo. */
export function filtersIn(repository: string, commit: string): string[] {
  const listed = gitList(['ls-tree', '-r', '-z', commit], { cwd: repository }).flatMap((line) => /^100\d+ blob ([0-9a-f]+)\t(?:.*\/)?\.gitattributes$/s.exec(line)?.[1] ?? []);
  const own = path.join(findCommonDir(repository), 'info', 'attributes');
  const texts = [...listed.map((id) => git(['cat-file', 'blob', id], { cwd: repository })), ...(fs.existsSync(own) ? [fs.readFileSync(own, 'utf8')] : [])];
  return [...new Set(texts.flatMap((text) => text.split('\n').filter((line) => !/^\s*#/.test(line)).flatMap((line) => [...line.matchAll(/\sfilter=(\S+)/g)].map(([, name]) => name!))))].sort();
}

/** As linhas de um conteúdo que não estavam no anterior. */
function newLines(copy: Copy, before: string, now: string): string[] {
  if (/^0+$/.test(before)) return git(['cat-file', 'blob', now], { copy }).split('\n');
  const lines = git([...DIFF, '--text', '-U0', before, now], { copy }).split('\n');
  return lines.slice(lines.findIndex((text) => text.startsWith('@@'))).filter((text) => text.startsWith('+'));
}

/** Os arquivos que diferem entre duas árvores. */
function changedFiles(copy: Store & Pick<Copy, 'dir'>, from: string, to: string): string[] {
  return gitList(['diff-tree', '-r', '-z', '--name-only', '--no-renames', from, to], { copy });
}

/** Traz do índice os arquivos que existem nele e apaga os outros. */
function checkout(copy: Copy, files: string[]): void {
  if (files.length === 0) return;
  const known = new Set(gitList(['ls-files', '-z'], { copy }));
  for (const file of files) if (!known.has(file)) removeInside(copy, file);
  const wanted = files.filter((file) => known.has(file));
  if (wanted.length > 0) git(['checkout-index', '--force', '-z', '--stdin'], { copy, input: Buffer.from(wanted.join('\0') + '\0', 'latin1') });
}

/** Escreve numa cópia recém-criada a mudança que uma árvore traz. */
export function layTree(copy: Copy, tree: string): Copy {
  git(['read-tree', tree], { copy });
  checkout(copy, changedFiles(copy, copy.base, tree));
  return { ...copy, start: tree };
}

/** Num clone parcial, o git buscaria sozinho no remoto o conteúdo que falta. Sem transporte nenhum, ele para e diz. */
export const NO_NETWORK = { GIT_ALLOW_PROTOCOL: 'nenhum', GIT_NO_LAZY_FETCH: '1' };

/** Todo o conteúdo de uma árvore já está nesta máquina? Só pergunta, sem buscar nada. */
export function isWhole(copy: Copy, tree: string): boolean {
  try {
    const ids = git(['ls-tree', '-r', '--full-tree', tree], { copy, env: NO_NETWORK }).split('\n').flatMap((line) => /^\d+ blob ([0-9a-f]+)\t/.exec(line)?.[1] ?? []);
    return ids.length === 0 || !git(['cat-file', '--batch-check=%(objecttype)'], { copy, env: NO_NETWORK, input: Buffer.from(ids.join('\n') + '\n') }).includes(' missing');
  } catch (error) {
    if (error instanceof BrokenCopy) return false;
    throw error;
  }
}

/**
 * O que se perderia se a cópia passasse a ser `tree`, em cima de `base`: ali um arquivo da mudança pode ser protegido, por
 * exemplo. É visto em `target`, uma pasta à parte, para a cópia de agora não ser tocada.
 */
export function lostIn(copy: Copy, base: string, tree: string, target: string): string[] {
  try {
    exportTree(copy, tree, target);
    const frozen = freeze({ ...copy, dir: target, base, start: tree });
    const changed = new Set(changedFiles(copy, base, tree));
    // Num arquivo em que a mudança não toca, uma diferença é só do jeito de o git escrever as linhas.
    return listEntries(copy, tree, frozen).filter(({ file, now }) => changed.has(file) || now.startsWith('000000')).map(({ file }) => toText(file));
  } finally {
    discard(target);
  }
}

/** Desfaz o que mudou nos arquivos protegidos, inclusive os que o git ignora, e diz quais foram. Antes, os diz a `announce`. */
export function undoProtected(copy: Copy, announce: (changed: string[]) => void = () => {}): string[] {
  const tree = snapshot(copy);
  const kept = new Set(protectedFiles(copy));
  const changed = new Set(changedFiles(copy, copy.base, tree).filter((file) => copy.protects(toText(file))));
  walk(copy.dir, (file, entry) => {
    if (file === '.git') return false;
    if (!entry.isDirectory() && copy.protects(toText(file)) && !kept.has(file)) changed.add(file);
    return true;
  });
  const names = [...changed].map(toText).sort();
  if (names.length > 0) announce(names);
  git(['read-tree', copy.base], { copy });
  checkout(copy, [...changed]);
  return names;
}

function protectedFiles(copy: Copy): string[] {
  return gitList(['ls-tree', '-r', '-z', '--name-only', copy.base], { copy }).filter((file) => copy.protects(toText(file)));
}

/** O `bwrap` aceita poucos milhares de opções. O que passar disso ainda é conferido depois do passo. */
const MAX_LOCKED = 2000;

/** Os caminhos que a caixa prende só para leitura. Uma pasta protegida por inteiro é presa de uma vez. */
export function lockedPaths(copy: Copy): string[] {
  const locked: string[] = [];
  walk(copy.dir, (file, entry) => {
    if (file === '.git') return false;
    const name = toText(file);
    if (!copy.protects(name) || entry.isSymbolicLink()) return true;
    locked.push(name);
    return false;
  });
  return locked.slice(0, MAX_LOCKED);
}

/** Opções que anulam o gosto da pessoa, para o arquivo servir em qualquer lugar. */
const DIFF = ['diff', '--no-ext-diff', '--no-textconv', '--no-color', '--submodule=short', '--src-prefix=a/', '--dst-prefix=b/'];

/** Os nomes dos arquivos que a mudança cria, altera ou apaga. */
export function changedNames(copy: Copy, tree: string): string[] {
  return changedFiles(copy, copy.base, tree).map(toText);
}

/**
 * Os arquivos que mudam entre cada árvore da lista e a seguinte, sem repetir, em ordem alfabética. Um arquivo que mudou e
 * voltou ao que era continua na lista. A primeira árvore é comparada com ela mesma: não acrescenta nome nenhum, e faz com
 * que uma lista de uma árvore só que não pode ser lida também dê `BrokenCopy`. Um erro do git não é pego aqui.
 */
export function changedAlong(copy: Store & Pick<Copy, 'dir'>, trees: readonly string[]): string[] {
  return [...new Set(trees.flatMap((tree, i) => changedFiles(copy, trees[i - 1] ?? tree, tree)).map(toText))].sort();
}

/** A mudança em texto, para um agente ler, ou `undefined` se ela passa de `limit` bytes. Com `files`, só a deles, e aí sempre em texto: um `.gitattributes` pode mandar o git só dizer que o arquivo mudou. */
export function readDiff(copy: Copy, tree: string, limit: number, files?: readonly string[]): string | undefined {
  const all = git([...DIFF, '-U3', ...(files === undefined ? [] : ['--text']), copy.base, tree, ...(files === undefined ? [] : ['--', ...files])], { copy, env: { GIT_LITERAL_PATHSPECS: '1' } });
  const text = files === undefined ? all : all.replaceAll('\0', '\uFFFD');
  return Buffer.byteLength(text) > limit ? undefined : text;
}

/** Quantas linhas entraram e saíram de cada arquivo mudado. Um que não é texto conta zero. */
export function lineCounts(copy: Copy, tree: string): Map<string, number> {
  return new Map(gitList([...DIFF, '--numstat', '--no-renames', '--text', '-z', copy.base, tree], { copy }).map((entry) => {
    const [added = '0', removed = '0', ...name] = entry.split('\t');
    return [toText(name.join('\t')), Number(added) + Number(removed)];
  }));
}

/** Uma linha por arquivo mudado, com quantas linhas entraram e saíram. */
export function diffSummary(copy: Copy, tree: string): string {
  return git([...DIFF, '--stat=200,150', '--stat-count=1000', copy.base, tree], { copy });
}

/**
 * Grava em `target` a mudança inteira e confere que aplicá-la no commit de partida dá a mesma árvore.
 * Devolve `false` se não há mudança. Só volta depois que o arquivo está em disco. Com `proven`, a mudança precisa ser essa árvore.
 */
export function saveChanges(copy: Copy, target: string, proven?: string): boolean {
  const tree = freeze(copy);
  if (proven !== undefined && tree !== proven) throw new ChangedAfterProof();
  return writePatch(copy, tree, target);
}

/** O mesmo, de uma mudança que só existe entre os objetos da execução. */
export function saveTree(run: RunDir, project: Project, base: string, tree: string, target: string): boolean {
  return writePatch({ ...openStore(run, project), dir: project.repository, base }, tree, target);
}

function writePatch(copy: Store & Pick<Copy, 'dir' | 'base'>, tree: string, target: string): boolean {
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
