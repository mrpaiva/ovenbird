import fs from 'node:fs';
import type { BaselineCheck, Prefixes } from './results.ts';
import type { Role } from './runtime.ts';

type Base = { v: 1; seq: number; at: string; discarded?: string };
/** Uma versão do ticket: a cópia guardada, o resumo do texto e onde cada nome citado foi achado. */
export type TicketVersion = { version: number; sha256: string; found: Record<string, string> };
/** Gasto de um trecho de agente, estimado pelo programa a preço de API. `session_usd` é o total da conversa até ali; `incomplete`, que uma parte não foi dita; `cycles`, os ciclos de editar e rodar, que o pedido mínimo não tem. */
export type Usage = { usd: number; seconds: number; models: string[]; session_usd?: number; incomplete?: true; cycles?: number };
export const PAUSES = ['cost_limit', 'time_limit', 'usage_limit', 'paid_credits', 'free_limit'] as const;
export type Pause = (typeof PAUSES)[number];
/** Em que terminou uma recusa ou um defeito: um caso novo no projeto, ou o motivo de não haver um. */
export type CaseRecord = { file: string; commit: string } | { none: string };
/**
 * As palavras da pessoa, como quem rodou o comando as relatou. O cálculo do estado não as lê, e é isso que as mantém longe
 * dos agentes e da entrega. Nada confere se a pessoa disse isso mesmo.
 */
export type Conversation = { said: string };
/** Tipo de vaga: de agente ou de prova. */
export type Slot = 'agent' | 'proof';

/** Uma dependência do ticket: o número de uma issue, ou o nome de uma execução. */
export type WaitsOn = { issue: string } | { run: string };
/** Os papéis que podem apontar que a execução espera outra: todos, menos o revisor, que não escreve nada que a espere. */
export type PointingRole = Exclude<Role, 'reviewer'>;

export type EventBody =
  /** A execução espera uma vaga do tipo `slot` para o passo `step`. */
  | { type: 'queued'; step: string; slot: Slot }
  /** A vaga foi dada depois de uma espera gravada em `queued`. */
  | { type: 'slot_granted'; step: string; slot: Slot }
  | { type: 'run_created'; project: string; flow: string; base?: string; from?: string; ticket?: TicketVersion & { source: string };
    /** O começo do nome da branch da entrega para cada tipo de ticket, se o repositório tem esse costume. */
    branches?: Prefixes;
    /** Quanto o `ovenbird ticket` levou e gastou para escrever este ticket. */
    prepared?: Prepared }
  /** O pedido mínimo a cada modelo vai começar. O gasto dele vem no evento seguinte. */
  | { type: 'probing'; step: string; models: string[] }
  /** Os testes do projeto no código de partida, antes do primeiro agente. O relatório de cada um fica na evidência. */
  | { type: 'baseline'; checks: BaselineCheck[]; evidence: string }
  /** `tree` é a cópia de trabalho no começo da visita; uma retomada repete a mesma. */
  | { type: 'step_started'; step: string; visit: number; interrupted: boolean; session?: string; tree?: string; usage?: Usage }
  | { type: 'step_finished'; step: string; verdict: string; failure?: string; summary?: string; data?: unknown; usage?: Usage }
  /** A branch da entrega vai ser criada: uma queda no meio não pode deixar uma que ninguém mostra. */
  | { type: 'branching'; step: string; branch: string; commit: string; base: string }
  /** A execução espera outra, que o ticket cita em `after`. `on` são as que faltam; `reason`, o texto do ticket. */
  | { type: 'waiting_on'; step: string; by: 'ticket'; reason: string; on: WaitsOn[] }
  /** Um agente apontou que a execução espera outras: `reason` é o motivo dele, e `usage` é o gasto da visita que apontou. A visita não conta como tentativa; `changed`, se quem implementa mudou o código, e `decisions` são o que ela deixou. */
  | { type: 'waiting_on'; step: string; by: PointingRole; reason: string; on: WaitsOn[]; usage: Usage; changed?: true; decisions?: string[] }
  /** Acabou a espera: `ready` quando as dependências já estão na branch, `released` quando a pessoa mandou seguir. `base` é a ponta da partida. */
  | { type: 'wait_over'; step: string; how: 'ready' | 'released'; on: WaitsOn[]; base?: string; found: Record<string, string>; errors?: string[] }
  | { type: 'asked'; step: string; question: string; options: string[] }
  /**
   * `unproven` e `unproven_checks` são o que a pessoa aceitou sem prova: casos e testes do projeto. `base` só vem com um
   * ticket novo no lugar de um que não passou depois da espera: é o commit de hoje, com que o novo foi conferido.
   */
  | { type: 'answered'; step: string; verdict: string; text: string; ticket?: TicketVersion; base?: string; unproven?: string[]; unproven_checks?: string[]; conversation?: Conversation }
  | { type: 'failed'; step: string; reason: string; detail: string; usage?: Usage }
  /** `model` é o modelo que ia ser chamado, só com `usage_limit`, `paid_credits` ou `free_limit`; `from_run`, a execução que bateu no limite, só numa pausa por causa de outra. */
  | { type: 'paused'; step: string; reason: Pause; detail: string; resets_at?: string; model?: string; from_run?: string; usage?: Usage }
  /** `died_at`: a última escrita em disco de um condutor que caiu, porque a queda não deixa evento. O mesmo em `ended`, se a pessoa cancelou em vez de retomar. */
  | { type: 'resumed'; step: string; reason: string; died_at?: string; conversation?: Conversation }
  | { type: 'ended'; state: 'delivered' | 'cancelled'; changes?: 'saved' | 'none' | 'unsaved'; detail?: string; usage?: Usage; died_at?: string }
  /** A pessoa pediu para provar a entrega de novo. `base` é o commit de hoje; `tree`, a mudança já junta com ele, que fica nos objetos da execução. */
  | { type: 'reopened'; step: string; base: string; tree: string }
  /** O que a pessoa achou da entrega. Vem depois de `ended`, e não muda nada da execução. */
  | { type: 'reviewed'; result: 'accepted'; text: string; compared?: Compared; conversation?: Conversation }
  /** Uma recusa, ou um defeito achado depois do aceite: abre um item. `commit` é o do repositório nessa hora. */
  | { type: 'reviewed'; result: 'refused' | 'defect'; text: string; commit?: string; conversation?: Conversation }
  | ({ type: 'case_recorded'; item: number; conversation?: Conversation } & CaseRecord)
  /** A pessoa abriu um PR com a entrega, ou viu que ele já existia. */
  | { type: 'published'; repository: string; into: string; url: string }
  /** O registro com este número foi um engano. */
  | { type: 'review_withdrawn'; review: number; text: string; conversation?: Conversation };
export type RunEvent = Base & EventBody;

/**
 * O que se viu ao comparar a entrega com o que foi provado, e não a conclusão. `dropped` são os arquivos em que o squash na
 * principal ficou sem uma mudança da entrega; é gravado só quando há algum, e não conta como ajuste.
 */
export type Compared = { files: string[]; dropped?: string[] } | { problem: string };

const TYPES = ['run_created', 'baseline', 'queued', 'slot_granted', 'probing', 'step_started', 'step_finished', 'branching', 'waiting_on', 'wait_over', 'asked', 'answered', 'failed', 'paused', 'resumed', 'ended', 'reopened', 'reviewed', 'case_recorded', 'review_withdrawn', 'published'];
/** Eventos que vêm depois do fim, e só falam da entrega. */
export const AFTER_END: readonly string[] = ['reviewed', 'case_recorded', 'review_withdrawn', 'published'];

/** O tempo e o gasto do preparo de um ticket, com todas as chamadas somadas. */
export type Prepared = { seconds: number; usd: number };

/**
 * O registro que não pode ser lido. `isUnknownEvent` é verdadeiro só quando a linha é um evento inteiro, na forma certa, e só o
 * tipo dele não está em `TYPES`: é o caso de um motor mais antigo que o registro.
 */
export class UnreadableJournal extends Error {
  readonly isUnknownEvent: boolean;

  constructor(message: string, { isUnknownEvent = false }: { isUnknownEvent?: boolean } = {}) {
    super(message);
    this.isUnknownEvent = isUnknownEvent;
  }
}

export type ParsedLines<E> = {
  events: E[];
  /** Tamanho em bytes da parte íntegra do arquivo. */
  goodBytes: number;
  /** Última linha incompleta, deixada por uma escrita interrompida. */
  torn?: string;
};
export type ParsedJournal = ParsedLines<RunEvent>;

/**
 * Lê as linhas de um registro: a última pode estar cortada, e é devolvida à parte. `types` são os tipos conhecidos, e
 * `isWhole` confere os campos de um evento desse tipo. Só a última linha pode estar incompleta. Qualquer outro defeito torna o registro ilegível.
 */
export function parseLines<E>(content: Buffer, types: readonly string[], isWhole: (event: Record<string, unknown>) => boolean = () => true): ParsedLines<E> {
  const events: E[] = [];
  let start = 0;
  while (start < content.length) {
    const newline = content.indexOf(0x0a, start);
    const end = newline === -1 ? content.length : newline;
    const text = content.toString('utf8', start, end);
    const value = parseLine(text);
    if (newline === -1 || (value === undefined && newline === content.length - 1)) {
      return { events, goodBytes: start, torn: text };
    }
    const line = events.length + 1;
    if (value === undefined) throw new UnreadableJournal(`linha ${line} de events.jsonl é ilegível`);
    const event = value as Record<string, unknown>;
    const type = event.type;
    if (event.v !== 1 || typeof event.at !== 'string' || typeof type !== 'string' || !types.includes(type) || !isWhole(event)) {
      const isUnknownEvent = event.v === 1 && typeof event.at === 'string' && event.seq === line && typeof type === 'string' && type !== ''
        && !types.includes(type);
      throw new UnreadableJournal(`linha ${line} de events.jsonl não é um evento conhecido`, { isUnknownEvent });
    }
    if (event.seq !== line) {
      throw new UnreadableJournal(`linha ${line} de events.jsonl tem seq ${String(event.seq)}, e o esperado era ${line}`);
    }
    events.push(event as E);
    start = end + 1;
  }
  return { events, goodBytes: start };
}

/** Só a última linha pode estar incompleta. Qualquer outro defeito torna o registro ilegível. */
export function parseJournal(content: Buffer): ParsedJournal {
  return parseLines<RunEvent>(content, TYPES);
}

function parseLine(text: string): object | undefined {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Acrescenta um evento ao arquivo e só volta depois que ele está em disco. Com `goodBytes`, corta antes o que uma escrita
 * interrompida deixou depois da parte íntegra.
 */
export function appendEvent(file: string, event: { v: 1; seq: number; at: string }, goodBytes?: number): void {
  const fd = fs.openSync(file, 'a');
  try {
    if (goodBytes !== undefined) fs.ftruncateSync(fd, goodBytes);
    fs.writeFileSync(fd, JSON.stringify(event) + '\n');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

/** Escreve eventos. Só quem tem a trava da execução pode abrir um `Journal`. */
export class Journal {
  readonly events: RunEvent[];
  readonly path: string;
  #goodBytes: number;
  #torn: string | undefined;

  constructor(path: string) {
    const parsed = parseJournal(fs.existsSync(path) ? fs.readFileSync(path) : Buffer.alloc(0));
    this.path = path;
    this.events = parsed.events;
    this.#goodBytes = parsed.goodBytes;
    this.#torn = parsed.torn;
  }

  /** Volta só depois que o evento está em disco. */
  append(body: EventBody): RunEvent {
    const event = {
      v: 1,
      seq: this.events.length + 1,
      at: new Date().toISOString(),
      ...body,
      ...(this.#torn !== undefined ? { discarded: this.#torn.slice(0, 2000) } : {}),
    } as RunEvent;
    appendEvent(this.path, event, this.#torn === undefined ? undefined : this.#goodBytes);
    this.#torn = undefined;
    this.events.push(event);
    return event;
  }
}
