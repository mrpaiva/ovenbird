import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { asData } from './prompt.ts';
import { type Box, openBox } from './sandbox.ts';

export const COMMAND_SECONDS = 600;
/** O que o agente recebe da saída de um comando, em caracteres: metade do começo e metade do fim. */
export const MAX_ANSWER_CHARS = 30_000;
/** O que o log do passo guarda de todos os comandos. */
export const MAX_LOG_BYTES = 10 * 1024 * 1024;
// O que o programa do agente pode ocupar da memória do condutor. Um programa comum abre uma conexão e espera cada resposta.
const MAX_CONNECTIONS = 20;
const MAX_WAITING = 100;
/** Folga sobre o maior comando que o Linux aceita, de 128 KB, que no JSON pode ficar seis vezes maior. */
const MAX_LINE_CHARS = 1024 * 1024;
/** O que volta ao agente quando a resposta não vale: o motivo pode repetir um texto enorme que ele mandou. */
const MAX_PROBLEM_CHARS = 2000;

const TOOL = {
  name: 'run',
  description:
    'Roda um comando de shell na pasta de trabalho, sem internet, e devolve o código de saída e, numa cerca com o nome `dado`, o texto. ' +
    'Cada comando começa do zero: só o que está na pasta de trabalho continua para o próximo, e nada fica rodando depois que ele termina. ' +
    `Um comando que passa de ${COMMAND_SECONDS / 60} minutos, ou que usa mais de um quarto da memória do computador, é encerrado.`,
  inputSchema: { type: 'object', properties: { command: { type: 'string', description: 'O comando, para o bash' } }, required: ['command'] },
};

const ANSWER_TOOL = {
  name: 'answer',
  description: 'Entrega a resposta final. Chame uma vez, no fim: texto solto não conta como resposta. Se ela não vale, a ferramenta devolve o motivo, e dá para corrigir e chamar de novo.',
};

type CommandOptions = {
  socketPath: string;
  logPath: string;
  lockPath: string;
  /** Opções da caixa, montadas de novo a cada comando: o anterior pode ter mudado a pasta. */
  box: () => string[];
  seconds?: number;
  /** A ferramenta com que o agente entrega a resposta. `check` diz por que ela não vale, ou nada; sem a opção, só `run` é oferecida. */
  answer?: { inputSchema: object; check: (given: unknown) => string | undefined };
};

/**
 * Atende a ferramenta de comando do agente, no protocolo MCP, um comando por vez. A resposta, se a opção `answer` vem,
 * é conferida na hora, sem esperar a fila de comandos.
 */
export async function serveCommands(options: CommandOptions): Promise<{ close: () => Promise<void>; activeAt: () => number; listed: () => boolean }> {
  const log = openLog(options.logPath);
  let current: Box | undefined;
  let closed = false;
  let queue: Promise<unknown> = Promise.resolve();
  // Os pedidos sem resposta, e quando o último terminou. Quem espera atrás de outro também conta: não é silêncio.
  let pending = 0;
  let endedAt = -Infinity;
  // Se o programa já pediu a lista de ferramentas.
  let listed = false;

  const run = async (command: string): Promise<string> => {
    if (closed) return 'o passo já terminou';
    const excerpt = new Excerpt();
    log(`$ ${command}\n`);
    const box = openBox({
      args: options.box(), command: ['bash', '-c', `exec 2>&1\n${command}`], cwd: '/', input: '', stdout: 'pipe', stderr: 'pipe', lockPath: options.lockPath, limited: true,
    });
    current = box;
    for (const stream of [box.child.stdout!, box.child.stderr!]) {
      stream.on('data', (chunk: Buffer) => {
        log(chunk);
        excerpt.add(chunk);
      });
    }
    const seconds = options.seconds ?? COMMAND_SECONDS;
    let late = false;
    const timer = setTimeout(() => {
      late = true;
      box.kill();
    }, seconds * 1000);
    const { code, over } = await box.closed.finally(() => {
      clearTimeout(timer);
      current = undefined;
    });
    const end = over !== undefined ? `encerrado: ${over}` : late ? `encerrado: passou de ${seconds} segundos` : `código de saída: ${code ?? 'nenhum, foi encerrado à força'}`;
    log(`\n[${end}]\n`);
    // O que um comando imprime pode ter vindo de qualquer lugar: vai marcado, e separado do que o condutor diz.
    return `${end}\n\n${asData(excerpt.text())}`;
  };

  const connections = new Set<net.Socket>();
  const server = net.createServer((socket) => {
    connections.add(socket);
    socket.on('close', () => connections.delete(socket));
    socket.on('error', () => {});
    const tooLong = (): void => {
      log(`\n[conexão encerrada: um pedido passou de ${MAX_LINE_CHARS} caracteres]\n`);
      socket.destroy();
    };
    readLines(socket, tooLong, (line) => {
      const request = parseRequest(line);
      if (request?.id === undefined) return;
      const { id, method, protocolVersion, command, answer } = request;
      const reply = (result: object): void => {
        if (socket.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n') || socket.isPaused()) return;
        // Quem não lê as respostas para de ser lido, em vez de acumulá-las aqui.
        socket.pause().once('drain', () => socket.resume());
      };
      if (method === 'initialize') {
        reply({ protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'ovenbird', version: '1' } });
      } else if (method === 'tools/list') {
        listed = true;
        reply({ tools: options.answer === undefined ? [TOOL] : [TOOL, { ...ANSWER_TOOL, inputSchema: options.answer.inputSchema }] });
      } else if (method !== 'tools/call') reply({});
      // Antes da fila: a resposta não espera um comando que roda, e não entra na conta dos 100 que esperam.
      else if (options.answer !== undefined && answer !== undefined) reply(judge(options.answer.check, answer.given));
      else if (typeof command !== 'string' || command.trim() === '') reply(content('falta o texto do comando em command', true));
      else if (pending >= MAX_WAITING) reply(content(`há ${MAX_WAITING} comandos esperando; espere um terminar`, true));
      else {
        pending++;
        queue = queue
          .then(() => run(command))
          .then((text) => reply(content(text, false)), (error: Error) => reply(content(`não consegui rodar o comando: ${error.message}`, true)))
          .finally(() => {
            pending--;
            endedAt = performance.now();
          });
      }
    });
  });
  server.maxConnections = MAX_CONNECTIONS;
  server.on('drop', () => log(`\n[conexão recusada: já há ${MAX_CONNECTIONS} abertas]\n`));
  fs.rmSync(options.socketPath, { force: true });
  // O caminho de um socket não pode passar de cerca de cem letras; a partir da pasta da execução ele é curto.
  server.listen(path.relative(process.cwd(), options.socketPath));
  await new Promise((resolve, reject) => server.on('listening', resolve).on('error', reject));

  return {
    close: async () => {
      closed = true;
      current?.kill();
      await queue;
      for (const socket of connections) socket.destroy();
      await new Promise((resolve) => server.close(resolve));
      log.close();
    },
    // Até agora, se há comando na fila ou rodando; senão, até quando o último terminou.
    activeAt: () => (pending > 0 ? performance.now() : endedAt),
    listed: () => listed,
  };
}

function content(text: string, isError: boolean): object {
  return { content: [{ type: 'text', text }], isError };
}

/** Confere a resposta na hora. Um veredito muito aninhado estoura a pilha ao virar texto: o erro volta ao agente, e o condutor segue. */
function judge(check: (given: unknown) => string | undefined, given: unknown): object {
  try {
    const problem = check(given);
    return problem === undefined ? content('Resposta recebida. Pode encerrar.', false) : content(problem.slice(0, MAX_PROBLEM_CHARS), true);
  } catch (error) {
    return content(`não consegui conferir a resposta: ${(error as Error).message}`, true);
  }
}

type Request = { id?: number | string | null; method: unknown; protocolVersion?: string; command: unknown; answer?: { given: unknown } };
/** Nenhum programa comum passa disto no número de um pedido, nem na versão do protocolo. */
const MAX_NAME_CHARS = 200;
const isName = (value: unknown): value is string => typeof value === 'string' && value.length <= MAX_NAME_CHARS;

/**
 * Só o que o condutor usa: o pedido inteiro ficaria na memória até o comando terminar. Um `id` que não é número nem
 * texto curto volta como nulo, porque a resposta o repete, e um muito aninhado derrubaria o condutor ao ser escrito.
 */
function parseRequest(line: string): Request | undefined {
  try {
    const value: unknown = JSON.parse(line);
    if (typeof value !== 'object' || value === null) return undefined;
    const { id, method, params } = value as { id?: unknown; method?: unknown; params?: { name?: unknown; protocolVersion?: unknown; arguments?: { command?: unknown } } };
    return {
      ...(id === undefined ? {} : { id: typeof id === 'number' || isName(id) ? id : null }),
      method, command: params?.arguments?.command,
      ...(isName(params?.protocolVersion) ? { protocolVersion: params.protocolVersion } : {}),
      // Só a resposta de `answer` sai daqui; o nome de outra ferramenta e os argumentos dela não ficam.
      ...(params?.name === ANSWER_TOOL.name ? { answer: { given: params.arguments } } : {}),
    };
  } catch {
    return undefined;
  }
}

function readLines(socket: net.Socket, tooLong: () => void, each: (line: string) => void): void {
  let rest = '';
  socket.setEncoding('utf8').on('data', (chunk: string) => {
    const lines = (rest + chunk).split('\n');
    rest = lines.pop()!;
    if (rest.length > MAX_LINE_CHARS) {
      rest = '';
      tooLong();
    }
    lines.forEach(each);
  });
}

/** Guarda só o começo e o fim de um texto que pode ser enorme. */
class Excerpt {
  #decoder = new StringDecoder('utf8');
  #head = '';
  #tail = '';
  #total = 0;

  add(chunk: Buffer): void {
    this.#push(this.#decoder.write(chunk));
  }

  #push(text: string): void {
    const half = MAX_ANSWER_CHARS / 2;
    this.#total += text.length;
    const room = half - this.#head.length;
    this.#head += text.slice(0, Math.max(0, room));
    this.#tail = (this.#tail + text.slice(Math.max(0, room))).slice(-half);
  }

  text(): string {
    this.#push(this.#decoder.end());
    const missing = this.#total - this.#head.length - this.#tail.length;
    return missing === 0 ? this.#head + this.#tail : `${this.#head}\n[... ${missing} caracteres omitidos ...]\n${this.#tail}`;
  }
}

/** O log para de crescer no limite, ou se o disco encheu: um comando pode imprimir sem parar, e isso não pode matar o condutor. */
export function openLog(file: string): ((data: string | Buffer) => void) & { close: () => void } {
  const fd = fs.openSync(file, 'a');
  let left = MAX_LOG_BYTES - fs.fstatSync(fd).size;
  const write = (data: string | Buffer): void => {
    const bytes = Buffer.from(data);
    try {
      if (left > 0) fs.writeSync(fd, bytes.subarray(0, left));
      left -= bytes.length;
    } catch {
      left = 0;
    }
  };
  return Object.assign(write, { close: () => fs.closeSync(fd) });
}
