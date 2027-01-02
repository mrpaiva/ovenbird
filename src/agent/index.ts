/** A porta do módulo `agent`: só o que os outros módulos usam. */
export { measure, runAgent } from './agent.ts';
export { type Advice, ADVICE_REASONS, type Draft, toAdvice, type WrongFix } from './answers.ts';
export { defaultLogin, PROGRAM_GONE, programBox } from './claude-box.ts';
export { agentArgs, type AgentOutcome, callProgram, type Finished, readOutcome, type Worker } from './claude.ts';
export { checkMachine, findMissing, findProgram } from './preflight.ts';
export { checkWorker, cloudWarnings, opencodeModels, usesOpencode } from './programs.ts';
export { asData, BOX_LIMITS } from './prompt.ts';
export { BrokenRoles, loadRoles, readRole, type RoleFiles, saveRoles } from './roles.ts';
