/** A porta do módulo `run`: só o que os outros módulos usam. */
export {
  ACCEPT, type AgentStep, approvalStep, APPROVED, APPROVED_SHORT, AS_IS, type Check, checkFields, checkFlow, checkProject, declaredVerdicts, deliverStep,
  type Fields, type Flow, hasProof, isApproval, isApproving, isDeliver, isInside, isProve, isRecord, isTerminal, needsCopy, offersShort, own, type PersonStep,
  type Project, type ProjectCheck, proveStep, type ProveStep, reach, type Side, type Step, type Terminal, text, ticketChanges, timeoutSeconds, version,
} from './flow.ts';
export {
  type CaseRecord, type Compared, type Conversation, type EventBody, Journal, parseLines, type Pause, PAUSES, type PointingRole, type Prepared,
  type RunEvent, type Slot, type TicketVersion, type Usage, type WaitsOn, UnreadableJournal, appendEvent,
} from './journal.ts';
export { activeStop, isPlanLimit, isRetry, limitWarnings, type PlanStop, quotaStop, type QuotaStop, readPlanFacts, readQuotaFacts } from './plan-limit.ts';
export {
  type BaselineCheck, type CaseProgram, type CaseResult, type CheckResult, type Comparison, type Finding, type GivenFinding, type Guard, type Kept,
  type NewResult, type Outcome, type Pending, type PlanRule, type Prefixes, type Proof, type ReviewedRule, type ReviewResult,
} from './results.ts';
export {
  AGENT_VERDICTS, ASKING, balance, checkRoles, checkRuntime, grantedLimits, type Limits, limitText, type Role, roleRuntime, type RoleRuntime, rolesInUse,
  type RuntimePlan, STOP_REASONS, type StopReason,
} from './runtime.ts';
export { aliveSlots, type Machine, type Queue, queueOf, queueText, readMachine, requireMachine, takeSlot, takeStepSlot } from './slots.ts';
export {
  type Action, type Answer, type Attempt, type Attention, CHECKS_FAILING, computeState, type Decision, type Delivery, FLOW_START, FORBIDDEN_NOTES,
  type Halt, type HaltInfo, hasDefect, isAwaiting, type Item, type Moved, nextAction, owesWait, type PathChoice, type Plan, type ProofState, type Result,
  type Review, reviewState, type ReviewState, type RunState, type Share, stalledTree, startsOver, type Stop, type TalkPiece, type TicketState, toHalt,
  triedOf, visitsLeft,
} from './state.ts';
export {
  currentTitle, diedAt, draftDir, draftRun, findRun, isExample, isId, keepEvents, lastWrite, listRuns, markAlive, publishDir, publishRun, readEvents,
  readFlow, readProject, readRuntime, readSettled, type RunDir, runDir, runsRoot, type RunView, syncDir, syncRun, ticketTitle, viewRun,
} from './store.ts';
export { duration, joinItems, measureTimes, timeLines, type Times } from './times.ts';
export { copyProblem, isSameTicket, readCopy, readIfThere, saveVersion, type SourceState, sourceState } from './versions.ts';
