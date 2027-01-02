import { branchName } from '../repository/index.ts';
import type { Prefixes } from '../run/index.ts';
import type { Promised, Ticket } from './ticket.ts';

/** O que a entrega vai ser: só num fluxo que cria uma branch. */
export type Planned = { run: string; kind: Ticket['kind']; promise: Promised; prefixes?: Prefixes };

export function plannedBranch({ run, kind, promise, prefixes }: Planned): string {
  const prefix = prefixes?.[kind];
  return branchName(run, promise.title, { ...(prefix === undefined ? {} : { prefix }), ...(promise.branch === undefined ? {} : { name: promise.branch }) });
}
