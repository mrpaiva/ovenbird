// O aviso de quem mexe nos mesmos arquivos, e de a prova de uma entrega ter ficado velha. Lê o git e as execuções; não grava nada nelas nem no repositório da pessoa.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { contains, shortName, tipOf, tryMerge } from './branch.ts';
import { count } from './delivery.ts';
import { oneLine, shellWord } from './system/index.ts';
import { approvalStep } from './flow.ts';
import { someNames } from './proof.ts';
import { originSlug } from './publishing.ts';
import { type Delivery, type Moved, type RunState, reviewState } from './state.ts';
import { listRuns, readFlow, readProject, type RunDir, type RunView, viewRun } from './store.ts';
import { readTicket } from './ticket.ts';
import { copyProblem, readCopy } from './versions.ts';
import { BrokenCopy, findCommonDir, git, gitList, NO_NETWORK, onCopy, type Store, toText, treeOf } from './worktree.ts';

/** Um lugar do git: a pasta do repositório, a pasta do git que ele compartilha, e o `origin` no GitHub, se há. */
export type Place = { repository: string; common: string; slug?: string };
/** Uma ponta de branch num lugar: o commit de onde a conta parte. */
export type Target = { place: Place; tip: string };
type Context = { comparison: Comparison; here: Place; start?: Target; planned?: string[]; ticketPath: string };
/** O que o aviso lê do pedido que está para começar. De `version`, só se existe. */
type Starting = { project: { repository: string }; ticket: string; version?: unknown; base?: string; after?: readonly { run?: string }[] };

/** Uma leitura que o git não consegue fazer deixa de contar, sem derrubar o comando. Outros erros seguem. */
export function attempt<T>(work: () => T): T | undefined {
  try {
    return onCopy(work);
  } catch (error) {
    if (error instanceof BrokenCopy) return undefined;
    throw error;
  }
}

/** É o mesmo repositório: a mesma pasta do git, ou o mesmo `origin` no GitHub, seja qual for a forma do endereço. */
export function isSamePlace(a: Place, b: Place): boolean {
  return a.common === b.common || (a.slug !== undefined && a.slug === b.slug);
}

/** Os arquivos de `planned`, na ordem dele, que também estão em `others`. Cada um uma vez. */
export function commonFiles(planned: readonly string[], others: readonly string[]): string[] {
  const theirs = new Set(others);
  return [...new Set(planned)].filter((file) => theirs.has(file));
}

/** A entrega que ainda pode ser juntada: foi entregue e não foi recusada. Sem ela, nada a comparar. */
export function unrefused(state: RunState): Delivery | undefined {
  return state.status === 'delivered' && reviewState(state.review) !== 'refused' ? state.delivery : undefined;
}

/** O que já foi lido do git nesta conta. Cada leitura acontece uma vez por repositório, para a conta não custar por entrega. */
export class Comparison {
  #places = new Map<string, Place>();
  #refs = new Map<string, Map<string, string>>();
  #runs = new Map<string, Set<string>>();
  #objects?: string;

  /** O lugar de uma pasta. Se ela não é um repositório do git, lança `BrokenCopy` com o motivo. */
  placeOf(repository: string): Place {
    const known = this.#places.get(repository);
    if (known !== undefined) return known;
    const place = onCopy((): Place => {
      const common = fs.realpathSync(findCommonDir(repository));
      const slug = originSlug(repository)?.toLowerCase();
      return slug === undefined ? { repository, common } : { repository, common, slug };
    });
    this.#places.set(repository, place);
    return place;
  }

  /** As branches e as tags de um lugar, cada uma com o commit em que está agora. */
  refsOf(place: Place): Map<string, string> {
    let refs = this.#refs.get(place.common);
    if (refs === undefined) {
      refs = new Map();
      const out = git(['for-each-ref', '--format=%(objectname) %(refname)', 'refs/heads', 'refs/remotes'], { cwd: place.repository });
      for (const line of out.split('\n')) {
        const [sha, ref] = line.split(' ');
        if (sha !== undefined && ref !== undefined) refs.set(ref, sha);
      }
      this.#refs.set(place.common, refs);
    }
    return refs;
  }

  /** Os identificadores das linhas `Ovenbird-Run` no histórico de `tip`. Sem o histórico legível, nenhum. */
  runsIn(place: Place, tip: string): Set<string> {
    const key = `${place.common}\0${tip}`;
    let ids = this.#runs.get(key);
    if (ids === undefined) {
      ids = new Set();
      const text = attempt(() => git(['log', '--no-show-signature', '--format=%B', '-E', '--grep=^[[:space:]]*Ovenbird-Run: ', tip, '--'], { cwd: place.repository, env: NO_NETWORK })) ?? '';
      for (const [, id] of text.matchAll(/^[ \t]*Ovenbird-Run: (\S+)[ \t\r]*$/gm)) ids.add(id!);
      this.#runs.set(key, ids);
    }
    return ids;
  }

  /** Os arquivos que a entrega mudou, sem renomeação: o nome antigo de um arquivo renomeado também conta. */
  changedFiles(place: Place, { base, commit }: Delivery): string[] {
    return gitList(['diff-tree', '-r', '-z', '--name-only', '--no-renames', base, commit], { cwd: place.repository, env: NO_NETWORK }).map(toText);
  }

  /** A entrega já está no commit de partida, ou nas branches de onde ela saiu? Pela linha da execução, ou pela mudança. */
  isJoined(id: string, delivery: Delivery, place: Place, start?: Target): boolean {
    const from = delivery.from === undefined ? undefined : this.refsOf(place).get(delivery.from);
    const targets: Target[] = [];
    if (from !== undefined) targets.push({ place, tip: from });
    if (start !== undefined && start.tip !== from) targets.push(start);
    return targets.some((target) => this.runsIn(target.place, target.tip).has(id)) || targets.some((target) => this.#hasChange(target, delivery));
  }

  /** A entrega já está em `target`: pela linha da execução, ou pela mudança. Olha só o commit dado, e não a branch de onde a entrega saiu. */
  isIn(id: string, delivery: Delivery, target: Target): boolean {
    return this.runsIn(target.place, target.tip).has(id) || this.#hasChange(target, delivery);
  }

  /** O commit em que a branch da entrega está agora, ou nada, se ela foi apagada. */
  branchTip(place: Place, { branch }: Delivery): string | undefined {
    return this.refsOf(place).get(`refs/heads/${branch}`);
  }

  /**
   * O que andou na branch de partida desde a prova. Nada, se ela está onde a prova a viu. `'joined'`, se a entrega já
   * está nela. `gone`, se não existe mais. Senão, quantos commits andou, ou que foi reescrita.
   */
  sinceProof(id: string, delivery: Delivery, place: Place): Moved | 'joined' | undefined {
    if (delivery.from === undefined) return undefined;
    const tip = this.refsOf(place).get(delivery.from);
    if (tip === delivery.base) return undefined;
    if (this.isJoined(id, delivery, place)) return 'joined';
    if (tip === undefined) return { how: 'gone' };
    const [left, right] = git(['rev-list', '--left-right', '--count', `${delivery.base}...${tip}`, '--'], { cwd: place.repository, env: NO_NETWORK }).trim().split(/\s+/).map(Number);
    return left === 0 ? { how: 'ahead', commits: right } : { how: 'rewritten' };
  }

  /** Os objetos da conta, numa pasta temporária só dela: nada é gravado no repositório. */
  #store(place: Place): Store {
    this.#objects ??= fs.mkdtempSync(path.resolve(os.tmpdir(), 'ovenbird-overlap-'));
    return { gitDir: place.common, commonDir: place.common, objects: this.#objects };
  }

  /** A mudança da entrega já está em `tip`: no histórico, como a mesma mudança num squash, ou juntar de novo não mudaria nada. */
  #hasChange({ place, tip }: Target, { base, commit }: Delivery): boolean {
    const store = this.#store(place);
    // O commit que não está neste clone não tem como ser comparado: vale só a linha `Ovenbird-Run`.
    const holds = attempt(() => contains(place.repository, tip, commit, store));
    if (holds !== false) return holds === true;
    const same = attempt(() => git(['cherry', tip, commit, base], { copy: { ...store, dir: place.repository }, env: NO_NETWORK }).trim());
    if (same === `- ${commit}`) return true;
    const merged = attempt(() => {
      const { conflicts, tree } = tryMerge(store, place.repository, base, tip, commit);
      return conflicts?.length === 0 && tree === treeOf(place.repository, tip);
    });
    return merged === true;
  }

  close(): void {
    if (this.#objects !== undefined) attempt(() => fs.rmSync(this.#objects!, { recursive: true, force: true }));
  }
}

export const byId = (a: RunDir, b: RunDir): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Os avisos de outras execuções e entregas do mesmo repositório que mexem nos arquivos previstos. Só num fluxo que aprova o ticket.
 * As execuções que o ticket põe em `after` não geram aviso: ele já diz de que depende.
 */
export function overlapWarnings({ project, ticket, version, base, after = [] }: Starting, ticketPath: string): string[] {
  // Sem aprovação, o ticket é texto livre: não há o que comparar.
  if (version === undefined) return [];
  const comparison = new Comparison();
  try {
    const here = attempt(() => comparison.placeOf(project.repository));
    if (here === undefined) return [];
    const tip = base ?? attempt(() => tipOf(project.repository, 'HEAD'));
    const ctx: Context = {
      comparison, here, start: tip === undefined ? undefined : { place: here, tip }, planned: plannedFiles(ticket), ticketPath: oneLine(ticketPath),
    };
    const used = new Set(after.flatMap(({ run }) => (run === undefined ? [] : [run])));
    return (attempt(listRuns) ?? []).filter((run) => !used.has(run.id)).sort(byId).flatMap((run) => runLine(ctx, run) ?? []);
  } finally {
    comparison.close();
  }
}

/** Os arquivos previstos no `## Scope`, se o texto tem um que passa na conferência. Sem ele, o aviso diz que falta. */
function plannedFiles(text: string): string[] | undefined {
  const { scope, scopeErrors } = readTicket(text);
  return scope !== undefined && scopeErrors.length === 0 ? scope.files : undefined;
}

const missingScope = (ticket: string, id: string): string =>
  `aviso: não dá para saber se este ticket e a execução ${id} mexem nos mesmos arquivos: falta ## Scope em ${ticket}`;

export function folderExists(dir: string): boolean {
  try {
    return fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory() === true;
  } catch {
    return false;
  }
}

export function repositoryOf(run: RunDir): string | undefined {
  try {
    const value: unknown = readProject(run).repository;
    return typeof value === 'string' ? value : undefined;
  } catch {
    return undefined;
  }
}

/** Uma execução cujo fluxo pode ser lido e não aprova ticket não tem ticket a comparar. */
function noApproval(run: RunDir): boolean {
  try {
    return approvalStep(readFlow(run)) === undefined;
  } catch {
    return false;
  }
}

/** O aviso desta execução, se houver: no máximo um por execução. */
function runLine(ctx: Context, run: RunDir): string | undefined {
  const { comparison, here } = ctx;
  const { id } = run;
  const repository = repositoryOf(run);
  // Uma execução ilegível cujo repositório não se sabe fica de fora: o `status` já a mostra.
  if (repository === undefined) return undefined;

  const exists = folderExists(repository);
  let place: Place | undefined;
  let placeProblem: string | undefined;
  if (exists) {
    try {
      place = comparison.placeOf(repository);
    } catch (error) {
      if (!(error instanceof BrokenCopy)) throw error;
      placeProblem = error.message;
    }
    // Outro repositório: nem as entregas nem as execuções dele entram na conta, e os eventos nem são lidos.
    if (place !== undefined && !isSamePlace(place, here)) return undefined;
  }

  const { state, problem: unreadable } = viewRun(run);
  if (state === undefined ? noApproval(run) : state.ticket === undefined || state.status === 'cancelled') return undefined;
  const open = state?.status !== 'delivered';

  if (!exists) return open ? `aviso: não deu para comparar com a execução ${id}: o repositório dela não existe mais` : undefined;
  if (placeProblem !== undefined) {
    if (!open || (state !== undefined && state.base === undefined)) return undefined;
    return `aviso: não deu para comparar com a execução ${id}: ${oneLine(placeProblem)}`;
  }
  if (place === undefined) return undefined;
  if (state === undefined) return `aviso: não deu para comparar com a execução ${id}: ${oneLine(unreadable ?? '')}`;
  if (open) return openLine(ctx, run, state);
  return deliveredLine(ctx, run, place, state);
}

/** Uma execução que ainda não terminou: a versão mais nova do ticket dela, aprovada ou não, diz o que ela prevê. */
function openLine(ctx: Context, run: RunDir, state: RunState): string | undefined {
  const { planned, ticketPath } = ctx;
  const { id } = run;
  if (planned === undefined) return missingScope(ticketPath, id);
  const ticket = state.ticket;
  if (ticket === undefined) return undefined;
  const copy = readCopy(run, ticket);
  if (copy.state !== 'ok') return `aviso: não deu para comparar com a execução ${id}: ${oneLine(copyProblem(run, ticket, copy) ?? '')}`;
  const theirs = plannedFiles(copy.text);
  if (theirs === undefined) return missingScope(oneLine(ticket.source), id);
  const common = commonFiles(planned, theirs);
  if (common.length === 0) return undefined;
  return `aviso: a execução ${id} também mexe em ${someNames(common, 3)}, e ainda não terminou; a que for entregue depois pode dar conflito ou precisar de outra prova`;
}

/** Uma entrega que ainda não foi juntada. Quem a recusou, ou cuja branch sumiu, não conta. */
function deliveredLine(ctx: Context, run: RunDir, place: Place, state: RunState): string | undefined {
  const { comparison, start, planned, ticketPath } = ctx;
  const { id } = run;
  const delivery = state.delivery;
  if (delivery === undefined || reviewState(state.review) === 'refused') return undefined;
  if (!attempt(() => comparison.refsOf(place).has(`refs/heads/${delivery.branch}`))) return undefined;
  const joined = (): boolean | undefined => attempt(() => comparison.isJoined(id, delivery, place, start));

  if (planned === undefined) return joined() === false ? missingScope(ticketPath, id) : undefined;
  const common = attempt(() => commonFiles(planned, comparison.changedFiles(place, delivery)));
  if (common === undefined || common.length === 0 || joined() !== false) return undefined;
  return `aviso: a entrega ${oneLine(delivery.branch)}, da execução ${id}, já mexe em ${someNames(common, 3)} e ainda não foi juntada; este trabalho parte sem ela`;
}

/** A linha da base que andou, para o `status` de uma entrega e o `publish` dela. */
export function baseLine(moved: Moved, from: string, common: readonly string[]): string {
  const name = oneLine(shortName(from));
  if (moved.how === 'gone') return `atenção: a ${name}, de onde esta entrega partiu, não existe mais; não dá para saber se esta prova ainda vale`;
  if (moved.how === 'rewritten') return `atenção: a ${name} foi reescrita depois desta prova`;
  const andou = `atenção: a ${name} andou ${count(moved.commits ?? 0, 'commit', 'commits')} depois desta prova, `;
  return common.length === 0 ? `${andou}em outros arquivos` : `${andou}e mexeu em ${someNames(common, 3)}, que esta entrega também muda`;
}

/** Como provar de novo quando a base andou. Ela só some quando a branch de partida não existe mais. */
export function reproveLine(id: string, from: string): string {
  return `para provar na ${oneLine(shortName(from))} de hoje: ovenbird reprove ${id}`;
}

/** A linha da base que andou, para a lista de execuções: uma por entrega. */
export function baseWarning(id: string, moved: Moved, from: string): string {
  const name = oneLine(shortName(from));
  if (moved.how === 'gone') return `aviso: ${id}: a ${name}, de onde esta entrega partiu, não existe mais`;
  if (moved.how === 'rewritten') return `aviso: ${id}: a ${name} foi reescrita depois da prova desta entrega`;
  return `aviso: ${id}: a ${name} andou depois da prova desta entrega`;
}

/** Os avisos de uma entrega: a base que andou, e as outras entregas não juntadas que mexem nos mesmos arquivos. */
export function deliveryWarnings(id: string, repository: string, state: RunState): string[] {
  const delivery = unrefused(state);
  if (delivery === undefined) return [];
  const comparison = new Comparison();
  try {
    return onCopy((): string[] => {
      const here = comparison.placeOf(repository);
      if (comparison.branchTip(here, delivery) === undefined) return [];
      const moved = comparison.sinceProof(id, delivery, here);
      if (moved === 'joined') return [];
      const files = [...comparison.changedFiles(here, delivery)].sort((a, b) => a.localeCompare(b, 'pt-BR'));
      const tip = delivery.from === undefined ? undefined : comparison.refsOf(here).get(delivery.from);
      const start = tip === undefined ? undefined : { place: here, tip };
      const lines: string[] = [];
      if (moved !== undefined && delivery.from !== undefined) {
        const common = moved.how === 'ahead' && tip !== undefined ? commonFiles(files, comparison.changedFiles(here, { ...delivery, commit: tip })) : [];
        lines.push(baseLine(moved, delivery.from, common));
        if (moved.how !== 'gone') lines.push(reproveLine(id, delivery.from));
      }
      for (const run of (attempt(listRuns) ?? []).filter((run) => run.id !== id).sort(byId)) {
        const line = crossingLine(comparison, here, start, files, run);
        if (line !== undefined) lines.push(line);
      }
      return lines;
    });
  } catch (error) {
    if (!(error instanceof BrokenCopy)) throw error;
    return [`atenção: não deu para conferir se esta prova ainda vale: ${oneLine(error.message)}`];
  } finally {
    comparison.close();
  }
}

/** A linha de uma outra entrega não juntada que mexe nos mesmos arquivos desta. Nada, se não há o que dizer. */
function crossingLine(comparison: Comparison, here: Place, start: Target | undefined, files: readonly string[], run: RunDir): string | undefined {
  const { id } = run;
  const repository = repositoryOf(run);
  if (repository === undefined || !folderExists(repository)) return undefined;
  try {
    return onCopy((): string | undefined => {
      const place = comparison.placeOf(repository);
      if (!isSamePlace(place, here)) return undefined;
      const state = viewRun(run).state;
      const delivery = state === undefined ? undefined : unrefused(state);
      if (delivery === undefined) return undefined;
      const tip = comparison.branchTip(place, delivery);
      if (tip === undefined) return undefined;
      const common = commonFiles(files, comparison.changedFiles(place, delivery));
      if (common.length === 0) return undefined;
      if (comparison.isJoined(id, delivery, place, start)) return undefined;
      // A branch tem commit que a prova não alcança: só então o aviso pede para apagá-la depois de juntar.
      const extra = tip !== delivery.commit && !contains(place.repository, delivery.commit, tip);
      const drop = extra ? `; se ela já foi juntada, apague a branch: git -C ${shellWord(place.repository)} branch -D ${shellWord(delivery.branch)}` : '';
      return `atenção: a entrega ${oneLine(delivery.branch)}, da execução ${id}, também muda ${someNames(common, 3)}; depois de juntar uma, a prova da outra não vale mais${drop}`;
    });
  } catch (error) {
    if (!(error instanceof BrokenCopy)) throw error;
    const state = viewRun(run).state;
    if (state === undefined || unrefused(state) === undefined) return undefined;
    return `atenção: não deu para comparar com a entrega da execução ${id}: ${oneLine(error.message)}`;
  }
}

/** A linha de base que andou de cada entrega não juntada, para a lista de execuções. Uma só conta para todas. */
export function outdatedWarnings(views: readonly RunView[]): string[] {
  const comparison = new Comparison();
  try {
    const lines: string[] = [];
    for (const { run, state } of views) {
      const delivery = state === undefined ? undefined : unrefused(state);
      if (delivery === undefined || delivery.from === undefined) continue;
      const repository = repositoryOf(run);
      if (repository === undefined || !folderExists(repository)) continue;
      const moved = attempt(() => {
        const place = comparison.placeOf(repository);
        if (comparison.branchTip(place, delivery) === undefined) return undefined;
        return comparison.sinceProof(run.id, delivery, place);
      });
      if (moved === undefined || moved === 'joined') continue;
      lines.push(baseWarning(run.id, moved, delivery.from));
    }
    return lines;
  } finally {
    comparison.close();
  }
}
