import { shortName } from './delivery.ts';
import { shortId } from './text.ts';
import { oneLine } from './errors.ts';
import type { Project } from './flow.ts';
import type { Compared } from './journal.ts';
import { CANNOT_MERGE, contains, tipOf, tryMerge } from './branch.ts';
import { adjustedIn, mainBeyond, squashesOnMain } from './redone-merge.ts';
import { isAdjusted } from './review.ts';
import { targetOf } from './publishing.ts';
import type { RunDir } from './store.ts';
import type { Delivery, RunState } from './state.ts';
import { BrokenCopy, git, gitList, NO_NETWORK, onCopy, openStore, toText } from './worktree.ts';

/** Uma referência da branch de partida, com o commit em que está agora. */
type Start = { ref: string; tip: string };
/**
 * Um lugar em que a entrega entrou numa branch de partida: `before` era a branch antes, e `after` é depois.
 * `sides` são as outras cópias da branch de partida que receberam a entrega por um merge entre as duas, antes dele.
 * `guessed` é um avanço direto sem rastro no reflog, em que não se sabe até onde a branch de partida andou.
 */
type Entry = { mark: string; before: string; after: string; sides: string[]; guessed: boolean };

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
  // Os commits com a linha da execução. O squash de outra entrega, feita sobre esta, cita as duas: depois do primeiro, ele é da outra.
  const marked = (tip: string): string[] => {
    const found = lines(['rev-list', '--reverse', '--topo-order', '-E', `--grep=^[[:space:]]*Ovenbird-Run: ${run.id}[[:space:]]*$`, `${base}..${tip}`]);
    const isOurs = (one: string): boolean => [...ask(['show', '-s', '--no-show-signature', '--format=%B', one]).matchAll(/^\s*Ovenbird-Run: (\S+)\s*$/gm)].every(([, id]) => id === run.id);
    return found.filter((one, i) => i === 0 || isOurs(one));
  };

  for (const [sha, what] of [[commit, 'da entrega'], [base, 'de partida']] as const) {
    if (ask(['rev-parse', '--verify', '--quiet', '--end-of-options', `${sha}^{commit}`], [0, 1]) === '') {
      throw new BrokenCopy(`o commit ${what}, ${shortId(sha)}, não existe mais`);
    }
  }

  // A mudança provada, junta com a base de hoje da branch de partida, é o que a branch de partida deveria ter.
  const against = (start: string, end: string): string[] => {
    if (start === base) return differ(commit, end);
    const { tree, conflicts = [] } = tryMerge(store, repository, base, start, commit);
    if (tree === undefined) throw new BrokenCopy(CANNOT_MERGE);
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

  const starts = startsOf(repository, delivery);
  const copies = [`refs/heads/${branch}`, ...remotesOf(repository).map((remote) => `refs/remotes/${remote}/${branch}`)];
  // Um nome só vale inteiro: `fix/a-2` e `outra/fix/a` são de outro trabalho.
  const isNamed = (text: string, refs: string[]): boolean => {
    const names = new Set(refs.flatMap((ref) => [ref, ref.slice('refs/'.length), ref.replace(/^refs\/(heads|remotes)\//, '')]));
    return text.split(/[\s'"]+/).some((word) => names.has(word));
  };
  // Num merge, o que vem depois de `into` é quem recebeu. O GitHub põe o dono do repositório antes da branch.
  const merged = (subject: string): string => subject.replace(/ into .*$/, '');
  const brings = (subject: string): boolean => /^Merge pull request #\d+ from [^/\s]+\/(\S+)$/.exec(subject)?.[1] === branch || isNamed(merged(subject), copies);

  // O reflog de uma referência, do mais novo para o mais antigo. Sem reflog, nada.
  const logged = ({ ref }: Start): [string, string][] =>
    lines(['log', '-g', '--no-show-signature', '--format=%H%x00%gs', ref, '--'], [0, 128]).map((line) => line.split('\0') as [string, string]);
  // Um avanço direto não deixa commit de merge: o reflog diz de onde e até onde a branch de partida andou com a da entrega.
  // `unnamed` diz que o reflog não traz o nome da branch, como em `git merge -`.
  const forwards = (start: Start): { was: string; now: string; unnamed: boolean }[] => {
    const log = logged(start);
    return log.flatMap(([now, what], i) => {
      const was = log[i + 1]?.[0];
      const [, joined, moved] = /^(?:(?:merge|pull) (.*): Fast-forward|(?:reset: moving|branch: Reset) to (.*))$/.exec(what) ?? [];
      const unnamed = joined !== undefined && /^(-|@\{-\d+\}|[0-9a-f]{7,})$/.test(joined);
      return was !== undefined && (unnamed || isNamed(joined ?? moved ?? '', copies)) && holds(start.tip, now) ? [{ was, now, unnamed }] : [];
    });
  };

  // Um merge que só pôs em dia duas cópias da branch de partida, como o do `git pull`: a entrega entrou antes, na outra cópia.
  // Vale o texto que o git escreve, e não o nome solto num título, ou que `other` já tenha sido a branch de partida.
  const names = new Set(starts.map(({ ref }) => ref.replace(/^refs\/(heads|remotes\/[^/]+)\//, '')));
  const past = new Set(starts.flatMap((start) => [
    ...lines(['rev-list', '--first-parent', `${base}..${start.tip}`]),
    ...(start.ref.startsWith('refs/remotes/') ? logged(start).map(([one]) => one) : []),
  ]));
  const isSync = (subject: string, other: string): boolean => {
    if (brings(subject)) return false;
    const [, tracking, name = ''] = /^Merge (remote-tracking )?branch '([^']+)'( (?:of|into) .*)?$/.exec(subject) ?? [];
    return names.has(tracking === undefined ? name : name.slice(name.indexOf('/') + 1)) || past.has(other);
  };
  // Por onde a branch da entrega passou aqui, do mais novo para o mais antigo.
  const moves = tipOf(repository, copies[0]!) === undefined ? [] : logged({ ref: copies[0]!, tip: '' });
  // Num "rebase and merge", a branch de partida ganha uma cópia de cada commit da entrega, uma logo depois da outra. Os ajustes são
  // os que têm a mesma mudança que um commit de alguma cópia da branch, sem contar as linhas em volta, que a branch de partida pode ter mudado.
  const patch = (one: string): string =>
    git.raw(['diff-tree', '-p', '-U0', '--no-ext-diff', '--no-textconv', '--no-renames', `${one}^1`, one], options).toString('latin1').replace(/^(@@|index ).*\n/gm, '');
  const lastCopied = (start: Start, mark: string): string => {
    const known = copies.flatMap((ref) => tipOf(repository, ref) ?? []);
    const later = [...new Set([...known, ...moves.map(([one]) => one)])].flatMap((tip) => {
      const own = holds(tip, commit) ? commit : marked(tip)[0];
      // Uma cópia que parte do próprio commit da branch de partida não tem os commits da entrega, e sim os que vieram depois dela.
      return own === undefined || own === mark ? [] : lines(['rev-list', '--ancestry-path', '--no-merges', `${own}..${tip}`]);
    });
    if (later.length === 0) return mark;
    const patches = new Set([...new Set(later)].map(patch));
    let last = mark;
    for (const one of lines(['rev-list', '--first-parent', '--reverse', `${mark}..${start.tip}`])) {
      if (!patches.has(patch(one))) break;
      last = one;
    }
    return last;
  };
  const entryOf = (start: Start, mark: string, sides: string[] = []): Entry => {
    const below = new Set(lines(['rev-list', '--ancestry-path', `${mark}..${start.tip}`]));
    const first = lines(['rev-list', '--first-parent', `${mark}..${start.tip}`]).findLast((one) => below.has(one));
    if (first !== undefined) {
      const [before = '', ...others] = ask(['rev-parse', `${first}^@`]).split('\n');
      // Um merge que trouxe a entrega: o commit dele não é o da entrega, e o pai de antes é a branch de partida de antes.
      if (before !== mark) {
        const other = others.find((one) => holds(one, mark));
        if (other !== undefined && isSync(ask(['show', '-s', '--no-show-signature', '--format=%s', first]), other)) return entryOf({ ref: start.ref, tip: other }, mark, [...sides, before]);
        return { mark, before, after: first, sides, guessed: false };
      }
    }
    const forward = forwards(start).findLast(({ was, now }) => holds(now, mark) && !holds(was, mark));
    if (forward !== undefined) return { mark, before: forward.was, after: forward.now, sides, guessed: false };
    // O primeiro commit de um repositório não tem pai.
    return { mark, before: ask(['rev-parse', '--verify', '--quiet', `${mark}^1`], [0, 1]) || base, after: mark === commit ? mark : lastCopied(start, mark), sides, guessed: true };
  };

  // O que entrou em cada branch de partida, e o lugar em que cada uma recebeu a da entrega.
  const entered = starts.map((start) => (holds(start.tip, commit) ? [commit] : marked(start.tip)).map((mark) => entryOf(start, mark)));
  // Com o squash na principal, é ele que se compara, a não ser que a branch de partida tenha recebido a entrega. O squash que
  // chegou a ela por dentro de um merge não conta como recebido, porque ali ela só recebeu a principal; se ele está nos
  // primeiros pais dela, vale a conta de hoje.
  const reading = { store, repository, ask, lines, differ };
  const main = mainBeyond(reading, delivery, remotesOf(repository));
  const squashes = main === undefined ? [] : squashesOnMain(reading, run.id, delivery, main);
  const isOnlyMain = (start: Start, mark: string): boolean =>
    squashes.some(({ squash }) => squash === mark) && !lines(['rev-list', '--first-parent', `${base}..${start.tip}`]).includes(mark);
  if (squashes.length > 0 && entered.every((list, i) => list.every(({ mark }) => isOnlyMain(starts[i]!, mark)))) {
    const found = squashes.map((one) => adjustedIn(reading, delivery, one));
    const files = [...new Set(found.flatMap((one) => one.files))].sort();
    // Só vale o que ficou de fora em todos os squashes, e um arquivo que já difere de algum não entra no aviso.
    const dropped = inAll(found.map((one) => one.dropped)).filter((file) => !files.includes(file));
    return { files, ...(dropped.length === 0 ? {} : { dropped }) };
  }
  // O commit provado entrou por um avanço sem rastro, e há outros depois dele: podem ser ajustes ou trabalho dos outros.
  const straight = entered.flatMap((list, i) => list.filter(({ mark }) => mark === commit).map(({ guessed }) => ({ guessed, tip: starts[i]!.tip })));
  const isUnsure = straight.some(({ tip }) => tip !== commit) && straight.every(({ guessed }) => guessed);
  // A branch da entrega como está aqui e como veio de cada remoto. A cópia do remoto só diz algo se está à frente: não vale a que
  // já esteve aqui e foi refeita, nem a que sobrou depois de a entrega entrar na branch de partida.
  const here = tipOf(repository, copies[0]!);
  const wasHere = new Set([here, ...moves.map(([one]) => one)]);
  // A branch daqui foi refeita sobre a branch de partida que já tinha `mark`, com um rebase, ou posta nela?
  const isRemade = (mark: string): boolean => moves.some(([, what]) => {
    const [, onto, moved = ''] = /^(?:.* onto ([0-9a-f]{40,})|(?:reset: moving|branch: Reset) to (.*))$/.exec(what) ?? [];
    return onto === undefined ? isNamed(moved, starts.map(({ ref }) => ref)) : tipOf(repository, onto) !== undefined && holds(onto, mark);
  });
  const there = entered.flat().length > 0 && !isUnsure ? [] : copies.slice(1).flatMap((ref) => tipOf(repository, ref) ?? []).filter((tip) => !wasHere.has(tip));
  const known = [...new Set([...(here === undefined ? [] : [here]), ...there])];
  const tips = known.filter((tip) => !known.some((other) => other !== tip && holds(other, tip) && (tip !== here || holds(tip, commit))));
  // O commit que leva a entrega em cada cópia da branch dela, e onde ele entrou em cada branch de partida.
  const heads = (tips.length === 0 ? [undefined] : tips).map((tip) => {
    const proved = tip === undefined || holds(tip, commit) ? commit : marked(tip)[0];
    const own = proved ?? tip!;
    const throughs = starts.map((start, i) => {
      const entry = entered[i]!.find(({ mark }) => mark === own) ?? (holds(start.tip, own) ? entryOf(start, own) : undefined);
      // Sem o commit provado, nem a linha da execução, nem rastro de merge, a branch só foi posta num commit da própria branch de partida.
      return proved === undefined && entry?.guessed ? undefined : entry;
    });
    return { tip, own, proved, throughs };
  });
  const throughs = heads.flatMap((head) => head.throughs);
  // Cada branch de partida como era antes da entrega. O reflog alcança o que só chegou aqui por um fetch.
  const points = [...new Set(heads.flatMap((head) => starts.flatMap((start, i) => {
    const entry = head.throughs[i] ?? entered[i]![0];
    if (entry === undefined) return [start.tip];
    const old = logged(start).find(([one]) => !holds(one, entry.mark));
    return [entry.before, ...entry.sides, ...(old === undefined ? [] : [old[0]])];
  })))];
  // Os merges da própria branch de partida, sem os que ela recebeu prontos de outra branch: entra só na outra cópia dela.
  // O histórico é lido uma vez, e cada commit é visitado uma vez: dois pulls seguidos chegam aos mesmos commits por caminhos diferentes.
  const mergesOf = (tip: string, after: string): { now: string; was: string; subject: string }[] => {
    const commits = new Map(lines(['log', '--no-show-signature', '--format=%H%x00%P%x00%s', `${after}..${tip}`]).map((line) => {
      const [now = '', parents = '', subject = ''] = line.split('\0');
      return [now, { parents: parents.split(' '), subject }];
    }));
    const found = [];
    const pending = [tip];
    for (let now = pending.pop(); now !== undefined; now = pending.pop()) {
      const one = commits.get(now);
      if (one === undefined) continue;
      commits.delete(now);
      const [was = '', other] = one.parents;
      pending.push(was);
      if (other === undefined) continue;
      found.push({ now, was, subject: one.subject });
      if (isSync(one.subject, other)) pending.push(other);
    }
    return found;
  };
  // O que a mesma branch levou de novo, depois da primeira vez: merges com o nome dela e avanços diretos.
  const again = (start: Start, { mark, after }: Entry): string[] => {
    const merges = mergesOf(start.tip, after).filter(({ was, subject }) => brings(subject) && holds(was, mark));
    const later = forwards(start).filter(({ now, unnamed }) => !unnamed && now !== after && holds(now, after));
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

  for (const { tip, own, throughs } of heads) {
    if (tip === undefined) continue;
    // Se a branch já tem o ponto em que a entrega entrou, só o que ela ganhou além da branch de partida de hoje é ajuste.
    // Num avanço sem rastro não se sabe o que entrou junto, e a branch é comparada com a de partida de antes.
    const received = [...entered.flat(), ...throughs].some((entry) => entry !== undefined && !(entry.guessed && entry.mark === own && !(own !== commit && isRemade(own))) && holds(tip, entry.after));
    add(received ? grown(tip, starts.map((start) => start.tip)) : beyond(tip, points));
  }
  if (tips.length === 0) {
    const gone = `a branch ${branch} não existe mais`;
    if (from === undefined) throw new BrokenCopy(`${gone}, e a execução não partiu de uma branch`);
    if (seen.size === 0) throw new BrokenCopy(`${gone}, e a entrega não foi achada na ${shortName(from)}`);
    if (files.size === 0 && isUnsure) {
      throw new BrokenCopy(`a ${shortName(from)} avançou direto até a entrega, ${gone}, e não dá para saber o que veio dela depois`);
    }
  }
  // `seen` vazio é a entrega que não entrou na branch de partida. Um squash na principal já saiu lá em cima, por isso não é olhado de
  // novo. O commit refeito só vale com a linha da execução (`proved`): sem ela, a ponta pode ser um commit da própria principal.
  if (main !== undefined && from !== undefined && seen.size === 0 && !isAdjusted({ files: [...files] })) {
    const carried = [commit, ...heads.flatMap(({ proved }) => (proved === undefined ? [] : [proved]))];
    if (!main.tips.some((tip) => carried.some((one) => holds(tip, one)))) {
      throw new BrokenCopy(`a entrega não foi achada na ${shortName(from)} nem na ${main.name}`);
    }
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
