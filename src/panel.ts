// O cabeçalho do painel de uma execução, como o leitor o escreve: a lista dos passos dela, o que o ticket diz (os casos, o que fica de
// fora, os limites, de onde ele veio, o texto inteiro e os avisos), a tabela das provas (o que cada caso viu no código de hoje e em
// cada tentativa) e a caixa `Sua vez`: numa espera de aprovação, a pergunta, as respostas que o motor aceita, o caminho que ele sugere
// ou o que impede a aprovação; numa pergunta de um passo de pessoa, o que foi perguntado, por que o agente parou, o que ele tentou, as
// respostas que o motor aceita e para qual delas vai um texto livre; numa parada por limite, o limite que acabou, o gasto e o que retomar
// libera; numa queda ou numa falha, quando e onde foi, e o que retomar faz; no que só o terminal resolve, a pergunta e, com o condutor
// vivo, o comando; e numa nova prova abandonada pela metade, a pergunta, sem comando. Em toda parada que a pessoa pode cancelar, `cancel`
// traz os textos da confirmação (o que sai do quadro, o que fica guardado, quanto já foi gasto, ou, numa nova prova, a entrega que volta a
// valer). Só funções puras: quem chama lê o disco e diz a hora; aqui não se lê nada, e o relógio não entra.
import { columnOf, dayHour, footParts, knownStop, projectOf, returnReason, type Seen, sinceOf, spentPart, stageOf, waitOf } from './board.ts';
import { oneLine } from './errors.ts';
import { ACCEPT, APPROVED, APPROVED_SHORT, AS_IS, approvalStep, declaredVerdicts, type Flow, hasProof, isApproval, isApproving, isDeliver, isProve, isRecord, isTerminal, offersShort, own, type PersonStep, type Step, ticketChanges } from './flow.ts';
import { money } from './figures.ts';
import { PAUSES, type RunEvent } from './journal.ts';
import { releasesOf } from './pending.ts';
import { caseLine, silenceText, untestedText } from './proof.ts';
import type { CaseResult, Outcome } from './results.ts';
import { type Attempt, isAwaiting, type ProofState, type RunState, toHalt } from './state.ts';
import type { Limits, RoleRuntime } from './runtime.ts';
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
 * Os textos da confirmação de cancelar: o título, a frase, o botão e, quando há, os itens do que fica. `points` falta numa nova prova
 * que a pessoa abandona, porque abandonar só volta à entrega de antes. Quem monta a confirmação lê só esses campos.
 */
export type PanelCancel = { title: string; line: string; points?: string[]; button: string };

/**
 * A caixa de uma parada que se retoma: uma parada por limite, uma queda e uma falha. A espera e a pergunta, como no cartão do quadro,
 * e o botão que retoma. `act` é sempre `resume`, e `options` não se aplica: por isso não vem, e `options?: undefined` só existe para
 * quem lê a caixa de qualquer tipo. `why` é a hora da volta de um limite, ou o lugar ou o motivo de uma queda ou falha, quando o cartão
 * os tem.
 */
export type PanelResume = { since?: string; ago?: string; question: string; why?: string; act: 'resume'; resume: { label: string; line: string }; options?: undefined; cancel?: PanelCancel };

/**
 * A caixa de uma parada que só o terminal resolve: a espera de outra execução presa, a fila presa, uma parada que o quadro não
 * conhece, e a nova prova abandonada pela metade. `question` e `why` são os do cartão, ou a pergunta da nova prova. `hint` é o comando
 * do terminal, e só vem com o condutor vivo; sem ele, não há comando que a janela possa dar. A nova prova abandonada pela metade não
 * traz `hint`: quem a abandona usa o `cancel` dela, com o botão da confirmação. `cancel` vem quando a pessoa pode cancelar a parada.
 */
export type PanelTerminal = { since?: string; ago?: string; question: string; why?: string; act: 'terminal'; hint?: string; resume?: undefined; options?: undefined; cancel?: PanelCancel };

/**
 * O gasto de uma parada por limite: os minutos e o dinheiro que os agentes já usaram, e o que já foi liberado de cada limite (`of_`).
 * É o trabalho dos agentes, que é o que o limite mede; a etiqueta de tempo do painel conta também as provas. `at_least` vem quando o
 * motor não teve a conta toda, por uma queda.
 */
export type PanelUsage = { minutes: number; of_minutes?: number; usd: number; of_usd?: number; at_least?: true };

/**
 * A caixa `Sua vez` de uma espera de resposta. `since` e `ago` são a espera, como no cartão do quadro. `question` é a pergunta. `act`
 * diz qual caixa é: `approve`, a do ticket, ou `answer`, a de uma pergunta de passo de pessoa. `options` são as respostas que a pessoa
 * pode dar agora, na ordem da tela. Na aprovação, `paths` é o caminho que o motor sugere, e falta sem a sugestão ou quando o fluxo não
 * oferece o curto; `errors` vem, sem `paths` nem resposta de aprovar, quando o ticket não pode ser aprovado. Numa pergunta, `why` é o
 * resumo do último trabalho; `reason` e `tried` vêm só se foi o último passo que chamou a pessoa, e ele parou; `textGoesTo` é a
 * resposta que leva um texto livre, quando alguma leva a quem planeja ou a quem escreve a prova.
 */
export type PanelStop = {
  since?: string;
  ago?: string;
  question: string;
  act: 'approve' | 'answer';
  options: { verdict: string; title: string; help?: string }[];
  paths?: { chosen: 'short' | 'full'; locked: boolean; line: string; why?: string };
  errors?: string[];
  why?: string;
  reason?: string;
  tried?: string[];
  textGoesTo?: string;
  /** Os textos da confirmação de cancelar; falta quando `cancelOf` não os pôde montar. */
  cancel?: PanelCancel;
};

/** A linha do cabeçalho de uma execução que pode ser lida. `summary` falta quando não há o primeiro parágrafo do ticket. `steps` é a lista dos passos, e vem vazia quando não pôde ser lida. `ticket` falta quando a execução não tem nada do ticket para mostrar. `proof` falta sem prova para mostrar: num fluxo sem prova, sem resultado, ou numa versão do ticket que ainda não foi aprovada. `heading` e `stop` vêm numa espera de resposta, numa parada que se retoma (por limite, queda ou falha) e numa parada que só o terminal resolve: o `stop` é a caixa `Sua vez`, a `PanelResume` ou a `PanelTerminal`; `stop.cancel` vem em toda caixa que a pessoa pode cancelar (uma espera de resposta, uma parada que se retoma, e a nova prova abandonada pela metade), e falta numa espera que só o terminal resolve; `heading` falta só quando o passo atual já é um fim; `intro` vem na aprovação, numa pergunta com casos provados, numa parada de tempo ou de gasto, e numa queda ou falha que tem o que dizer; `usage` só numa parada de tempo ou de gasto. */
export type RunPanel = { v: 1; type: 'run'; at: string; run: string; seen: number; project: string; title: string; summary?: string; chips: string[]; steps: PanelStep[]; heading?: string; intro?: string; ticket?: PanelTicket; proof?: PanelProof; usage?: PanelUsage; stop?: PanelStop | PanelResume | PanelTerminal };

/**
 * O que vem do disco além do texto do ticket: o estado do arquivo de origem, os limites já liberados, o problema da cópia da versão atual, e a sugestão do caminho.
 * Numa parada por limite, `given` são os limites de `runtime.json`, sem o que já foi liberado, e `program` é o programa do papel do passo atual. Cada um falta quando não se pôde ler.
 * `halfAbandoned` é `true` quando uma nova prova foi abandonada pela metade (`isHalfAbandoned`, de `src/ending.ts`); falta, ou é `false`, no resto e quando ela não pôde ser conferida.
 */
export type PanelDisk = { source?: SourceState; limits?: Limits; given?: Limits; program?: RoleRuntime['program']; problem?: string; suggestion?: Suggestion; halfAbandoned?: boolean };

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
  const title = one.title === '' ? one.run : one.title;
  const summary = summaryOf(ticket);
  const tag = tagOf(state);
  const part = ticketOf(state, ticket, disk);
  const proof = proofOf(flow, state, part?.cases);
  // A nova prova abandonada pela metade vale antes de todas as outras caixas, também a de uma parada por limite: o motor recusa retomar.
  const abandoned = abandonedBox(one, flow, state, at, disk);
  const stop = abandoned === undefined ? stopOf(one, flow, state, at, ticket, part?.cases, disk) : undefined;
  const box = abandoned ?? (stop === undefined ? (limitBox(one, flow, state, at, events, disk) ?? haltBox(one, flow, state, at)) : undefined);
  const heading = stop === undefined ? box?.heading : stop.act === 'approve' ? APPROVAL_HEADING : QUESTION_HEADING;
  const intro = stop === undefined ? box?.intro : stop.act === 'approve' ? APPROVAL_INTRO : attemptsIntro(flow, state);
  const shown = stop ?? box?.stop;
  // O `cancel` é posto aqui, uma vez, sobre a caixa já escolhida: nenhuma parada fica sem ele por esquecimento.
  const cancel = shown === undefined ? undefined : cancelOf(one, state, title, shown.act, abandoned !== undefined);
  const withCancel = shown === undefined ? undefined : cancel === undefined ? shown : { ...shown, cancel };
  return {
    v: 1,
    type: 'run',
    at,
    run: one.run,
    seen: state.lastSeq,
    project: projectOf(one.project).name,
    title,
    ...(summary === undefined ? {} : { summary }),
    chips: [...(tag === undefined ? [] : [tag]), ...footParts(one)],
    steps: stepsOf(one, flow, state, events),
    ...(heading === undefined ? {} : { heading }),
    ...(intro === undefined ? {} : { intro }),
    ...(part === undefined ? {} : { ticket: part }),
    ...(proof === undefined ? {} : { proof }),
    ...(box?.usage === undefined ? {} : { usage: box.usage }),
    ...(withCancel === undefined ? {} : { stop: withCancel }),
  };
}

/**
 * O resultado de uma caixa que não é a de uma espera de resposta: o título, a frase de abertura e o gasto quando vêm, e a caixa. A
 * caixa é a que se retoma (limite, queda, falha) ou a que só o terminal resolve; o título falta quando o passo já é um fim.
 */
type HaltBox = Pick<RunPanel, 'heading' | 'intro' | 'usage'> & { stop: PanelResume | PanelTerminal };

/**
 * A caixa de uma parada por limite: o limite que acabou, o gasto e o que retomar libera. Só vale numa execução parada num dos cinco
 * limites de `PAUSES`; com outro motivo, ou com a execução andando, não há caixa. Tempo e gasto trazem a frase, o gasto e o que a
 * liberação soma; os outros três, só a pergunta e o botão. Um erro tira a caixa, e a linha segue.
 */
function limitBox(one: Seen, flow: Flow, state: RunState, at: string, events: readonly RunEvent[] | undefined, disk: PanelDisk): HaltBox | undefined {
  try {
    const reason = PAUSES.find((pause) => pause === state.reason);
    if (state.status !== 'waiting' || reason === undefined) return undefined;
    const heading = stageOf(flow, state.current) ?? state.current;
    const wait = waitOf(one, at);
    const stop = {
      ...sinceOf(one, at),
      question: wait.question,
      ...(reason === 'time_limit' || reason === 'cost_limit' || wait.why === undefined ? {} : { why: wait.why }),
    };
    if (reason === 'time_limit' || reason === 'cost_limit') {
      const releases = releasesOf(reason, disk.given);
      const label = releases === undefined ? 'Retomar' : 'minutes' in releases ? `Retomar com mais ${String(releases.minutes).replace('.', ',')} min` : `Retomar com mais US$ ${money(releases.usd)}`;
      const line = continuesTalk(flow, state, disk.program) ? 'Retomar continua a mesma conversa, de onde parou, com um limite igual ao primeiro.' : `Retomar segue de ${heading}, com um limite igual ao primeiro.`;
      const usage = usageOf(state, events, disk.limits);
      const intro = reason === 'time_limit' ? 'Parei no limite de tempo. O que já foi feito está guardado.' : 'Parei no limite de gasto. O que já foi feito está guardado.';
      return { heading, intro, ...(usage === undefined ? {} : { usage }), stop: { ...stop, act: 'resume', resume: { label, line } } };
    }
    return { heading, stop: { ...stop, act: 'resume', resume: { label: 'Retomar', line: 'Retomar tenta de novo. Se o limite ainda valer, eu paro outra vez.' } } };
  } catch {
    return undefined;
  }
}

/** O botão que retoma uma queda ou uma falha: retomar não abre limite novo, e o gasto e o tempo seguem de onde estavam. */
const RESUME_STEP = { label: 'Retomar deste passo', line: 'Retomar não abre limite novo: o gasto e o tempo continuam de onde estavam.' };
/** A pergunta de uma nova prova abandonada pela metade: o motor recusa retomar, e a caixa não traz comando; quem a abandona usa o `cancel`. */
const ABANDONED_QUESTION = 'A nova prova estava sendo abandonada e parou no meio.';

/**
 * O nome de um passo como a janela o mostra: `Aprovar` no passo que aprova, `Decidir o que apareceu` no de pessoa, e a etapa nos
 * outros, ou o nome do passo quando o quadro não tem etapa para ele. `stepsOf` e o título das caixas usam esta mesma conta.
 */
function stepName(flow: Flow, key: string, step: Step): string {
  if (isApproval(step)) return APPROVAL_HEADING;
  if (step.kind === 'person') return QUESTION_HEADING;
  return stageOf(flow, key) ?? key;
}

/**
 * O título de uma caixa: o nome do passo atual. Um passo que já é um fim, ou que o fluxo não tem, não tem título; um erro ao ler o
 * passo tira só o título, e a caixa segue.
 */
function headingOf(flow: Flow, state: RunState): string | undefined {
  try {
    if (isTerminal(state.current)) return undefined;
    const step = own(flow.steps, state.current);
    return step === undefined ? undefined : stepName(flow, state.current, step);
  } catch {
    return undefined;
  }
}

/**
 * A caixa de uma nova prova abandonada pela metade, que vale antes de todas as outras, também a de um limite. Só vale com a conferência
 * do disco (`halfAbandoned`) e numa execução que espera a pessoa. Não tem o botão de retomar, porque o motor a recusa: o `cancel` dela
 * a termina. Um erro não dá caixa.
 */
function abandonedBox(one: Seen, flow: Flow, state: RunState, at: string, disk: PanelDisk): HaltBox | undefined {
  try {
    if (disk.halfAbandoned !== true || columnOf(one) !== 'you') return undefined;
    const heading = headingOf(flow, state);
    return {
      ...(heading === undefined ? {} : { heading }),
      stop: { ...sinceOf(one, at), question: ABANDONED_QUESTION, act: 'terminal' },
    };
  } catch {
    return undefined;
  }
}

/**
 * A caixa de uma execução parada que pede a pessoa e que não é uma espera de resposta nem um limite que a janela sabe: uma queda, uma
 * falha que a regra do quadro conhece (com retomar), e o que só o terminal resolve (a espera de outra execução presa, a fila presa, e
 * uma parada que o quadro não conhece). Uma aprovação, uma pergunta ou um limite cuja caixa deu erro não ganha caixa aqui: a linha
 * segue como antes. Um erro tira a caixa.
 */
function haltBox(one: Seen, flow: Flow, state: RunState, at: string): HaltBox | undefined {
  try {
    if (columnOf(one) !== 'you') return undefined;
    const heading = headingOf(flow, state);
    const since = sinceOf(one, at);
    const known = knownStop(one, at);
    if (known !== undefined && state.status === 'failed') {
      if (state.reason === 'interrupted') {
        const when = since.since === undefined ? undefined : dayHour(since.since, at);
        const intro = when === undefined ? undefined : `O Ovenbird caiu ${when}`;
        return {
          ...(heading === undefined ? {} : { heading }),
          ...(intro === undefined ? {} : { intro }),
          stop: { ...since, question: known.question, ...(known.why === undefined ? {} : { why: known.why }), act: 'resume', resume: RESUME_STEP },
        };
      }
      return {
        ...(heading === undefined ? {} : { heading }),
        intro: known.question,
        stop: { ...since, question: 'Retomo?', ...(known.why === undefined ? {} : { why: known.why }), act: 'resume', resume: RESUME_STEP },
      };
    }
    if (known !== undefined && state.status === 'waiting' && !isAwaiting(state)) return undefined;
    const wait = waitOf(one, at);
    const hint = isAwaiting(state) || state.status === 'running' ? `Para cancelar: ovenbird cancel ${one.run}` : undefined;
    return {
      ...(heading === undefined ? {} : { heading }),
      stop: { ...since, question: wait.question, ...(wait.why === undefined ? {} : { why: wait.why }), act: 'terminal', ...(hint === undefined ? {} : { hint }) },
    };
  } catch {
    return undefined;
  }
}

/**
 * Os textos da confirmação de cancelar para uma parada, ou `undefined` quando ela não tem cancelar. Cancelar tira a execução do quadro;
 * numa nova prova, o que a pessoa abandona é a nova prova, e a entrega de antes volta a valer, com a branch da última entrega. Um
 * erro tira só o `cancel`, e a linha segue.
 */
function cancelOf(one: Seen, state: RunState, title: string, act: 'approve' | 'answer' | 'resume' | 'terminal', isAbandoned: boolean): PanelCancel | undefined {
  try {
    if (act === 'terminal' && !isAbandoned) return undefined;
    if (isAbandoned || state.reopened !== undefined) {
      const last = state.earlier.at(-1);
      if (last === undefined) return undefined;
      return {
        title: 'Abandonar a nova prova?',
        line: `“${title}” volta a valer como foi entregue, na branch ${oneLine(last.delivery.branch)}. O que a nova prova fez não fica guardado.`,
        button: 'Abandonar a nova prova',
      };
    }
    const spent = spentPart(one);
    const points = [
      'O ticket, o registro e a mudança feita até aqui ficam guardados.',
      ...(state.branches.length === 0 ? ['Nenhuma branch é criada.'] : []),
      ...(spent === undefined ? [] : [`O gasto até aqui, ${spent}, continua contado.`]),
    ];
    return {
      title: 'Cancelar esta execução?',
      line: `“${title}” sai do quadro e não pode ser retomada. Para tentar de novo, você começa outra com o mesmo ticket.`,
      points,
      button: 'Cancelar a execução',
    };
  } catch {
    return undefined;
  }
}

/**
 * Diz se retomar continua a conversa do passo atual, e não começa outra etapa. Só vale num passo de agente que já começou, com uma
 * conversa, e com o Claude Code. Quem planeja só continua se essa conversa ainda não teve uma resposta: depois dela, o motor pode
 * abrir outra (`src/planner-talk.ts`).
 */
function continuesTalk(flow: Flow, state: RunState, program: RoleRuntime['program'] | undefined): boolean {
  const step = own(flow.steps, state.current);
  if (step === undefined || step.kind !== 'agent' || !state.started || state.session === undefined || program === undefined || program === 'opencode') return false;
  return !(step.role === 'planner' && state.replied?.session === state.session);
}

/**
 * O gasto de uma parada por limite, ou `undefined` sem um gasto gravado: o `usage` do estado, com a conta de `status`. Só vale se um
 * evento da execução trouxe `usage`, como em `workOf`, porque `state.usage` já existe, com zero, quando o primeiro agente começa.
 * `limits` são os que valem agora, com o que já foi liberado.
 */
function usageOf(state: RunState, events: readonly RunEvent[] | undefined, limits: Limits | undefined): PanelUsage | undefined {
  const { usage } = state;
  if (usage === undefined || events === undefined) return undefined;
  const recorded = events.slice(0, state.lastSeq).some((event) => 'usage' in event && event.usage !== undefined);
  if (!recorded || !Number.isFinite(usage.usd) || !Number.isFinite(usage.seconds)) return undefined;
  return {
    minutes: Math.floor(Math.round(usage.seconds) / 60),
    ...(limits?.minutes === undefined ? {} : { of_minutes: Number(limits.minutes.toFixed(4)) }),
    usd: Number(Number(usage.usd.toFixed(4)).toFixed(2)),
    ...(limits?.usd === undefined ? {} : { of_usd: Number(limits.usd.toFixed(2)) }),
    ...(usage.incomplete ? { at_least: true as const } : {}),
  };
}

/** O título e a frase de abertura da caixa de uma aprovação. */
const APPROVAL_HEADING = 'Aprovar';
const APPROVAL_INTRO = 'Você confere o que tem que dar. Depois do sim, isso não muda sem você.';
/** O título da caixa de uma pergunta de passo de pessoa. */
const QUESTION_HEADING = 'Decidir o que apareceu';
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
  const step = waitedStep(flow, state);
  return step !== undefined && isApproval(step);
}

/**
 * O passo de pessoa que a execução espera agora, ou `undefined`. Uma execução à espera de outra, ou parada por limite, não espera
 * uma resposta (essas têm `reason`), e um passo de outro tipo também não.
 */
function waitedStep(flow: Flow, state: RunState): PersonStep | undefined {
  if (state.status !== 'waiting' || state.reason !== undefined) return undefined;
  const step = own(flow.steps, state.current);
  return step !== undefined && step.kind === 'person' ? step : undefined;
}

/**
 * A caixa `Sua vez` de uma espera de resposta, ou `undefined` quando a execução não espera uma. Um erro ao montá-la tira só `heading`,
 * `intro` e `stop`, como as outras partes do painel: a linha segue.
 */
function stopOf(one: Seen, flow: Flow, state: RunState, at: string, text: string | undefined, cases: PanelTicket['cases'], disk: PanelDisk): PanelStop | undefined {
  try {
    const step = waitedStep(flow, state);
    if (step === undefined) return undefined;
    if (!isApproval(step)) return askedStop(one, flow, step, state, at);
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
 * A caixa de uma pergunta de passo de pessoa: o que foi perguntado, o resumo do último trabalho, e, só se foi o último passo que
 * chamou a pessoa e ele parou, o motivo e o que foi tentado. Traz as respostas que o motor aceita, e a que leva um texto livre.
 */
function askedStop(one: Seen, flow: Flow, step: PersonStep, state: RunState, at: string): PanelStop {
  const summary: unknown = state.lastWork?.result.summary;
  const why = typeof summary === 'string' ? oneLine(summary) : '';
  const halt = toHalt(state);
  const reason = halt?.text === undefined ? '' : sentence(halt.text);
  const tried = (halt?.tried ?? []).map((item) => oneLine(item)).filter((item) => item !== '');
  const textTo = textGoesTo(flow, step);
  return {
    ...sinceOf(one, at),
    question: oneLine(step.question),
    ...(why === '' ? {} : { why }),
    ...(reason === '' ? {} : { reason }),
    ...(tried.length === 0 ? {} : { tried }),
    act: 'answer',
    options: answerOptions(flow, step, state),
    ...(textTo === undefined ? {} : { textGoesTo: textTo }),
  };
}

/** Um motivo do motor como frase: a primeira letra maiúscula e um ponto no fim. */
function sentence(text: string): string {
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}

/**
 * Uma resposta que é a linha fixa da tabela: `accept` no passo que pergunta pelo que ficou sem prova, e `as_is` no que pergunta pela
 * base que mudou. Essas não levam um texto livre, e não seguem o destino.
 */
function fixedAnswer(step: PersonStep, verdict: string): boolean {
  return (verdict === ACCEPT && step.accepts === 'unproven') || (verdict === AS_IS && step.accepts === 'old_base');
}

/**
 * A resposta que leva um texto livre: a primeira, na ordem do fluxo, que leva a quem planeja ou a quem escreve a prova. As respostas
 * fixas não contam. O valor sai como o fluxo o escreve, porque o motor o compara.
 */
function textGoesTo(flow: Flow, step: PersonStep): string | undefined {
  return declaredVerdicts(step).find((verdict) => {
    if (fixedAnswer(step, verdict)) return false;
    const target = own(step.next, verdict);
    const to = target === undefined ? undefined : own(flow.steps, target);
    return to?.kind === 'agent' && (to.role === 'tester' || to.role === 'planner');
  });
}

/** Uma resposta da caixa antes do texto final: o título, o apoio, e `named` quando o apoio já é o próprio nome da resposta. */
type Answer = { verdict: string; title: string; help?: string; named?: true };

/**
 * As respostas que a pessoa pode dar a uma pergunta, na ordem do fluxo, menos a que leva a `cancelled`. Quando dois ou mais títulos
 * se repetem, o apoio de cada um ganha o nome da resposta entre parênteses; o de `Seguir para <etapa>`, que já é o nome, não.
 */
function answerOptions(flow: Flow, step: PersonStep, state: RunState): PanelStop['options'] {
  const answers = declaredVerdicts(step).flatMap((verdict) => {
    const target = own(step.next, verdict);
    return target === undefined || target === 'cancelled' ? [] : [answerOf(flow, step, state, verdict, target)];
  });
  return answers.map(({ verdict, title, help, named }) => {
    const repeated = named !== true && answers.filter((other) => other.title === title).length > 1;
    const text = repeated ? [help, `(${oneLine(verdict)})`].filter((part) => part !== undefined).join(' ') : help;
    return { verdict, title, ...(text === undefined ? {} : { help: text }) };
  });
}

/**
 * O título e o apoio de uma resposta, pela primeira linha da tabela que serve. O nome da etapa de destino é o que o quadro dá a ela;
 * o caminho do ticket vem por `oneLine`, e sem ele o apoio de `Mudar o ticket` não sai.
 */
function answerOf(flow: Flow, step: PersonStep, state: RunState, verdict: string, target: string): Answer {
  const to = own(flow.steps, target);
  const stage = stageOf(flow, target) ?? oneLine(target);
  const source: unknown = state.ticket?.source;
  if (fixedAnswer(step, verdict) && verdict === ACCEPT) return { verdict, title: 'Aceitar sem prova', help: 'a entrega registra o que não foi provado' };
  if (fixedAnswer(step, verdict)) return { verdict, title: 'Entregar na base de antes', help: 'a prova vale para ela' };
  if (ticketChanges(flow, step).includes(verdict)) return { verdict, title: 'Mudar o ticket', ...(typeof source === 'string' ? { help: `edite ${oneLine(source)} antes de clicar; você aprova de novo` } : {}) };
  if (target === 'delivered' || (to !== undefined && isDeliver(to))) return { verdict, title: 'Entregar assim', help: 'sem corrigir o que foi apontado' };
  if (to !== undefined && isProve(to)) return { verdict, title: 'Provar de novo', help: 'roda a prova outra vez, sem mudar nada' };
  if (verdict === 'continue') return { verdict, title: 'Continuar', help: `o próximo passo é ${stage}` };
  if (to?.kind === 'agent' && to.role === 'tester') return { verdict, title: 'Escrever a prova de novo', help: 'quem a escreve lê o seu texto' };
  if (to?.kind === 'agent' && to.role === 'planner') return { verdict, title: 'Continuar', help: `o próximo passo é ${stage}` };
  return { verdict, title: `Seguir para ${stage}`, help: oneLine(verdict), named: true };
}

/**
 * A frase de quantos casos passaram na última tentativa que tem casos, com o número dela na tabela das provas. Os dois números vêm do
 * que a prova gravou. Sem prova no fluxo, ou sem tentativa com casos legíveis, não há frase.
 */
function attemptsIntro(flow: Flow, state: RunState): string | undefined {
  try {
    if (!hasProof(flow)) return undefined;
    const last = triedColumns(state.attempts).findLast((column) => column.cases.length > 0);
    if (last === undefined) return undefined;
    const total = last.cases.length;
    const passed = last.cases.filter((item) => item.outcome === 'passed').length;
    return total === 1 ? `${passed} de 1 caso passou na ${last.label} tentativa.` : `${passed} de ${total} casos passaram na ${last.label} tentativa.`;
  } catch {
    return undefined;
  }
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
      return {
        name: stepName(flow, key, step),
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
 * As colunas das tentativas provadas, na ordem, cada uma com o número dela na lista de tentativas (`1ª`, `2ª`...). Uma tentativa sem
 * um resultado de prova com a forma certa não tem coluna, e o número das outras não muda.
 */
function triedColumns(attempts: readonly Attempt[]): { label: string; cases: CaseResult[] }[] {
  return attempts.flatMap((attempt, i) => {
    const seen = seenIn(attempt.check?.data);
    return seen === undefined ? [] : [{ label: `${i + 1}ª`, cases: seen }];
  });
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
  const tried = triedColumns(attempts);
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
