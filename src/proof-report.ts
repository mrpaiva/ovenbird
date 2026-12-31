import path from 'node:path';
import type { Finding, Guard, ReviewResult } from './findings.ts';
import { oneLine } from './errors.ts';
import { deliverStep, type Flow, isApproving, own, ticketChanges } from './flow.ts';
import {
  alreadyPassed, type BaselineCheck, brokenText, type CaseResult, type CheckResult, failsWhole, matchesTicket, silenceText, someNames, UNCLEAR, untestedText,
} from './proof.ts';
import { normalize, shorten } from './text.ts';
import { reportRules, type RuleReport } from './rules.ts';
import { hasDefect, type Result, type RunState } from './state.ts';
import type { RunDir } from './store.ts';
import type { Case } from './ticket.ts';

/** Quantas letras de um valor cabem numa linha do `status`. O valor inteiro está na evidência. */
const MAX_VALUE = 200;
const MAX_NAMES = 5;

/** O que cada caso mostrou, como o `status --json` o traz. `before` é o que ele mostrava no código de partida. */
type ShownCase = CaseResult & { ticket_expected?: string; before?: CaseResult; accepted?: true };
export type ShownCheck = CheckResult & { accepted?: true };

export type ProofInfo = {
  /** Ausente enquanto nenhuma prova rodou: só há os avisos. */
  number?: number;
  side?: 'old' | 'new';
  verdict?: string;
  /** A prova foi escrita quando já havia código. */
  late?: boolean;
  unchanged?: true;
  problems?: string[];
  cases?: ShownCase[];
  checks?: ShownCheck[];
  evidence?: string;
  notices: string[];
};

export type ReviewerInfo = {
  state: 'clean' | 'defect' | 'skipped';
  findings: Finding[];
  notes: string[];
  guards: Guard[];
  /** A pessoa entregou com o defeito à vista. */
  delivered_anyway?: true;
  /** O código mudou depois dela, e ninguém o reviu de novo. */
  outdated?: true;
};

/** O que a prova mostrou até aqui. Nada, se não há o que dizer. */
export function toProofInfo(run: RunDir, flow: Flow, state: RunState, ticket: readonly Case[]): ProofInfo | undefined {
  const { proof: current } = state;
  const old = current?.old;
  const now = current?.now;
  const notices = readNotices(state, ticket).map(noticeText);
  if (current === undefined || (old === undefined && now === undefined)) return notices.length === 0 ? undefined : { notices };
  const { proof, late, accepted } = current;
  const base = { number: proof.number, late, notices };
  const withTicket = (result: CaseResult): ShownCase => {
    const expected = ticket.find(({ id }) => id === result.case)?.expected;
    return { ...result, ...(expected === undefined ? {} : { ticket_expected: expected }) };
  };
  if (now === undefined) {
    const { verdict, cases, evidence } = old!;
    const change = changeAnswer(flow);
    return {
      ...base, side: 'old', verdict,
      ...(proof.problems === undefined ? {} : { problems: proof.problems }),
      cases: cases.map((result) => ({ ...withTicket(result), ...(isBroken(result, ticket) ? { detail: brokenText(result, change) } : {}) })),
      ...(evidence === undefined ? {} : { evidence: path.join(run.dir, evidence) }),
    };
  }
  return {
    ...base, side: 'new', verdict: now.verdict,
    ...(now.why === 'unchanged' ? { unchanged: true as const } : {}),
    cases: now.cases.map((result) => {
      const before = old?.cases.find((other) => other.case === result.case);
      return { ...withTicket(result), ...(before === undefined ? {} : { before }), ...(accepted?.cases.includes(result.case) ? { accepted: true as const } : {}) };
    }),
    checks: now.checks.map((check) => ({ ...check, ...(accepted?.checks.includes(check.check) ? { accepted: true as const } : {}) })),
    ...(now.evidence === undefined ? {} : { evidence: path.join(run.dir, now.evidence) }),
  };
}

/** A resposta que muda o ticket, em qualquer pergunta do fluxo. */
function changeAnswer(flow: Flow): string | undefined {
  return Object.values(flow.steps).flatMap((step) => ticketChanges(flow, step)).find((answer) => !isApproving(answer));
}

function mustFail(result: CaseResult, ticket: readonly Case[]): boolean {
  return ticket.some(({ id, old_code }) => id === result.case && old_code === 'fails');
}

function isBroken(result: CaseResult, ticket: readonly Case[]): boolean {
  return mustFail(result, ticket) && result.outcome === 'failed' && result.why !== 'different';
}

/** O que a pessoa precisa saber e nenhum veredito diz, em partes: quem o escreve pode ser noutra língua. */
export type Notice =
  | { kind: 'mismatch'; case: string; ticket: string; proof: string }
  | { kind: 'already_passed' }
  | { kind: 'flaky' | 'undone'; names: string[] }
  | { kind: 'no_tests'; check: string }
  | { kind: 'already_fails' | 'none_passes'; check: string; exit: number; last: string };

/** Os avisos de uma execução. Valem até o fim dela. */
export function readNotices({ proof: current, baseline }: RunState, ticket: readonly Case[]): Notice[] {
  const notices: Notice[] = [];
  if (current !== undefined && (current.old ?? current.now) !== undefined) {
    for (const { id, expected } of ticket) {
      const given = current.proof.cases.find((item) => item.case === id)?.expected;
      if (given !== undefined && !matchesTicket(expected, given)) notices.push({ kind: 'mismatch', case: id, ticket: expected, proof: given });
    }
    const defect = ticket.some(({ old_code }) => old_code === 'fails');
    if (!defect && current.old !== undefined && alreadyPassed(current.old.cases)) notices.push({ kind: 'already_passed' });
    if (current.flaky.length > 0) notices.push({ kind: 'flaky', names: current.flaky });
  }
  if (current?.now?.undone !== undefined) notices.push({ kind: 'undone', names: current.now.undone });
  for (const item of baseline?.checks ?? []) {
    const { check, junit, exit, last, passed, known } = item;
    if (failsWhole(item)) notices.push({ kind: junit ? 'none_passes' : 'already_fails', check, exit, last });
    else if (junit && passed + known.length === 0) notices.push({ kind: 'no_tests', check });
  }
  return notices;
}

/** O que se perde com um item de `checks` que falha inteiro no código de partida. */
function failingText({ junit, exit, last }: Pick<BaselineCheck, 'junit' | 'exit' | 'last'>): string {
  const what = junit ? 'sem nenhum teste passar, e só vai mostrar falha a mais' : 'e não vai mostrar se algo piorou';
  return `já sai com ${exit} no código antigo, ${what}: ${shorten(last, MAX_VALUE) || 'não imprimiu nada'}`;
}

/** Por que a execução para antes do primeiro modelo: uma linha por item, e o que fazer na última. */
export function failingDetail(checks: readonly BaselineCheck[], id: string): string {
  return [
    ...checks.map((item) => `${oneLine(item.check)}: ${failingText(item)}`),
    `a caixa não tem rede nem deixa abrir outra caixa. Se o comando não serve: ovenbird cancel ${id}, corrija checks e rode outra vez. Se a falha é esperada, ou é o que este ticket conserta: ovenbird resume ${id}`,
  ].join('\n');
}

function noticeText(notice: Notice): string {
  switch (notice.kind) {
    case 'mismatch':
      return `${oneLine(notice.case)}: o ticket diz "${shorten(notice.ticket, MAX_VALUE)}", e a prova espera ${value(notice.proof)}; confira se é o mesmo`;
    case 'already_passed':
      return 'todos os casos já passavam antes da mudança; a prova não mostra que ela fez diferença';
    case 'flaky':
      return `este mesmo código falhou na prova anterior: ${someNames(notice.names, MAX_NAMES)}`;
    case 'undone':
      return `isto mudou na cópia fora da vez do agente, não pode mudar nesta execução, e foi desfeito: ${someNames(notice.names, MAX_NAMES)}`;
    case 'no_tests':
      return `${oneLine(notice.check)} não rodou nenhum teste no código antigo, e não vai mostrar se algo piorou`;
    case 'already_fails':
    case 'none_passes':
      return `${oneLine(notice.check)} ${failingText({ ...notice, junit: notice.kind === 'none_passes' })}`;
  }
}

function value(text: string): string {
  return `\`${shorten(normalize(text), MAX_VALUE)}\``;
}

/** O texto do `status`. */
export function proofLines(info: ProofInfo, ticket: readonly Case[]): string[] {
  const { number, side, late, unchanged, problems, cases = [], checks = [], evidence, notices } = info;
  const lines: string[] = [];
  const about = ({ case: id, ticket_expected: expected }: ShownCase): string[] => (expected === undefined ? [] : [`- ${oneLine(id)}: o ticket diz "${shorten(expected, MAX_VALUE)}"`]);
  if (side === 'old') {
    lines.push(`prova ${number}, no código antigo:`);
    for (const problem of problems ?? []) lines.push(problemLine(problem, ticket));
    for (const result of cases) lines.push(`- ${oneLine(result.case)}: ${oldText(result, ticket)}`, ...about(result));
  } else if (side === 'new') {
    lines.push(`prova ${number}, escrita ${late === true ? 'depois' : 'antes'} do código:`);
    if (unchanged) lines.push('- nada mudou em relação ao código antigo, então nenhum caso rodou');
    for (const result of cases) lines.push(`- ${oneLine(result.case)}: ${newText(result)}${result.accepted ? ACCEPTED : ''}`, ...about(result));
    if (!unchanged) {
      lines.push(`testes do projeto:${checks.length === 0 ? ' nenhum configurado' : ''}`);
      for (const check of checks) lines.push(...checkTexts(check).map((text) => `- ${oneLine(check.check)}: ${text}`));
    }
  }
  return [...lines, ...notices.map((notice) => `atenção: ${notice}`), ...(evidence === undefined ? [] : [`evidência: ${evidence}`])];
}

const ACCEPTED = '; aceito por você sem prova';

function problemLine(problem: string, ticket: readonly Case[]): string {
  const id = ticket.map((item) => item.id).find((name) => problem.startsWith(`${name}: `));
  return id === undefined ? `- prova quebrada: ${oneLine(problem)}` : `- ${oneLine(id)}: prova quebrada: ${oneLine(problem.slice(id.length + 2))}`;
}

function oldText(result: ShownCase, ticket: readonly Case[]): string {
  const { outcome, why, expected = '', observed = '', detail = '' } = result;
  if (outcome === 'environment') return `a máquina não conseguiu rodar: ${shorten(detail, MAX_VALUE)}`;
  if (outcome === 'inconclusive') return `não dá para testar: ${untestedText(result)}`;
  if (!mustFail(result, ticket)) return outcome === 'passed' ? 'já passa' : 'ainda não passa';
  if (outcome === 'passed') return `já passa, e precisava falhar: veio ${value(observed)}`;
  return why === 'different' ? `falhou, como devia: esperado ${value(expected)}, veio ${value(observed)}` : `prova quebrada: ${oneLine(detail)}`;
}

function newText(result: ShownCase): string {
  const { outcome, why, expected = '', observed = '', detail = '', before } = result;
  if (outcome === 'environment') return `a máquina não conseguiu rodar: ${shorten(detail, MAX_VALUE)}`;
  if (outcome === 'inconclusive') return `não deu para testar: ${untestedText(result)}`;
  if (outcome === 'passed') return `passou: esperado ${value(expected)}; antes da mudança ${beforeText(before)}`;
  if (why === 'different') return `falhou: esperado ${value(expected)}, veio ${value(observed)}`;
  return `falhou: ${silenceText(result).replace(/^não respondeu/, 'terminou sem responder')}`;
}

function beforeText(before: CaseResult | undefined): string {
  if (before?.outcome === 'passed') return 'já passava';
  if (before?.why === 'memory') return before.detail ?? '';
  return before?.why === 'different' ? `veio ${value(before.observed ?? '')}` : 'não respondia';
}

const EXIT_ONLY = '; só o código de saída foi comparado, então teste apagado ou pulado não aparece';

/** O que se sabe de um item de `checks`, uma frase para cada coisa. */
export function checkTexts({ outcome, why, exit, junit, detail = '', worse, missing, known, unclear, dropped, accepted }: ShownCheck): string[] {
  const end = accepted ? ACCEPTED : '';
  if (outcome === 'environment') return [`a máquina não conseguiu rodar: ${shorten(detail, MAX_VALUE)}${end}`];
  if (why === 'timeout') return [`passou de ${detail} segundos`];
  if (why === 'memory') return [detail];
  if (why === 'no_report') return ['não gravou um relatório que dê para ler'];
  const newError = why === 'exit' ? [`falhou: saiu com ${exit}, e antes saía com 0`] : [];
  if (!junit) return [`${newError[0] ?? (exit === 0 ? 'passou' : 'já falhava antes, e não dá para saber se piorou')}${EXIT_ONLY}`];
  const older = known.length === 0 ? '' : `; ${known.length} já falhavam antes: ${someNames(known, MAX_NAMES)}`;
  return [
    ...newError,
    ...(worse.length === 0 ? [] : [`pioraram ${worse.length}: ${someNames(worse, MAX_NAMES)}`]),
    ...(missing.length === 0 ? [] : [`sumiram ou foram pulados ${missing.length}: ${someNames(missing, MAX_NAMES)}${end}`]),
    ...(unclear.length === 0 ? [] : [`${UNCLEAR}: ${someNames(unclear, MAX_NAMES)}${end}`]),
    ...(why === 'unexplained' ? [`saiu com ${exit} sem nenhum teste falhando, e não dá para saber se piorou${end}`] : []),
    ...(outcome === 'passed' ? [`nenhum piorou${older}`] : []),
    ...(dropped.length === 0 ? [] : [`${dropped.length} que já falhavam sumiram ou foram pulados: ${someNames(dropped, MAX_NAMES)}`]),
  ];
}

function lastReview(flow: Flow, state: RunState): Result | undefined {
  const step = Object.entries(flow.steps).find(([, given]) => given.kind === 'agent' && given.role === 'reviewer')?.[0];
  return step === undefined ? undefined : state.results.get(step);
}

/** As regras do repositório que ficaram de fora. Nada, enquanto ninguém revisou e a mudança não foi entregue. */
export function toRuleReport(flow: Flow, state: RunState): RuleReport | undefined {
  const result = lastReview(flow, state);
  const deliver = deliverStep(flow);
  const ended = state.status === 'delivered' || state.current === 'delivered' || (deliver !== undefined && state.current === deliver);
  if (result === undefined && !ended) return undefined;
  const review = result === undefined || result.verdict === 'skipped' ? undefined : (result.data as { review: ReviewResult }).review;
  return reportRules(state.plan?.rules ?? [], review, ended);
}

export function toReviewerInfo(flow: Flow, state: RunState): ReviewerInfo | undefined {
  const result = lastReview(flow, state);
  if (result === undefined) return undefined;
  if (result.verdict === 'skipped') return { state: 'skipped', findings: [], notes: [], guards: [] };
  const { findings, notes, guards } = (result.data as { review: ReviewResult }).review;
  const open = hasDefect(result);
  const deliver = deliverStep(flow);
  // Com um passo de entrega no meio, o anterior ao fim nunca é da pessoa: vale ela ter respondido depois do último defeito.
  const isDelivered = deliver === undefined
    ? state.status === 'delivered' && state.previous !== null && own(flow.steps, state.previous.step)?.kind === 'person'
    : state.answeredDefect !== undefined && (state.status === 'delivered' || state.current === deliver || state.current === 'delivered');
  const now = state.proof?.now?.tree;
  return { state: open ? 'defect' : 'clean', findings, notes, guards, ...(open && isDelivered ? { delivered_anyway: true as const } : {}), ...(state.touched || (now !== undefined && now !== state.reviewed) ? { outdated: true as const } : {}) };
}

export function reviewerLines({ state, findings, notes, guards, delivered_anyway: anyway, outdated }: ReviewerInfo): string[] {
  if (state === 'skipped') return ['revisão: desligada no projeto'];
  const confirmed = findings.filter((finding) => finding.confirmed);
  const count = confirmed.length;
  return [
    `revisão: ${count === 0 ? 'nenhum defeito confirmado' : `${count} ${count === 1 ? 'defeito confirmado' : 'defeitos confirmados'}`}${outdated ? ', num código que mudou depois' : ''}`,
    ...confirmed.map(({ id, text, at, expected, observed = '', why, detail = '' }) => {
      const seen = why === 'silent' ? `não respondeu${detail === '' ? '' : `: ${shorten(detail, MAX_VALUE)}`}` : why === 'not_started' ? `a máquina não conseguiu rodar de novo: ${shorten(detail, MAX_VALUE)}` : `veio ${value(observed)}`;
      return `- ${id}: ${shorten(text, 500)}${at.trim() === '' ? '' : ` (${shorten(at, MAX_VALUE)})`}: esperado ${value(expected)}, ${seen}${anyway ? '; entregue assim por você' : ''}`;
    }),
    ...findings.filter((finding) => !finding.confirmed).map(({ text, reason = '' }) => `- observação: ${shorten(text, 500) || '(sem texto)'}; não bloqueia: ${reason}`),
    ...notes.map((note) => `- observação: ${shorten(note, 500)}`),
    ...(guards.length === 0 ? [] : ['o que nunca pode acontecer, segundo o revisor, sem conferência do Ovenbird:']),
    ...guards.map(({ never, code, test }) => `- ${shorten(never, 500)}: protege: ${shorten(code, MAX_VALUE) || 'nada'}; teste que cai sem isso: ${shorten(test, MAX_VALUE) || 'nenhum'}`),
  ];
}

