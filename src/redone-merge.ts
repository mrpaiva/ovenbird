// A entrega que partiu da branch de outro trabalho é comparada com o squash dela na branch principal, refazendo o merge em
// memória sobre o commit logo antes dele. Só lê os objetos do git, e nunca decide por título, autor, data ou reflog.
import { CANNOT_MERGE, tipOf, tryMerge } from './branch.ts';
import { targetOf } from './publishing.ts';
import type { Delivery } from './run/index.ts';
import { BrokenCopy, type Store } from './worktree.ts';

/** O que `compare` já tem pronto para ler o git: a mesma leitura, sem repetir o código dela aqui. */
export type Reading = {
  store: Store;
  repository: string;
  ask: (args: string[], ok?: number[]) => string;
  lines: (args: string[], ok?: number[]) => string[];
  differ: (a: string, b: string) => string[];
};

/**
 * Quando um lado renomeia uma pasta e o outro cria um arquivo na antiga, o git sugere outro lugar para ele e acusa conflito
 * lá. Aqui cada arquivo fica onde quem o escreveu o pôs, seja qual for a configuração da pessoa.
 */
const IN_PLACE = { 'merge.directoryRenames': 'false' };

/** Um squash na principal, com o pai dele: o commit logo antes, que é onde o merge é refeito. */
export type Squash = { squash: string; parent: string };

/** Os ids que um texto cita, na mesma expressão com que `marked` acha a linha da execução. */
const idsIn = (text: string): string[] => [...text.matchAll(/^\s*Ovenbird-Run: (\S+)\s*$/gm)].map(([, id]) => id!);

/** A branch principal: a que `origin/HEAD` aponta, se existe; sem ela, `main`, e sem `main`, `master`. Nada pede rede. */
function mainOf(reading: Reading, remotes: string[]): string | undefined {
  const { ask, repository } = reading;
  const exists = (name: string, places: string[]): boolean =>
    [`refs/heads/${name}`, ...places.map((place) => `refs/remotes/${place}/${name}`)].some((ref) => tipOf(repository, ref) !== undefined);
  // O git sai com 128 quando o arquivo de `origin/HEAD` está vazio ou estragado: isso vale como não ter `origin/HEAD`.
  const pointed = /^refs\/remotes\/origin\/(.+)$/.exec(ask(['symbolic-ref', '--quiet', 'refs/remotes/origin/HEAD'], [0, 1, 128]))?.[1];
  if (pointed !== undefined && exists(pointed, ['origin'])) return pointed;
  return ['main', 'master'].find((name) => exists(name, remotes));
}

/** A principal de uma entrega que partiu de outra branch: o nome curto e as pontas de cada cópia dela, a daqui e a de cada remoto. */
export type Main = { name: string; tips: string[] };

/**
 * A principal contra a qual se procura o squash. Só existe se a entrega partiu de outra branch e a principal não é a de partida;
 * fora isso, `undefined`, e a comparação segue a conta de hoje.
 */
export function mainBeyond(reading: Reading, delivery: Delivery, remotes: string[]): Main | undefined {
  const { repository } = reading;
  if (delivery.from === undefined) return undefined;
  const name = mainOf(reading, remotes);
  if (name === undefined || name === targetOf(repository, delivery)) return undefined;
  const tips = [...new Set([`refs/heads/${name}`, ...remotes.map((remote) => `refs/remotes/${remote}/${name}`)].flatMap((ref) => tipOf(repository, ref) ?? []))];
  return { name, tips };
}

/**
 * Os squashes da entrega na branch principal: commits da linha dela, fora o provado, com a linha `Ovenbird-Run` desta execução.
 * Outra linha da execução no commit só vale se é de uma entrega que já está no histórico da base. Vazio se não há squash.
 */
export function squashesOnMain(reading: Reading, id: string, delivery: Delivery, { tips }: Main): Squash[] {
  const { ask, lines } = reading;
  const { base, commit } = delivery;
  const grep = `--grep=^[[:space:]]*Ovenbird-Run: ${id}[[:space:]]*$`;
  // A linha da principal são os primeiros pais dela, da ponta até a base: um commit que chegou por dentro de um merge não está nela.
  const found = [...new Set(tips.flatMap((tip) => lines(['rev-list', '--first-parent', '-E', grep, `${base}..${tip}`])))].filter((one) => one !== commit);
  if (found.length === 0) return [];

  // As execuções que já estão no histórico da base: só uma linha delas, num squash, é aceita.
  const known = new Set(idsIn(ask(['log', '--no-show-signature', '--format=%B', '-E', '--grep=^[[:space:]]*Ovenbird-Run: ', base, '--'])));
  const squashes: Squash[] = [];
  for (const one of found) {
    const cited = idsIn(ask(['show', '-s', '--no-show-signature', '--format=%B', one]));
    if (!cited.every((other) => other === id || known.has(other))) continue;
    const parent = ask(['rev-parse', '--verify', '--quiet', `${one}^1`], [0, 1]);
    // Um squash sem pai não conta: não há o que refazer o merge sobre ele.
    if (parent !== '') squashes.push({ squash: one, parent });
  }
  return squashes;
}

/**
 * Os arquivos em que o squash não é igual a nenhum dos dois merges refeitos sobre o pai dele: o merge comum da entrega, e
 * só a mudança da entrega, da base até o commit provado. Um arquivo com conflito num merge não conta como igual a ele.
 * Um arquivo que a entrega mudou, que teve conflito e que está no squash como na entrega, não difere.
 * `dropped` são os arquivos em que o squash ficou sem uma mudança da entrega: a mudança, aplicada outra vez sobre o squash,
 * muda o arquivo sem conflito, e o squash não o tem como na entrega nem como no merge só da mudança. Um conflito não prova
 * nada, porque um colega pode ter mexido na linha ao lado. Nesse merge, o sufixo que o git inventa é o do squash.
 * O resultado só traz nomes de arquivos de verdade: quando um arquivo disputa o lugar com uma pasta ou um link, o git
 * guarda um dos lados como `<arquivo>~<commit>`, e esse nome inventado vira o do arquivo.
 */
export function adjustedIn(reading: Reading, { base, commit }: Delivery, { squash, parent }: Squash): { files: string[]; dropped: string[] } {
  const { store, repository, differ } = reading;
  // Os nomes inventados pelo git terminam no commit do lado, `parent` ou `commit`, ou em `squash`, no merge de `dropped`.
  const realOver = (tip: string): (file: string) => string => {
    const invented = new RegExp(`~(?:${tip}|${commit})(?:_\\d+)?$`);
    return (file: string): string => file.replace(invented, '');
  };
  const real = realOver(parent);
  const common = tryMerge(store, repository, undefined, parent, commit, IN_PLACE);
  const alone = tryMerge(store, repository, base, parent, commit, IN_PLACE);
  // Sem o merge só da mudança, nada se compara: o merge comum sozinho poderia dar um ajuste falso.
  if (alone.tree === undefined) throw new BrokenCopy(CANNOT_MERGE);
  // O merge comum não conta quando o git não o refaz, como quando não há ponto comum entre os históricos.
  const merges = [common, alone].flatMap(({ tree, conflicts = [] }) => (tree === undefined ? [] : [{ tree, conflicts: conflicts.map(real) }]));
  const differing = merges.map(({ tree, conflicts }) => new Set([...conflicts, ...differ(tree, squash).map(real)]));
  const everywhere = [...differing[0]!].filter((file) => differing.every((set) => set.has(file)));

  const changed = new Set(differ(base, commit));
  const asProved = new Set(differ(commit, squash));
  const files = everywhere.filter((file) => !(
    merges.some(({ conflicts }) => conflicts.includes(file)) && changed.has(file) && !asProved.has(file)
  )).sort();

  // A mudança outra vez sobre o squash, da base até o commit provado. Sem ela, nada fica de fora.
  const again = tryMerge(store, repository, base, squash, commit, IN_PLACE);
  if (again.tree === undefined) return { files, dropped: [] };
  const realAgain = realOver(squash);
  const unsure = new Set((again.conflicts ?? []).map(realAgain));
  // O merge só da mudança é sempre o último de `merges`: um arquivo que difere dele, ou que teve conflito nele, não é como ele.
  const unlikeAlone = differing.at(-1)!;
  const dropped = [...new Set(differ(squash, again.tree).map(realAgain))]
    .filter((file) => !unsure.has(file) && asProved.has(file) && unlikeAlone.has(file))
    .sort();
  return { files, dropped };
}
