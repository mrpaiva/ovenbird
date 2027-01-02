/** A porta do módulo `preparation`: só o que os outros módulos usam. */
export { currentCommit, findCase } from './cases.ts';
export { findConfigured, findProject, setup } from './configured.ts';
export { draftTicket, readPrepared } from './drafting.ts';
export { checkRoot, copyFlow, findStart, loadFlow, loadNextVersion, loadRequest, parse, readProjectFile, readTicketFile, readText, type Request, suggest } from './intake.ts';
