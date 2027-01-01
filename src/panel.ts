// O cabeçalho do painel de uma execução, como o leitor o escreve: a lista dos passos dela, o que o ticket diz (os casos, o que fica de
// fora, os limites, de onde ele veio, o texto inteiro e os avisos), a tabela das provas (o que cada caso viu no código de hoje e em
// cada tentativa) e, numa espera de aprovação, a caixa `Sua vez`: a pergunta, as respostas que o motor aceita, o caminho que ele sugere
// ou o que impede a aprovação. Só funções puras: quem chama lê o disco e diz a hora; aqui não se lê nada, e o relógio não entra.
import { columnOf, footParts, projectOf, returnReason, type Seen, sinceOf, stageOf } from './board.ts';
import { oneLine } from './errors.ts';
import { APPROVED, APPROVED_SHORT, approvalStep, type Flow, hasProof, isApproval, isApproving, isRecord, isTerminal, offersShort, own, type Step, ticketChanges } from './flow.ts';
import { money } from './figures.ts';
import type { RunEvent } from './journal.ts';
import { caseLine, silenceText, untestedText } from './proof.ts';
import type { CaseResult, Outcome } from './results.ts';
import type { Attempt, ProofState, RunState } from './state.ts';
import type { Limits } from './runtime.ts';
import type { Suggestion } from './short-path.ts';
import { joinSome, normalize, shorten } from './text.ts';
import { duration } from './times.ts';
import { type Case, OUTSIDE, readTicket } from './ticket.ts';
import type { SourceState } from './versions.ts';

/** Um passo do painel: o nome como a janela o chama, o tipo, onde ele está, e o tempo, a volta e a posição quando há. */
export type PanelStep = {
  /** O nome como o quadro o chama: a etapa, `Aprovar`, `Decidir o que apareceu` para a pergunta atual, ou o nome do passo. */
  name: string;
  /** O tipo do passo no fluxo. */
  kind: Step['kind'];
  /** `you`, no atual em "Sua vez"; `now`, no atual nos outros casos; `done`, no que já deu resultado nesta versão do ticket; `todo`, no resto. */
  state: 'you' | 'now' | 'done' | 'todo';
  /** O tempo somado de todas as visitas, como `1 min 12 s`. Só vem num passo `done` que não é de pessoa e que tem tempo. */
  time?: string;
  /** O motivo da última volta, no passo a que se voltou. É um texto vazio quando a volta não tem motivo. */
  back?: string;
  /** A posição, a partir de 0, em `steps`, do passo a que esta execução voltou por último. Só vem no passo que mandou voltar. */
  to?: number;
};

/**
 * O que o ticket diz, para a janela. Cada campo falta quando não pôde ser lido: `version`, `path` e `source` vêm só numa execução com
 * versão de ticket; `whole` falta sem o texto; `cases`, `outside` e `warnings` faltam sem a leitura do texto; `limits` falta sem
 * `runtime.json` que se possa ler. `outside` falta sem a seção, ou com ela vazia.
 */
export type PanelTicket = {
  version?: number;
  path?: string;
  /** O texto inteiro da cópia da versão atual, como está. */
  whole?: string;
  cases?: Pick<Case, 'id' | 'action' | 'expected'>[];
  outside?: string;
  /** A frase dos limites que valem agora, com o que já foi liberado. */
  limits?: string;
  source?: string;
  /** Os avisos, por ordem: as seções que o painel não mostra à parte, e o arquivo de origem mudado. Vazia quando não há aviso. */
  warnings?: string[];
};

/** Uma célula da tabela das provas: o sinal, e o que se viu. `text` falta quando a prova não trouxe o caso. */
export type PanelCell = { mark: '✓' | '✕' | '–'; text?: string };

/** A tabela das provas: as colunas na ordem (`Hoje`, e as tentativas provadas), e uma linha por caso, com uma célula por coluna. `expected` falta quando nem a prova nem o ticket trazem o valor. */
export type PanelProof = { labels: string[]; rows: { id: string; expected?: string; cells: PanelCell[] }[] };

/**
 * A caixa `Sua vez` de uma aprovação. `since` e `ago` são a espera, como no cartão do quadro. `question` é a pergunta. `options` são as
 * respostas que a pessoa pode dar agora, na ordem da tela. `paths` é o caminho que o motor sugere, e falta sem a sugestão ou
 * quando o fluxo não oferece o curto. `errors` vem, sem `paths` nem resposta de aprovar, quando o ticket não pode ser aprovado.
 */
export type PanelStop = {
  since?: string;
  ago?: string;
  question: string;
  act: 'approve';
  options: { verdict: string; title: string; help?: string }[];
  paths?: { chosen: 'short' | 'full'; locked: boolean; line: string; why?: string };
  errors?: string[];
};

/** A linha do cabeçalho de uma execução que pode ser lida. `summary` falta quando não há o primeiro parágrafo do ticket. `steps` é a lista dos passos, e vem vazia quando não pôde ser lida. `ticket` falta quando a execução não tem nada do ticket para mostrar. `proof` falta sem prova para mostrar: num fluxo sem prova, sem resultado, ou numa versão do ticket que ainda não foi aprovada. `heading`, `intro` e `stop` só vêm numa espera de aprovação; o `stop` é a caixa `Sua vez`. */
export type RunPanel = { v: 1; type: 'run'; at: string; run: string; seen: number; project: string; title: string; summary?: string; chips: string[]; steps: PanelStep[]; heading?: string; intro?: string; ticket?: PanelTicket; proof?: PanelProof; stop?: PanelStop };

/** O que vem do disco além do texto do ticket: o estado do arquivo de origem, os limites já liberados, o problema da cópia da versão atual, e a sugestão do caminho. Cada um falta quando não se pôde ler. */
export type PanelDisk = { source?: SourceState; limits?: Limits; problem?: string; suggestion?: Suggestion };

/** O que o painel mostra no lugar do cabeçalho quando a execução não existe, ou não pode ser lida. `why` é o erro do motor, numa linha. */
export type PanelProblem = { v: 1; type: 'problem'; text: string; why?: string };

/**
 * Decide a linha do painel de uma execução. `ticket` é o texto guardado do ticket, ou nada se ele não pôde ser lido. `events` são
 * os eventos da execução, como `readEvents` os dá; sem eles, `steps` vem vazio. `disk` traz o que o ticket precisa do disco além do texto:
 * `source` é o estado do arquivo de origem, e `limits` são os limites já liberados. Sem eles, o campo do ticket que depende deles falta.
 */
export function panel(one: Seen | undefined, at: string, ticket?: string, events?: readonly RunEvent[], disk: PanelDisk = {}): RunPanel | PanelProblem {
  if (one === undefined) return { v: 1, type: 'problem', text: 'Esta execução não existe mais.' };
  const { flow, state } = one;
  if (flow === undefined || state === undefined) {
    const why = one.problem === undefined ? '' : oneLine(one.problem);
    return { v: 1, type: 'problem', text: 'Não consigo ler esta execução.', ...(why === '' ? {} : { why }) };
  }
  const summary = summaryOf(ticket);
  const tag = tagOf(state);
  const part = ticketOf(state, ticket, disk);
  const proof = proofOf(flow, state, part?.cases);
  const stop = stopOf(one, flow, state, at, ticket, part?.cases, disk);
  return {
    v: 1,
    type: 'run',
    at,
    run: one.run,
    seen: state.lastSeq,
    project: projectOf(one.project).name,
    title: one.title === '' ? one.run : one.title,
    ...(summary === undefined ? {} : { summary }),
    chips: [...(tag === undefined ? [] : [tag]), ...footParts(one)],
    steps: stepsOf(one, flow, state, events),
    ...(stop === undefined ? {} : { heading: APPROVAL_HEADING, intro: APPROVAL_INTRO }),
    ...(part === undefined ? {} : { ticket: part }),
    ...(proof === undefined ? {} : { proof }),
    ...(stop === undefined ? {} : { stop }),
  };
}

/** O título e a frase de abertura da caixa de uma aprovação. */
const APPROVAL_HEADING = 'Aprovar';
const APPROVAL_INTRO = 'Você confere o que tem que dar. Depois do sim, isso não muda sem você.';
/** A frase de um arquivo de origem que mudou depois da versão guardada. */
const SOURCE_CHANGED = 'O arquivo do ticket mudou depois desta versão, e eu só aprovo a que está nele.';
/** O `why` de `paths`: o que muda entre os dois caminhos e, com o curto trancado, por que ele não é oferecido. */
const SAME_STEPS = 'Os passos são os mesmos nos dois. Se a mudança sair maior que o previsto, eu passo para o completo e aviso.';
const LOCKED_WHY = 'Não ofereço quando há risco: login, permissão, dinheiro, dados ou dependência.';
/** Uma lista de motivos em português: vírgulas, e ` e ` antes do último. */
const LIST = new Intl.ListFormat('pt-BR', { type: 'conjunction' });

/**
 * Diz se a execução espera a aprovação do ticket: parada no passo que aprova, e não por outra execução nem por limite (essas têm
 * `reason`). É a mesma condição que `askedOf`, de `seen.ts`, usa para a pergunta.
 */
export function waitsApproval(flow: Flow, state: RunState): boolean {
  if (state.status !== 'waiting' || state.reason !== undefined) return false;
  const step = own(flow.steps, state.current);
  return step !== undefined && isApproval(step);
}

/**
 * A caixa `Sua vez` de uma aprovação, ou `undefined` quando a execução não espera uma. Um erro ao montá-la tira só `heading`, `intro`
 * e `stop`, como as outras partes do painel: a linha segue.
 */
function stopOf(one: Seen, flow: Flow, state: RunState, at: string, text: string | undefined, cases: PanelTicket['cases'], disk: PanelDisk): PanelStop | undefined {
  try {
    if (!waitsApproval(flow, state)) return undefined;
    const step = own(flow.steps, state.current)!;
    const errors = errorsOf(state.ticket, disk);
    const paths = errors === undefined && offersShort(flow) && disk.suggestion !== undefined ? pathsOf(disk.suggestion, text) : undefined;
    return {
      ...sinceOf(one, at),
      question: questionOf(cases),
      act: 'approve',
      options: optionsOf(flow, step, state, errors, paths),
      ...(paths === undefined ? {} : { paths }),
      ...(errors === undefined ? {} : { errors }),
    };
  } catch {
    return undefined;
  }
}

/** A pergunta da aprovação: pelo número de casos que o painel mostra; sem casos, ou sem a cópia do ticket, é do ticket inteiro. */
function questionOf(cases: PanelTicket['cases']): string {
  const count = cases?.length ?? 0;
  if (count === 0) return 'Aprova este ticket?';
  return count === 1 ? 'Aprova este caso?' : `Aprova estes ${count} casos?`;
}

/**
 * Por que o ticket não pode ser aprovado como está, com o primeiro motivo que vale, nesta ordem: a conferência que o motor gravou, a
 * cópia da versão atual que sumiu ou mudou, e o arquivo de origem mudado. Sem motivo, `undefined`. Os erros gravados são um por item.
 */
function errorsOf(ticket: RunState['ticket'], disk: PanelDisk): string[] | undefined {
  if (ticket?.errors !== undefined && ticket.errors.length > 0) return ticket.errors.map((error) => oneLine(error));
  if (disk.problem !== undefined) return [oneLine(disk.problem)];
  if (disk.source === 'changed') return [SOURCE_CHANGED];
  return undefined;
}

/**
 * O caminho sugerido: o escolhido, se está trancado, e a linha com os motivos. Os motivos passam por `oneLine`; mais de 5 viram os
 * 5 primeiros e ` e mais N`. Trancado por falta de `## Scope`, o `why` não vem, porque o risco não existe.
 */
function pathsOf(suggestion: Suggestion, text: string | undefined): NonNullable<PanelStop['paths']> {
  const reasons = suggestion.reasons.map((reason) => oneLine(reason));
  const list = reasons.length > 5 ? joinSome(reasons) : LIST.format(reasons);
  const start = suggestion.locked ? 'Só o completo' : suggestion.path === 'short' ? 'Sugiro o curto' : 'Sugiro o completo';
  const noScope = text !== undefined && readTicket(text).scope === undefined;
  const why = suggestion.locked ? (noScope ? undefined : LOCKED_WHY) : SAME_STEPS;
  return { chosen: suggestion.path, locked: suggestion.locked, line: `${start}: ${list}.`, ...(why === undefined ? {} : { why }) };
}

/**
 * As respostas que a pessoa pode dar agora, na ordem: o caminho curto, o completo (ou o único aprovar, sem caminho), e a que lê o
 * ticket de novo, que é a primeira de `ticketChanges`. Com erros, só essa última. Cancelar nunca entra. Sem ticket, não há resposta.
 */
function optionsOf(flow: Flow, step: Step, state: RunState, errors: string[] | undefined, paths: PanelStop['paths']): PanelStop['options'] {
  if (state.ticket === undefined) return [];
  const options: PanelStop['options'] = [];
  if (errors === undefined) {
    if (paths !== undefined && !paths.locked) options.push({ verdict: APPROVED_SHORT, title: 'Curto', help: 'Modelos mais rápidos. A revisão olha só o que a mudança tocou e quem chama.' });
    options.push(paths === undefined ? { verdict: APPROVED, title: 'Aprovar e começar' } : { verdict: APPROVED, title: 'Completo', help: 'Os modelos de sempre. A revisão olha o projeto.' });
  }
  const [change] = ticketChanges(flow, step);
  if (change !== undefined) {
    const source = state.ticket.source;
    options.push({ verdict: change, title: 'Ler o ticket de novo', ...(typeof source === 'string' ? { help: `Para mudar o ticket, edite ${oneLine(source)} e clique aqui.` } : {}) });
  }
  return options;
}

/**
 * Se duas linhas do painel se escrevem igual, sem a hora de fora (`at`): é o que o leitor aberto compara para não escrever a mesma
 * linha de novo. Qualquer outra diferença conta, também a de uma etiqueta de tempo ou a do motivo de uma volta.
 */
export function samePanel(a: RunPanel | PanelProblem, b: RunPanel | PanelProblem): boolean {
  return JSON.stringify({ ...a, at: '' }) === JSON.stringify({ ...b, at: '' });
}

/**
 * O que o ticket diz, na ordem dos campos. Cada parte lê o que precisa e, se não pode ler, tira só os seus campos: a origem sai
 * com `version`, `path` e `source`; o texto, com `cases`, `outside` e `warnings`; o resto segue. Sem nenhum campo, não há ticket.
 */
function ticketOf(state: RunState, text: string | undefined, disk: PanelDisk): PanelTicket | undefined {
  const origin = originOf(state);
  const content: Pick<PanelTicket, 'cases' | 'outside' | 'warnings'> = text === undefined ? {} : contentOf(text, state.ticket?.version, disk.source);
  const limits = disk.limits === undefined ? undefined : limitLine(disk.limits);
  const part = { version: origin.version, path: origin.path, whole: text, cases: content.cases, outside: content.outside, limits, source: origin.source, warnings: content.warnings };
  const kept = Object.fromEntries(Object.entries(part).filter(([, value]) => value !== undefined));
  return Object.keys(kept).length === 0 ? undefined : (kept as PanelTicket);
}

/** A versão, o caminho e a frase de origem do ticket. Uma execução sem versão de ticket não tem nada aqui; um erro tira os três. */
function originOf(state: RunState): Pick<PanelTicket, 'version' | 'path' | 'source'> {
  try {
    const { ticket } = state;
    if (ticket === undefined) return {};
    return { version: ticket.version, path: ticket.source, source: `Do arquivo ${oneLine(ticket.source)}.` };
  } catch {
    return {};
  }
}

/** Os casos, o que fica de fora e os avisos, lidos do texto. Um erro tira só estes três. */
function contentOf(text: string, version: number | undefined, source: SourceState | undefined): Pick<PanelTicket, 'cases' | 'outside' | 'warnings'> {
  try {
    const read = readTicket(text);
    return {
      cases: read.ticket.cases.map(({ id, action, expected }) => ({ id, action, expected })),
      ...(read.outside === undefined ? {} : { outside: read.outside }),
      warnings: warningsOf(read.others, version, source),
    };
  } catch {
    return {};
  }
}

/**
 * Os avisos do ticket. Primeiro, as seções que o painel não mostra à parte, sem `Out of scope` e `Fora do escopo`, com os nomes sem o
 * `#` e na ordem do ticket. Depois, só quando o arquivo de origem mudou, a versão que está guardada. Um título sem nome não entra.
 */
export function warningsOf(others: readonly string[], version: number | undefined, source: SourceState | undefined): string[] {
  const names = others.filter((other) => !OUTSIDE.some((name) => other.toLowerCase() === `## ${name}`)).map((other) => other.replace(/^#+\s*/, '')).filter((name) => name !== '');
  return [
    ...(names.length === 0 ? [] : [`O ticket também diz: ${names.join(', ')}. Os agentes leem tudo.`]),
    ...(version !== undefined && source === 'changed' ? [`O arquivo do ticket mudou. Aqui está a versão ${version}.`] : []),
  ];
}

/** A frase dos limites que valem: o gasto e o tempo, só os que existem, com o dinheiro com duas casas e o tempo com vírgula. */
export function limitLine({ usd, minutes }: Limits): string {
  const parts = [
    ...(usd === undefined ? [] : [`US$ ${money(usd)}`]),
    ...(minutes === undefined ? [] : [`${String(Number(minutes.toFixed(4))).replace('.', ',')} min`]),
  ];
  return parts.length === 0 ? 'Sem limite de gasto nem de tempo.' : `${parts.join(' e ')} de trabalho. Se passar, eu paro e pergunto.`;
}

/** O primeiro parágrafo de `## Problem`, numa linha só. Um texto que não pode ser lido tira só o campo. */
function summaryOf(ticket: string | undefined): string | undefined {
  if (ticket === undefined) return undefined;
  try {
    const { problem } = readTicket(ticket);
    if (problem === undefined) return undefined;
    const first = oneLine(problem.split(/\n[^\S\n]*\n/)[0]!);
    return first === '' ? undefined : first;
  } catch {
    return undefined;
  }
}

/** A primeira etiqueta: a tentativa, se há uma; senão, a versão do ticket que espera ou que voltou. Sem ticket, ou com a versão 1 aprovada, nada. */
function tagOf(state: RunState): string | undefined {
  if (state.attempts.length > 0) return `${state.attempts.length}ª tentativa`;
  if (state.ticket === undefined) return undefined;
  if (state.ticket.version > 1) return `Ticket, versão ${state.ticket.version}`;
  if (!state.ticket.approved) return 'Ticket novo';
  return undefined;
}

/** Os tipos de passo que o painel conhece. Um passo de outro tipo tira a lista inteira. */
const KINDS: readonly string[] = ['person', 'agent', 'script'];

/**
 * Os passos da execução, na ordem do fluxo: os que não são de pessoa e o que aprova o ticket, e a pergunta atual, quando há, logo
 * depois do último trabalho (ou no começo, sem trabalho e sem aprovação). Sem `events`, ou com um fluxo ou um evento fora da forma,
 * a lista é vazia: a linha do cabeçalho não cai por causa dela.
 */
function stepsOf(one: Seen, flow: Flow, state: RunState, events: readonly RunEvent[] | undefined): PanelStep[] {
  if (events === undefined) return [];
  try {
    if (!Object.values(flow.steps).every((step) => KINDS.includes(step.kind))) return [];
    const current = isTerminal(state.status) || isTerminal(state.current) ? undefined : state.current;
    const now = current === undefined ? undefined : own(flow.steps, current);
    if (current !== undefined && now === undefined) return [];
    const listed = Object.keys(flow.steps).filter((name) => {
      const step = flow.steps[name]!;
      return step.kind !== 'person' || isApproval(step);
    });
    let order = listed;
    if (current !== undefined && now !== undefined && now.kind === 'person' && !isApproval(now)) {
      order = listed.toSpliced(listed.indexOf(state.lastWork?.result.step ?? approvalStep(flow) ?? '') + 1, 0, current);
    }
    const version = versionOf(flow, standingOf(events.slice(0, state.lastSeq)));
    const finished = new Set(version.flatMap((event) => (event.type === 'step_finished' ? [event.step] : [])));
    const back = lastReturn(flow, listed, current, version);
    return order.map((key) => {
      const step = flow.steps[key]!;
      let stateOf: PanelStep['state'];
      if (key === current) stateOf = columnOf(one) === 'you' ? 'you' : 'now';
      else if (isApproval(step)) stateOf = state.ticket?.approved === true ? 'done' : 'todo';
      else stateOf = finished.has(key) ? 'done' : 'todo';
      const stage = one.times?.stages.find((item) => item.kind === 'step' && item.name === key);
      const time = stateOf === 'done' && step.kind !== 'person' && stage !== undefined ? duration(stage.seconds) : undefined;
      let name: string;
      if (isApproval(step)) name = 'Aprovar';
      else if (step.kind === 'person') name = 'Decidir o que apareceu';
      else name = stageOf(flow, key) ?? key;
      return {
        name,
        kind: step.kind,
        state: stateOf,
        ...(time === undefined ? {} : { time }),
        ...(back?.to === key ? { back: back.reason } : {}),
        ...(back?.from === key ? { to: order.indexOf(back.to) } : {}),
      };
    });
  } catch {
    return [];
  }
}

/** O sinal de cada resultado de caso: passou, falhou, ou não deu para testar (`inconclusive` e `environment`). */
const SIGNS: Record<Outcome, PanelCell['mark']> = { passed: '✓', failed: '✕', inconclusive: '–', environment: '–' };

/** Quantas tentativas provadas a tabela mostra, além de `Hoje`: as 3 últimas. */
const MAX_TRIED = 3;

/**
 * Um caso como a prova o grava, com o que a célula precisa: o sinal, e o que se viu conforme o resultado. Um caso fora dessa forma
 * não entra, e a coluna dele não vem.
 */
function isSeen(item: unknown): item is CaseResult {
  if (!isRecord(item) || typeof item.case !== 'string' || typeof item.outcome !== 'string' || own(SIGNS, item.outcome) === undefined) return false;
  const { outcome, why, observed, detail, last } = item;
  if (![observed, detail, last].every((text) => text === undefined || typeof text === 'string')) return false;
  if (outcome === 'passed') return typeof observed === 'string';
  if (outcome === 'inconclusive') return why === 'screen' || typeof detail === 'string';
  if (outcome === 'environment') return typeof detail === 'string';
  if (why === 'silent') return true;
  if (why === 'timeout' || why === 'memory') return typeof detail === 'string';
  return typeof observed === 'string';
}

/** Os casos de um `data` de prova, na ordem gravada. `undefined` quando não há `cases`, ou quando um item não tem a forma certa: a coluna inteira falta. Uma lista vazia é válida. */
function seenIn(data: unknown): CaseResult[] | undefined {
  if (!isRecord(data) || !Array.isArray(data.cases)) return undefined;
  const cases = data.cases as unknown[];
  return cases.every(isSeen) ? (cases as CaseResult[]) : undefined;
}

/**
 * A célula de um caso numa coluna. Sem o caso, `–` e nenhum texto. Passou mostra o que o programa viu; falhou mostra o que viu ou a
 * frase de quem não respondeu; não deu para testar, ou a máquina não rodou, mostra o motivo, sem o identificador do caso.
 */
function cellOf(result: CaseResult | undefined): PanelCell {
  if (result === undefined) return { mark: '–' };
  const silent = result.outcome === 'failed' && (result.why === 'silent' || result.why === 'timeout' || result.why === 'memory');
  const text = result.outcome === 'inconclusive' ? untestedText(result) : result.outcome === 'environment' ? caseLine(result).slice(`${result.case}: `.length) : silent ? silenceText(result) : normalize(result.observed ?? '');
  return { mark: SIGNS[result.outcome], text: shorten(text) };
}

/**
 * A tabela das provas: `Hoje`, com o que a prova mostrou no código de partida, e depois as tentativas provadas, com o número delas na
 * lista, só as 3 últimas. Uma coluna que não tem um resultado com a forma certa não entra. Sem prova, ou sem coluna, ou sem linha,
 * não há tabela. Os casos são os do ticket, na ordem dele; sem eles, os da prova. `expected` é o da prova, e o do ticket se ela não traz.
 */
export function proofTable(proves: boolean, proof: ProofState | undefined, attempts: readonly Attempt[], cases?: readonly Pick<Case, 'id' | 'expected'>[]): PanelProof | undefined {
  if (!proves) return undefined;
  const today = seenIn(proof?.old);
  const tried = attempts.flatMap((attempt, i) => {
    const seen = seenIn(attempt.check?.data);
    return seen === undefined ? [] : [{ label: `${i + 1}ª`, cases: seen }];
  });
  const columns = [...(today === undefined || today.length === 0 ? [] : [{ label: 'Hoje', cases: today }]), ...tried.slice(-MAX_TRIED)];
  if (columns.length === 0) return undefined;
  const programs = proof?.proof.cases ?? [];
  const ids = cases === undefined ? programs.map(({ case: id }) => id) : cases.map(({ id }) => id);
  const rows = ids.map((id) => {
    const expected = programs.find((program) => program.case === id)?.expected ?? cases?.find((item) => item.id === id)?.expected;
    return {
      id,
      ...(expected === undefined ? {} : { expected: shorten(normalize(expected)) }),
      cells: columns.map((column) => cellOf(column.cases.find((one) => one.case === id))),
    };
  });
  return rows.length === 0 ? undefined : { labels: columns.map((column) => column.label), rows };
}

/**
 * A tabela das provas de uma execução. Antes da aprovação do ticket, `state.ts` ainda guarda a prova e as tentativas da versão
 * anterior, e a tabela não mostra isso: não há tabela. Um fluxo ou uma prova fora da forma tira só a tabela, e não a linha.
 */
function proofOf(flow: Flow, state: RunState, cases: PanelTicket['cases']): PanelProof | undefined {
  try {
    if (state.ticket !== undefined && !state.ticket.approved) return undefined;
    return proofTable(hasProof(flow), state.proof, state.attempts, cases);
  } catch {
    return undefined;
  }
}

/**
 * Os eventos que valem agora: sem os de uma nova prova que a pessoa abandonou, do `reopened` ao `ended` cancelado. O estado
 * volta à entrega de antes, como em `giveUp`, de `state.ts`, e os passos dela têm de continuar como estavam.
 */
function standingOf(events: readonly RunEvent[]): readonly RunEvent[] {
  const kept: RunEvent[] = [];
  let reopenedAt: number | undefined;
  for (const event of events) {
    if (event.type === 'reopened') reopenedAt = kept.length;
    if (event.type === 'ended') {
      if (event.state === 'cancelled' && reopenedAt !== undefined) {
        kept.length = reopenedAt;
        reopenedAt = undefined;
        continue;
      }
      reopenedAt = undefined;
    }
    kept.push(event);
  }
  return kept;
}

/**
 * Os eventos desta versão do ticket: os que vêm depois da última resposta que trouxe um ticket, ou que aprovou o ticket. Sem
 * nenhuma, são todos. A versão nova esquece a volta e os passos da anterior.
 */
function versionOf(flow: Flow, events: readonly RunEvent[]): readonly RunEvent[] {
  const approval = approvalStep(flow);
  const start = events.findLastIndex((event) => event.type === 'answered' && (event.ticket !== undefined || (isApproving(event.verdict) && event.step === approval)));
  return start === -1 ? events : events.slice(start + 1);
}

/**
 * A última volta desta versão: o passo que mandou voltar (`from`), o passo a que se voltou (`to`) e o motivo. Uma volta conta só
 * se o destino começou depois dela, ou é o atual, e se ele vem antes na lista. Um passo de pergunta não é destino: não está na lista.
 */
function lastReturn(flow: Flow, listed: readonly string[], current: string | undefined, version: readonly RunEvent[]): { from: string; to: string; reason: string } | undefined {
  const begun = new Set<string>(current === undefined ? [] : [current]);
  for (const event of version.toReversed()) {
    if (event.type === 'step_started') {
      begun.add(event.step);
    } else if (event.type === 'step_finished') {
      const target = own(own(flow.steps, event.step)?.next ?? {}, event.verdict);
      if (target !== undefined && begun.has(target) && listed.includes(target) && listed.includes(event.step) && listed.indexOf(target) < listed.indexOf(event.step)) {
        const reason = oneLine(returnReason(flow, { step: event.step, summary: event.summary ?? '', data: event.data }));
        return { from: event.step, to: target, reason };
      }
    }
  }
  return undefined;
}
