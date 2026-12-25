import fs from 'node:fs';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { oneLine } from './errors.ts';
import { CHECK_EVERY_MS } from './runner.ts';
import { AGENT_VERDICTS } from './runtime.ts';
import { openBox, PROGRAM, RELAY_COMMAND } from './sandbox.ts';

/** Papéis que chamam o Claude Code. */
export type Worker = keyof typeof AGENT_VERDICTS;

const COMMAND_TOOL = 'mcp__ovenbird__run';
/** Ferramentas oferecidas a cada papel. O planejador só lê. */
const TOOLS: Record<Worker, string[]> = {
  planner: ['Read', 'Glob', 'Grep'],
  implementer: ['Read', 'Edit', 'Write', 'Glob', 'Grep'],
};

const text = { type: 'string' };
const texts = { type: 'array', items: text };
/** O que o programa obriga o modelo a responder. */
const SCHEMAS: Record<Worker, object> = {
  planner: answer(AGENT_VERDICTS.planner, {
    plan: { type: 'object', properties: { reason: text, files: texts, steps: texts, avoid: texts }, required: ['files', 'steps', 'avoid'] },
  }),
  implementer: answer(AGENT_VERDICTS.implementer, { failure: text }),
};

function answer(verdicts: readonly string[], extra: object): object {
  return { type: 'object', properties: { verdict: { enum: verdicts }, summary: text, ...extra }, required: ['verdict', 'summary'] };
}

/** Opções que fecham o que o Claude Code carrega e oferece, iguais em todo pedido. */
function closedArgs(model: string, usd: number): string[] {
  return [
    '-p', '--restricted', '--strict-mcp-config', '--permission-mode', 'dontAsk', '--permission-prompts', 'none', '--disable-slash-commands',
    '--output-format', 'stream-json', '--verbose', '--model', model, '--max-budget-usd', String(usd),
  ];
}

export type Call = { worker: Worker; model: string; effort: string; usd: number; session: string; resume: boolean };

export function agentArgs({ worker, model, effort, usd, session, resume }: Call): string[] {
  const [command, ...args] = RELAY_COMMAND;
  const servers = worker === 'implementer' ? { ovenbird: { type: 'stdio', command, args } } : {};
  return [
    ...closedArgs(model, usd),
    '--effort', effort,
    '--tools', TOOLS[worker].join(','),
    '--mcp-config', JSON.stringify({ mcpServers: servers }),
    ...(worker === 'implementer' ? ['--allowedTools', `${COMMAND_TOOL},Edit,Write`] : []),
    '--json-schema', JSON.stringify(SCHEMAS[worker]),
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
  result?: Result;
};

export function emptyStream(): Stream {
  return { models: [], overage: false };
}

/** Acrescenta ao resumo uma linha da saída. O que não é um evento conhecido não muda nada. */
export function readLine(stream: Stream, line: string): void {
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
  } else if (event.type === 'assistant') {
    const model: unknown = event.message?.model;
    // `<synthetic>` é uma mensagem escrita pelo próprio programa, como a de um erro.
    if (typeof model !== 'string' || model.startsWith('<')) return;
    if (!stream.models.includes(model)) stream.models.push(model);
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
    for (const model of Object.keys(event.modelUsage ?? {})) if (!stream.models.includes(model)) stream.models.push(model);
  }
}

/** O nome pedido pode vir com o tamanho do contexto, e o que respondeu, com a data da versão. */
function isSameModel(answered: string, asked: string): boolean {
  const name = asked.replace(/\[.*\]$/, '');
  return answered.startsWith(name) || name.startsWith(answered);
}

/** Lê uma saída já gravada, de um programa que terminou ou caiu. */
export function readStream(file: string): Stream {
  const stream = emptyStream();
  if (fs.existsSync(file)) for (const line of fs.readFileSync(file, 'utf8').split('\n')) readLine(stream, line);
  return stream;
}

/** O programa abriu com algo diferente do pedido, ou trocou de modelo? Sem `worker`, é o pedido mínimo, que não tem ferramenta. */
export function findMismatch({ init, switched }: Stream, worker?: Worker): string | undefined {
  if (init === undefined) return undefined;
  if (switched !== undefined) return `o programa trocou de modelo, para ${oneLine(switched)}`;
  if (init.keySource !== 'none') return `o programa usaria uma chave de API (${oneLine(init.keySource)}), e não o login do plano`;
  const servers = init.servers.map(({ name, status }) => `${name}: ${status}`).join(', ') || 'nenhum';
  const wantedServers = worker === 'implementer' ? 'ovenbird: connected' : 'nenhum';
  if (servers !== wantedServers) return `servidores do programa: ${oneLine(servers)}; o esperado era ${wantedServers}`;
  const wanted = worker === undefined ? [] : [...TOOLS[worker], 'StructuredOutput', ...(worker === 'implementer' ? [COMMAND_TOOL] : [])].sort();
  const given = [...init.tools].sort();
  return given.join() === wanted.join() ? undefined : `ferramentas do programa: ${oneLine(given.join(', ')) || 'nenhuma'}; o esperado era ${wanted.join(', ') || 'nenhuma'}`;
}

/** Por que o condutor encerrou o programa antes de ele terminar. */
export type Stop = 'cancelled' | 'time_limit' | 'paid_credits' | 'usage_limit' | { broken: string };
export type Finished = { stream: Stream; stop?: Stop; seconds: number; problem: string };

/** Tempo que o programa tem para sair sozinho depois de receber o pedido. */
export const GRACE_SECONDS = 10;
/** No cancelamento a pessoa espera 5 segundos ao todo, e ainda falta gravar a mudança. */
export const CANCEL_GRACE_SECONDS = 3;

/**
 * Roda o programa do agente até ele sair ou algo mandar parar. A saída vai direto para um arquivo:
 * se o condutor morrer, o que já foi pago continua lá.
 */
export async function runClaude(options: {
  box: string[]; args: string[]; prompt: string; streamPath: string; logPath: string; lockPath: string; cwd: string;
  seconds: number; isCancelled: () => boolean; worker?: Worker;
}): Promise<Finished> {
  const out = fs.openSync(options.streamPath, 'w');
  const log = fs.openSync(options.logPath, 'a');
  const started = performance.now();
  const elapsed = (): number => (performance.now() - started) / 1000;
  const reader = follow(options.streamPath);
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
      if (elapsed() >= killAt) box.kill();
    }, CHECK_EVERY_MS);
    const { code, signal } = await box.closed.finally(() => clearInterval(watch));
    const problem = lastLine(options.logPath) || (code === null ? `morreu com ${signal}` : `saiu com ${code}`);
    return { stream: reader.read(), ...(stop === undefined ? {} : { stop }), seconds: elapsed(), problem };
  } finally {
    reader.close();
    fs.closeSync(out);
    fs.closeSync(log);
  }
}

/** Lê um arquivo que ainda está sendo escrito, uma linha inteira por vez. */
function follow(file: string): { read: () => Stream; close: () => void } {
  const stream = emptyStream();
  const fd = fs.openSync(file, 'r');
  const decoder = new StringDecoder('utf8');
  const buffer = Buffer.alloc(1024 * 1024);
  let rest = '';
  return {
    read: () => {
      for (let size = fs.readSync(fd, buffer); size > 0; size = fs.readSync(fd, buffer)) {
        const lines = (rest + decoder.write(buffer.subarray(0, size))).split('\n');
        rest = lines.pop()!;
        for (const line of lines) readLine(stream, line);
      }
      return stream;
    },
    close: () => fs.closeSync(fd),
  };
}

function lastLine(file: string): string {
  const lines = fs.readFileSync(file, 'utf8').split('\n').map((line) => oneLine(line)).filter((line) => line !== '');
  return (lines.at(-1) ?? '').slice(0, 500);
}

export type AgentOutcome =
  | { kind: 'verdict'; verdict: string; failure?: string; summary: string; plan?: { reason: string; files: string[]; steps: string[]; avoid: string[] } }
  | { kind: 'cancelled' }
  | { kind: 'paused'; reason: 'cost_limit' | 'time_limit' | 'usage_limit' | 'paid_credits'; detail: string; resets_at?: string }
  | { kind: 'failed'; reason: 'agent_broken' | 'invalid_verdict'; detail: string };

/**
 * Decide o que a conversa quer dizer. Limite nunca é veredito, e o que não é um veredito do papel nunca é aprovação.
 * Sem `worker`, é o pedido mínimo, em que basta ter respondido.
 */
export function readOutcome({ stream, stop, problem }: Finished, worker?: Worker): AgentOutcome {
  const { result } = stream;
  if (stop === 'cancelled') return { kind: 'cancelled' };
  if (stream.overage) return { kind: 'paused', reason: 'paid_credits', detail: 'o limite do plano acabou, e o programa passou a usar créditos pagos' };
  // A resposta pode ter chegado antes de o condutor olhar para o começo da saída.
  const wrong = stream.init === undefined && result?.subtype === 'success' ? 'o programa respondeu sem dizer com que ferramentas abriu' : findMismatch(stream, worker);
  if (wrong !== undefined) return { kind: 'failed', reason: 'agent_broken', detail: wrong };
  if (result?.subtype === 'success' && !result.is_error) {
    return worker === undefined ? { kind: 'verdict', verdict: 'available', summary: '' } : readAnswer(result, worker);
  }
  if (stream.rejected !== undefined) {
    const { resetsAt } = stream.rejected;
    return { kind: 'paused', reason: 'usage_limit', detail: 'o limite de uso do plano acabou', ...(resetsAt === undefined ? {} : { resets_at: resetsAt }) };
  }
  if (result?.subtype === 'error_max_budget_usd') return { kind: 'paused', reason: 'cost_limit', detail: 'o gasto chegou ao limite no meio do passo' };
  if (stop === 'time_limit') return { kind: 'paused', reason: 'time_limit', detail: 'o tempo dos agentes chegou ao limite no meio do passo' };
  if (typeof stop === 'object') return { kind: 'failed', reason: 'agent_broken', detail: stop.broken };
  if (result === undefined) return { kind: 'failed', reason: 'agent_broken', detail: `o programa do agente terminou sem resultado: ${problem}` };
  if (result.subtype === 'error_max_structured_output_retries') {
    return { kind: 'failed', reason: 'invalid_verdict', detail: 'o modelo não respondeu no formato pedido, depois de várias tentativas' };
  }
  return { kind: 'failed', reason: 'agent_broken', detail: describeError(result) };
}

function describeError({ result, errors, subtype }: Result): string {
  return oneLine(result || errors?.join('; ') || subtype).slice(0, 1000);
}

function readAnswer({ structured_output: value, result }: Result, worker: Worker): AgentOutcome {
  const invalid = (detail: string): AgentOutcome => ({ kind: 'failed', reason: 'invalid_verdict', detail });
  if (typeof value !== 'object' || value === null) return invalid(`a resposta não traz um veredito: ${oneLine(result ?? '').slice(0, 500) || 'vazia'}`);
  const { verdict, summary, failure, plan } = value as Record<string, unknown>;
  const allowed: readonly string[] = AGENT_VERDICTS[worker];
  if (typeof verdict !== 'string' || !allowed.includes(verdict)) {
    return invalid(`veredito ${JSON.stringify(verdict) ?? 'ausente'}; o papel ${worker} responde ${allowed.join(', ')}`);
  }
  const outcome = {
    kind: 'verdict' as const, verdict, summary: typeof summary === 'string' ? summary : '',
    ...(typeof failure === 'string' && failure !== '' ? { failure } : {}),
  };
  if (verdict !== 'planned') return outcome;
  const { reason = '', files, steps, avoid } = (plan ?? {}) as Record<string, unknown>;
  if (!isTexts(files) || files.length === 0) return invalid('o plano não diz os arquivos (files)');
  if (!isTexts(steps) || steps.length === 0) return invalid('o plano não diz os passos (steps)');
  if (!isTexts(avoid)) return invalid('o plano não diz o que evitar (avoid)');
  return { ...outcome, plan: { reason: typeof reason === 'string' ? reason : '', files, steps, avoid } };
}

function isTexts(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

/** A conversa está no disco e já tem uma mensagem? Sem nenhuma, o programa diz que ela não existe. */
export function hasSession(sessions: string, id: string): boolean {
  if (!fs.existsSync(sessions)) return false;
  return fs.readdirSync(sessions).map((folder) => path.join(sessions, folder, `${id}.jsonl`))
    .some((file) => fs.existsSync(file) && fs.readFileSync(file, 'utf8').includes('"type":"user"'));
}
