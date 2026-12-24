import { randomInt } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { oneLine } from './errors.ts';
import type { Flow, Project } from './flow.ts';
import { isConducted } from './lock.ts';
import { parseJournal } from './journal.ts';
import { computeState, type RunState } from './state.ts';
import { readIfThere } from './versions.ts';

const ID = /^[a-z0-9]{6}$/;

/** A pasta de uma execução e onde fica cada coisa dentro dela. */
export type RunDir = ReturnType<typeof runDir>;

export function runDir(dir: string) {
  return {
    id: path.basename(dir),
    dir,
    flowDir: path.join(dir, 'flow'),
    project: path.join(dir, 'project.json'),
    ticket: path.join(dir, 'ticket.md'),
    /** A versão 1 é o próprio `ticket.md`, como em toda execução; as seguintes têm arquivo próprio. */
    ticketVersion: (version: number) => path.join(dir, version === 1 ? 'ticket.md' : `ticket-${version}.md`),
    events: path.join(dir, 'events.jsonl'),
    lock: path.join(dir, 'lock'),
    /** Pedido de cancelamento: existe quando alguém pediu e o condutor precisa atender. */
    cancel: path.join(dir, 'cancel'),
    logs: path.join(dir, 'logs'),
    log: (seq: number, step: string) =>
      path.join(dir, 'logs', `${seq}-${step.replace(/[^\p{L}\p{N}._-]/gu, '_').slice(0, 60)}.log`),
  };
}

export function runsRoot(): string {
  return path.join(os.homedir(), '.local', 'state', 'ovenbird', 'runs');
}

export function findRun(id: string): RunDir | undefined {
  if (!ID.test(id)) return undefined;
  const dir = path.join(runsRoot(), id);
  return fs.existsSync(dir) ? runDir(dir) : undefined;
}

export function listRuns(): RunDir[] {
  const root = runsRoot();
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root).filter((name) => ID.test(name)).map((name) => runDir(path.join(root, name)));
}

/** Monta a pasta fora da lista. Ela só aparece para o `status` em `publishRun`, já com a trava presa. */
export function draftRun(): RunDir {
  const root = runsRoot();
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  const run = runDir(fs.mkdtempSync(path.join(root, '.new-')));
  fs.mkdirSync(run.logs);
  return run;
}

export function publishRun(draft: RunDir): RunDir {
  for (;;) {
    const id = Array.from({ length: 6 }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[randomInt(36)]).join('');
    const dir = path.join(runsRoot(), id);
    try {
      fs.renameSync(draft.dir, dir);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'ENOTEMPTY' || code === 'EEXIST') continue;
      throw error;
    }
    return runDir(dir);
  }
}

/** Garante que a pasta da execução, com este nome, sobrevive a uma queda de energia. */
export function syncRun(run: RunDir): void {
  for (const dir of [run.dir, path.dirname(run.dir)]) {
    const fd = fs.openSync(dir, 'r');
    try {
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
  }
}

export function readProject(run: RunDir): Project {
  return JSON.parse(fs.readFileSync(run.project, 'utf8')) as Project;
}

export function readFlow(run: RunDir): Flow {
  const file = path.join(run.flowDir, path.basename(readProject(run).flow));
  return JSON.parse(fs.readFileSync(file, 'utf8')) as Flow;
}

/** Título da versão atual do ticket. Sem a cópia dela, vale o da primeira: serve para reconhecer a execução. */
export function currentTitle(run: RunDir, { ticket }: RunState): string {
  if (ticket === undefined) return ticketTitle(fs.readFileSync(run.ticket, 'utf8'));
  return titleIfThere(run.ticketVersion(ticket.version)) ?? titleIfThere(run.ticket) ?? '(ticket sem cópia)';
}

/** Um título que não dá para ler não pode impedir de ver nem de cancelar a execução. */
function titleIfThere(file: string): string | undefined {
  try {
    const text = readIfThere(file);
    return text === undefined ? undefined : ticketTitle(text);
  } catch {
    return undefined;
  }
}

export function ticketTitle(ticket: string): string {
  const lines = ticket.split('\n').map((line) => line.trim()).filter((line) => line !== '');
  const line = lines.find((l) => /^#+\s+\S/.test(l)) ?? lines[0] ?? '';
  return oneLine(line.replace(/^#+\s+/, '')).slice(0, 200);
}

export type RunView = {
  run: RunDir;
  title: string;
  flow?: Flow;
  /** Ausente quando os arquivos da execução não podem ser lidos. */
  state?: RunState;
  problem?: string;
};

/** Estado atual da execução, só com leitura. */
export function viewRun(run: RunDir): RunView {
  let title = '';
  try {
    title = titleIfThere(run.ticket) ?? '';
    const flow = readFlow(run);
    const state = currentState(() => isConducted(run.lock), () => readState(run, flow));
    return { run, title: currentTitle(run, state), flow, state };
  } catch (error) {
    // Uma execução com arquivos estragados não pode esconder as outras do `status`.
    return { run, title, problem: (error as Error).message };
  }
}

function readState(run: RunDir, flow: Flow): RunState {
  return computeState(flow, parseJournal(fs.readFileSync(run.events)).events);
}

/**
 * Uma execução `running` sem condutor foi interrompida. Como a leitura dos eventos e a da trava
 * são dois instantes, só vale quando nada mudou entre duas leituras seguidas.
 */
export function currentState(isConducted: () => boolean, read: () => RunState): RunState {
  let lastSeq = -1;
  for (;;) {
    const conducted = isConducted();
    const state = read();
    if (state.status !== 'running' || conducted) return state;
    if (state.lastSeq === lastSeq) return { ...state, status: 'failed', reason: 'interrupted', detail: 'o condutor morreu' };
    lastSeq = state.lastSeq;
  }
}
