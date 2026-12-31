import fs from 'node:fs';
import os from 'node:os';
import { type Contents, createBranch, createCommit, findMove, isSame, isTaken, type Move, shortName, tipOf } from './branch.ts';
import { readAttention } from './attention.ts';
import { commitMessage, conflictText, deliveryText, type Facts, toFacts } from './delivery.ts';
import { changedText } from './ending.ts';
import { oneLine, shellWord } from './errors.ts';
import { deliveryLanguage } from './habits.ts';
import { plannedBranch } from './planned.ts';
import { type Flow, own, type Project } from './flow.ts';
import type { Journal } from './journal.ts';
import { PROOF_DIR } from './paths.ts';
import { readNotices, toProofInfo, toReviewerInfo, toRuleReport } from './proof-report.ts';
import { pullText } from './pull-text.ts';
import { readChanged, readHabits, readTree } from './repository.ts';
import { pathText } from './short-path.ts';
import type { Action, Delivery, Moved, RunState } from './state.ts';
import type { RunDir } from './store.ts';
import type { Case, Promised, Ticket } from './ticket.ts';
import { sha256, shortId } from './text.ts';
import { saveVersion } from './versions.ts';
import { BrokenCopy, type Copy, filteredChanges, freeze, hasEntry, isWhole, lostIn, onCopy, treeOf } from './worktree.ts';

type DeliveryWork = { run: RunDir; flow: Flow; journal: Journal; project: Project; kind: Ticket['kind']; cases: Case[]; promise: Promised };

/** Entregar perderia algo, e tentar de novo não resolve. O texto já diz o que fazer. */
class Undeliverable extends Error {}

/** Cria a branch com exatamente o que foi provado. Tudo aqui é repetível: uma queda em qualquer ponto termina numa branch só. */
export function runDelivery(work: DeliveryWork, copy: Copy, state: RunState, { step, visit, interrupted }: Action & { do: 'run' }): void {
  const { run, journal } = work;
  const tree = onCopy(() => freeze(copy));
  journal.append({ type: 'step_started', step, visit, interrupted, tree });
  if (tree !== state.proof?.now?.tree) {
    journal.append({ type: 'failed', step, reason: 'changed_after_proof', detail: changedText(run.id) });
    return;
  }
  let result: Ended;
  try {
    result = onCopy(() => deliver(work, copy, state, tree, step));
  } catch (error) {
    if (!(error instanceof BrokenCopy) && !(error instanceof Undeliverable)) throw error;
    const detail = error instanceof BrokenCopy ? `${error.message}; quando resolver: ovenbird resume ${run.id}` : error.message;
    journal.append({ type: 'failed', step, reason: 'delivery_failed', detail });
    return;
  }
  journal.append({ type: 'step_finished', step, ...result });
}

type Ended = { verdict: 'done' | 'base_changed' | 'conflict'; summary: string; data?: { delivery: Delivery } | { base: string; tree: string } };
/** Quantas vezes a prova é refeita porque a base andou, em cada versão do ticket. Depois disso, a pessoa decide. */
const MAX_MOVES = 2;
/** Quantas vezes os testes do projeto são tentados num mesmo commit da base que não os roda. */
export const MAX_TRIES = 2;

function deliver({ run, flow, journal, project, kind, cases, promise }: DeliveryWork, copy: Copy, state: RunState, tree: string, step: string): Ended {
  const { repository } = project;
  const base = state.base!;
  const [filtered] = filteredChanges(copy, tree);
  if (filtered !== undefined) throw new Undeliverable(filteredText(run, repository, filtered));
  const facts = readFacts(run, flow, project, state, cases);
  const start = readTree(repository, base);
  const { commits, template } = readHabits(repository, base, start);
  const language = deliveryLanguage(promise, commits);
  const contents: Contents = { tree, parent: base, message: commitMessage(promise, facts, language) };
  // Uma tentativa que caiu pode ter chegado a criar a branch. Se ela é esta mesma entrega, está pronta.
  // Uma branch de uma entrega reaberta nunca é reaproveitada: é da entrega de antes.
  const ready = state.branches.find(({ branch, commit, reopened }) => reopened !== true && tipOf(repository, `refs/heads/${branch}`) === commit && isSame(repository, commit, contents));
  const commit = ready?.commit ?? createCommit(copy, repository, contents);
  const { tip, tree: merged, ...moved }: Partial<Move> = (state.from === undefined ? undefined : findMove(copy, repository, state.from, base, commit)) ?? {};
  // Uma branch que já nasceu é entregue como está, e uma base que sumiu não tem onde provar.
  const provesAgain = own(flow.steps, step)!.next.base_changed !== undefined && ready === undefined && tip !== undefined && state.asIs !== tree;
  if (provesAgain) {
    const name = shortName(state.from!);
    const blocked = blockedMove(copy, run.stage, name, { tip: tip!, conflicts: moved.conflicts, tree: merged }, state.broken?.base === tip && state.broken!.times >= MAX_TRIES);
    if (blocked !== undefined) return blocked;
    if (state.moves >= MAX_MOVES) return { verdict: 'conflict', summary: `a ${name} andou de novo depois de duas provas refeitas` };
    return { verdict: 'base_changed', summary: `a ${name} andou, e a prova roda de novo em ${shortId(tip!)}`, data: { base: tip!, tree: merged! } };
  }
  const wanted = plannedBranch({ run: run.id, kind, promise, ...(state.prefixes === undefined ? {} : { prefixes: state.prefixes }) });
  // Um nome que já foi de uma entrega reaberta não volta, nem se a pessoa apagou a branch: o `publish` acharia o PR antigo por ele.
  const past = new Set(state.branches.filter(({ reopened, abandoned }) => reopened === true || abandoned === true).map(({ branch }) => branch));
  let branch = ready?.branch ?? wanted;
  for (let n = 2; (ready === undefined && isTaken(repository, branch)) || past.has(branch); n++) branch = `${wanted}-${n}`;
  const files = readChanged(copy, project, base, tree, start);
  const made = {
    branch, commit, base,
    ...(state.from === undefined ? {} : { from: state.from }),
    ...(moved.how === undefined ? {} : { moved: moved as Moved }),
    attention: readAttention(files),
  };
  const isUsable = template !== undefined && 'text' in template;
  const pull = pullText({ promise, facts, language, delivery: made, files, rules: (facts.rules?.unmet ?? []).filter(({ unfound }) => unfound !== true), ...(isUsable ? { template: template.text } : {}) });
  const delivery: Delivery = {
    ...made, pull_text: sha256(pull.text), ...(isUsable ? { pending: pull.pending } : {}), ...(template === undefined || isUsable ? {} : { unused_template: template }),
  };
  // Os textos e o nome chegam ao disco antes da branch: ela nunca existe sem que alguém possa dizer o que é.
  saveVersion(run.delivery, deliveryText(promise, facts, delivery));
  saveVersion(run.pull, pull.text);
  const done: Ended = { verdict: 'done', summary: branch, data: { delivery } };
  if (ready !== undefined) return done;
  journal.append({ type: 'branching', step, branch, commit, base });
  createBranch(copy, repository, branch, commit, base);
  return done;
}

/**
 * O que impede juntar a mudança com a base de hoje, e o resultado que a execução dá. Nada, se pode seguir. Não escreve nada:
 * é a mesma conta para a entrega e para `reprove`.
 */
export function blockedMove(copy: Copy, stage: string, name: string, { tip, conflicts, tree: merged }: { tip: string; conflicts?: string[]; tree?: string }, broken = false): Ended | undefined {
  const ask = (summary: string): Ended => ({ verdict: 'conflict', summary });
  const repository = copy.repository;
  if (conflicts === undefined || merged === undefined && conflicts.length === 0) return ask(`não deu para conferir se a mudança entra em ${name}`);
  if (conflicts.length > 0) return ask(`a mudança dá conflito com ${name} em ${conflictText(conflicts)}`);
  if (merged === treeOf(repository, tip)) return ask(`a ${name} já tem esta mudança, e não sobrou nada para provar nela`);
  if (hasEntry(repository, tip, PROOF_DIR)) return ask(`a ${name} agora tem ${PROOF_DIR}, que é o lugar da prova`);
  if (!isWhole(copy, merged!)) return ask(`não deu para conferir se a mudança entra em ${name}: falta aqui o conteúdo de arquivos dela, num clone parcial`);
  if (broken) return ask(`os testes do projeto não rodam na ${name}, no commit ${shortId(tip)}`);
  const lost = lostIn(copy, tip, merged!, stage);
  if (lost.length > 0) return ask(`a mudança não entra inteira em ${name}: ela perderia ${conflictText(lost)}`);
  return undefined;
}

function filteredText(run: RunDir, repository: string, { file, filter }: { file: string; filter: string }): string {
  return `${oneLine(file)} passa pelo filtro ${oneLine(filter)} do git, e o conteúdo dele iria cru para o commit; para ficar com a mudança: ovenbird cancel ${run.id}, `
    + `depois git -C ${shellWord(repository)} apply ${shellWord(run.changes)}, e só então git add e git commit; não use apply com --index nem --cached, que gravariam o conteúdo sem o filtro`;
}

/** O que a execução sabe da mudança, sem nenhuma pasta desta máquina. */
export function readFacts(run: RunDir, flow: Flow, project: Project, state: RunState, cases: Case[]): Facts {
  const reviewer = toReviewerInfo(flow, state);
  const rules = toRuleReport(flow, state);
  const path = pathText(state);
  const hidden = ([[run.dir, '<execução>'], [project.repository, '<repositório>'], [os.homedir(), '~']] as const)
    .flatMap(([dir, name]) => [[dir, name], [realPath(dir), name]] as const).filter(([dir]) => dir.length > 1);
  return toFacts({
    run: run.id, flow, project, state, cases, proof: toProofInfo(run, flow, state, cases) ?? { notices: [] }, notices: readNotices(state, cases), ...(rules === undefined ? {} : { rules }), ...(reviewer === undefined ? {} : { reviewer }), ...(path === undefined ? {} : { path }),
  }, hidden);
}

/** A mesma pasta sem links, como um programa a escreveria. */
function realPath(dir: string): string {
  try {
    return fs.realpathSync(dir);
  } catch {
    return dir;
  }
}
