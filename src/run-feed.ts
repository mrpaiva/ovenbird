// O leitor do painel: lê do disco a execução que recebe como argumento e escreve o cabeçalho dela, os passos, o que o ticket diz e o que
// cada prova viu numa linha JSON, com o que `src/panel.ts` decide. Só lê: não grava nada, e não importa o que grava (`src/control.ts`, `src/launch.ts` e
// `src/cli.ts`).
import fs from 'node:fs';
import { write } from './follow.ts';
import { oneLine } from './errors.ts';
import type { RunEvent } from './journal.ts';
import { type PanelProblem, type RunPanel, panel } from './panel.ts';
import { readMachine } from './slots.ts';
import { findRun, listRuns, readEvents, type RunDir, viewRun } from './store.ts';
import type { RunState } from './state.ts';
import { look, workOf } from './seen.ts';
import type { Seen } from './board.ts';
import { runtimeIfThere } from './figures.ts';
import { grantedLimits, type Limits } from './runtime.ts';
import { readCopy, readIfThere, type SourceState, sourceState } from './versions.ts';

/**
 * O texto do ticket que o painel mostra, e o estado do arquivo de origem: o da cópia da versão atual, ou o `ticket.md` de uma execução
 * sem aprovação (sem estado de origem). Só vem se a cópia confere; uma cópia alterada ou ausente não traz nada. Um erro ao ler tira o
 * texto, e não a linha.
 */
function ticketOf(run: RunDir, state: RunState | undefined): { text?: string; source?: SourceState } {
  try {
    if (state === undefined) return {};
    if (state.ticket === undefined) return { text: readIfThere(run.ticket) };
    const copy = readCopy(run, state.ticket);
    return copy.state === 'ok' ? { text: copy.text, source: sourceState(state.ticket, copy) } : {};
  } catch {
    return {};
  }
}

/** Os limites que valem agora, com o que já foi liberado. Sem estado, ou sem um `runtime.json` que se possa ler, não há limite para mostrar. */
function limitsOf(run: RunDir, state: RunState | undefined): Limits | undefined {
  if (state === undefined) return undefined;
  const runtime = runtimeIfThere(run);
  return runtime === undefined ? undefined : grantedLimits(runtime, state);
}

/** Os eventos da execução para os passos. Um erro ao ler tira só os passos, e não a linha. */
function eventsOf(run: RunDir): RunEvent[] | undefined {
  try {
    return readEvents(run);
  } catch {
    return undefined;
  }
}

/** Lê a execução `id` agora e diz o que o painel mostra. Uma pasta que sumiu durante a leitura vira "não existe mais", conferida por último. */
function read(id: string): RunPanel | PanelProblem {
  const run = findRun(id);
  if (run === undefined) return panel(undefined, new Date().toISOString());
  let one: Seen;
  let ticket: { text?: string; source?: SourceState } = {};
  let limits: Limits | undefined;
  let events: RunEvent[] | undefined;
  try {
    const views = listRuns().map((item) => viewRun(item));
    const view = views.find(({ run: item }) => item.id === run.id) ?? viewRun(run);
    const machine = readMachine();
    const machineProblem = 'problem' in machine ? machine.problem : undefined;
    one = { ...look(view, views, machineProblem), ...workOf(view) };
    ticket = ticketOf(view.run, view.state);
    limits = limitsOf(view.run, view.state);
    events = eventsOf(view.run);
  } catch (error) {
    one = { run: id, title: '', hasEvidence: false, problem: (error as Error).message };
    ticket = {};
    limits = undefined;
  }
  // A hora é lida depois do disco, e a conferência da pasta é a última coisa lida.
  const at = new Date().toISOString();
  if (!fs.existsSync(run.dir)) return panel(undefined, at);
  return panel(one, at, ticket.text, events, { source: ticket.source, limits });
}

const args = process.argv.slice(2);
if (args.length === 0) {
  process.stderr.write('falta a execução: node src/run-feed.ts <execução>\n');
  process.exitCode = 1;
} else if (args.length > 1) {
  process.stderr.write(`argumento inesperado: ${oneLine(args[1]!)}\n`);
  process.exitCode = 1;
} else {
  write(read(args[0]!));
}
