// O leitor do painel: lê do disco a execução que recebe como argumento e escreve o cabeçalho dela, os passos, o que o ticket diz, o que
// cada prova viu e, numa espera de aprovação, o que a aprovação oferece, numa linha JSON, com o que `src/panel.ts` decide. Sem
// `--follow`, lê uma vez e sai. Com `--follow` depois da execução, fica aberto: escreve de novo quando a linha muda, com um sinal de
// vida a cada 5 s, até a entrada fechar. Só lê: não grava nada, e não
// importa o que grava (`src/control.ts`, `src/launch.ts` e `src/cli.ts`).
import { followRuns, write } from './follow.ts';
import { oneLine } from './errors.ts';
import type { RunEvent } from './journal.ts';
import { type PanelProblem, type RunPanel, panel, samePanel, waitsApproval } from './panel.ts';
import { readMachine } from './slots.ts';
import { findRun, listRuns, readEvents, readProject, type RunDir, type RunView, viewRun } from './store.ts';
import type { RunState } from './state.ts';
import { look, workOf } from './seen.ts';
import type { Seen } from './board.ts';
import { runtimeIfThere } from './figures.ts';
import { grantedLimits, type Limits } from './runtime.ts';
import { offersShort } from './flow.ts';
import { suggest } from './intake.ts';
import type { Suggestion } from './short-path.ts';
import { copyProblem, readCopy, readIfThere, type SourceState, sourceState } from './versions.ts';

/**
 * O texto do ticket que o painel mostra, e o estado do arquivo de origem: o da cópia da versão atual, ou o `ticket.md` de uma execução
 * sem aprovação (sem estado de origem). Só vem se a cópia confere. Uma cópia alterada ou ausente não traz texto, e traz o `problem`
 * com a frase que diz o que houve. Um erro ao ler tira o texto, e não a linha.
 */
function ticketOf(run: RunDir, state: RunState | undefined): { text?: string; source?: SourceState; problem?: string } {
  try {
    if (state === undefined) return {};
    if (state.ticket === undefined) return { text: readIfThere(run.ticket) };
    const copy = readCopy(run, state.ticket);
    return copy.state === 'ok' ? { text: copy.text, source: sourceState(state.ticket, copy) } : { problem: copyProblem(run, state.ticket, copy) };
  } catch {
    return {};
  }
}

/**
 * A última sugestão de caminho que o leitor leu, com a chave da execução, a base e o `sha256` do ticket. O leitor relê a cada segundo
 * com `--follow`, e a sugestão abre o git: só se lê de novo quando a chave muda. Só a última fica guardada, e um erro não fica.
 */
let lastSuggestion: { key: string; suggestion: Suggestion } | undefined;

/**
 * O caminho que o motor sugere para a aprovação, com a mesma conta do `status`. Só vem numa espera de aprovação de um fluxo que
 * oferece o curto, com base e texto. Um erro ao ler tira só o caminho, e não a linha.
 */
function suggestionOf(view: RunView, text: string | undefined): Suggestion | undefined {
  try {
    const { flow, state } = view;
    if (flow === undefined || state === undefined || text === undefined || state.ticket === undefined || state.base === undefined) return undefined;
    if (!waitsApproval(flow, state) || !offersShort(flow)) return undefined;
    const key = JSON.stringify([view.run.id, state.base, state.ticket.sha256]);
    if (lastSuggestion?.key === key) return lastSuggestion.suggestion;
    const suggestion = suggest(readProject(view.run).repository, state.base, text);
    lastSuggestion = { key, suggestion };
    return suggestion;
  } catch {
    return undefined;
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

/**
 * Diz o que o painel mostra da execução `id`, com as execuções que `viewsNow` dá. Quem chama traz a lista; uma execução que não está
 * nela é a que não existe. Um erro ao ler tira a linha para a mensagem de problema, e não sai dele. A conferência da pasta é a última
 * coisa lida: uma pasta que sumiu durante a leitura vira "não existe mais".
 */
function read(id: string, viewsNow: () => RunView[]): RunPanel | PanelProblem {
  let one: Seen | undefined;
  let ticket: { text?: string; source?: SourceState; problem?: string } = {};
  let limits: Limits | undefined;
  let events: RunEvent[] | undefined;
  let suggestion: Suggestion | undefined;
  try {
    const views = viewsNow();
    const view = views.find(({ run }) => run.id === id);
    if (view !== undefined) {
      const machine = readMachine();
      const machineProblem = 'problem' in machine ? machine.problem : undefined;
      one = { ...look(view, views, machineProblem), ...workOf(view) };
      ticket = ticketOf(view.run, view.state);
      limits = limitsOf(view.run, view.state);
      events = eventsOf(view.run);
      suggestion = suggestionOf(view, ticket.text);
    }
  } catch (error) {
    one = { run: id, title: '', hasEvidence: false, problem: (error as Error).message };
    ticket = {};
    limits = undefined;
    suggestion = undefined;
  }
  // A hora é lida depois do disco, e a conferência da pasta é a última coisa lida.
  const at = new Date().toISOString();
  if (findRun(id) === undefined) return panel(undefined, at);
  return panel(one, at, ticket.text, events, { source: ticket.source, limits, problem: ticket.problem, suggestion });
}

const [id, follow, ...rest] = process.argv.slice(2);
// O que vem depois da execução só pode ser um `--follow`, e nada mais: qualquer outro texto é recusado, e não ignorado.
const unexpected = follow !== undefined && follow !== '--follow' ? follow : rest[0];
if (id === undefined || id === '--follow') {
  process.stderr.write('falta a execução: node src/run-feed.ts <execução> [--follow]\n');
  process.exitCode = 1;
} else if (unexpected !== undefined) {
  process.stderr.write(`argumento inesperado: ${oneLine(unexpected)}\n`);
  process.exitCode = 1;
} else if (follow === undefined) {
  // Sem `--follow`, a lista só é lida se a execução existe: uma execução que não existe não lê nada além da pasta que falta.
  write(read(id, () => (findRun(id) === undefined ? [] : listRuns().map((run) => viewRun(run)))));
} else {
  await followRuns((views) => read(id, () => views), samePanel);
}
