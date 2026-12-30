import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { TicketState } from './state.ts';
import type { RunDir } from './store.ts';

export function sha256(text: string | Buffer): string {
  return createHash('sha256').update(text).digest('hex');
}

/** O que está na cópia de uma versão: o texto que foi conferido, ou o motivo de ela não valer mais. */
export type Copy = { state: 'ok'; text: string } | { state: 'altered' | 'missing' };

/** Lê a cópia da versão atual e confere com o resumo gravado no evento que a citou. */
export function readCopy(run: RunDir, ticket: TicketState): Copy {
  let text: string | undefined;
  try {
    text = readIfThere(run.ticketVersion(ticket.version));
  } catch {
    return { state: 'altered' };
  }
  if (text === undefined) return { state: 'missing' };
  return sha256(text) === ticket.sha256 ? { state: 'ok', text } : { state: 'altered' };
}

/** Diz, para uma pessoa, o que há de errado com a cópia da versão atual. */
export function copyProblem(run: RunDir, ticket: TicketState, copy: Copy): string | undefined {
  if (copy.state === 'ok') return undefined;
  const what = copy.state === 'missing' ? 'sumiu' : 'foi alterada';
  return `a cópia da versão ${ticket.version} do ticket ${what}: ${run.ticketVersion(ticket.version)}`;
}

/** Linhas em que o TLC anota o andamento, antes da primeira seção. Mudar uma delas não muda o que se espera. */
const PROGRESS = /^\*\*(Approved|Review|Fix pass|Break the plan)(\*\*:|:\*\*)/;

function withoutProgress(text: string): string {
  const lines = text.split('\n');
  const body = lines.findIndex((line) => line.startsWith('## '));
  return lines.filter((line, index) => (body !== -1 && index >= body) || !PROGRESS.test(line)).join('\n');
}

/** O original ainda diz o mesmo que a versão atual? Sem a cópia dela, só um texto idêntico conta como igual. */
export function isSameTicket(original: string, ticket: TicketState, copy: Copy): boolean {
  if (sha256(original) === ticket.sha256) return true;
  return copy.state === 'ok' && withoutProgress(original) === withoutProgress(copy.text);
}

export type SourceState = 'same' | 'changed' | 'missing';

/** Compara o original com a versão atual só para avisar: um arquivo que não dá para ler conta como ausente. */
export function sourceState(ticket: TicketState, copy: Copy): SourceState {
  let original: string | undefined;
  try {
    original = readIfThere(ticket.source);
  } catch {
    return 'missing';
  }
  if (original === undefined) return 'missing';
  return isSameTicket(original, ticket, copy) ? 'same' : 'changed';
}

/** Uma pasta ou um cano no lugar do arquivo conta como ausente: ler um cano ficaria esperando para sempre. */
export function readIfThere(file: string): string | undefined {
  try {
    if (!fs.statSync(file).isFile()) return undefined;
    return fs.readFileSync(file, 'utf8');
  } catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '')) return undefined;
    throw error;
  }
}

/** Só volta depois que o texto está em disco com este nome. Quem chama tem a trava da execução. */
export function saveVersion(file: string, text: string | Buffer): void {
  const draft = `${file}.new`;
  const fd = fs.openSync(draft, 'w');
  try {
    fs.writeFileSync(fd, text);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(draft, file);
  const dir = fs.openSync(path.dirname(file), 'r');
  try {
    fs.fsyncSync(dir);
  } finally {
    fs.closeSync(dir);
  }
}
