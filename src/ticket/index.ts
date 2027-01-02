/** A porta do módulo `ticket`: só o que os outros módulos usam. */
export { Blocked, checkTicket, checkUnwritten } from './check.ts';
export { type Planned, plannedBranch } from './planned.ts';
export { isDependency, isDocs, judgeChange, LOCKED, pathText, type Suggestion, suggestionLine, suggestPath } from './short-path.ts';
export { type After, type Case, OUTSIDE, type Promised, readTicket, RISK_NAMES, type Scope, type Ticket } from './ticket.ts';
