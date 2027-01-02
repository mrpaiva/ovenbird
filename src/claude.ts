import fs from 'node:fs';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { oneLine } from './errors.ts';
import { CHECK_EVERY_MS } from './runner.ts';
import { ADVICE_REASONS, type Advice, type Draft, MAX_WRONG, toAdvice, toDraft, type WrongFix } from './answers.ts';
import { RISK_NAMES } from './ticket.ts';
import { AGENT_VERDICTS, ASKING, STOP_REASONS, type StopReason } from './runtime.ts';
import { PROGRAM } from './claude-box.ts';
import { openBox, RELAY_COMMAND } from './sandbox.ts';
import type { CaseProgram, GivenFinding, Guard, ReviewedRule } from './results.ts';
import { readTail } from './prover.ts';
import type { Halt, Plan } from './state.ts';

/** Quem escreve e quem lê um ticket antes de haver uma execução, ao lado dos papéis do fluxo. */
const WORKER_VERDICTS = { ...AGENT_VERDICTS, writer: ['drafted', 'not_recommended', 'open_question'], reader: ['read'] } as const satisfies Record<string, readonly string[]>;
/** Papéis que chamam o Claude Code. */
export type Worker = keyof typeof WORKER_VERDICTS;

/** Os vereditos que um papel pode dar agora. Depois de `escreva`, quem escreve não pode mais recomendar que nada mude. */
export function offered(worker: Worker, decided: boolean): readonly string[] {
  return WORKER_VERDICTS[worker].filter((verdict) => !(decided && verdict === 'not_recommended'));
}

const COMMAND_TOOL = 'mcp__ovenbird__run';
/** A ferramenta com que o modelo entrega a resposta. Não é um uso de ferramenta para o limite. */
const ANSWER_TOOL = 'StructuredOutput';
const EDIT_TOOLS = ['Edit', 'Write'];
const READ_TOOLS = ['Read', 'Glob', 'Grep'];
/** Ferramentas oferecidas a cada papel. O planejador, e quem escreve ou lê o ticket, só leem. */
const TOOLS: Record<Worker, string[]> = {
  writer: READ_TOOLS,
  reader: READ_TOOLS,
  planner: READ_TOOLS,
  tester: ['Read', 'Edit', 'Write', 'Glob', 'Grep'],
  implementer: ['Read', 'Edit', 'Write', 'Glob', 'Grep'],
  reviewer: ['Read', 'Edit', 'Write', 'Glob', 'Grep'],
};

/** O papel escreve na pasta em que trabalha e roda comandos nela? */
export function writes(worker: Worker): boolean {
  return TOOLS[worker].includes('Write');
}

const text = { type: 'string' };
const texts = { type: 'array', items: text };
const filled = { type: 'string', pattern: '\\S' };
const some = { type: 'array', items: filled, minItems: 1 };
/** Regras do repositório: o trecho, o arquivo, e o que cada papel diz dela. */
const rulesOf = (more: Record<string, object>): object => ({ type: 'array', items: { type: 'object', properties: { text: filled, at: filled, ...more }, required: ['text', 'at', ...Object.keys(more)] } });
/**
 * O que o programa obriga o modelo a responder: cada veredito com o que ele precisa trazer. As formas ficam dentro de
 * `answer` porque a API não aceita alternativas no primeiro nível do formato de uma ferramenta.
 */
const SCHEMAS: Record<Worker, Form[]> = {
  planner: [
    form('planned', {
      plan: {
        type: 'object',
        properties: {
          reason: text, files: some, steps: some, avoid: texts,
          reuse: { type: 'object', properties: { project: filled, platform: filled, dependencies: filled }, required: ['project', 'platform', 'dependencies'] },
          rules: rulesOf({ broken: text }),
        },
        required: ['files', 'steps', 'avoid', 'reuse', 'rules'],
      },
    }),
    form('product_question', { stop: stopForm(true) }),
  ],
  tester: [
    form('proof_ready', { cases: { type: 'array', items: { anyOf: [
      { type: 'object', properties: { case: filled, command: some, expected: filled }, required: ['case', 'command', 'expected'] },
      { type: 'object', properties: { case: filled, cannot: filled }, required: ['case', 'cannot'] },
    ] } } }),
    form('product_question', { stop: stopForm(true) }),
  ],
  reviewer: [
    form('reviewed', {
      findings: { type: 'array', items: {
        type: 'object', properties: { text: filled, at: text, criterion: text, command: some, expected: filled }, required: ['text', 'at', 'command', 'expected'],
      } },
      notes: texts,
      guards: { type: 'array', items: { type: 'object', properties: { never: filled, code: text, test: text }, required: ['never', 'code', 'test'] } },
      rules: rulesOf({ where: text, why: filled }),
    }),
  ],
  writer: [
    form('drafted', {
      ticket: object({
        title: filled, kind: { type: 'string', enum: ['feature', 'defect'] }, problem: filled,
        criteria: { type: 'array', items: object({ id: filled, text: filled }), minItems: 1 },
        cases: { type: 'array', minItems: 1, items: object({
          id: filled, criterion: filled, level: { type: 'string', enum: ['command', 'api', 'screen'] }, action: filled, expected: filled, uses: texts, fails_before: { type: 'boolean' },
        }) },
        names: { type: 'array', items: object({ name: filled, text: filled }) },
        delivery: object({ title: filled, changes: filled, check: filled }),
        scope: object({ files: some, risk: { type: 'array', items: { type: 'string', enum: Object.keys(RISK_NAMES) } }, after: texts }),
      }),
    }, { changed: texts }),
    form('not_recommended', {
      reason: { type: 'string', enum: Object.keys(ADVICE_REASONS) }, why: filled,
      seen: { type: 'array', items: object({ at: filled, text: filled }), minItems: 1 },
    }),
    form('open_question', { question: filled }),
  ],
  reader: [form('read', { wrong_fixes: { type: 'array', items: object({ fix: filled, passes: filled }) } })],
  implementer: [form('done'), form('contradiction', { stop: stopForm(true) }), form('blocked', { stop: stopForm(false) }, { failure: text })],
};

/** Um objeto em que todos os campos são obrigatórios. */
function object(properties: Record<string, object>): object {
  return { type: 'object', properties, required: Object.keys(properties) };
}

/** Uma forma da resposta: o veredito que ela traz, e o que mais ela pede. */
type Form = { type: 'object'; properties: { verdict: { type: 'string'; enum: string[] } } & Record<string, object>; required: string[] };

function schema(forms: Form[]): object {
  return { type: 'object', properties: { answer: { anyOf: forms } }, required: ['answer'] };
}

function form(verdict: string, required: Record<string, object> = {}, optional: Record<string, object> = {}): Form {
  return {
    type: 'object',
    properties: { verdict: { type: 'string', enum: [verdict] }, summary: text, decisions: texts, ...required, ...optional } as Form['properties'],
    required: ['verdict', 'summary', ...Object.keys(required)],
  };
}

/** Só as formas que o papel pode dar agora, no formato que vai ao Claude Code. */
function formsOffered(worker: Worker, decided: boolean): object {
  const verdicts = offered(worker, decided);
  return schema(SCHEMAS[worker].filter(({ properties }) => verdicts.includes(properties.verdict.enum[0]!)));
}

/** A pergunta de quem pode esperar: `waits_for` é opcional, e só a pergunta o traz. */
function stopForm(asks: boolean): object {
  return {
    type: 'object',
    properties: {
      ...(asks ? { reason: { type: 'string', enum: Object.keys(STOP_REASONS) } } : {}), tried: some,
      ...(asks ? { waits_for: object({ run: filled, why: filled }) } : {}),
    },
    required: [...(asks ? ['reason'] : []), 'tried'],
  };
}

/** Opções que fecham o que o Claude Code carrega e oferece, iguais em todo pedido. `Infinity` é sem limite. */
function closedArgs(model: string, usd: number): string[] {
  return [
    '-p', '--restricted', '--strict-mcp-config', '--permission-mode', 'dontAsk', '--permission-prompts', 'none', '--disable-slash-commands',
    '--output-format', 'stream-json', '--verbose', '--model', model,
    ...(usd === Infinity ? [] : ['--max-budget-usd', String(usd)]),
  ];
}

/** `decided`: a pessoa já mandou escrever, e então quem escreve não pode mais recomendar que nada mude. */
export type Call = { worker: Worker; model: string; effort: string; usd: number; session: string; resume: boolean; decided?: boolean };

export function agentArgs({ worker, model, effort, usd, session, resume, decided = false }: Call): string[] {
  const [command, ...args] = RELAY_COMMAND;
  const servers = writes(worker) ? { ovenbird: { type: 'stdio', command, args } } : {};
  return [
    ...closedArgs(model, usd),
    // Sem a opção, o programa resume a conversa perto de 367 mil tokens, e uma conversa resumida não pode ser continuada.
    ...(worker === 'planner' ? ['--autocompact', '1M'] : []),
    '--effort', effort,
    '--tools', TOOLS[worker].join(','),
    '--mcp-config', JSON.stringify({ mcpServers: servers }),
    ...(writes(worker) ? ['--allowedTools', [COMMAND_TOOL, ...EDIT_TOOLS].join(',')] : []),
    '--json-schema', JSON.stringify(formsOffered(worker, decided)),
    resume ? '--resume' : '--session-id', session,
  ];
}

/** O menor pedido possível: só mostra se o modelo existe e o login serve. */
export function probeArgs(model: string, usd: number): string[] {
  return [...closedArgs(model, usd), '--tools', '', '--mcp-config', '{"mcpServers":{}}'];
}
export const PROBE_PROMPT = 'Responda só com: OK\n';

type Result = {
  subtype: string; is_error: boolean; api_error_status?: number | null; result?: string; errors?: string[];
  structured_output?: unknown; total_cost_usd?: number; modelUsage?: Record<string, unknown>;
};

/** O que importa do que o programa já disse. */
export type Stream = {
  init?: { model: string; tools: string[]; servers: { name: string; status: string }[]; keySource: string };
  /** Modelos que responderam. */
  models: string[];
  /** Já está gastando créditos pagos. */
  overage: boolean;
  /** O limite do plano acabou, e quando ele volta. */
  rejected?: { resetsAt?: string };
  /** Outro modelo respondeu no lugar do que foi pedido. */
  switched?: string;
  /** Comandos rodados depois de ao menos uma edição aceita desde o comando anterior. */
  cycles: number;
  /** Houve uma edição aceita, e nenhum comando depois dela. */
  edited: boolean;
  /** Que ferramenta fez cada pedido que ainda não teve resposta. */
  asked: Map<string, string>;
  /** Os pedidos de ferramenta desta chamada, pelo id: um repetido na saída conta uma vez. A resposta final não é um deles. */
  used: Set<string>;
  /** A última fala do modelo, com o tamanho da conversa naquela hora. */
  said?: Speech;
  /** O programa resumiu a conversa, ou tentou. */
  compacted?: true;
  result?: Result;
};

/** Uma fala do modelo: de qual modelo, quantos tokens a conversa tinha, e se escreveu no cache de 5 minutos. */
export type Speech = { model: string; size?: number; shortCache: boolean };

export function emptyStream(): Stream {
  return { models: [], overage: false, cycles: 0, edited: false, asked: new Map(), used: new Set() };
}

/** O tamanho da conversa numa fala: a entrada, o que veio do cache, o que foi escrito nele e a saída. Sem os quatro números, não há tamanho. */
function readSpeech(model: string, usage: Record<string, any> | undefined): Speech {
  const sizes = [usage?.input_tokens, usage?.cache_read_input_tokens, usage?.cache_creation_input_tokens, usage?.output_tokens];
  const shortCache = Number(usage?.cache_creation?.ephemeral_5m_input_tokens) > 0;
  return sizes.every((n) => typeof n === 'number' && Number.isFinite(n))
    ? { model, size: sizes.reduce<number>((sum, n) => sum + n!, 0), shortCache }
    : { model, shortCache };
}

// O resumo de uma chamada fica na memória do condutor. O id de um pedido, o nome de uma ferramenta e o de um modelo têm
// dezenas de letras, e um maior que isto não conta. Os pedidos param de ser guardados quando já passaram do limite de uso.
const MAX_NAME_CHARS = 200;
const MAX_MODELS = 20;

/** Todo evento é um objeto. Recusar aqui o resto custa mil vezes menos que o erro do `JSON.parse`, e uma saída pode ter milhões de linhas assim. */
export const mayBeEvent = (line: string): boolean => /^\s*\{/.test(line);

/** Acrescenta ao resumo uma linha da saída. O que não é um evento conhecido não muda nada. */
export function readLine(stream: Stream, line: string): void {
  if (!mayBeEvent(line)) return;
  let event: Record<string, any>;
  try {
    event = JSON.parse(line);
  } catch {
    return;
  }
  if (typeof event !== 'object' || event === null) return;
  if (event.type === 'system' && event.subtype === 'init') {
    stream.init ??= {
      model: String(event.model),
      tools: event.tools ?? [],
      servers: event.mcp_servers ?? [],
      keySource: event.apiKeySource ?? 'none',
    };
  } else if (event.type === 'system' && event.subtype === 'model_refusal_fallback') {
    stream.switched = String(event.fallback_model);
  } else if (event.type === 'system' && (event.subtype === 'compact_boundary' || (event.subtype === 'status' && event.status === 'compacting'))) {
    // Resumir falha ou dá certo: nos dois casos a conversa não pode ser continuada depois.
    stream.compacted = true;
  } else if (event.type === 'user') {
    for (const block of blocks(event)) if (block.type === 'tool_result') countCycle(stream, block);
  } else if (event.type === 'assistant') {
    for (const block of blocks(event)) {
      if (block.type !== 'tool_use') continue;
      const [id, name] = [String(block.id), String(block.name)];
      if (id.length > MAX_NAME_CHARS || name.length > MAX_NAME_CHARS) continue;
      if (stream.asked.size <= MAX_TOOL_USES) stream.asked.set(id, name);
      if (name !== ANSWER_TOOL && stream.used.size <= MAX_TOOL_USES) stream.used.add(id);
    }
    const model: unknown = event.message?.model;
    // `<synthetic>` é uma mensagem escrita pelo próprio programa, como a de um erro.
    if (typeof model !== 'string' || model.startsWith('<')) return;
    stream.said = readSpeech(model, event.message?.usage);
    addModel(stream, model);
    if (stream.init !== undefined && !isSameModel(model, stream.init.model)) stream.switched ??= model;
  } else if (event.type === 'rate_limit_event') {
    const info = event.rate_limit_info ?? {};
    // Com créditos pagos ligados, o aviso diz `rejected` do mesmo jeito, e o programa segue gastando.
    if (info.isUsingOverage === true) stream.overage = true;
    else if (info.status === 'rejected') {
      stream.rejected = typeof info.resetsAt === 'number' ? { resetsAt: new Date(info.resetsAt * 1000).toISOString() } : {};
    }
  } else if (event.type === 'result') {
    stream.result = event as unknown as Result;
    for (const model of Object.keys(event.modelUsage ?? {})) addModel(stream, model);
  }
}

function addModel({ models }: Stream, model: string): void {
  if (model.length <= MAX_NAME_CHARS && models.length < MAX_MODELS && !models.includes(model)) models.push(model);
}

function blocks(event: Record<string, any>): Record<string, unknown>[] {
  const content: unknown = event.message?.content;
  return Array.isArray(content) ? content.filter((block) => typeof block === 'object' && block !== null) : [];
}

/** Só conta o que deu certo: uma edição recusada não mudou nada, e um comando que não pôde rodar não testou nada. */
function countCycle(stream: Stream, { tool_use_id: id, is_error: failed }: Record<string, unknown>): void {
  const tool = stream.asked.get(String(id));
  stream.asked.delete(String(id));
  if (tool === undefined || failed === true) return;
  if (EDIT_TOOLS.includes(tool)) stream.edited = true;
  else if (tool === COMMAND_TOOL && stream.edited) {
    stream.cycles++;
    stream.edited = false;
  }
}

/** O nome do modelo sem a janela pedida, como em `opus[1m]`. */
const bareName = (name: string): string => name.replace(/\[.*\]$/, '');

/** O nome pedido pode vir com o tamanho do contexto, e o que respondeu, com a data da versão. */
function isSameModel(answered: string, asked: string): boolean {
  const name = bareName(asked);
  return answered.startsWith(name) || name.startsWith(answered);
}

/**
 * A janela do modelo que respondeu, pelo `modelUsage` que a saída trouxe no fim. Sem nenhuma, `undefined`. O nome igual
 * vale antes do parecido: `claude-opus-5` também é o começo de `claude-opus-5-6`.
 */
export function windowOf(stream: Stream, model: string): number | undefined {
  const sizes = Object.entries(stream.result?.modelUsage ?? {}).flatMap(([name, usage]) => {
    const size = (usage as { contextWindow?: unknown } | null)?.contextWindow;
    return isSameModel(model, name) && typeof size === 'number' && size > 0 ? [{ name: bareName(name), size }] : [];
  });
  // Entre os parecidos, o nome mais comprido é o mais próximo: `claude-opus-5-6` para `claude-opus-5-6-20260101`.
  return (sizes.find(({ name }) => name === model) ?? sizes.sort((a, b) => b.name.length - a.name.length)[0])?.size;
}

/** Lê uma saída já gravada, de um programa que terminou ou caiu. */
export function readStream(file: string): Stream {
  return fs.existsSync(file) ? readLines(file, emptyStream(), readLine) : emptyStream();
}

/** O programa abriu com algo diferente do pedido, ou trocou de modelo? Sem `worker`, é o pedido mínimo, que não tem ferramenta. */
export function findMismatch({ init, switched }: Stream, worker?: Worker): string | undefined {
  if (init === undefined) return undefined;
  if (switched !== undefined) return `o programa trocou de modelo, para ${oneLine(switched)}`;
  if (init.keySource !== 'none') return `o programa usaria uma chave de API (${oneLine(init.keySource)}), e não o login do plano`;
  const servers = init.servers.map(({ name, status }) => `${name}: ${status}`).join(', ') || 'nenhum';
  const wantedServers = worker !== undefined && writes(worker) ? 'ovenbird: connected' : 'nenhum';
  if (servers !== wantedServers) return `servidores do programa: ${oneLine(servers)}; o esperado era ${wantedServers}`;
  const wanted = worker === undefined ? [] : [...TOOLS[worker], ANSWER_TOOL, ...(writes(worker) ? [COMMAND_TOOL] : [])].sort();
  const given = [...init.tools].sort();
  return given.join() === wanted.join() ? undefined : `ferramentas do programa: ${oneLine(given.join(', ')) || 'nenhuma'}; o esperado era ${wanted.join(', ') || 'nenhuma'}`;
}

/** Quanto tempo a chamada pode ficar sem escrever nenhuma linha, sem comando seu rodando, antes de ser encerrada. */
const IDLE_SECONDS = 900;
/** Quantos usos de ferramenta uma chamada pode fazer antes de ser encerrada. */
const MAX_TOOL_USES = 400;
/** Os motivos de encerrar uma chamada parada ou sem fim, e o detalhe que a pessoa lê. */
type Stall = 'agent_idle' | 'agent_endless';
const STALLS: Record<Stall, string> = {
  agent_idle: `o agente ficou ${IDLE_SECONDS / 60} minutos sem dar sinal`,
  agent_endless: `o agente usou ferramentas ${MAX_TOOL_USES} vezes sem terminar`,
};

/**
 * Por que encerrar a chamada agora, se é o caso. Com resposta já dada, nada: falta só o programa sair. `silent` é o tempo,
 * em segundos, sem linha nova nem comando rodando; `idleSeconds` só o teste troca.
 */
export function findStall({ result, used }: Stream, silent: number, idleSeconds = IDLE_SECONDS): Stall | undefined {
  if (result !== undefined) return undefined;
  if (used.size > MAX_TOOL_USES) return 'agent_endless';
  if (silent >= idleSeconds) return 'agent_idle';
  return undefined;
}

/** Por que o condutor encerrou o programa antes de ele terminar. */
export type Stop = 'cancelled' | 'time_limit' | 'paid_credits' | 'usage_limit' | Stall | { broken: string };
export type Finished = { stream: Stream; stop?: Stop; seconds: number; problem: string };

/** Tempo que o programa tem para sair sozinho depois de receber o pedido. */
export const GRACE_SECONDS = 10;
/** No cancelamento a pessoa espera 5 segundos ao todo, e ainda falta gravar a mudança. */
export const CANCEL_GRACE_SECONDS = 3;

/**
 * Roda o programa do agente até ele sair ou algo mandar parar. A saída vai direto para um arquivo:
 * se o condutor morrer, o que já foi pago continua lá.
 */
export async function callProgram(options: {
  box: string[]; args: string[]; prompt: string; streamPath: string; logPath: string; lockPath: string; cwd: string;
  seconds: number; isCancelled: () => boolean; worker?: Worker;
  /** Até quando houve um comando do agente rodando ou na fila, no relógio de `performance.now()`. Comando não é silêncio.
   * Quem chama tem de dizer, mesmo que seja `undefined`: esquecido, um comando longo passaria por silêncio. */
  activeAt: (() => number) | undefined;
  /** Quantos segundos sem linha encerram a chamada. Só o teste troca o padrão. */
  idleSeconds?: number;
}): Promise<Finished> {
  const out = fs.openSync(options.streamPath, 'w');
  const log = fs.openSync(options.logPath, 'a');
  const started = performance.now();
  const elapsed = (): number => (performance.now() - started) / 1000;
  const reader = follow(options.streamPath, emptyStream(), readLine);
  let stop: Stop | undefined;
  let killAt = Infinity;
  try {
    const box = openBox({
      args: options.box, command: [PROGRAM, ...options.args], cwd: options.cwd, input: options.prompt, stdout: out, stderr: log, lockPath: options.lockPath,
    });
    const end = (reason: Stop, grace: number): void => {
      if (stop !== undefined && reason !== 'cancelled') return;
      if (stop === 'cancelled') return;
      stop = reason;
      killAt = Math.min(killAt, elapsed() + grace);
      box.interrupt();
    };
    const watch = setInterval(() => {
      const stream = reader.read();
      const wrong = findMismatch(stream, options.worker);
      if (options.isCancelled()) end('cancelled', CANCEL_GRACE_SECONDS);
      else if (stream.result !== undefined) {
        // Já respondeu: falta só ele sair.
        killAt = Math.min(killAt, elapsed() + GRACE_SECONDS);
      } else if (wrong !== undefined) end({ broken: wrong }, GRACE_SECONDS);
      else if (stream.overage) end('paid_credits', GRACE_SECONDS);
      else if (stream.rejected !== undefined) end('usage_limit', GRACE_SECONDS);
      else if (elapsed() >= options.seconds) end('time_limit', GRACE_SECONDS);
      else {
        // O silêncio começa na última linha lida, ou no fim do último comando do agente, o que for mais tarde.
        const silent = (performance.now() - Math.max(reader.lineAt(), options.activeAt?.() ?? -Infinity)) / 1000;
        const stall = findStall(stream, silent, options.idleSeconds);
        if (stall !== undefined) end(stall, GRACE_SECONDS);
      }
      if (elapsed() >= killAt) box.kill();
    }, CHECK_EVERY_MS);
    const { code, signal } = await box.closed.finally(() => clearInterval(watch));
    const problem = exitProblem(options.logPath, { code, signal });
    return { stream: reader.end(), ...(stop === undefined ? {} : { stop }), seconds: elapsed(), problem };
  } finally {
    reader.close();
    fs.closeSync(out);
    fs.closeSync(log);
  }
}

/** Uma linha maior que isto não conta: o condutor guardaria na memória, sem fim, uma saída que nunca quebra a linha. */
const MAX_LINE_CHARS = 32 * 1024 * 1024;
/** Uma leitura para depois deste tempo: quem escreve sem parar não prende o condutor, que ainda precisa olhar o prazo e o cancelamento. */
const READ_MS = 100;

/**
 * Lê um arquivo que ainda está sendo escrito, uma linha inteira por vez, e junta cada linha no resumo com `add`.
 * `end` só serve depois que o programa terminou: lê o que sobrou, inclusive a última linha sem quebra. Quem lê a
 * linha ignora o que não é um JSON completo, então uma linha cortada não conta.
 */
export function follow<T>(file: string, summary: T, add: (summary: T, line: string) => void, from = 0): { read: () => T; end: () => T; lineAt: () => number; close: () => void } {
  const fd = fs.openSync(file, 'r');
  const decoder = new StringDecoder('utf8');
  const buffer = Buffer.alloc(1024 * 1024);
  // Onde a próxima leitura começa. Com `from`, o arquivo já tem texto de outras chamadas, que não entra no resumo.
  let position = from;
  let rest = '';
  // A linha de agora já passou do limite: o que falta dela é jogado fora até a próxima quebra.
  let tooLong = false;
  // Quando a última linha inteira chegou. Uma linha pela metade ainda não conta.
  let lineAt = performance.now();
  const drain = (ms: number): void => {
    for (const until = performance.now() + ms; performance.now() < until;) {
      const size = fs.readSync(fd, buffer, 0, buffer.length, position);
      if (size === 0) return;
      position += size;
      const lines = (rest + decoder.write(buffer.subarray(0, size))).split('\n');
      rest = lines.pop()!;
      if (lines.length > 0) {
        lineAt = performance.now();
        if (tooLong) lines.shift();
        tooLong = false;
      }
      for (const line of lines) if (line.length <= MAX_LINE_CHARS) add(summary, line);
      tooLong ||= rest.length > MAX_LINE_CHARS;
      if (tooLong) rest = '';
    }
  };
  return {
    read: () => {
      drain(READ_MS);
      return summary;
    },
    end: () => {
      drain(Infinity);
      const last = rest + decoder.end();
      rest = '';
      if (last !== '' && !tooLong) add(summary, last);
      return summary;
    },
    lineAt: () => lineAt,
    close: () => fs.closeSync(fd),
  };
}

/** Lê um arquivo inteiro que ninguém mais escreve, sem guardar mais que uma linha por vez. */
export function readLines<T>(file: string, summary: T, add: (summary: T, line: string) => void): T {
  const reader = follow(file, summary, add);
  try {
    return reader.end();
  } finally {
    reader.close();
  }
}

const LOG_TAIL_CHARS = 64 * 1024;

function lastLine(file: string, from: number): string {
  const tail = readTail(file, LOG_TAIL_CHARS, from);
  const lines = tail.split('\n').map((line) => oneLine(line));
  const at = lines.findLastIndex((line) => line !== '');
  // Uma linha maior que o trecho lido chega sem o começo.
  const cut = at === 0 && [...tail].length === LOG_TAIL_CHARS ? '[cortado] ' : '';
  return `${cut}${(lines[at] ?? '').slice(0, 500)}`;
}

/**
 * O que o log diz do fim de um programa: a última linha, ou, com o log vazio, como ele saiu. Com `from`, só conta o que o
 * programa escreveu depois desse byte, porque o log pode ser dividido por várias chamadas do mesmo passo.
 */
export function exitProblem(logPath: string, { code, signal }: { code: number | null; signal: string | null }, from = 0): string {
  return lastLine(logPath, from) || (code === null ? `morreu com ${signal}` : `saiu com ${code}`);
}

/** O que o revisor aponta, antes de alguém conferir. */
export type Reviewed = { findings: GivenFinding[]; notes: string[]; guards: Guard[]; rules: ReviewedRule[] };

export type AgentOutcome =
  | { kind: 'verdict'; verdict: string; failure?: string; summary: string; plan?: Omit<Plan, 'revision'>; stop?: Halt; decisions?: string[]; cases?: CaseProgram[]; review?: Reviewed; draft?: Draft; changed?: string[]; question?: string; advice?: Advice; wrong?: WrongFix[];
    /** A execução que a pergunta diz esperar, e o motivo numa linha. Só vem numa pergunta. */
    waits?: { run: string; why: string } }
  | { kind: 'cancelled' }
  | { kind: 'paused'; reason: 'cost_limit' | 'time_limit' | 'usage_limit' | 'paid_credits'; detail: string; resets_at?: string }
  | { kind: 'failed'; reason: 'agent_broken' | 'invalid_verdict' | Stall; detail: string };

/**
 * Decide o que a conversa quer dizer. Limite nunca é veredito, e o que não é um veredito do papel nunca é aprovação.
 * Sem `worker`, é o pedido mínimo, em que basta ter respondido.
 */
export function readOutcome({ stream, stop, problem }: Finished, worker?: Worker, decided = false): AgentOutcome {
  const { result } = stream;
  if (stop === 'cancelled') return { kind: 'cancelled' };
  if (stream.overage) return { kind: 'paused', reason: 'paid_credits', detail: 'o limite do plano acabou, e o programa passou a usar créditos pagos' };
  // A resposta pode ter chegado antes de o condutor olhar para o começo da saída.
  const wrong = stream.init === undefined && result?.subtype === 'success' ? 'o programa respondeu sem dizer com que ferramentas abriu' : findMismatch(stream, worker);
  if (wrong !== undefined) return { kind: 'failed', reason: 'agent_broken', detail: wrong };
  if (result?.subtype === 'success' && !result.is_error) {
    return worker === undefined ? { kind: 'verdict', verdict: 'available', summary: '' } : readAnswer(result, worker, decided);
  }
  if (stream.rejected !== undefined) {
    const { resetsAt } = stream.rejected;
    return { kind: 'paused', reason: 'usage_limit', detail: 'o limite de uso do plano acabou', ...(resetsAt === undefined ? {} : { resets_at: resetsAt }) };
  }
  if (result?.subtype === 'error_max_budget_usd') return { kind: 'paused', reason: 'cost_limit', detail: 'o gasto chegou ao limite no meio do passo' };
  if (stop === 'time_limit') return { kind: 'paused', reason: 'time_limit', detail: 'o tempo dos agentes chegou ao limite no meio do passo' };
  if (typeof stop === 'object') return { kind: 'failed', reason: 'agent_broken', detail: stop.broken };
  if (result?.subtype === 'error_max_structured_output_retries') {
    return { kind: 'failed', reason: 'invalid_verdict', detail: 'o modelo não respondeu no formato pedido, depois de várias tentativas' };
  }
  // Antes do `result` de erro que o programa escreve ao ser interrompido: a parada tem de aparecer como ela foi.
  if (stop === 'agent_idle' || stop === 'agent_endless') return { kind: 'failed', reason: stop, detail: STALLS[stop] };
  if (result === undefined) return { kind: 'failed', reason: 'agent_broken', detail: `o programa do agente terminou sem resultado: ${problem}` };
  return { kind: 'failed', reason: 'agent_broken', detail: describeError(result) };
}

function describeError({ result, errors, subtype }: Result): string {
  return oneLine(result || errors?.join('; ') || subtype).slice(0, 1000);
}

export function readAnswer({ structured_output: given, result }: Result, worker: Worker, decided: boolean): AgentOutcome {
  const value = (given as { answer?: unknown } | null | undefined)?.answer;
  const invalid = (detail: string): AgentOutcome => ({ kind: 'failed', reason: 'invalid_verdict', detail });
  if (typeof value !== 'object' || value === null) return invalid(`a resposta não traz um veredito: ${oneLine(result ?? '').slice(0, 500) || 'vazia'}`);
  const { verdict, summary, failure, plan, stop, decisions = [] } = value as Record<string, unknown>;
  const allowed: readonly string[] = offered(worker, decided);
  if (typeof verdict !== 'string' || !allowed.includes(verdict)) {
    return invalid(`veredito ${JSON.stringify(verdict) ?? 'ausente'}; o papel ${worker} responde ${allowed.join(', ')}`);
  }
  const asks = ASKING.includes(verdict);
  const { reason: cause, tried, waits_for: waitsFor } = (stop ?? {}) as Record<string, unknown>;
  if (asks && !isReason(cause)) {
    return invalid(`motivo ${JSON.stringify(cause) ?? 'ausente'} em stop.reason; ${verdict} só vale por um destes: ${Object.keys(STOP_REASONS).join(', ')}`);
  }
  const attempts = isTexts(tried) ? tried.filter((item) => item.trim() !== '') : [];
  if ((asks || verdict === 'blocked') && attempts.length === 0) return invalid(`${verdict} não diz o que já foi tentado (stop.tried)`);
  // Quem pergunta pode apontar a execução de que depende. Sem `run` e `why` preenchidos, a resposta inteira é recusada.
  const waits = asks && waitsFor !== undefined ? readWaits(waitsFor) : undefined;
  if (asks && waitsFor !== undefined && waits === undefined) return invalid(WAITS_INVALID);
  if (!isTexts(decisions)) return invalid('decisions precisa ser uma lista de textos');
  const taken = decisions.filter((item) => item.trim() !== '');
  const outcome = {
    kind: 'verdict' as const, verdict, summary: typeof summary === 'string' ? summary : '',
    ...(typeof failure === 'string' && failure !== '' ? { failure } : {}),
    ...(asks ? { stop: { reason: cause as StopReason, tried: attempts } } : verdict === 'blocked' ? { stop: { tried: attempts } } : {}),
    ...(taken.length === 0 ? {} : { decisions: taken }),
    ...(waits === undefined ? {} : { waits }),
  };
  if (verdict === 'proof_ready') {
    const cases = readCases((value as Record<string, unknown>).cases);
    return cases === undefined ? invalid('a prova não diz os casos (cases): cada um com case, e com command e expected ou com cannot') : { ...outcome, cases };
  }
  if (verdict === 'reviewed') {
    const review = readReviewed(value as Record<string, unknown>);
    return typeof review === 'string' ? invalid(review) : { ...outcome, review };
  }
  if (verdict === 'drafted') {
    const { ticket, changed } = value as Record<string, unknown>;
    return isRecords([ticket]) ? { ...outcome, draft: toDraft(ticket as Record<string, unknown>), changed: isTexts(changed) ? changed : [] } : invalid('a resposta não traz o ticket');
  }
  if (verdict === 'open_question') {
    const { question } = value as Record<string, unknown>;
    return isFilled(question) ? { ...outcome, question } : invalid('a pergunta (question) está vazia');
  }
  if (verdict === 'not_recommended') {
    const advice = toAdvice(value);
    return advice === undefined
      ? invalid(`not_recommended precisa de um motivo da lista (reason): ${Object.keys(ADVICE_REASONS).join(', ')}; do porquê (why); e de ao menos um item visto (seen), com at e text`)
      : { ...outcome, advice };
  }
  if (verdict === 'read') {
    const { wrong_fixes: wrong } = value as Record<string, unknown>;
    if (!isRecords(wrong)) return invalid('a leitura não diz os consertos errados (wrong_fixes), que podem ser uma lista vazia');
    return { ...outcome, wrong: wrong.map(({ fix, passes }) => ({ fix: say(fix), passes: say(passes) })).filter(({ fix }) => fix.trim() !== '').slice(0, MAX_WRONG) };
  }
  if (verdict !== 'planned') return outcome;
  const { reason = '', files, steps, avoid, reuse, rules = [] } = (plan ?? {}) as Record<string, unknown>;
  if (!isTexts(files) || files.length === 0) return invalid('o plano não diz os arquivos (files)');
  if (!isTexts(steps) || steps.length === 0) return invalid('o plano não diz os passos (steps)');
  if (!isTexts(avoid)) return invalid('o plano não diz o que evitar (avoid)');
  const { project, platform, dependencies } = (reuse ?? {}) as Record<string, unknown>;
  if (!isFilled(project) || !isFilled(platform) || !isFilled(dependencies)) {
    return invalid('o plano não diz que solução pronta foi procurada (reuse): project, platform e dependencies, os três preenchidos');
  }
  if (!isRecords(rules)) return invalid('as regras do plano (rules) precisam ser uma lista de objetos');
  return {
    ...outcome, plan: {
      reason: typeof reason === 'string' ? reason : '', files, steps, avoid, reuse: { project, platform, dependencies },
      rules: rules.map(({ text, at, broken }) => ({ text: say(text), at: say(at), broken: say(broken).trim() })).filter(({ text }) => text.trim() !== ''),
    },
  };
}

/** Só o formato: o que está errado numa prova volta ao testador, e não é uma resposta ilegível. */
function readCases(value: unknown): CaseProgram[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const cases: CaseProgram[] = [];
  for (const item of value as Record<string, unknown>[]) {
    if (typeof item !== 'object' || item === null) return undefined;
    const { case: id, command, expected, cannot } = item;
    if (typeof id !== 'string' || !isOptional(expected) || !isOptional(cannot) || !(command === undefined || isTexts(command))) return undefined;
    cases.push({ case: id, ...(command === undefined ? {} : { command }), ...(expected === undefined ? {} : { expected }), ...(cannot === undefined ? {} : { cannot }) });
  }
  return cases;
}

function readReviewed({ findings, notes = [], guards = [], rules = [] }: Record<string, unknown>): Reviewed | string {
  if (!isRecords(findings)) return 'a revisão não diz os achados (findings), que podem ser uma lista vazia';
  if (!isTexts(notes)) return 'notes precisa ser uma lista de textos';
  if (!isRecords(guards)) return 'guards precisa ser uma lista de objetos';
  if (!isRecords(rules)) return 'rules precisa ser uma lista de objetos';
  return {
    findings: findings.map(({ text, at, criterion, command, expected }) => ({
      text: say(text), at: say(at), ...(say(criterion).trim() === '' ? {} : { criterion: say(criterion).trim() }), command: isTexts(command) ? command : [], expected: say(expected),
    })),
    notes: notes.filter((note) => note.trim() !== ''),
    guards: guards.map(({ never, code, test }) => ({ never: say(never), code: say(code), test: say(test) })).filter(({ never }) => never.trim() !== ''),
    rules: rules.map(({ text, at, where, why }) => ({ text: say(text), at: say(at), where: say(where), why: say(why) })).filter(({ text }) => text.trim() !== ''),
  };
}

const say = (part: unknown): string => (typeof part === 'string' ? part : '');

/** A recusa de um `waits_for` que não traz a execução e o motivo. Uma só frase, para o resumo e para a pessoa. */
const WAITS_INVALID = 'stop.waits_for precisa do nome de uma execução, em run, e do motivo, em why';

/** O apontado, com `run` e `why` numa linha cada. `undefined` se um dos dois fica vazio, ou se o campo não é um objeto. */
function readWaits(value: unknown): { run: string; why: string } | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const { run, why } = value as Record<string, unknown>;
  const found = oneLine(say(run));
  const reason = oneLine(say(why));
  return found === '' || reason === '' ? undefined : { run: found, why: reason };
}

function isRecords(value: unknown): value is Record<string, unknown>[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'object' && item !== null && !Array.isArray(item));
}

function isOptional(value: unknown): value is string | undefined {
  return value === undefined || typeof value === 'string';
}

function isReason(value: unknown): value is StopReason {
  return typeof value === 'string' && Object.hasOwn(STOP_REASONS, value);
}

function isFilled(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function isTexts(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

/**
 * A ferramenta `answer` do opencode: o formato que o papel pode dar agora, e a conferência da resposta, que é a de
 * `readAnswer`. Saem do mesmo lugar, para o que é oferecido e o que é aceito não se separarem.
 */
export function answerTool(worker: Worker): { inputSchema: object; check: (given: unknown) => string | undefined } {
  return {
    inputSchema: formsOffered(worker, false),
    check: (given) => {
      const outcome = readAnswer({ subtype: 'success', is_error: false, structured_output: given }, worker, false);
      return outcome.kind === 'failed' ? outcome.detail : undefined;
    },
  };
}

/** A conversa está no disco e já tem uma mensagem? Sem nenhuma, o programa diz que ela não existe. */
export function hasSession(sessions: string, id: string): boolean {
  if (!fs.existsSync(sessions)) return false;
  return fs.readdirSync(sessions, { withFileTypes: true }).filter((entry) => entry.isDirectory())
    .map((folder) => path.join(sessions, folder.name, `${id}.jsonl`))
    .some((file) => {
      // A caixa escreve nesta pasta: um link ou um fifo com esse nome prenderia o condutor, e ela pode tirar a permissão de
      // ler. O que não dá para ler não serve para continuar a conversa.
      try {
        return fs.lstatSync(file).isFile() && readLines(file, { user: false }, (seen, line) => {
          if (line.includes('"type":"user"')) seen.user = true;
        }).user;
      } catch {
        return false;
      }
    });
}
