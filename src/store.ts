import { randomInt } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { oneLine } from './errors.ts';
import type { Flow, Project } from './flow.ts';
import { isLocked } from './lock.ts';
import { parseJournal, UnreadableJournal } from './journal.ts';
import { computeState, type RunState } from './state.ts';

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
    syncDir(dir);
    syncDir(runsRoot());
    return runDir(dir);
  }
}

function syncDir(dir: string): void {
  const fd = fs.openSync(dir, 'r');
  try {
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

export function readProject(run: RunDir): Project {
  return JSON.parse(fs.readFileSync(run.project, 'utf8')) as Project;
}

export function readFlow(run: RunDir): Flow {
  const file = path.join(run.flowDir, path.basename(readProject(run).flow));
  return JSON.parse(fs.readFileSync(file, 'utf8')) as Flow;
}

export function readTitle(run: RunDir): string {
  return ticketTitle(fs.readFileSync(run.ticket, 'utf8'));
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
    title = readTitle(run);
    const flow = readFlow(run);
    return { run, title, flow, state: currentState(run, flow) };
  } catch (error) {
    if (error instanceof UnreadableJournal || error instanceof SyntaxError || 'code' in (error as object)) {
      return { run, title, problem: (error as Error).message };
    }
    throw error;
  }
}

/**
 * Uma execução `running` sem dono da trava foi interrompida. Como a leitura dos eventos e a da trava
 * são dois instantes, só vale quando nada mudou entre duas leituras seguidas.
 */
function currentState(run: RunDir, flow: Flow): RunState {
  let lastSeq = -1;
  for (;;) {
    const locked = isLocked(run.lock);
    const state = computeState(flow, parseJournal(fs.readFileSync(run.events)).events);
    if (state.status !== 'running' || locked) return state;
    if (state.lastSeq === lastSeq) return { ...state, status: 'failed', reason: 'interrupted', detail: 'o condutor morreu' };
    lastSeq = state.lastSeq;
  }
}
