import path from 'node:path';
import { type Flow, isApproving, own, type Project, type ProveStep, proveStep, ticketChanges, timeoutSeconds } from './flow.ts';
import { shortName } from './branch.ts';
import { shortId } from './system/index.ts';
import type { Journal } from './journal.ts';
import type { Report } from './junit.ts';
import { failsWhole, judgeCheck, judgeNew, judgeOld } from './proof.ts';
import type { CheckResult, NewResult } from './results.ts';
import { alteredFile, type Bench, Cancelled, readBaseline, runBaseline, runCases, runCheck } from './prover.ts';
import { failingDetail } from './proof-report.ts';
import { type Action, CHECKS_FAILING, type RunState } from './state.ts';
import type { RunDir } from './store.ts';
import { judgeChange } from './short-path.ts';
import { readChanged } from './repository.ts';
import type { Scope, Ticket } from './ticket.ts';
import { baseTree, type Copy, freeze, onCopy, openStore, treeOf } from './worktree.ts';

export type ProofWork = { run: RunDir; flow: Flow; journal: Journal; project: Project; approved: Ticket; scope?: Scope };

/** A prova roda sempre com o prazo do passo que julga o código novo, também antes de ele existir. */
function openBench({ run, flow, project }: ProofWork, step = own(flow.steps, proveStep(flow, 'new')!) as ProveStep): Bench {
  return { run, project, store: onCopy(() => openStore(run, project)), seconds: timeoutSeconds(step) };
}

/** A base ainda falta: a conta que decide se `prepareBaseline` roda antes do próximo passo. */
function canStopAt(work: ProofWork, state: RunState): boolean {
  // Só antes do primeiro agente, e uma vez: depois a pessoa já sabe, ou o trabalho já foi pago.
  return state.toldFailing !== true && ![...state.visits.keys()].some((name) => own(work.flow.steps, name)?.kind === 'agent');
}

/** Os testes da base precisam rodar antes do próximo passo: ou nunca rodaram, ou a evidência sumiu, ou falhou sem aviso. */
export function needsBaseline(work: ProofWork, state: RunState): boolean {
  // Uma execução de antes desta parada pode ter a base gravada sem ninguém ter sido avisado.
  const isUntold = canStopAt(work, state) && state.baseline?.checks.some(failsWhole) === true;
  return isUntold || state.baseline === undefined || readBaseline(work.run, state.baseline) === undefined;
}

/**
 * Antes do primeiro agente de cada versão do ticket, roda os testes que o projeto já tem no código de partida: um erro
 * de configuração aparece antes de gastar, e um item que falha inteiro para a execução uma vez. Quem decide se roda é `needsBaseline`.
 */
export async function prepareBaseline(work: ProofWork, state: RunState, step: string): Promise<void> {
  const { run, journal, project } = work;
  const canStop = canStopAt(work, state);
  const seq = journal.events.length + 1;
  let checks: Awaited<ReturnType<typeof runBaseline>>;
  try {
    checks = await runBaseline(openBench(work), onCopy(() => treeOf(project.repository, state.base!)), seq);
  } catch (error) {
    if (error instanceof Cancelled) return;
    throw error;
  }
  if ('problem' in checks) {
    const detail = state.before === undefined ? `${checks.problem}; se o conserto é fora do projeto, faça e use ovenbird resume ${run.id}; se é em checks, cancele, corrija o projeto e rode outra vez`
      : `${checks.problem}, no commit ${shortId(state.base!)}, o último de ${shortName(state.from!)}; a mudança provada voltou para a base anterior; conserte e use ovenbird resume ${run.id}, que tenta a entrega outra vez`;
    journal.append({ type: 'failed', step, reason: 'checks_broken', detail });
    return;
  }
  const failing = canStop ? checks.filter(failsWhole) : [];
  if (failing.length > 0) {
    journal.append({ type: 'failed', step, reason: CHECKS_FAILING, detail: failingDetail(failing, run.id) });
    return;
  }
  journal.append({ type: 'baseline', checks, evidence: path.relative(run.dir, run.evidence(seq)) });
}

/** Roda a prova num dos dois códigos e grava o veredito. Cancelada no meio, não grava nada. */
export async function runProof(work: ProofWork, copy: Copy | undefined, state: RunState, step: ProveStep, action: Action & { do: 'run' }): Promise<void> {
  const { run, journal } = work;
  const proof = state.proof?.proof;
  const altered = proof === undefined ? undefined : alteredFile(run.proof(proof.number), proof.files);
  if (altered !== undefined) {
    journal.append({ type: 'failed', step: action.step, reason: 'proof_altered', detail: `${altered}; restaure o arquivo e use ovenbird resume ${run.id}` });
    return;
  }
  try {
    await (step.prove === 'old' ? proveOld(work, copy, state, step, action) : proveNew(work, copy!, state, step, action));
  } catch (error) {
    if (!(error instanceof Cancelled)) throw error;
  }
}

async function proveOld(work: ProofWork, copy: Copy | undefined, state: RunState, step: ProveStep, { step: name, visit, interrupted }: Action & { do: 'run' }): Promise<void> {
  const { run, flow, journal, project, approved } = work;
  const { seq } = journal.append({ type: 'step_started', step: name, visit, interrupted });
  const proof = state.proof?.proof;
  if (proof === undefined) {
    journal.append({ type: 'step_finished', step: name, verdict: 'broken_proof', summary: 'ninguém escreveu a prova ainda' });
    return;
  }
  const { problems = [] } = proof;
  const tree = onCopy(() => treeOf(project.repository, state.base!));
  const cases = problems.length > 0 ? [] : await runCases(openBench(work, step), { side: 'old', tree, proof, dir: run.proof(proof.number), ticket: approved, seq });
  // Uma prova refeita pode encontrar o código que o implementador já escreveu: ele é julgado sem ser refeito.
  const hasCode = copy !== undefined && onCopy(() => freeze(copy) !== baseTree(copy));
  const change = Object.values(flow.steps).flatMap((other) => ticketChanges(flow, other)).find((answer) => !isApproving(answer));
  journal.append({
    type: 'step_finished', step: name, ...judgeOld(approved.cases, cases, problems, hasCode, change),
    data: { side: 'old', proof: proof.number, cases, ...(problems.length > 0 ? {} : { evidence: path.relative(run.dir, run.evidence(seq)) }) },
  });
}

async function proveNew(work: ProofWork, copy: Copy, state: RunState, step: ProveStep, { step: name, visit, interrupted }: Action & { do: 'run' }): Promise<void> {
  const { run, journal, approved, project, scope } = work;
  const undone: string[] = [];
  const tree = onCopy(() => freeze(copy, (names) => undone.push(...names)));
  const { seq } = journal.append({ type: 'step_started', step: name, visit, interrupted, tree });
  const proof = state.proof!.proof;
  const bench = openBench(work, step);
  let result: NewResult = { side: 'new', proof: proof.number, cases: [], checks: [], why: 'unchanged' };
  if (tree !== onCopy(() => baseTree(copy))) {
    const cases = await runCases(bench, { side: 'new', tree, proof, dir: run.proof(proof.number), ticket: approved, seq });
    result = { side: 'new', proof: proof.number, cases, checks: await compareChecks(bench, state, tree, seq), evidence: path.relative(run.dir, run.evidence(seq)) };
  }
  // Quem diz se a mudança passou do previsto é o que há nela, e não um modelo.
  // Fora do curto, só interessa se um risco apareceu com uma prova que ainda é a dele.
  const isJudged = state.path === 'short' || state.proof!.short === true;
  const judged = !isJudged || scope === undefined ? { widened: [], risks: [] } : judgeChange(scope, onCopy(() => readChanged(copy, project, state.base!, tree)));
  const widened = state.path === 'short' ? judged.widened : judged.risks;
  const risky = judged.risks.length > 0;
  journal.append({
    type: 'step_finished', step: name, ...judgeNew(result),
    data: { ...result, ...(undone.length === 0 ? {} : { undone }), ...(widened.length === 0 ? {} : { widened }), ...(risky ? { risky } : {}) },
  });
}

async function compareChecks(bench: Bench, state: RunState, tree: string, seq: number): Promise<CheckResult[]> {
  const known: (Report | undefined)[] = readBaseline(bench.run, state.baseline!)!;
  const results: CheckResult[] = [];
  for (const [i, check] of bench.project.checks!.entries()) {
    results.push(judgeCheck(state.baseline!.checks[i]!, known[i], await runCheck(bench, check, i, tree, seq)));
  }
  return results;
}
