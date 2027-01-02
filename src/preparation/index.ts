/** A porta do módulo `preparation`: só o que os outros módulos usam. */
export { currentCommit, findCase } from './cases.ts';
export { findProject, setup } from './configured.ts';
export { draftTicket, readPrepared } from './drafting.ts';
export { copyFlow, loadFlow, loadNextVersion, loadRequest, type Request, suggest } from './intake.ts';
