/** A porta do módulo `parallel`: só o que os outros módulos usam. */
export { checkAfter, type Dependency, dependencyLines, describeAfter, findAfter, keyOf, namesToCome, pendingNames, waitsOn } from './after.ts';
export { type Awaited, awaitedNow, namesOf, releasedNow, type WaitFor, waitForOthers, type WaitOutcome } from './dependency.ts';
export { briefOthers, judgePointed, type OtherRun, type Pointed } from './others.ts';
export { deliveryWarnings, outdatedWarnings, overlapWarnings } from './overlap.ts';
export { planReopening } from './reprove.ts';
