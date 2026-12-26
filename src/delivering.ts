import { type Contents, createBranch, createCommit, isSame, isTaken, tipOf } from './branch.ts';
import { branchName, commitMessage } from './delivery.ts';
import { changedText } from './ending.ts';
import type { Project } from './flow.ts';
import type { Journal } from './journal.ts';
import type { Action, Announced, Delivery, RunState } from './state.ts';
import type { RunDir } from './store.ts';
import type { Promised } from './ticket.ts';
import { BrokenCopy, type Copy, freeze, onCopy } from './worktree.ts';

type DeliveryWork = { run: RunDir; journal: Journal; project: Project; promise: Promised };

/** Cria a branch com exatamente o que foi provado. Tudo aqui é repetível: uma queda em qualquer ponto termina numa branch só. */
export function runDelivery(work: DeliveryWork, copy: Copy, state: RunState, { step, visit, interrupted }: Action & { do: 'run' }): void {
  const { run, journal } = work;
  const tree = onCopy(() => freeze(copy));
  journal.append({ type: 'step_started', step, visit, interrupted, tree });
  if (tree !== state.proof?.now?.tree) {
    journal.append({ type: 'failed', step, reason: 'changed_after_proof', detail: changedText(run.id) });
    return;
  }
  let made: Announced;
  try {
    made = onCopy(() => deliver(work, copy, state, tree, step));
  } catch (error) {
    if (!(error instanceof BrokenCopy)) throw error;
    journal.append({ type: 'failed', step, reason: 'delivery_failed', detail: `${error.message}; quando resolver: ovenbird resume ${run.id}` });
    return;
  }
  const delivery: Delivery = { ...made, ...(state.from === undefined ? {} : { from: state.from }) };
  journal.append({ type: 'step_finished', step, verdict: 'done', summary: made.branch, data: { delivery } });
}

function deliver({ run, journal, project: { repository }, promise }: DeliveryWork, copy: Copy, state: RunState, tree: string, step: string): Announced {
  const base = state.base!;
  const contents: Contents = { tree, parent: base, message: commitMessage(promise, run.id) };
  // Uma tentativa que caiu pode ter chegado a criar a branch. Se ela é esta mesma entrega, está pronta.
  const ready = state.branches.find(({ branch, commit }) => tipOf(repository, `refs/heads/${branch}`) === commit && isSame(repository, commit, contents));
  if (ready !== undefined) return ready;
  const wanted = branchName(run.id, promise.title);
  let branch = wanted;
  for (let n = 2; isTaken(repository, branch); n++) branch = `${wanted}-${n}`;
  const commit = createCommit(copy, repository, contents);
  journal.append({ type: 'branching', step, branch, commit, base });
  createBranch(copy, repository, branch, commit, base);
  return { branch, commit, base };
}
