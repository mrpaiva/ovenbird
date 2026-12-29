// O aviso de quem mexe nos mesmos arquivos. Lê o git e as execuções; não grava nada nelas nem no repositório da pessoa.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { contains, tipOf, tryMerge } from './branch.ts';
import { oneLine } from './errors.ts';
import { approvalStep } from './flow.ts';
import type { Request } from './intake.ts';
import { someNames } from './proof.ts';
import { originSlug } from './publishing.ts';
import { type Delivery, type RunState, reviewState } from './state.ts';
import { listRuns, readFlow, readProject, type RunDir, viewRun } from './store.ts';
import { readTicket } from './ticket.ts';
import { copyProblem, readCopy } from './versions.ts';
import { BrokenCopy, findCommonDir, git, gitList, NO_NETWORK, onCopy, type Store, toText, treeOf } from './worktree.ts';

/** Um lugar do git: a pasta do repositório, a pasta do git que ele compartilha, e o `origin` no GitHub, se há. */
export type Place = { repository: string; common: string; slug?: string };
/** Uma ponta de branch num lugar: o commit de onde a conta parte. */
type Target = { place: Place; tip: string };
type Context = { comparison: Comparison; here: Place; start?: Target; planned?: string[]; ticketPath: string };

/** Uma leitura que o git não consegue fazer deixa de contar, sem derrubar o comando. Outros erros seguem. */
function attempt<T>(work: () => T): T | undefined {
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

/** O que já foi lido do git nesta conta. Cada leitura acontece uma vez por repositório, para a conta não custar por entrega. */
class Comparison {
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

const byId = (a: RunDir, b: RunDir): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Os avisos de outras execuções e entregas do mesmo repositório que mexem nos arquivos previstos. Só num fluxo que aprova o ticket. */
export function overlapWarnings({ project, ticket, version, base }: Pick<Request, 'project' | 'ticket' | 'version' | 'base'>, ticketPath: string): string[] {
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
    return (attempt(listRuns) ?? []).sort(byId).flatMap((run) => runLine(ctx, run) ?? []);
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

function folderExists(dir: string): boolean {
  try {
    return fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory() === true;
  } catch {
    return false;
  }
}

function repositoryOf(run: RunDir): string | undefined {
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
