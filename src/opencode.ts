// O que o opencode diz na saída, uma linha de evento JSON por vez. Funções puras: quem chama é que abre o processo e lê o arquivo.
import { oneLine } from './system/index.ts';
import { type Fields, isRecord } from './flow.ts';
import { type AgentOutcome, emptyStream, mayBeEvent, readAnswer, readOutcome } from './claude.ts';
import type { RunEvent, Usage } from './journal.ts';

/** A ferramenta com que o modelo entrega a resposta, e a de comando, com as de edição. */
const ANSWER_TOOL = 'ovenbird_answer';
const RUN_TOOL = 'ovenbird_run';
const EDIT_TOOLS = ['edit', 'write'];
/** As únicas ferramentas que o opencode pode usar. Qualquer outra que terminou bem é um desvio. */
const ALLOWED_TOOLS = ['edit', 'glob', 'grep', 'read', 'write', RUN_TOOL, ANSWER_TOOL];
/** Um id de conversa do opencode: `ses_` seguido só de letras e números. */
const SESSION = /^ses_[A-Za-z0-9]+$/;
/** Quantos caracteres da mensagem de um erro do provedor vão para o texto. */
const MESSAGE_LIMIT = 1000;
/** Quantos segundos sem avanço encerram a chamada. A spec fixa 10 minutos; só o teste troca, pela opção de `runOpencode`. */
const SILENT_SECONDS = 600;

/** O resumo de um trecho: o que a saída de uma chamada do opencode já disse. */
export type Turn = {
  /** Houve algum evento. */
  events: boolean;
  /** O primeiro `sessionID` de texto não vazio do trecho. */
  session?: string;
  /** Um evento trouxe outro `sessionID`. */
  switched: boolean;
  /** Houve ao menos um `step_finish`: o modelo respondeu. */
  spoke: boolean;
  /** A soma dos custos dos `step_finish`. */
  usd: number;
  /** Comandos que vieram depois de uma edição aceita. */
  cycles: number;
  /** Houve uma edição aceita, e nenhum comando depois dela. */
  edited: boolean;
  /** A primeira ferramenta fora da lista que terminou bem. */
  foreign?: string;
  /** A última `ovenbird_answer` que terminou bem. */
  answer?: { input: unknown };
  /** O último erro de `ovenbird_answer`. */
  refused?: string;
  /** O último erro, se nenhum `step_finish` veio depois dele. */
  error?: { type: string; message: string; resetsAt?: string };
  /** Quantos eventos que não são `retry` já vieram. */
  others: number;
  /** Quantos `retry` já vieram. */
  retries: number;
  /** O último `retry` da sequência de agora: some quando chega outro evento. Não mexe em `error`. */
  retry?: { type: string; message: string };
};

/** O desfecho de uma execução do opencode: os de `AgentOutcome`, mais dois que só o opencode dá. */
export type OpencodeOutcome =
  | AgentOutcome
  | { kind: 'paused'; reason: 'free_limit'; detail: string; resets_at?: string }
  | { kind: 'failed'; reason: 'agent_unavailable'; detail: string };

/**
 * O resumo de um trecho vazio. Com `session`, é o id da conversa que a chamada continua: um evento com outro id já marca
 * `switched`, como o primeiro id de um trecho novo. Sem argumento, o objeto é o de sempre.
 */
export function emptyTurn(session?: string): Turn {
  return {
    events: false, switched: false, spoke: false, usd: 0, cycles: 0, edited: false, others: 0, retries: 0,
    ...(session === undefined ? {} : { session }),
  };
}

/** Acrescenta ao resumo uma linha da saída. O que não é um evento não muda nada. */
export function readTurnLine(turn: Turn, line: string): void {
  if (!mayBeEvent(line)) return;
  let event: unknown;
  try {
    event = JSON.parse(line);
  } catch {
    return;
  }
  if (!isRecord(event) || typeof event.type !== 'string') return;
  turn.events = true;
  const { sessionID: session } = event;
  if (typeof session === 'string' && session !== '') {
    if (turn.session === undefined) turn.session = session;
    else if (session !== turn.session) turn.switched = true;
  }
  // Um `retry` não é avanço, mas a sequência dele conta à parte: ver `beat`.
  if (event.type === 'retry') {
    turn.retries += 1;
    turn.retry = problemOf(isRecord(event.error) ? event.error : {});
  } else {
    turn.others += 1;
    delete turn.retry;
  }
  if (event.type === 'step_finish') readFinish(turn, event);
  else if (event.type === 'tool_use') readTool(turn, event);
  else if (event.type === 'error') readError(turn, event);
}

function readFinish(turn: Turn, event: Fields): void {
  turn.spoke = true;
  delete turn.error;
  const cost = isRecord(event.part) ? event.part.cost : undefined;
  if (typeof cost === 'number' && Number.isFinite(cost) && cost >= 0) turn.usd += cost;
}

function readTool(turn: Turn, event: Fields): void {
  const { part } = event;
  if (!isRecord(part) || !isRecord(part.state) || typeof part.tool !== 'string') return;
  const name = part.tool;
  const state = part.state;
  if (state.status === 'error') {
    const why = typeof state.error === 'string' ? oneLine(state.error) : '';
    if (name === ANSWER_TOOL && why !== '') turn.refused = why;
    return;
  }
  if (state.status !== 'completed') return;
  if (!ALLOWED_TOOLS.includes(name)) {
    turn.foreign ??= oneLine(name);
    return;
  }
  if (name === ANSWER_TOOL) turn.answer = { input: state.input };
  else if (EDIT_TOOLS.includes(name)) turn.edited = true;
  else if (name === RUN_TOOL && turn.edited) {
    turn.cycles += 1;
    turn.edited = false;
  }
}

function readError(turn: Turn, event: Fields): void {
  const error: Fields = isRecord(event.error) ? event.error : {};
  const resetsAt = resetAt(event.timestamp, error.retryAfterMs);
  turn.error = { ...problemOf(error), ...(resetsAt === undefined ? {} : { resetsAt }) };
}

/** O tipo e a mensagem de um erro do provedor, numa linha; o que falta vira `sem tipo` e `sem mensagem`. */
function problemOf(error: Fields): { type: string; message: string } {
  return {
    type: typeof error.type === 'string' ? oneLine(error.type) : 'sem tipo',
    message: typeof error.message === 'string' ? oneLine(error.message).slice(0, MESSAGE_LIMIT) : 'sem mensagem',
  };
}

/** A hora em que a cota volta: a do evento mais `retryAfterMs`, se isso der uma data. */
function resetAt(timestamp: unknown, retryAfterMs: unknown): string | undefined {
  if (typeof timestamp !== 'number' || typeof retryAfterMs !== 'number' || !(retryAfterMs > 0)) return undefined;
  const when = new Date(timestamp + retryAfterMs);
  return Number.isNaN(when.getTime()) ? undefined : when.toISOString();
}

/** Decide o desfecho de um trecho. Com resposta aceita, ela vale mesmo depois de um erro ou de um tempo esgotado. */
export function turnOutcome({ turn, listed, stop, model, run, problem }: {
  turn: Turn; listed: boolean; stop?: CallStop; model: string; run: string; problem: string;
}): OpencodeOutcome {
  if (stop === 'cancelled') return readEnded(stop, problem);
  if (turn.spoke && !listed) return broken('o opencode abriu sem as ferramentas do Ovenbird');
  if (turn.foreign !== undefined) return broken(`o opencode usou uma ferramenta que não devia ter: ${turn.foreign}`);
  if (turn.switched) return broken('o opencode trocou de conversa no meio do trabalho');
  if (turn.answer !== undefined) {
    return readAnswer({ subtype: 'success', is_error: false, structured_output: turn.answer.input }, 'implementer', false);
  }
  if (stop === 'time_limit') return readEnded(stop, problem);
  if (turn.error !== undefined) return finalError(turn.error, model, run);
  if (stop === 'provider_silent') return { kind: 'failed', reason: 'agent_unavailable', detail: silentDetail(turn.retry) };
  if (!turn.events) return readEnded(undefined, problem);
  return { kind: 'failed', reason: 'invalid_verdict', detail: turn.refused ?? 'o modelo terminou sem chamar ovenbird_answer' };
}

/** Os textos de hoje, para cancelamento, tempo esgotado e saída vazia, para não ficarem escritos em dois lugares. */
function readEnded(stop: 'cancelled' | 'time_limit' | undefined, problem: string): AgentOutcome {
  return readOutcome({ stream: emptyStream(), stop, seconds: 0, problem });
}

function broken(detail: string): OpencodeOutcome {
  return { kind: 'failed', reason: 'agent_broken', detail };
}

/** O texto do silêncio; com um `retry` na sequência, diz o último, para a pessoa saber o que o provedor respondeu. */
function silentDetail(retry: Turn['retry']): string {
  const since = `o opencode.ai não respondeu em ${SILENT_SECONDS / 60} minutos`;
  return retry === undefined ? since : `${since}: ${retry.type}: ${retry.message}`;
}

/** O último erro, quando nada veio depois dele. */
function finalError({ type, message, resetsAt }: NonNullable<Turn['error']>, model: string, run: string): OpencodeOutcome {
  if (type === 'provider.free-limit') {
    return { kind: 'paused', reason: 'free_limit', detail: 'a cota gratuita do opencode acabou', ...(resetsAt === undefined ? {} : { resets_at: resetsAt }) };
  }
  if (type === 'provider.no-route') {
    return { kind: 'failed', reason: 'agent_unavailable', detail: `o opencode não oferece mais ${model}; troque o model do implementer em claude.json e rode o ticket de novo: esta execução segue com o modelo que tinha` };
  }
  if (type.startsWith('provider.')) {
    return { kind: 'failed', reason: 'agent_unavailable', detail: `o opencode.ai recusou o pedido (${type}: ${message}); tente ovenbird resume ${run}. Se repetir, o modelo pode ter saído do ar: troque o model do implementer em claude.json e rode o ticket de novo` };
  }
  return broken(`${type}: ${message}`);
}

/** Os gastos de um trecho: o custo, o modelo pedido se o modelo respondeu, e os ciclos. */
export function turnUsage(turn: Turn, model: string): { usd: number; models: string[]; cycles: number } {
  return { usd: turn.usd, models: turn.spoke ? [model] : [], cycles: turn.cycles };
}

/** O gasto de uma chamada, como o evento do passo o grava: o custo com seis casas, o tempo com uma, sem `incomplete`. */
export function callUsage({ turn, seconds }: { turn: Turn; seconds: number }, model: string): Usage {
  const { usd, models, cycles } = turnUsage(turn, model);
  return { usd: Number(usd.toFixed(6)), seconds: Number(seconds.toFixed(1)), models, cycles };
}

/** Quantos lembretes um passo manda a um modelo que terminou sem resposta, antes de chamar a pessoa. */
const MAX_REMINDERS = 2;

/**
 * O que fazer com o desfecho de uma chamada: só `invalid_verdict` pode virar lembrete, e só até `MAX_REMINDERS` vezes por
 * abertura do passo. O lembrete leva o motivo da recusa; depois do último, o passo termina com a mensagem do passo.
 */
export function afterTurn(outcome: OpencodeOutcome, reminders: number): { remind: string } | { end: OpencodeOutcome } {
  if (outcome.kind !== 'failed' || outcome.reason !== 'invalid_verdict') return { end: outcome };
  if (reminders < MAX_REMINDERS) return { remind: outcome.detail };
  return { end: { kind: 'failed', reason: 'invalid_verdict', detail: `o modelo terminou ${MAX_REMINDERS + 1} vezes sem uma resposta válida` } };
}

/**
 * A soma dos gastos das chamadas de um passo: o custo com seis casas, o tempo com uma, os ciclos somados e cada modelo
 * uma vez, na ordem em que aparece. Sem chamadas, tudo zero.
 */
export function sumUsage(usages: readonly Usage[]): Usage {
  const models: string[] = [];
  let usd = 0;
  let seconds = 0;
  let cycles = 0;
  for (const usage of usages) {
    usd += usage.usd;
    seconds += usage.seconds;
    cycles += usage.cycles ?? 0;
    for (const model of usage.models) if (!models.includes(model)) models.push(model);
  }
  return { usd: Number(usd.toFixed(6)), seconds: Number(seconds.toFixed(1)), models, cycles };
}

/** O que sobra da execução depois do gasto somado das chamadas: nunca menos que zero, e sem erro de ponto flutuante. */
export function leftAfter(left: { usd: number; seconds: number }, spent: Usage): { usd: number; seconds: number } {
  return {
    usd: Math.max(0, Number((left.usd - spent.usd).toFixed(6))),
    seconds: Math.max(0, Number((left.seconds - spent.seconds).toFixed(6))),
  };
}

/** O id a continuar: o do trecho mais novo que tem um, se algum trecho terminou uma fala. */
export function talkId(turns: Turn[]): string | undefined {
  if (!turns.some((turn) => turn.spoke)) return undefined;
  return turns.findLast((turn) => turn.session !== undefined && SESSION.test(turn.session))?.session;
}

/** A linha que separa um lembrete do texto anterior na saída. Quem grava e quem lê usam esta mesma definição. */
export function reminderLine(n: number): string {
  return `--- ovenbird: lembrete ${n} ---`;
}
const REMINDER = /^--- ovenbird: lembrete \d+ ---$/;

/**
 * Acrescenta uma linha da saída de uma abertura. A lista começa com um `emptyTurn()`, e pode trazer os trechos das aberturas
 * anteriores, só para o id da conversa: uma linha de lembrete abre outro trecho, com o id dela, e as outras vão ao último.
 */
export function readPiece(turns: Turn[], line: string): void {
  if (REMINDER.test(line)) turns.push(emptyTurn(talkId(turns)));
  else readTurnLine(turns.at(-1)!, line);
}

/**
 * O desfecho de um trecho lido do disco. A lista de ferramentas não fica gravada, então o trecho vale como lido com ela, e
 * só o veredito e o detalhe de `invalid_verdict` saem daqui: nada que precise do modelo ou da execução.
 */
export function outcomeOnDisk(turn: Turn): OpencodeOutcome {
  return turnOutcome({ turn, listed: true, model: '', run: '', problem: '' });
}

/** O que retomar faz: responder com a resposta do disco, continuar a conversa com o id, ou abrir outra. */
export type Resumed = { how: 'answered'; turn: Turn } | { how: 'go_on'; id: string } | { how: 'new' };

/**
 * Decide como retomar uma visita do opencode. Uma resposta aceita no último trecho, ainda não lida, vale sem chamar o
 * programa, mesmo sem a pasta. Senão, continua a conversa se um trecho terminou uma fala, o id serve e a pasta tem algo.
 */
export function resumeTalk({ turns, kept, unread }: { turns: Turn[]; kept: boolean; unread: boolean }): Resumed {
  const last = turns.at(-1);
  if (unread && last !== undefined && outcomeOnDisk(last).kind === 'verdict') return { how: 'answered', turn: last };
  const id = talkId(turns);
  if (kept && id !== undefined) return { how: 'go_on', id };
  return { how: 'new' };
}

/**
 * O motivo a dizer ao modelo, quando a visita continua: a recusa do último trecho que falou, se ele foi recusado por
 * `invalid_verdict`; senão a recusa guardada. Sem recusa guardada, `undefined`.
 */
export function lastRefusal(turns: Turn[], kept: string | undefined): string | undefined {
  if (kept === undefined) return undefined;
  const turn = turns.findLast((one) => one.spoke);
  if (turn === undefined) return kept;
  const outcome = outcomeOnDisk(turn);
  return outcome.kind === 'failed' && outcome.reason === 'invalid_verdict' ? outcome.detail : kept;
}

/**
 * Se algum evento depois do `step_started` de número `started` já disse o gasto daquela saída. Uma parada que veio antes de a
 * resposta ser lida, como a cópia que sumiu, não traz gasto. O `usage` do próprio `step_started` é o do pedido mínimo, e não conta.
 */
export function spentTold(events: readonly RunEvent[], started: number): boolean {
  return events.some((event) => tells(event, started));
}

function tells(event: RunEvent, started: number): boolean {
  return event.seq > started && 'usage' in event && event.usage !== undefined;
}

/**
 * Se a saída do `step_started` de número `started` ainda não virou resultado nem falha. Quem a lê grava o gasto dela, e por isso
 * uma parada sem gasto, como a cópia do ticket alterada, não a leu. Com `copy_broken` ou `proof_altered` ela foi lida, e continua
 * valendo: o gasto dela já foi dito, e `spentTold` o conta uma vez só.
 */
export function outputUnread(events: readonly RunEvent[], started: number): boolean {
  return !events.some((event) => tells(event, started) && !(event.type === 'failed' && (event.reason === 'copy_broken' || event.reason === 'proof_altered')));
}

/** Os argumentos do programa numa conversa: nova, ou a continuada com `--session`. O pedido vai pela entrada. */
export function opencodeArgs({ model, session }: { model: string; session?: string }): string[] {
  return ['run', '--standalone', '--format', 'json', '--archived', '--title', 'ovenbird', '--model', model, ...(session === undefined ? [] : ['--session', session])];
}

/** Por que encerrar o programa agora: pedido pela pessoa, desvio, resposta aceita, silêncio, ou tempo esgotado. */
export type CallEnd = 'cancelled' | 'broken' | 'answered' | 'provider_silent' | 'time_limit';
/** Os motivos que dão um desfecho de falha ou de pausa: os de `CallEnd`, menos os que são resposta ou desvio. */
export type CallStop = Exclude<CallEnd, 'broken' | 'answered'>;

/**
 * Decide se a chamada encerra. As três condições de desvio são as de `turnOutcome`, na mesma ordem, para que
 * encerrar e dar o desfecho nunca discordem. Um erro na saída não encerra: o programa sai sozinho. O silêncio vem
 * antes do tempo: um programa calado não precisa de todo o limite para ser encerrado.
 */
export function callEnd({ turn, listed, cancelled, seconds, limit, stuck }: {
  turn: Turn; listed: boolean; cancelled: boolean; seconds: number; limit: number; stuck: boolean;
}): CallEnd | undefined {
  if (cancelled) return 'cancelled';
  if ((turn.spoke && !listed) || turn.foreign !== undefined || turn.switched) return 'broken';
  if (turn.answer !== undefined) return 'answered';
  if (stuck) return 'provider_silent';
  if (seconds >= limit) return 'time_limit';
  return undefined;
}

/** O que o programa mostra de avanço: o resumo, copiado na última volta, e a hora do último avanço. */
export type Pulse = {
  others: number;
  retries: number;
  /** Até quando houve avanço, em segundos desde a abertura: um evento que não é `retry`, ou um byte do provedor. */
  movedAt: number;
  /** A sequência de `retry` que ainda não acabou: a hora do primeiro e a do último. */
  retrying?: { from: number; last: number };
};

/** O estado na abertura do programa: nenhum evento, e o avanço conta desde o segundo 0. */
export function startPulse(): Pulse {
  return { others: 0, retries: 0, movedAt: 0 };
}

/**
 * Uma volta da chamada. `heard` é a hora do último byte do provedor ou de um comando do agente (`-Infinity` se faltou).
 * Devolve um estado novo: o recebido não muda, e o `turn` não é guardado, porque ele muda a cada leitura.
 */
export function beat(pulse: Pulse, { turn, at, heard }: { turn: Turn; at: number; heard: number }): Pulse {
  const moved = turn.others > pulse.others;
  const tried = turn.retries > pulse.retries;
  // Um evento que não é `retry` acaba a sequência; sem ele, a sequência anterior continua.
  const before = moved ? undefined : pulse.retrying;
  const next: Pulse = {
    others: turn.others,
    retries: turn.retries,
    movedAt: Math.max(pulse.movedAt, heard, moved ? at : -Infinity),
  };
  if (turn.retry !== undefined) {
    next.retrying = { from: before?.from ?? at, last: tried ? at : (before?.last ?? at) };
  }
  return next;
}

/**
 * Diz se o programa parou de avançar. Há duas contas. A do silêncio: passado o limite desde o último avanço, encerra,
 * e bytes do provedor contam como avanço. A da sequência de `retry`: passado o limite desde o primeiro, encerra no
 * próximo `retry`, e aí os bytes não contam, porque uma recusa pode trazer bytes. Vale a que vier primeiro.
 */
export function isStuck(pulse: Pulse, at: number, limit = SILENT_SECONDS): boolean {
  if (at - pulse.movedAt >= limit) return true;
  return pulse.retrying !== undefined && pulse.retrying.last - pulse.retrying.from >= limit;
}

/**
 * O resumo do fim de uma chamada que encerrou por silêncio. `turn` é o do fim e `then` a cópia da hora de encerrar.
 * O motivo é o de `then`: o `retry` e o `error` são os dele. O gasto, os ciclos e a fala são os do fim, porque o que
 * o programa gastou depois conta. Na hora de encerrar não havia desvio, porque `callEnd` o vê antes do silêncio; por
 * isso um desvio escrito depois do sinal não vale, com ou sem resposta aceita, e a resposta aceita ainda vale.
 * Não muda os objetos recebidos.
 */
export function silencedTurn(turn: Turn, then: Turn): Turn {
  const out: Turn = { ...turn };
  if (then.retry === undefined) delete out.retry;
  else out.retry = then.retry;
  if (then.error === undefined) delete out.error;
  else out.error = then.error;
  delete out.foreign;
  out.switched = false;
  return out;
}
