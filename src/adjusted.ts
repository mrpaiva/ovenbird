import { shortId, shortName } from './delivery.ts';
import { oneLine } from './errors.ts';
import type { Project } from './flow.ts';
import type { Compared } from './journal.ts';
import { contains, tipOf, tryMerge } from './branch.ts';
import { targetOf } from './publishing.ts';
import type { RunDir } from './store.ts';
import type { Delivery, RunState } from './state.ts';
import { BrokenCopy, git, gitList, NO_NETWORK, onCopy, openStore, toText } from './worktree.ts';

/** Uma referência da branch de partida, com o commit em que está agora. */
type Start = { ref: string; tip: string };
/**
 * Um lugar em que a entrega entrou numa branch de partida: `before` era a branch antes, e `after` é depois.
 * `guessed` é um avanço direto sem rastro no reflog, em que não se sabe até onde a branch de partida andou.
 */
type Entry = { mark: string; before: string; after: string; guessed: boolean };

/**
 * O que a entrega é hoje, comparado com o que foi provado: os arquivos que diferem, ou o motivo de não dar para comparar.
 * Só lê os objetos do git, e os guarda na pasta da execução, nunca no repositório da pessoa.
 */
export function compareDelivery(run: RunDir, project: Project, { delivery }: RunState): Compared {
  if (delivery === undefined) return { problem: 'a execução não criou uma branch' };
  try {
    return onCopy(() => compare(run, project, delivery));
  } catch (error) {
    if (error instanceof BrokenCopy) return { problem: oneLine(error.message) };
    throw error;
  }
}

function compare(run: RunDir, project: Project, delivery: Delivery): Compared {
  const { repository } = project;
  const { commit, base, branch, from } = delivery;
  const store = openStore(run, project);
  const options = { copy: { ...store, dir: repository }, env: NO_NETWORK };
  const ask = (args: string[], ok = [0]): string => git(args, { ...options, ok }).trim();
  const lines = (args: string[], ok = [0]): string[] => ask(args, ok).split('\n').filter((line) => line !== '');
  const holds = (tip: string, one: string): boolean => contains(repository, tip, one, store);
  const differ = (a: string, b: string): string[] => gitList(['diff-tree', '-r', '-z', '--name-only', '--no-renames', a, b], options).map(toText);
  const marked = (tip: string): string[] => lines(['rev-list', '--reverse', '-E', `--grep=^[[:space:]]*Ovenbird-Run: ${run.id}[[:space:]]*$`, `${base}..${tip}`]);

  for (const [sha, what] of [[commit, 'da entrega'], [base, 'de partida']] as const) {
    if (ask(['rev-parse', '--verify', '--quiet', '--end-of-options', `${sha}^{commit}`], [0, 1]) === '') {
      throw new BrokenCopy(`o commit ${what}, ${shortId(sha)}, não existe mais`);
    }
  }

  // A mudança provada, junta com a base de hoje da branch de partida, é o que a branch de partida deveria ter.
  const against = (start: string, end: string): string[] => {
    if (start === base) return differ(commit, end);
    const { tree, conflicts = [] } = tryMerge(store, repository, base, start, commit);
    if (tree === undefined) throw new BrokenCopy('o git não conseguiu juntar a entrega com a base de hoje dela, e isso pede o git 2.41 ou mais novo');
    return [...conflicts, ...differ(tree, end)];
  };
  // Os pontos mais novos em que `end` se separou da branch de partida. Há mais de um quando a daqui e a de um remoto divergem.
  const forksOf = (end: string, points: string[]): string[] => {
    const forks = lines(['merge-base', '--all', end, ...points, base], [0, 1]);
    return forks.length === 0 ? [base] : forks;
  };
  // Com mais de um ponto, o que veio de um deles só difere do outro: o ajuste é o que difere de todos.
  const inAll = ([first = [], ...rest]: string[][]): string[] => first.filter((file) => rest.every((list) => list.includes(file)));
  /** O que `end` tem além da mudança provada e do que a branch de partida já tinha. */
  const beyond = (end: string, points: string[]): string[] => inAll(forksOf(end, points).map((fork) => against(fork, end)));
  /** O mesmo, quando a mudança provada já está nos pontos. */
  const grown = (end: string, points: string[]): string[] => inAll(forksOf(end, points).map((fork) => differ(fork, end)));

  // Os nomes por que o git chama a branch da entrega, a daqui e a de cada remoto. Um nome que só contém o dela é de outro trabalho.
  const remotes = remotesOf(repository);
  const called = new Set([branch, `heads/${branch}`, `refs/heads/${branch}`, ...remotes.flatMap((remote) => ['', 'remotes/', 'refs/remotes/'].map((prefix) => `${prefix}${remote}/${branch}`))]);
  const isNamed = (text: string): boolean => text.split(/[\s'"]+/).some((word) => called.has(word));
  // Num merge, o que vem depois de `into` é quem recebeu. O GitHub põe o dono do repositório antes da branch.
  const brings = (subject: string): boolean =>
    /^Merge pull request #\d+ from [^/\s]+\/(\S+)$/.exec(subject)?.[1] === branch || isNamed(subject.replace(/ into .*$/, ''));

  // O reflog de uma referência, do mais novo para o mais antigo. Sem reflog, nada.
  const logged = ({ ref }: Start): [string, string][] =>
    lines(['log', '-g', '--no-show-signature', '--format=%H%x00%gs', ref, '--'], [0, 128]).map((line) => line.split('\0') as [string, string]);
  // Um avanço direto não deixa commit de merge: o reflog diz de onde e até onde a branch de partida andou com a da entrega.
  const forwards = (start: Start): { was: string; now: string }[] => {
    const log = logged(start);
    return log.flatMap(([now, what], i) => {
      const was = log[i + 1]?.[0];
      const [, from] = /^(?:merge|pull) (.*): Fast-forward$/.exec(what) ?? [];
      return was !== undefined && from !== undefined && isNamed(from) && holds(start.tip, now) ? [{ was, now }] : [];
    });
  };

  const entryOf = (start: Start, mark: string): Entry => {
    const below = new Set(lines(['rev-list', '--ancestry-path', `${mark}..${start.tip}`]));
    const first = lines(['rev-list', '--first-parent', `${mark}..${start.tip}`]).findLast((one) => below.has(one));
    if (first !== undefined) {
      const before = ask(['rev-parse', `${first}^1`]);
      // Um merge que trouxe a entrega: o commit dele não é o da entrega, e o pai de antes é a branch de partida de antes.
      if (before !== mark) return { mark, before, after: first, guessed: false };
    }
    const forward = forwards(start).findLast(({ was, now }) => holds(now, mark) && !holds(was, mark));
    if (forward !== undefined) return { mark, before: forward.was, after: forward.now, guessed: false };
    // O primeiro commit de um repositório não tem pai.
    return { mark, before: ask(['rev-parse', '--verify', '--quiet', `${mark}^1`], [0, 1]) || base, after: mark, guessed: true };
  };

  const starts = startsOf(repository, delivery);
  const tip = tipOf(repository, `refs/heads/${branch}`);
  // O commit que leva a entrega na branch dela de hoje.
  const known = tip === undefined || holds(tip, commit) ? commit : marked(tip)[0];
  const own = known ?? tip!;
  // O que entrou em cada branch de partida, e o lugar em que cada uma recebeu a da entrega.
  const entered = starts.map((start) => (holds(start.tip, commit) ? [commit] : marked(start.tip)).map((mark) => entryOf(start, mark)));
  const throughs = starts.map((start, i) => {
    const entry = entered[i]!.find(({ mark }) => mark === own) ?? (holds(start.tip, own) ? entryOf(start, own) : undefined);
    // Sem o commit provado, nem a linha da execução, nem rastro de merge, a branch só foi posta num commit da própria branch de partida.
    return known === undefined && entry?.guessed ? undefined : entry;
  });
  // Cada branch de partida como era antes da entrega. O reflog alcança o que só chegou aqui por um fetch.
  const points = starts.flatMap((start, i) => {
    const entry = throughs[i] ?? entered[i]![0];
    if (entry === undefined) return [start.tip];
    const past = logged(start).find(([one]) => !holds(one, entry.mark));
    return [entry.before, ...(past === undefined ? [] : [past[0]])];
  });
  // O que a mesma branch levou de novo, depois da primeira vez: merges com o nome dela e avanços diretos.
  const again = (start: Start, { after }: Entry): string[] => {
    const merges = lines(['log', '--first-parent', '--merges', '--no-show-signature', '--format=%H%x00%s', `${after}..${start.tip}`])
      .map((line) => line.split('\0') as [string, string])
      .filter(([, subject]) => brings(subject))
      .map(([now]) => ({ was: `${now}^1`, now }));
    const later = forwards(start).filter(({ now }) => now !== after && holds(now, after));
    return [...merges, ...later].flatMap(({ was, now }) => grown(now, [was, ...points]));
  };

  const files = new Set<string>();
  const add = (found: string[]): void => found.forEach((file) => files.add(file));
  const seen = new Set<string>();
  for (const entry of [...entered.flat(), ...throughs]) {
    if (entry === undefined || seen.has(entry.after)) continue;
    add(beyond(entry.after, [entry.before, ...points]));
    seen.add(entry.after);
  }
  starts.forEach((start, i) => {
    const first = entered[i]?.[0];
    if (first !== undefined) add(again(start, first));
  });

  if (tip === undefined) {
    if (seen.size === 0) {
      throw new BrokenCopy(from === undefined
        ? `a branch ${branch} não existe mais, e a execução não partiu de uma branch`
        : `a branch ${branch} não existe mais, e a entrega não foi achada na ${shortName(from)}`);
    }
  } else {
    // Se a branch já tem o ponto em que a entrega entrou, só o que ela ganhou além da branch de partida de hoje é ajuste.
    // Num avanço sem rastro não se sabe o que entrou junto, e a branch é comparada com a de partida de antes.
    const received = [...entered.flat(), ...throughs].some((entry) => entry !== undefined && !(entry.guessed && entry.mark === own) && holds(tip, entry.after));
    add(received ? grown(tip, starts.map((start) => start.tip)) : beyond(tip, points));
  }
  return { files: [...files].sort() };
}

/** As pontas da branch de partida: a de `from` e a de mesmo nome em cada remoto. Duas referências no mesmo commit ficam, porque o reflog de cada uma conta uma história. */
function startsOf(repository: string, delivery: Delivery): Start[] {
  const target = targetOf(repository, delivery);
  if (delivery.from === undefined || target === undefined) return [];
  const refs = new Set([delivery.from, `refs/heads/${target}`, ...remotesOf(repository).map((remote) => `refs/remotes/${remote}/${target}`)]);
  return [...refs].flatMap((ref): Start[] => {
    const tip = tipOf(repository, ref);
    return tip === undefined ? [] : [{ ref, tip }];
  });
}

const remotesOf = (repository: string): string[] => git(['remote'], { cwd: repository }).split('\n').filter((line) => line !== '');
