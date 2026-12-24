import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { TicketState } from './state.ts';
import type { RunDir } from './store.ts';

export function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

/** O que está na cópia de uma versão: o texto que foi conferido, ou o motivo de ela não valer mais. */
export type Copy = { state: 'ok'; text: string } | { state: 'altered' | 'missing' };

/** Lê a cópia da versão atual e confere com o resumo gravado no evento que a citou. */
export function readCopy(run: RunDir, ticket: TicketState): Copy {
  const text = readIfThere(run.ticketVersion(ticket.version));
  if (text === undefined) return { state: 'missing' };
  return sha256(text) === ticket.sha256 ? { state: 'ok', text } : { state: 'altered' };
}

/** Diz, para uma pessoa, o que há de errado com a cópia da versão atual. */
export function copyProblem(run: RunDir, ticket: TicketState, copy: Copy): string | undefined {
  if (copy.state === 'ok') return undefined;
  const what = copy.state === 'missing' ? 'sumiu' : 'foi alterada';
  return `a cópia da versão ${ticket.version} do ticket ${what}: ${run.ticketVersion(ticket.version)}`;
}

export function readIfThere(file: string): string | undefined {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

/** Só volta depois que o texto está em disco com este nome. Quem chama tem a trava da execução. */
export function saveVersion(file: string, text: string): void {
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
