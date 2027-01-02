import path from 'node:path';
import { oneLine } from './errors.ts';
import { seenText } from './findings.ts';
import { deliverStep, type Fields, type Flow, hasProof, isApproval, isDeliver, isProve, isRecord, isTerminal, own, proveStep } from './flow.ts';
import type { Slot } from './journal.ts';
import { caseLine, checkLines, failsWhole, UNCHANGED } from './proof.ts';
import type { CaseResult, CheckResult, Finding, Outcome } from './results.ts';
import { shorten } from './text.ts';
import { isAdjusted } from './review.ts';
import { CHECKS_FAILING, isAwaiting, type Result, reviewState, type RunState } from './state.ts';
import { isExample } from './store.ts';
import { toSlug } from './publishing.ts';
import type { Times } from './times.ts';

/** Em que coluna do quadro uma execução está. */
export type Column = 'queue' | 'proof' | 'code' | 'check' | 'you' | 'delivered';

/** A ordem das colunas na tela. */
const COLUMNS: readonly Column[] = ['queue', 'proof', 'code', 'check', 'you', 'delivered'];

/** Quanto tempo uma entrega que não pede mais nada fica no quadro, contado da entrega. */
const KEPT_MS = 7 * 86_400_000;

/** O resultado de um caso no quadro: passou, falhou, ou não deu para testar. */
export type Mark = 'passed' | 'failed' | 'unknown';

/** Uma linha do cartão: `Hoje`, ou o número de uma tentativa provada, com o resultado de cada caso na ordem em que a prova os gravou. */
export type Row = { label: string; cases: { id: string; mark: Mark }[] };

/**
 * O que a pessoa precisa responder ou decidir: a pergunta, e o motivo, quando há um. `since` é a hora em que a espera começou, e
 * `ago` é o tempo dela até o `at` do quadro; os dois faltam juntos quando não há hora.
 */
export type Wait = { question: string; why?: string; since?: string; ago?: string };

/**
 * `review` é o texto da avaliação, e só vem em `delivered`. `counted` só vem, e é sempre falso, numa execução que não pode ser
 * lida e tem condutor vivo: ela não está parada, e fica fora da contagem.
 */
export type Card = {
  run: string;
  project: string;
  title: string;
  column: Column;
  /** A frase do que a execução faz agora, ou do que ela espera. Falta em `you` e em `delivered`. */
  line?: string;
  review?: string;
  counted?: false;
  /** Os casos no código de hoje ou em cada tentativa provada. Falta em `you` e quando não há linha nenhuma. */
  rows?: Row[];
  /** Por que a última tentativa voltou, da prova ou da revisão. Falta em `you`, em `delivered`, no passo de entrega e quando nada voltou. */
  back?: string;
  /** O tempo de trabalho e o gasto dos agentes, como no `status`. Falta em `you` e antes da primeira etapa. */
  foot?: string;
  /** Só vem em `you`, em todo cartão de lá: a pergunta do que a pessoa resolve, o motivo quando há, e desde quando espera. Falta nas outras colunas. */
  wait?: Wait;
  /** Só vem em `you`, e só quando a execução espera uma resposta: `approve` no passo que aprova o ticket, e `answer` nos outros. */
  act?: 'approve' | 'answer';
};
export type Board = {
  v: 1;
  type: 'board';
  at: string;
  cards: Card[];
  /**
   * `cancelled` e `old` contam o que ficou fora do quadro: as canceladas e as entregas antigas. `beside` só vem quando outro
   * projeto tem o mesmo `name`: é o texto que distingue este do outro.
   */
  projects: { key: string; name: string; beside?: string; cancelled: number; old: number }[];
  /** Falta quando as vagas não podem ser lidas. Com `machine.json` inválido, `problem` é o erro dele, como `readMachine` o dá. */
  slots?: Record<Slot, { busy: number; total: number }> | { problem: string };
  /** O gasto dos agentes desde a meia-noite da máquina, em todas as execuções. `at_least` só vem quando falta gasto; o leitor sempre escreve o campo. */
  today?: { usd: number; at_least?: true };
};

/** Como cada resultado de caso aparece no quadro. `inconclusive` e `environment` não são nem passou nem falhou. */
const MARKS: Record<Outcome, Mark> = { passed: 'passed', failed: 'failed', inconclusive: 'unknown', environment: 'unknown' };

/**
 * Os casos de um `data` de prova, na ordem gravada. `undefined` quando não há caso, ou quando um item não tem a forma esperada:
 * uma lista com caso a menos enganaria, e aí a linha inteira falta.
 */
function casesOf(data: unknown): Row['cases'] | undefined {
  if (!isRecord(data) || !Array.isArray(data.cases) || data.cases.length === 0) return undefined;
  const cases: Row['cases'] = [];
  for (const item of data.cases as unknown[]) {
    if (!isRecord(item) || typeof item.case !== 'string' || typeof item.outcome !== 'string') return undefined;
    const mark = own(MARKS, item.outcome);
    if (mark === undefined) return undefined;
    cases.push({ id: item.case, mark });
  }
  return cases;
}

/**
 * As linhas do cartão: uma por tentativa provada, com o número dela na lista de tentativas; sem nenhuma, `Hoje`, com o que a
 * prova mostrou no código antigo. Num fluxo sem prova, `check` é de um script qualquer, e por isso `hasProof` vem antes.
 */
function rowsOf({ flow, state }: Seen): Row[] {
  if (flow === undefined || state === undefined || !hasProof(flow)) return [];
  const tried = state.attempts.flatMap(({ check }, i): Row[] => {
    const cases = casesOf(check?.data);
    return cases === undefined ? [] : [{ label: `${i + 1}ª`, cases }];
  });
  if (tried.length > 0) return tried;
  const old = casesOf(state.proof?.old);
  return old === undefined ? [] : [{ label: 'Hoje', cases: old }];
}

/**
 * Por que a tentativa provada voltou: o primeiro caso que falhou, como a prova o escreve; sem caso, o primeiro item de `checks`
 * que falhou. Um caso que falhou sem a forma esperada não cai para outro item: a frase fica sem motivo.
 */
function provedReason(data: Fields): string | undefined {
  if (data.why === 'unchanged') return UNCHANGED;
  if (!Array.isArray(data.cases) || !Array.isArray(data.checks)) return undefined;
  const failedCase = (data.cases as unknown[]).find((item): item is Fields => isRecord(item) && item.outcome === 'failed');
  if (failedCase !== undefined) return isFailedCase(failedCase) ? caseLine(failedCase as unknown as CaseResult) : undefined;
  const failedCheck = (data.checks as unknown[]).find((item): item is Fields => isRecord(item) && item.outcome === 'failed');
  return failedCheck === undefined ? undefined : checkLines(failedCheck as unknown as CheckResult)[0];
}

/** Um caso que falhou tem o que `caseLine` precisa: o nome, o esperado, e o que se viu, conforme o motivo. */
function isFailedCase(item: Fields): boolean {
  if (typeof item.case !== 'string' || typeof item.expected !== 'string') return false;
  if (item.why === 'silent') return true;
  if (item.why === 'timeout' || item.why === 'memory') return typeof item.detail === 'string';
  return typeof item.observed === 'string';
}

/** Por que a revisão voltou: o primeiro achado confirmado, com o esperado e o que se viu. */
function reviewedReason(data: Fields): string | undefined {
  if (!isRecord(data.review) || !Array.isArray(data.review.findings)) return undefined;
  const finding = (data.review.findings as unknown[]).find((item): item is Fields => isRecord(item) && item.confirmed === true);
  if (finding === undefined || typeof finding.expected !== 'string') return undefined;
  if (finding.why !== 'silent' && finding.why !== 'not_started' && typeof finding.observed !== 'string') return undefined;
  return `esperado ${shorten(finding.expected)}, ${seenText(finding as Finding)}`;
}

/**
 * O motivo de um resultado, pelo `read` dele; sem ele, a primeira linha não vazia do resumo. Um `data` fora da forma não derruba
 * o quadro: qualquer erro de `read` conta como sem motivo.
 */
function reasonOf({ summary, data }: Pick<Result, 'summary' | 'data'>, read: (data: Fields) => string | undefined): string {
  let reason: string | undefined;
  if (isRecord(data)) {
    try {
      reason = read(data);
    } catch {
      reason = undefined;
    }
  }
  if (reason !== undefined) return reason;
  if (typeof summary !== 'string') return '';
  return summary
    .split(/[\r\n\u2028\u2029]+/)
    .map((line) => shorten(line))
    .find((line) => line !== '') ?? '';
}

/**
 * O motivo de um resultado que mandou a execução de volta: o da prova da mudança e o da revisão, como o cartão os escreve; nos
 * outros passos, a primeira linha do resumo. Sem motivo, é um texto vazio. O quadro e o painel usam esta mesma conta.
 */
export function returnReason(flow: Flow, result: Pick<Result, 'step' | 'summary' | 'data'>): string {
  const step = own(flow.steps, result.step);
  let read: (data: Fields) => string | undefined = () => undefined;
  if (step !== undefined && isProve(step) && step.prove === 'new') read = provedReason;
  else if (step !== undefined && step.kind === 'agent' && step.role === 'reviewer') read = reviewedReason;
  return reasonOf(result, read);
}

/**
 * A frase de volta de uma execução, ou `undefined` quando nada voltou. A prova vem antes: a revisão só roda depois de a prova
 * passar, então uma prova que falha agora é a volta mais nova. Aprovar outra versão do ticket limpa `results`, e com ele as duas.
 */
function backOf({ flow, state }: Seen): string | undefined {
  if (flow === undefined || state === undefined) return undefined;
  // No passo de entrega a pessoa já aceitou o que há: a volta some.
  const deliver = deliverStep(flow);
  if (deliver !== undefined && shownStep(flow, state) === deliver) return undefined;
  const prove = proveStep(flow, 'new');
  const proved = prove === undefined ? undefined : state.results.get(prove);
  let reason: string;
  if (proved?.verdict === 'failed') {
    reason = returnReason(flow, proved);
  } else {
    const reviewer = Object.entries(flow.steps).find(([name, step]) => step.kind === 'agent' && step.role === 'reviewer' && state.results.get(name)?.verdict === 'defect');
    if (reviewer === undefined) return undefined;
    reason = returnReason(flow, state.results.get(reviewer[0])!);
  }
  return reason === '' ? 'Voltou' : oneLine(`Voltou: ${reason}`);
}

/**
 * Uma execução como o disco a mostra. `project` falta quando o `project.json` não pôde ser lido; `flow` e `state` faltam
 * quando a execução não pôde ser lida; `hasEvidence` diz se a evidência dos testes do projeto está inteira.
 */
export type Seen = {
  run: string;
  title: string;
  /** `origin` é o `remote.origin.url` como o git o dá; falta se não há um, ou se ele não pôde ser lido. `name` é o texto do `project.json`, ainda sem conferir. */
  project?: { name: string; repository: string; origin?: string };
  flow?: Flow;
  state?: RunState;
  hasEvidence: boolean;
  /** Só numa fila de vaga: o `machine.json` não é válido, e a fila está presa. */
  hasBadMachine?: boolean;
  /** Só numa fila de vaga com `machine.json` inválido: o erro dele, como `readMachine` o dá, com o caminho na frente. */
  machineProblem?: string;
  /** Só numa espera de outra execução: para cada dependência que falta, o que a pessoa precisa fazer, ou null se ela anda sozinha. */
  awaited?: readonly (string | null)[];
  /** Só numa espera de outra execução: o título do cartão da primeira que falta, ou o identificador dela. Falta se ela não tem execução. */
  awaitedTitle?: string;
  /** Só numa fila de vaga: o lugar na fila, se deu para saber. */
  position?: number;
  /** Só numa execução que caiu: a hora da última escrita dela, como `diedAt`, de `store.ts`, a dá. Falta se não pôde ser lida; aí vale o último evento. */
  diedAt?: string;
  /** Só numa execução que não pode ser lida: se há condutor vivo. */
  isConducted?: boolean;
  /** Só numa execução que não pode ser lida: o erro da leitura, como `viewRun` o dá. */
  problem?: string;
  /** Só numa execução que falhou por outro motivo que a queda: o passo gravado no último `failed`. Falta se não pôde ser lido. */
  failedStep?: string;
  /** O tempo por etapa, como o `status`. Falta em `you`, fora do quadro e quando não pôde ser lido. */
  times?: Times;
  /** O gasto já escrito com duas casas e vírgula, e se ele é incompleto. Falta enquanto nenhum gasto foi gravado. */
  spent?: { usd: string; incomplete: boolean };
  /** Só numa aprovação: quantos casos o ticket tem, se deu para contar. */
  cases?: number;
  /** Só numa parada por gasto ou tempo: os limites inteiros do `runtime.json` que existem, com o gasto já escrito com duas casas e vírgula. */
  limits?: { usd?: string; minutes?: number };
};

/**
 * As vagas como o disco as mostra: quantas entradas com dono há em cada tipo, sem o teto, e os totais; ou o `problem` do
 * `machine.json`, quando não dá para contar.
 */
export type SeenSlots = { alive: Record<Slot, number>; totals: Record<Slot, number> } | { problem: string };

/**
 * O gasto de uma execução, para o `today`. `recorded` são os gastos gravados, cada um com a hora do evento que o gravou; `usd`
 * falta quando o que foi gravado não é número. `died` são as horas em que a execução caiu. `incomplete` é a conta do `ao menos`
 * do `status`. `written` é a última escrita, e só vem numa execução que não pode ser lida ou com um gasto que não é número.
 */
export type Spend = { recorded: { at: string; usd: number | undefined }[]; died: string[]; incomplete: boolean; written?: string };

/**
 * Monta o quadro: um cartão por execução que está no quadro, na ordem da tela, e um projeto por chave, mesmo sem cartão. Os
 * clones da mesma origem são um projeto só. As canceladas e as entregas antigas não viram cartão: contam no projeto, em
 * `cancelled` e `old`. Com `slots`, o quadro traz as vagas; sem ele, o campo não vem. Com `today`, o quadro traz o gasto de hoje; sem ele, o
 * campo não vem.
 */
export function board(seen: readonly Seen[], at: string, slots?: SeenSlots, today?: Board['today']): Board {
  const projects = new Map<string, Named & { cancelled: number; old: number }>();
  const shown: Shown[] = [];
  for (const one of seen) {
    const project = projectOf(one.project);
    if (!projects.has(project.key)) projects.set(project.key, { ...project, cancelled: 0, old: 0 });
    const counts = projects.get(project.key)!;
    const place = placeOf(one, at);
    if (place === 'old') counts.old += 1;
    else if (place === 'cancelled') counts.cancelled += 1;
    else {
      const rows = place.column === 'you' ? [] : rowsOf(one);
      const back = place.column === 'you' || place.column === 'delivered' ? undefined : backOf(one);
      const foot = place.column === 'you' ? undefined : footOf(one);
      const when = whenOf(place.column, one);
      const wait = place.column === 'you' ? { ...waitOf(one, at), ...sinceOf(one, at) } : undefined;
      const act = place.column === 'you' ? actOf(one) : undefined;
      const card: Card = {
        run: one.run,
        project: project.key,
        title: one.title === '' ? one.run : one.title,
        ...place,
        ...(rows.length === 0 ? {} : { rows }),
        ...(back === undefined ? {} : { back }),
        ...(foot === undefined ? {} : { foot }),
        ...(wait === undefined ? {} : { wait }),
        ...(act === undefined ? {} : { act }),
      };
      shown.push({ card, when });
    }
  }
  const cards = shown.toSorted(byScreen).map(({ card }) => card);
  return {
    v: 1,
    type: 'board',
    at,
    cards,
    projects: distinguish([...projects.values()]),
    ...(slots === undefined ? {} : { slots: slotsOf(slots) }),
    ...(today === undefined ? {} : { today }),
  };
}

/**
 * O gasto de hoje: a soma dos gastos gravados de `since` até `at`, em todas as execuções, arredondada a quatro casas só no total.
 * `at_least` vem quando falta gasto: uma execução incompleta com gasto ou queda de hoje, ou uma escrita de hoje que não pode ser lida.
 * Uma hora que não é data dá NaN, e toda comparação com NaN é falsa: não conta.
 */
export function todayOf(spends: readonly Spend[], since: string, at: string): NonNullable<Board['today']> {
  const [from, to] = [Date.parse(since), Date.parse(at)];
  const isToday = (hour: string): boolean => {
    const time = Date.parse(hour);
    return time >= from && time <= to;
  };
  const sum = spends
    .flatMap(({ recorded }) => recorded)
    .filter((one) => isToday(one.at))
    .reduce((total, { usd }) => total + (usd ?? 0), 0);
  const isShort = spends.some(({ recorded, died, incomplete, written }) => (incomplete && (recorded.some((one) => isToday(one.at)) || died.some(isToday))) || (written !== undefined && isToday(written)));
  return { usd: Number(sum.toFixed(4)), ...(isShort ? { at_least: true as const } : {}) };
}

/**
 * As vagas do quadro: `busy` é o que está ocupado, e não passa do total; quem espera na fila não entra na conta. Com `problem`,
 * o quadro leva só o erro.
 */
function slotsOf(slots: SeenSlots): NonNullable<Board['slots']> {
  if ('problem' in slots) return { problem: slots.problem };
  const of = (slot: Slot): { busy: number; total: number } => ({ busy: Math.min(slots.alive[slot], slots.totals[slot]), total: slots.totals[slot] });
  return { agent: of('agent'), proof: of('proof') };
}

/**
 * Se dois quadros se escrevem igual, sem a hora de fora (`at`): é o que o leitor aberto compara para não escrever o mesmo de
 * novo. Qualquer outra diferença conta, também a de um `since`.
 */
export function sameBoard(a: Board, b: Board): boolean {
  return JSON.stringify({ ...a, at: '' }) === JSON.stringify({ ...b, at: '' });
}

/** Onde uma execução fica: fora do quadro (cancelada, ou entrega antiga), ou num cartão, com o texto da avaliação se é entrega. */
type Place = 'old' | 'cancelled' | { column: Column; line?: string; review?: string; counted?: false };

/**
 * A etiqueta do gasto, como o pé do cartão a escreve: `US$ 0,22`, com `ao menos` na frente quando a conta ficou incompleta. Falta
 * sem etapa ou sem gasto gravado. A confirmação de cancelar usa o mesmo texto, para não haver duas contas.
 */
export function spentPart({ times, spent }: Seen): string | undefined {
  if (times === undefined || times.stages.length === 0 || spent === undefined) return undefined;
  return `${spent.incomplete ? 'ao menos ' : ''}US$ ${spent.usd}`;
}

/**
 * As partes do pé do cartão, na ordem: o tempo de trabalho e, se há, o gasto: `6 min` e `US$ 0,22`. O tempo é o `total` do
 * `status`, em segundos; o quadro escreve minutos para baixo. Sem nenhuma etapa, não há partes; sem gasto gravado, sai só o
 * tempo. O painel usa as mesmas partes como etiquetas; `footOf` as junta com ` · `, para não haver duas contas.
 */
export function footParts(one: Seen): string[] {
  const { times } = one;
  if (times === undefined || times.stages.length === 0) return [];
  // Abaixo de um minuto, "ao menos menos de 1 min" não diz nada.
  const late = times.total >= 60 && times.stages.some(({ at_least: atLeast }) => atLeast === true);
  const worked = `${late ? 'ao menos ' : ''}${workedText(times.total)}`;
  const spent = spentPart(one);
  return spent === undefined ? [worked] : [worked, spent];
}

/** O pé do cartão: as partes de `footParts` juntadas com ` · `, ou `undefined` quando não há nenhuma. */
function footOf(one: Seen): string | undefined {
  const parts = footParts(one);
  return parts.length === 0 ? undefined : parts.join(' · ');
}

/** Minutos para baixo: `menos de 1 min`, `6 min`, `1 h`, `1 h 2 min`. Os segundos não entram. */
function workedText(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  if (minutes < 1) return 'menos de 1 min';
  if (minutes < 60) return `${minutes} min`;
  const [hours, rest] = [Math.floor(minutes / 60), minutes % 60];
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

/**
 * Se o cartão de uma execução tem pé. O leitor usa isto para só ler os eventos de quem vira cartão fora de `you`: uma entrega
 * antiga, ou uma cancelada, não precisa do tempo.
 */
export function hasFoot(one: Seen, at: string): boolean {
  const place = placeOf(one, at);
  return typeof place !== 'string' && place.column !== 'you';
}

function placeOf(one: Seen, at: string): Place {
  const shows = showsOf(one);
  if (shows === undefined) return 'cancelled';
  const { column } = shows;
  if (column !== 'delivered') {
    // Uma execução que não pode ser lida e tem condutor vivo não está parada: fica fora da contagem.
    const unreadable = one.flow === undefined || one.state === undefined;
    return unreadable && one.isConducted === true ? { ...shows, counted: false } : shows;
  }
  try {
    const state = one.state!;
    // Sete dias exatos ainda aparecem. Uma data ilegível também mantém o cartão, porque a comparação dá falso.
    if (!asksMore(state) && Date.parse(at) - Date.parse(state.endedAt!) > KEPT_MS) return 'old';
    const review = reviewText(state);
    return review === undefined ? { column } : { column, review };
  } catch {
    // Uma avaliação que não dá para entender não pode derrubar o quadro nem sumir: a pessoa precisa olhar.
    return { column: 'you' };
  }
}

/** Uma entrega ainda pede algo: uma recusa ou um defeito sem caso, ou uma avaliação que falta fora dos exemplos. */
function asksMore(state: RunState): boolean {
  if (state.review.items.some(({ case: recorded }) => recorded === undefined)) return true;
  return reviewState(state.review) === 'unreviewed' && !isExample(state.project);
}

/** O texto da avaliação de uma entrega. Um exemplo sem avaliação não tem texto. */
function reviewText(state: RunState): string | undefined {
  switch (reviewState(state.review)) {
    case 'unreviewed':
      return isExample(state.project) ? undefined : 'Falta avaliar';
    case 'accepted':
      return isAdjusted(state.review.accepted?.compared) ? 'Aceita com ajuste' : '✓ Aceita';
    case 'defective':
      return 'Aceita, com defeito depois';
    case 'refused':
      return 'Recusada';
  }
}

/**
 * A hora de um texto de fora, como a hora que o quadro mostra: a mesma que `Date` lê, escrita como `toISOString()`. Um texto que
 * não é data, ou que fica vazio depois de `oneLine`, não tem hora.
 */
function hourOf(value: unknown): string | undefined {
  const text = shownText(value);
  if (text === undefined) return undefined;
  const hour = new Date(text);
  return Number.isNaN(hour.valueOf()) ? undefined : hour.toISOString();
}

/**
 * A hora que ordena um cartão dentro da coluna, e de onde sai `since`. `undefined` vai ao fim da coluna. Em "Sua vez", a espera
 * conta do último evento, e só quando a execução está parada de verdade, ou presa numa fila: o último evento de uma fila é a
 * entrada nela (critério 30 da spec). Numa execução que caiu, vale a última escrita dela, e uma hora que não é data conta como
 * sem hora.
 */
function whenOf(column: Column, { state, diedAt }: Seen): string | undefined {
  if (column === 'delivered') return state?.endedAt;
  if (column === 'you') {
    if (state === undefined) return undefined;
    const stuck = state.status === 'waiting' || state.status === 'failed' || (state.status === 'running' && isQueued(state));
    return stuck ? hourOf(diedAt) ?? hourOf(state.lastAt) : undefined;
  }
  return state?.createdAt;
}

type Shown = { card: Card; when: string | undefined };

/**
 * O tempo de uma espera até o `at` do quadro, com uma unidade só, arredondada para baixo: `agora`, `há 17 min`, `há 3 h`,
 * `há 1 dia`. A escala é a de `idleText`, de `report.ts`, que diz os segundos; ele não é importado aqui, para o quadro não
 * carregar o relatório inteiro. Uma hora no futuro também é `agora`.
 */
function agoText(since: string, at: string): string {
  const minutes = Math.floor((Date.parse(at) - Date.parse(since)) / 60_000);
  if (minutes < 1) return 'agora';
  if (minutes < 60) return `há ${minutes} min`;
  if (minutes < 1440) return `há ${Math.floor(minutes / 60)} h`;
  const days = Math.floor(minutes / 1440);
  return days === 1 ? 'há 1 dia' : `há ${days} dias`;
}

/**
 * Desde quando uma espera de `you` dura, e o tempo dela até `at`, como o cartão os mostra. Sem hora, nenhum dos dois. A caixa da
 * aprovação do painel usa esta mesma conta.
 */
export function sinceOf(one: Seen, at: string): Pick<Wait, 'since' | 'ago'> {
  const since = whenOf('you', one);
  return since === undefined ? {} : { since, ago: agoText(since, at) };
}

/** A ordem da tela: pela coluna; dentro dela, pela hora, e no empate, pelo identificador. */
function byScreen(a: Shown, b: Shown): number {
  const byColumn = COLUMNS.indexOf(a.card.column) - COLUMNS.indexOf(b.card.column);
  if (byColumn !== 0) return byColumn;
  return compareWhen(a.when, b.when, a.card.column === 'delivered') || a.card.run.localeCompare(b.card.run);
}

/** Sem hora, vai ao fim. Entre horas, a mais antiga primeiro, ou a mais nova primeiro quando `newestFirst`. Como `byNewest`, de `stats.ts`. */
function compareWhen(a: string | undefined, b: string | undefined, newestFirst: boolean): number {
  if (a === undefined || b === undefined) return (a === undefined ? 1 : 0) - (b === undefined ? 1 : 0);
  const order = a.localeCompare(b);
  return newestFirst ? -order : order;
}

/**
 * Um projeto como o quadro o junta: a chave, o nome, e os dois textos que o distinguem de outro de mesmo nome. `beside` é o
 * curto; `wide` é o que entra quando o curto ainda empata. Um projeto sem `beside` é o desconhecido, ou um sem texto.
 */
type Named = { key: string; name: string; beside?: string; wide?: string };

/**
 * Os endereços do `remote.origin.url` que o quadro entende. O primeiro é `https`, `http`, `ssh://` ou `git://`, com ou sem
 * usuário, senha e porta; o segundo, `file://`; o terceiro, `usuário@host:caminho`. Os outros são pastas, ou não dão para
 * entender. Nenhum deles guarda usuário, senha nem porta.
 */
const WITH_SCHEME = /^(?:https?|ssh|git|git\+ssh|ssh\+git|ftps?):\/\/(?:[^/]*@)?(\[[^\]/]+\]|[^/:@[\]]+)(?::\d*)?\/(.+)$/is;
const FILE = /^file:\/\/(?:localhost)?(\/.*)$/is;
const WITH_HOST = /^(?:[^/:]*@)?(\[[^\]/]+\]|[^/:@[\]]+):(.+)$/s;
/** Um protocolo, ou um programa, que o quadro não conhece: `s3://`, `ext::`. Não é pasta. */
const UNKNOWN_SCHEME = /^[a-z][a-z\d+.-]*:(?:\/\/|:)/i;
/** Um `:` antes de qualquer barra, sem host e caminho depois: `host:`. Não é pasta. */
const ANY_COLON = /^[^/]*:/;

/**
 * Onde o endereço aponta: o host, se é um servidor (em minúsculas), e o caminho dele, ainda com `.git` se tiver. Uma pasta não
 * tem host, e o caminho dela é absoluto. `undefined` para um endereço que não dá para entender.
 */
function addressOf(url: string, repository: string): { host?: string; where: string } | undefined {
  const slug = toSlug(url);
  if (slug !== undefined) return { host: 'github.com', where: slug };
  const scheme = WITH_SCHEME.exec(url);
  if (scheme !== null) return { host: scheme[1]!.toLowerCase(), where: decodeURIComponent(scheme[2]!) };
  const file = FILE.exec(url);
  if (file !== null) return { where: path.resolve(decodeURIComponent(file[1]!)) };
  if (UNKNOWN_SCHEME.test(url)) return undefined;
  const host = WITH_HOST.exec(url);
  if (host !== null) return { host: host[1]!.toLowerCase(), where: host[2]! };
  if (ANY_COLON.test(url)) return undefined;
  return { where: path.resolve(repository, url) };
}

/**
 * A chave, o nome e os textos de um projeto pela origem dele. Os clones da mesma origem têm a mesma chave, e o nome é a última
 * parte do caminho, sem `.git`. Uma origem que não dá para entender, ou sem nome, é `undefined`: o projeto segue sem origem.
 */
export function originOf(url: string, repository: string): Named | undefined {
  if (shownText(url) === undefined) return undefined;
  let address: { host?: string; where: string } | undefined;
  try {
    address = addressOf(url, repository);
  } catch {
    // Um `%` mal escrito não é um endereço: conta como sem origem.
    return undefined;
  }
  if (address === undefined) return undefined;
  const parts = address.where.split('/').filter((part) => part !== '');
  // `/srv/loja/.git` é o mesmo repositório que `/srv/loja`: o `.git` só sai do nome. `/srv/loja.git` continua outro.
  if (parts.at(-1) === '.git') parts.pop();
  const last = parts.pop();
  if (last === undefined) return undefined;
  const bare = last.replace(/\.git$/, '');
  const name = shownText(bare);
  if (name === undefined) return undefined;
  if (address.host === undefined) {
    const folder = `/${[...parts, last].join('/')}`;
    const text = `clone de ${oneLine(folder)}`;
    return { key: JSON.stringify({ folder }), name, beside: text, wide: text };
  }
  const { host } = address;
  const shownHost = shownText(host);
  if (shownHost === undefined) return undefined;
  // Só o GitHub não diferencia maiúsculas no caminho; nos outros servidores, `Ana/Loja` e `ana/loja` são repositórios diferentes.
  const place = [...parts, bare].join('/');
  const owner = shownText(parts.join('/'));
  return {
    key: JSON.stringify({ host, path: host === 'github.com' ? place.toLowerCase() : place }),
    name,
    beside: owner ?? shownHost,
    wide: owner === undefined ? shownHost : `${shownHost}/${owner}`,
  };
}

/**
 * O projeto de uma execução: pela origem, se o git deu uma que se entende; senão, pelo nome e pela pasta do `project.json`, como
 * em `projectKey` de `stats.ts`. Sem nome, é `unknown`, que não coincide com nenhum. Um projeto sem origem mostra a pasta dele.
 */
export function projectOf(project: Seen['project']): Named {
  const unknown = { key: 'unknown', name: 'projeto desconhecido' };
  if (project === undefined) return unknown;
  const origin = project.origin === undefined ? undefined : originOf(project.origin, project.repository);
  if (origin !== undefined) return origin;
  const name = shownText(project.name);
  if (name === undefined) return unknown;
  const where = shownText(project.repository);
  return { key: JSON.stringify([project.name, project.repository]), name, beside: where, wide: where };
}

/**
 * Os textos que distinguem os projetos de mesmo nome. Começa pelo `beside` de cada um; o que ainda empata troca pelo `wide`, e a
 * troca repete até nada mudar. Cada projeto troca uma vez só, então a conta termina. O `beside` sai só com outro de mesmo nome
 * e com texto.
 */
function distinguish(projects: readonly (Named & { cancelled: number; old: number })[]): Board['projects'] {
  const wide = new Set<number>();
  const textOf = (i: number): string | undefined => (wide.has(i) ? projects[i]!.wide : projects[i]!.beside);
  const clashes = (i: number): boolean => {
    const text = textOf(i);
    return text !== undefined && projects.some((other, j) => j !== i && other.name === projects[i]!.name && textOf(j) === text);
  };
  // Numa rodada, todos os que empatam trocam juntos: trocar um só faria o outro parecer único.
  let changing = true;
  while (changing) {
    const clashing = projects.flatMap((project, i) => (!wide.has(i) && project.wide !== undefined && clashes(i) ? [i] : []));
    clashing.forEach((i) => wide.add(i));
    changing = clashing.length > 0;
  }
  return projects.map((project, i) => {
    const text = textOf(i);
    const sameName = projects.some((other, j) => j !== i && other.name === project.name);
    return { key: project.key, name: project.name, ...(sameName && text !== undefined ? { beside: text } : {}), cancelled: project.cancelled, old: project.old };
  });
}

/** A coluna de uma execução, ou `undefined` quando ela é cancelada. Uma entrega antiga sai do quadro depois, em `placeOf`. */
export function columnOf(one: Seen): Column | undefined {
  return showsOf(one)?.column;
}

/** Coluna e frase de uma execução, escolhidas juntas: assim não há duas contas que possam discordar. `undefined` é cancelada. */
type Shows = { column: Column; line?: string };

/** Uma execução que não pode ser lida, ou um estado que não dá para entender, vai a `you`, e não some nem derruba o quadro. */
function showsOf(one: Seen): Shows | undefined {
  try {
    const { flow, state } = one;
    // Sem o fluxo ou o estado, a execução não pode ser lida: ela precisa da pessoa, e não some do quadro.
    if (flow === undefined || state === undefined) return { column: 'you' };
    switch (state.status) {
      case 'cancelled':
        return undefined;
      case 'delivered':
        return { column: 'delivered' };
      case 'waiting':
        // Esperar outra execução é fila, a não ser que uma dependência esteja presa: só a pessoa a solta.
        if (!isAwaiting(state)) return { column: 'you' };
        if (one.awaited?.some((stuck) => stuck !== null) === true) return { column: 'you' };
        return { column: 'queue', line: awaitedLine(one) };
      case 'running':
        return runningShows(flow, state, one);
      default:
        // Parada, falhada ou um estado que este quadro não conhece: a pessoa precisa olhar.
        return { column: 'you' };
    }
  } catch {
    // Um fluxo ou um estado que não dá para entender não pode derrubar o quadro.
    return { column: 'you' };
  }
}

/** Uma vaga que o quadro conhece. Uma vaga desconhecida, ou um `machine.json` inválido, deixam a fila presa. */
function isQueued(state: RunState): boolean {
  return state.queued === 'agent' || state.queued === 'proof';
}

function runningShows(flow: Flow, state: RunState, one: Seen): Shows {
  if (state.queued !== undefined) {
    return isQueued(state) && one.hasBadMachine !== true ? { column: 'queue', line: queueLine(state.queued, one.position) } : { column: 'you' };
  }
  const name = shownStep(flow, state);
  if (name === undefined) return { column: 'queue', line: 'Começando.' };
  if (runsChecks(flow, state, one.hasEvidence)) {
    const line = state.before === undefined ? 'Rodando os testes do projeto antes de começar.' : 'Rodando os testes do projeto na base nova.';
    return { column: 'proof', line };
  }
  return stepShows(flow, state, name);
}

/**
 * O passo que o cartão mostra: o atual; antes de um passo de pessoa, ou do fim, o último trabalho feito, para a coluna e a frase
 * dele valerem enquanto a pessoa decide. `undefined` quando não há trabalho feito ainda.
 */
function shownStep(flow: Flow, state: RunState): string | undefined {
  if (isTerminal(state.current) || own(flow.steps, state.current)?.kind === 'person') return state.lastWork?.result.step;
  return state.current;
}

/**
 * Os testes do projeto no código de partida precisam rodar antes do próximo passo. É a mesma conta de `needsBaseline`, em
 * `src/proving.ts`, com uma diferença: num passo que já começou, vale a coluna do passo. `needsBaseline` pede o `Journal` e o
 * ticket aprovado, que o quadro não tem, e por isso a conta é refeita aqui, com as mesmas funções.
 */
function runsChecks(flow: Flow, state: RunState, hasEvidence: boolean): boolean {
  if (state.started || !hasProof(flow)) return false;
  const step = own(flow.steps, state.current);
  if (step === undefined || !(step.kind === 'agent' || isProve(step))) return false;
  if (state.baseline === undefined || !hasEvidence) return true;
  // Antes do primeiro agente, um item que falha inteiro para a execução uma vez, e avisa a pessoa.
  const untold = state.toldFailing !== true && ![...state.visits.keys()].some((name) => own(flow.steps, name)?.kind === 'agent');
  return untold && state.baseline.checks.some(failsWhole);
}

/**
 * A coluna, a frase e a etapa de cada papel. Um papel novo precisa das três, para não ganhar uma coluna sem frase, nem uma
 * parada sem nome de etapa. A etapa é como a janela chama o passo num limite, numa queda ou numa falha: nunca o nome do passo.
 */
const ROLES: Record<string, { column: Column; line: (state: RunState, name: string) => string; stage: string }> = {
  tester: {
    column: 'proof',
    line: (state) => (state.proof === undefined && state.attempts.length === 0 ? 'Escrevendo a prova. Ainda não existe código novo.' : 'Escrevendo a prova de novo.'),
    stage: 'Escrever a prova',
  },
  planner: {
    column: 'code',
    line: (state) => (state.attempts.length === 0 ? 'Planejando a mudança.' : `Refazendo o plano para a ${state.attempts.length + 1}ª tentativa.`),
    stage: 'Planejar',
  },
  implementer: {
    column: 'code',
    // Antes de o passo começar, a tentativa dele ainda não está em `attempts`; quando ele roda, ou é o último trabalho, já está.
    line: (state, name) => `Escrevendo a ${state.attempts.length + (name === state.current && !state.started ? 1 : 0)}ª tentativa.`,
    stage: 'Implementar',
  },
  reviewer: { column: 'check', line: (state) => `O revisor relê a ${changeOf(state)}.`, stage: 'Revisar' },
};

/** A etapa de uma prova: no código de hoje, ou na mudança. */
const PROVE_STAGES: Record<string, string> = { old: 'Provar o código de hoje', new: 'Provar a mudança' };

/** Um texto de fora, como uma pergunta ou um resumo: uma linha só, sem controle; vazio conta como ausente. */
function shownText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = oneLine(value);
  return text === '' ? undefined : text;
}

/** Como a janela chama o passo: a etapa do papel ou da prova, `Entregar`, ou o nome do passo nos outros casos e nos desconhecidos. */
export function stageOf(flow: Flow, name: string): string | undefined {
  const step = own(flow.steps, name);
  const stage = step?.kind === 'agent' ? own(ROLES, step.role)?.stage : step !== undefined && isProve(step) ? own(PROVE_STAGES, step.prove) : step !== undefined && isDeliver(step) ? 'Entregar' : undefined;
  return stage ?? shownText(name);
}

/**
 * A pergunta de um passo de pessoa, e o motivo: num passo que aprova o ticket, a contagem dos casos; nos outros, a pergunta do
 * fluxo e o resumo do último trabalho. `undefined` quando não há pergunta que se possa escrever.
 */
function questionWait(flow: Flow, state: RunState, cases: number | undefined): Wait | undefined {
  const step = own(flow.steps, state.current);
  if (step === undefined || step.kind !== 'person') return undefined;
  if (isApproval(step)) {
    const count = cases === undefined || cases === 0 ? undefined : cases;
    const question = count === undefined ? 'O ticket está pronto. Aprova?' : `O ticket está pronto, com ${count === 1 ? '1 caso' : `${count} casos`}. Aprova?`;
    return { question };
  }
  const question = shownText(step.question);
  if (question === undefined) return undefined;
  const why = shownText(state.lastWork?.result.summary);
  return why === undefined ? { question } : { question, why };
}

/** O que a pessoa faz num cartão de `you`: aprova o ticket ou responde a uma pergunta. Nada numa parada, nem numa execução que não pode ser lida. */
function actOf({ flow, state }: Seen): Card['act'] {
  if (flow === undefined || state === undefined || state.status !== 'waiting' || state.reason !== undefined || isAwaiting(state)) return undefined;
  const step = own(flow.steps, state.current);
  if (step === undefined || step.kind !== 'person') return undefined;
  return isApproval(step) ? 'approve' : 'answer';
}

/**
 * Uma data como hora de quadro, na hora do computador: `às HH:MM` no mesmo dia de `at`, e `em DD/MM, às HH:MM` nos outros. Um texto
 * que não é data devolve `undefined`. O painel também a usa, para a hora da queda e a da volta de um limite (`src/panel.ts`).
 */
export function dayHour(when: string, at: string): string | undefined {
  const date = new Date(when);
  if (Number.isNaN(date.valueOf())) return undefined;
  const two = (n: number): string => String(n).padStart(2, '0');
  const hour = `${two(date.getHours())}:${two(date.getMinutes())}`;
  if (date.toDateString() === new Date(at).toDateString()) return `às ${hour}`;
  return `em ${two(date.getDate())}/${two(date.getMonth() + 1)}, às ${hour}`;
}

/** A data de volta de um limite, na hora do computador, na frase do cartão: `O limite volta às HH:MM.`, ou com o dia. */
function resetText(resetsAt: unknown, at: string): string | undefined {
  if (typeof resetsAt !== 'string') return undefined;
  const when = dayHour(resetsAt, at);
  return when === undefined ? undefined : `O limite volta ${when}.`;
}

/** A pergunta de uma parada por limite, e o que ela libera: o limite inteiro do `runtime.json`, sem somar o que já foi liberado. */
function limitWait(flow: Flow, state: RunState, limits: Seen['limits'], at: string): Wait | undefined {
  if (state.reason === 'paid_credits') return { question: 'O limite do plano acabou, e o agente passou a usar créditos pagos. Continuo?' };
  const stage = stageOf(flow, state.current);
  if (stage === undefined) return undefined;
  const where = state.started ? `no meio de ${stage}` : `antes de ${stage}`;
  switch (state.reason) {
    case 'time_limit':
      return limits?.minutes === undefined ? { question: `O tempo acabou ${where}. Continuo?` } : { question: `O tempo acabou ${where}. Continuo?`, why: `Continuar libera mais ${String(limits.minutes).replace('.', ',')} min.` };
    case 'cost_limit':
      return limits?.usd === undefined ? { question: `O limite de gasto acabou ${where}. Continuo?` } : { question: `O limite de gasto acabou ${where}. Continuo?`, why: `Continuar libera mais US$ ${limits.usd}.` };
    case 'usage_limit':
    case 'free_limit': {
      const what = state.reason === 'free_limit' ? 'A cota gratuita do opencode' : 'O limite do seu plano';
      const question = `${what} acabou ${where}. Continuo?`;
      const why = resetText(state.resetsAt, at);
      return why === undefined ? { question } : { question, why };
    }
    default:
      return undefined;
  }
}

/**
 * O lugar em que uma execução caiu, na frase do quadro. Sem condutor, a conta é a do passo atual: a espera de uma vaga ou de
 * outra execução diz `antes`, e nunca os testes do projeto, porque nada rodou ainda.
 */
function diedWhy(flow: Flow, state: RunState, hasEvidence: boolean): string | undefined {
  if (isTerminal(state.current)) return 'O Ovenbird caiu ao terminar.';
  const isWaiting = state.queued !== undefined || state.awaits !== undefined;
  if (!isWaiting && runsChecks(flow, state, hasEvidence)) return 'O Ovenbird caiu no meio dos testes do projeto.';
  const stage = stageOf(flow, state.current);
  if (stage === undefined) return undefined;
  return state.started && !isWaiting ? `O Ovenbird caiu no meio de ${stage}.` : `O Ovenbird caiu antes de ${stage}.`;
}

/** A espera de uma execução que caiu: a pergunta sempre, e o lugar da queda quando ele pôde ser escrito. */
function diedWait(flow: Flow, state: RunState, hasEvidence: boolean): Wait {
  const question = 'A execução parou sem terminar. Retomo?';
  try {
    const why = diedWhy(flow, state, hasEvidence);
    return why === undefined ? { question } : { question, why };
  } catch {
    return { question };
  }
}

/**
 * O que falhou numa execução, na frase do quadro. Os testes do projeto não citam etapa. Nas outras falhas, a etapa é a do passo
 * gravado no `failed`, e não a do passo atual. `changed_after_proof` nunca diz `antes`: `state.ts` volta o passo atual para a
 * prova, sem começar, mesmo quando o passo gravado já rodou.
 */
function failedQuestion(flow: Flow, state: RunState, failedStep: string | undefined): string | undefined {
  if (state.reason === CHECKS_FAILING) return 'Os testes do projeto já falham antes da mudança.';
  if (state.reason === 'checks_broken') return 'Não consegui rodar os testes do projeto.';
  if (failedStep === undefined) return undefined;
  if (isTerminal(failedStep) || own(flow.steps, failedStep) === undefined) return 'A execução falhou ao terminar.';
  const stage = stageOf(flow, failedStep);
  if (stage === undefined) return undefined;
  if (failedStep === state.current && !state.started && state.reason !== 'changed_after_proof') return `A execução falhou antes de ${stage}.`;
  return `A execução falhou em ${stage}.`;
}

/** A espera de uma execução que falhou: o que falhou, e o detalhe gravado como motivo, quando há texto. */
function failedWait(flow: Flow, state: RunState, failedStep: string | undefined): Wait | undefined {
  const question = failedQuestion(flow, state, failedStep);
  if (question === undefined) return undefined;
  const why = shownText(state.detail);
  return why === undefined ? { question } : { question, why };
}

/** A espera com a pergunta e, quando há texto de fora que não fica vazio depois de `oneLine`, o motivo. */
function waitWith(question: string, why: unknown): Wait {
  const text = shownText(why);
  return text === undefined ? { question } : { question, why: text };
}

/**
 * A espera de uma execução que tem fluxo e estado, pela regra da parada. `undefined` quando a regra não cobre a parada: quem
 * chama dá a pergunta de um motivo que a janela não conhece.
 */
function knownWait(one: Seen, flow: Flow, state: RunState, at: string): Wait | undefined {
  switch (state.status) {
    case 'failed':
      return state.reason === 'interrupted' ? diedWait(flow, state, one.hasEvidence) : failedWait(flow, state, one.failedStep);
    case 'waiting':
      if (isAwaiting(state)) return waitWith('A espera por outra execução precisa de você.', one.awaited?.map((stuck) => shownText(stuck)).find((text) => text !== undefined));
      return state.reason === undefined ? questionWait(flow, state, one.cases) : limitWait(flow, state, one.limits, at);
    case 'running':
      return state.queued !== undefined && one.hasBadMachine === true ? waitWith('A fila parou: machine.json tem um erro.', one.machineProblem) : undefined;
    default:
      return undefined;
  }
}

/**
 * A espera de uma execução pela regra da parada, ou `undefined` quando a regra não a cobre, ou ela dá erro. O quadro e o painel
 * usam esta mesma resposta para saber se conhecem a parada (`src/panel.ts`), e um erro conta como parada desconhecida nos dois.
 */
export function knownStop(one: Seen, at: string): Wait | undefined {
  const { flow, state } = one;
  if (flow === undefined || state === undefined) return undefined;
  try {
    return knownWait(one, flow, state, at);
  } catch {
    return undefined;
  }
}

/**
 * A espera de um cartão em `you`. Sem fluxo ou estado, a execução não pôde ser lida: a pergunta diz isso, e o motivo é o erro da
 * leitura. Com os dois, a regra da parada; uma parada que ela não cobre ganha a pergunta de motivo desconhecido, com o motivo
 * gravado. Um erro dentro da regra conta como não coberta, e o cartão segue. A caixa de uma parada por limite do painel usa esta
 * mesma conta, para a pergunta e a hora da volta.
 */
export function waitOf(one: Seen, at: string): Wait {
  const { flow, state } = one;
  if (flow === undefined || state === undefined) {
    const question = one.isConducted === true ? 'Esta execução anda, mas a janela não consegue lê-la. Atualize o Ovenbird e abra de novo.' : 'Não consigo ler esta execução.';
    return waitWith(question, one.problem);
  }
  return knownStop(one, at) ?? waitWith('A execução parou por um motivo que esta janela não conhece.', state.status === 'delivered' ? undefined : state.reason);
}

/** Como a frase chama a mudança: `mudança` sem tentativa, e a tentativa atual com ela. */
function changeOf(state: RunState): string {
  const count = state.attempts.length;
  return count === 0 ? 'mudança' : `${count}ª tentativa`;
}

/** A frase de uma espera numa vaga. A posição só entra quando deu para saber. */
function queueLine(slot: Slot, position?: number): string {
  const where = slot === 'agent' ? 'Espera vaga de agente' : 'Espera vaga de prova';
  return position === undefined ? `${where}.` : `${where}, ${position}ª na fila.`;
}

/** A frase de uma espera de outra execução: o título da primeira que falta, e quantas mais faltam. */
function awaitedLine({ awaited, awaitedTitle }: Seen): string {
  if (awaitedTitle === undefined || awaited === undefined || awaited.length === 0) return 'Espera outra execução.';
  const more = awaited.length > 1 ? ` e mais ${awaited.length - 1}` : '';
  return `Espera a execução ${oneLine(awaitedTitle)}${more}.`;
}

/** A frase do passo que a execução faz agora, ou que fez por último. Só vem junto de uma coluna que não é `you`. */
function stepLine(flow: Flow, state: RunState, name: string): string {
  const step = own(flow.steps, name)!;
  if (step.kind === 'agent') return own(ROLES, step.role)!.line(state, name);
  if (isProve(step)) return step.prove === 'old' ? 'Rodando a prova no código de hoje.' : `Rodando a prova na ${changeOf(state)}.`;
  if (isDeliver(step)) return 'Criando a branch da entrega.';
  return `Rodando o passo ${oneLine(name)}.`;
}

/** Coluna e frase de um passo. Quando a coluna é `you`, não há frase. */
function stepShows(flow: Flow, state: RunState, name: string): Shows {
  const column = stepColumn(flow, state, name);
  return column === 'you' ? { column } : { column, line: stepLine(flow, state, name) };
}

/** A coluna de um passo pelo tipo e pelo papel dele. O nome nunca entra. */
function stepColumn(flow: Flow, state: RunState, name: string): Column {
  const step = own(flow.steps, name);
  if (step === undefined) return 'you';
  if (step.kind === 'agent') return own(ROLES, step.role)?.column ?? 'you';
  if (isProve(step)) {
    if (step.prove === 'old') return 'proof';
    return step.prove === 'new' ? 'check' : 'you';
  }
  if (isDeliver(step)) return 'check';
  if (step.kind === 'script') {
    // Um script antes do implementador, num fluxo que o tem, ainda é prova do código de partida.
    const hasImplementer = Object.values(flow.steps).some((other) => other.kind === 'agent' && other.role === 'implementer');
    return hasImplementer && state.attempts.length === 0 ? 'proof' : 'check';
  }
  return 'you';
}
