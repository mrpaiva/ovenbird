import { oneLine } from '../system/index.ts';
import { untyped } from './habits.ts';
import type { Moved } from '../run/index.ts';
import { BrokenCopy, git, NO_NETWORK, type Store, toText } from './worktree.ts';

/** De quem é o commit: a identidade que o git da pessoa usaria naquele repositório. */
type Signature = Record<string, string>;
const PEOPLE = ['AUTHOR', 'COMMITTER'] as const;

/** O que falta na configuração para o git saber em nome de quem gravar: `user.name`, `user.email`, os dois ou nada. */
export function missingIdentity(repository: string): string[] {
  const isSet = (key: string): boolean => git(['config', '--get', key], { cwd: repository, ok: [0, 1] }).trim() !== '';
  return ['name', 'email'].filter((part) => !isSet(`user.${part}`) && !(isSet(`author.${part}`) && isSet(`committer.${part}`))).map((part) => `user.${part}`);
}

/** Lê a identidade sem deixar o git inventar uma com o nome da máquina. */
function readSignature(repository: string): Signature {
  return Object.fromEntries(PEOPLE.flatMap((who) => {
    const ident = git(['var', `GIT_${who}_IDENT`], { cwd: repository, extra: { 'user.useConfigOnly': 'true' } }).trim();
    const [, name, email, date] = /^(.*) <([^>]*)> (\d+ [+-]\d+)$/.exec(ident) ?? [];
    if (name === undefined) throw new BrokenCopy(`não entendi a identidade do git: ${oneLine(ident)}`);
    return [[`GIT_${who}_NAME`, name], [`GIT_${who}_EMAIL`, email!], [`GIT_${who}_DATE`, date!]];
  }));
}

export function gitVersion(): [number, number] | undefined {
  const [, major, minor] = /(\d+)\.(\d+)/.exec(git(['--version'], { cwd: '/' })) ?? [];
  return major === undefined ? undefined : [Number(major), Number(minor)];
}

const MAX_SLUG = 40;

/**
 * O nome da branch da entrega: o que o ticket pede, o que o repositório costuma usar, ou `ovenbird/`. O título só ajuda a
 * reconhecê-la. A execução está sempre no nome, que assim nunca é o de outra entrega nem o de outra pessoa.
 */
export function branchName(run: string, title: string, { prefix, name }: { prefix?: string; name?: string } = {}): string {
  if (name !== undefined) return `${name}-${run}`;
  const words = (prefix === undefined ? title : untyped(title)).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  // O corte cai no fim de uma palavra, a menos que a primeira já passe do limite.
  const slug = words.length <= MAX_SLUG ? words : words.slice(0, MAX_SLUG + 1).replace(/-[^-]*$/, '').slice(0, MAX_SLUG);
  if (prefix === undefined) return `ovenbird/${run}${slug === '' ? '' : `-${slug}`}`;
  return `${prefix}/${slug === '' ? '' : `${slug}-`}${run}`;
}

/** O nome que a pessoa usa para uma referência: `main`, ou `upstream/main`. */
export function shortName(ref: string): string {
  return ref.replace(/^refs\/(heads|remotes)\//, '');
}

/** A branch por trás de um nome, como `refs/heads/main`. Nada, se ele é um commit, uma tag ou um `HEAD` solto. */
export function branchBehind(repository: string, name: string): string | undefined {
  const full = git(['rev-parse', '--symbolic-full-name', '--verify', '--end-of-options', name], { cwd: repository }).trim();
  return /^refs\/(heads|remotes)\/./.test(full) ? full : undefined;
}

/** O commit em que uma referência está agora, ou nada, se ela não existe. */
export function tipOf(repository: string, ref: string): string | undefined {
  return git(['rev-parse', '--verify', '--quiet', '--end-of-options', `${ref}^{commit}`], { cwd: repository, ok: [0, 1] }).trim() || undefined;
}

/** O nome já é de uma branch, ou de uma pasta delas? */
export function isTaken(repository: string, branch: string): boolean {
  return git(['for-each-ref', '--count=1', '--format=%(refname)', `refs/heads/${branch}`], { cwd: repository }) !== '';
}

export type Contents = { tree: string; parent: string; message: string };

/** Cria o commit entre os objetos da execução, sem tocar no repositório da pessoa. */
export function createCommit(store: Store, repository: string, { tree, parent, message }: Contents): string {
  const copy = { ...store, dir: repository };
  const commit = git(['commit-tree', tree, '-p', parent], { copy, input: Buffer.from(message), env: readSignature(repository) }).trim();
  // O que vale é o que ficou gravado, e não o que foi pedido.
  if (!hasContents(git(['cat-file', 'commit', commit], { copy }), { tree, parent, message })) throw new BrokenCopy('o commit gravado não é o que foi provado');
  return commit;
}

/** O commit existe no repositório da pessoa e é exatamente este? */
export function isSame(repository: string, commit: string, contents: Contents): boolean {
  return hasContents(git(['cat-file', 'commit', commit], { cwd: repository }), contents);
}

function hasContents(raw: string, { tree, parent, message }: Contents): boolean {
  const end = raw.indexOf('\n\n');
  const header = raw.slice(0, end).split('\n');
  const parents = header.filter((line) => line.startsWith('parent '));
  return header[0] === `tree ${tree}` && parents.length === 1 && parents[0] === `parent ${parent}` && raw.slice(end + 2) === message;
}

/**
 * Leva o commit ao repositório da pessoa e cria a branch, que não pode existir. Nada mais é tocado: nem o índice, nem a
 * pasta aberta, nem outra branch.
 */
export function createBranch(store: Store, repository: string, branch: string, commit: string, parent: string): void {
  const pack = git.raw(['pack-objects', '--revs', '--stdout', '--quiet'], { copy: { ...store, dir: repository }, input: Buffer.from(`${commit}\n^${parent}\n`) });
  git(['unpack-objects', '-q'], { cwd: repository, input: pack });
  startBranch(repository, branch, commit, 'ovenbird: entrega', readSignature(repository));
}

/**
 * Cria `refs/heads/<branch>` em `commit`, sem nada mais tocado. Sem commit anterior, o git só aceita se ninguém criou a
 * branch desde que o nome foi escolhido. `env` é a identidade do reflog, e `reason` a linha dele.
 */
export function startBranch(repository: string, branch: string, commit: string, reason: string, env: Signature = {}): void {
  git(['update-ref', '-m', reason, `refs/heads/${branch}`, commit, '0'.repeat(commit.length)], {
    cwd: repository, env, extra: { 'core.fsync': 'loose-object,reference' },
  });
}

/** Apaga a branch só se ela ainda está em `commit`: o git recusa se outra coisa a mudou. */
export function dropBranch(repository: string, branch: string, commit: string): void {
  git(['update-ref', '-d', `refs/heads/${branch}`, commit], { cwd: repository, extra: { 'core.fsync': 'loose-object,reference' } });
}

/** `tip` é onde a branch está hoje, e `tree`, a mudança já junta com ela, quando não há conflito. */
export type Move = Moved & { tip?: string; tree?: string };

/**
 * O que aconteceu com a branch de partida desde `base`. Nada, se ela continua ali. `commit` é a mudança, um filho de
 * `base`: com ele se vê se ela entra no que a branch é hoje.
 */
export function findMove(store: Store, repository: string, from: string, base: string, commit: string): Move | undefined {
  const tip = tipOf(repository, from);
  if (tip === base) return undefined;
  if (tip === undefined) return { how: 'gone' };
  const isAhead = contains(repository, tip, base);
  const { tree, ...merged } = tryMerge(store, repository, base, tip, commit);
  return {
    ...(isAhead ? { how: 'ahead', commits: Number(git(['rev-list', '--count', `${base}..${tip}`], { cwd: repository })) } : { how: 'rewritten' }),
    ...merged, ...(merged.conflicts?.length === 0 ? { tree: tree! } : {}), tip,
  };
}

/** `commit` está no passado de `tip`? Com `store`, a pergunta é feita entre os objetos da execução, sem rede. */
export function contains(repository: string, tip: string, commit: string, store?: Store): boolean {
  const args = ['rev-list', '--count', '--max-count=1', `${tip}..${commit}`];
  const found = store === undefined ? git(args, { cwd: repository }) : git(args, { copy: { ...store, dir: repository }, env: NO_NETWORK });
  return found.trim() === '0';
}

/** A mensagem de quem tem um git antigo demais para juntar a entrega com a base de hoje dela. */
export const CANNOT_MERGE = 'o git não conseguiu juntar a entrega com a base de hoje dela, e isso pede o git 2.41 ou mais novo';

/**
 * Junta a mudança com a base de hoje entre os objetos da execução. Os atributos são os da base, para o agente não escolher
 * nada, e nenhum programa da pessoa roda: o arquivo que teria um próprio aparece como conflito. Nada, se não deu para saber.
 * Com conflito, `tree` é a árvore com as marcas dele: só serve para ver os arquivos que diferem.
 * Sem `base`, o git escolhe o ponto comum; sem ponto comum, a resposta é a mesma de um git antigo: nada.
 * `extra` é configuração do git só desta chamada.
 */
export function tryMerge(store: Store, repository: string, base: string | undefined, tip: string, commit: string, extra: Record<string, string> = {}): { conflicts?: string[]; tree?: string } {
  const merge = (ok: number[]): string[] => git.raw([`--attr-source=${tip}`, 'merge-tree', '--write-tree', '--name-only', '--messages', '-z', ...(base === undefined ? [] : [`--merge-base=${base}`]), tip, commit], {
    copy: { ...store, dir: repository }, ok, env: NO_NETWORK, extra,
  }).toString('latin1').split('\0');
  const isTree = (text = ''): boolean => /^[0-9a-f]+$/.test(text);
  try {
    // Só a saída do git diz se há conflito: a lista de arquivos pode vir vazia, como quando a base dividiu uma pasta em duas.
    const [tree] = merge([0]);
    if (isTree(tree)) return { conflicts: [], tree: tree! };
  } catch (error) {
    if (!(error instanceof BrokenCopy)) throw error;
  }
  try {
    const [tree, ...rest] = merge([1]);
    if (!isTree(tree)) return {};
    const end = rest.indexOf('');
    const files = end === 0 ? conflictPaths(rest.slice(1)) : rest.slice(0, end);
    return files.length === 0 ? {} : { conflicts: files.map(toText), tree: tree! };
  } catch (error) {
    // Um git antigo não conhece as opções, e uma base que sumiu não pode ser comparada.
    if (error instanceof BrokenCopy) return {};
    throw error;
  }
}

/** Os caminhos de que falam os avisos de conflito do `merge-tree`: quantos são, cada um, o tipo e o texto, um aviso depois do outro. */
function conflictPaths(messages: string[]): string[] {
  const found = new Set<string>();
  for (let at = 0; /^\d+$/.test(messages[at] ?? ''); ) {
    const end = at + 1 + Number(messages[at]);
    if (messages[end]?.startsWith('CONFLICT')) for (const file of messages.slice(at + 1, end)) found.add(file);
    at = end + 2;
  }
  return [...found];
}
