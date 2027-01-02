/** A porta do módulo `system`: só o que os outros módulos usam. */
export { BadUsage, hidePath, mentions, oneLine, plain, Refused, shellWord } from './errors.ts';
export { launchConductor } from './launch.ts';
export { acquireIdle, acquireLock, isConducted, isHeldUnseen, isLocked, killOrphans, LOCK_FD, waitForLock } from './lock.ts';
export { openLog } from './log.ts';
export { bwrapProblem, checkIsolation, freeBytes, freeSpaceProblem, runInBox } from './machine.ts';
export { ENDING, notify } from './notify.ts';
export { configRoot, EXAMPLE_DIR, homeDir, NODE_FILE, PROOF_DIR, ROLES_DIR, stateRoot } from './paths.ts';
export { calledAt, closeInherited, isBoxed } from './process.ts';
export { CHECK_EVERY_MS, type Outcome, runScript } from './runner.ts';
export {
  type Box, BRIDGE_COMMAND, closedBox, commandBox, findOnPath, HOME, type Mounted, openBox, opencodeBox, RELAY_COMMAND, relayArgs, WORK, workArgs,
  writeBoxFiles,
} from './sandbox.ts';
export { CUT, joinSome, type Language, normalize, sha256, shorten, shortId } from './text.ts';
