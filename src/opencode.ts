// O que o opencode diz na saída, uma linha de evento JSON por vez. Funções puras: quem chama é que abre o processo e lê o arquivo.
import { oneLine } from './errors.ts';
import { type Fields, isRecord } from './flow.ts';
import { type AgentOutcome, emptyStream, mayBeEvent, readAnswer, readOutcome } from './claude.ts';
import type { Usage } from './journal.ts';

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
};

/** O desfecho de uma execução do opencode: os de `AgentOutcome`, mais dois que só o opencode dá. */
export type OpencodeOutcome =
  | AgentOutcome
  | { kind: 'paused'; reason: 'free_limit'; detail: string; resets_at?: string }
  | { kind: 'failed'; reason: 'agent_unavailable'; detail: string };

export function emptyTurn(): Turn {
  return { events: false, switched: false, spoke: false, usd: 0, cycles: 0, edited: false };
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
  turn.error = {
    type: typeof error.type === 'string' ? oneLine(error.type) : 'sem tipo',
    message: typeof error.message === 'string' ? oneLine(error.message).slice(0, MESSAGE_LIMIT) : 'sem mensagem',
    ...(resetsAt === undefined ? {} : { resetsAt }),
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
  turn: Turn; listed: boolean; stop?: 'cancelled' | 'time_limit'; model: string; run: string; problem: string;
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

/** O id a continuar: o do trecho mais novo que tem um, se algum trecho terminou uma fala. */
export function talkId(turns: Turn[]): string | undefined {
  if (!turns.some((turn) => turn.spoke)) return undefined;
  return turns.findLast((turn) => turn.session !== undefined && SESSION.test(turn.session))?.session;
}

/** Os argumentos do programa numa conversa: nova, ou a continuada com `--session`. O pedido vai pela entrada. */
export function opencodeArgs({ model, session }: { model: string; session?: string }): string[] {
  return ['run', '--standalone', '--format', 'json', '--archived', '--title', 'ovenbird', '--model', model, ...(session === undefined ? [] : ['--session', session])];
}

/** Por que encerrar o programa agora: pedido pela pessoa, desvio, resposta aceita, ou tempo esgotado. */
export type CallEnd = 'cancelled' | 'broken' | 'answered' | 'time_limit';

/**
 * Decide se a chamada encerra. As três condições de desvio são as de `turnOutcome`, na mesma ordem, para que
 * encerrar e dar o desfecho nunca discordem. Um erro na saída não encerra: o programa sai sozinho.
 */
export function callEnd({ turn, listed, cancelled, seconds, limit }: {
  turn: Turn; listed: boolean; cancelled: boolean; seconds: number; limit: number;
}): CallEnd | undefined {
  if (cancelled) return 'cancelled';
  if ((turn.spoke && !listed) || turn.foreign !== undefined || turn.switched) return 'broken';
  if (turn.answer !== undefined) return 'answered';
  if (seconds >= limit) return 'time_limit';
  return undefined;
}
