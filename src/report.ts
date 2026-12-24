import { oneLine } from './errors.ts';
import { declaredVerdicts, isTerminal, own } from './flow.ts';
import type { RunState } from './state.ts';
import type { RunView } from './store.ts';

type Row = {
  id: string;
  title: string;
  state: RunState['status'];
  reason?: string;
  detail?: string;
  step: string | null;
  last_event_at: string | null;
  idle_seconds: number | null;
};

type Details = Row & {
  question?: string;
  options?: string[];
  previous?: RunState['previous'];
  log?: string;
};

function toDetails(view: RunView): Details {
  const row = toRow(view);
  const { run, flow, state } = view;
  if (flow === undefined || state === undefined) return row;
  const step = own(flow.steps, state.current);
  if (state.status === 'waiting' && step?.kind === 'person') {
    return { ...row, question: step.question, options: declaredVerdicts(step), previous: state.previous };
  }
  if (state.status === 'failed' && state.started && state.startedSeq !== undefined) {
    return { ...row, log: run.log(state.startedSeq, state.current) };
  }
  return row;
}

function toRow({ run, title, state, problem }: RunView): Row {
  if (state === undefined) {
    return {
      id: run.id, title, state: 'failed', reason: 'unreadable', detail: problem ?? '',
      step: null, last_event_at: null, idle_seconds: null,
    };
  }
  return {
    id: run.id,
    title,
    state: state.status,
    ...(state.reason === undefined ? {} : { reason: state.reason }),
    ...(state.detail === undefined ? {} : { detail: state.detail }),
    // Terminada, a execução não tem passo atual: mostra o último que rodou.
    step: isTerminal(state.status) || isTerminal(state.current) ? (state.previous?.step ?? null) : state.current,
    last_event_at: state.lastAt,
    idle_seconds: Math.max(0, Math.round((Date.now() - Date.parse(state.lastAt)) / 1000)),
  };
}

/** Primeiro as que esperam pela pessoa; em cada grupo, da mais recente para a mais antiga. */
function byUrgency(a: Row, b: Row): number {
  const waiting = Number(b.state === 'waiting') - Number(a.state === 'waiting');
  return waiting || (b.last_event_at ?? '').localeCompare(a.last_event_at ?? '');
}

export function printRuns(views: RunView[], json: boolean): void {
  const rows = views.map(toRow).sort(byUrgency);
  if (json) {
    console.log(JSON.stringify(rows, null, rows.length ? 2 : 0));
    return;
  }
  if (rows.length === 0) {
    console.log('nenhuma execução');
    return;
  }
  const cells = rows.map((row) => [row.id, stateText(row), oneLine(row.step ?? '-'), idleText(row), row.title]);
  const table = [['execução', 'estado', 'passo', 'último evento', 'ticket'], ...cells];
  const widths = table[0]!.map((_, column) => Math.max(...table.map((line) => line[column]!.length)));
  for (const line of table) console.log(line.map((cell, i) => cell.padEnd(widths[i]!)).join('  ').trimEnd());
}

export function printRun(view: RunView, json: boolean): void {
  const row = toDetails(view);
  if (json) {
    console.log(JSON.stringify(row, null, 2));
    return;
  }
  console.log(`execução: ${row.id}`);
  console.log(`ticket: ${row.title}`);
  console.log(`estado: ${stateText(row)}`);
  if (row.detail) console.log(`detalhe: ${oneLine(row.detail)}`);
  console.log(`passo: ${oneLine(row.step ?? '-')}`);
  console.log(`último evento: ${idleText(row)}`);
  if (row.log) console.log(`log do passo: ${row.log}`);
  if (row.question === undefined || row.options === undefined) return;
  const { previous } = row;
  const summary = oneLine(previous?.summary ?? '') || '(sem resumo)';
  console.log('');
  console.log(`pergunta: ${oneLine(row.question)}`);
  console.log(`passo anterior: ${previous ? `${oneLine(previous.step)} (${oneLine(previous.verdict)}): ${summary}` : '(nenhum)'}`);
  console.log(`respostas possíveis: ${row.options.map(oneLine).join(', ')}`);
  console.log(`para responder: ovenbird answer ${row.id} <resposta> [texto]`);
}

function stateText(row: Row): string {
  return row.reason === undefined ? row.state : `${row.state} (${row.reason})`;
}

function idleText({ idle_seconds: seconds }: Row): string {
  if (seconds === null) return '-';
  if (seconds < 60) return `há ${seconds} s`;
  if (seconds < 3600) return `há ${Math.floor(seconds / 60)} min`;
  if (seconds < 86400) return `há ${Math.floor(seconds / 3600)} h`;
  const days = Math.floor(seconds / 86400);
  return `há ${days} ${days === 1 ? 'dia' : 'dias'}`;
}
