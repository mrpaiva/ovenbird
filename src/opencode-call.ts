// Uma chamada do opencode: abre o programa na caixa, entrega o pedido, acompanha a saída e o encerra na hora certa.
// Quem decide se encerra é `callEnd`, em opencode.ts; aqui fica o que abre processo e lê arquivo.
import fs from 'node:fs';
import { CANCEL_GRACE_SECONDS, exitProblem, follow, GRACE_SECONDS } from './claude.ts';
import { beat, type CallEnd, callEnd, type CallStop, emptyTurn, isStuck, reminderLine, readTurnLine, silencedTurn, startPulse, type Turn } from './opencode.ts';
import { readTail } from './prover.ts';
import { CHECK_EVERY_MS } from './runner.ts';
import { BRIDGE_COMMAND, openBox } from './sandbox.ts';

/**
 * O que uma chamada devolve: o resumo da saída, se a lista já tinha sido pedida, e por que parou antes do fim. Com
 * `provider_silent`, o resumo é o de `silencedTurn`: o motivo é o da hora de encerrar, e nada escrito depois do sinal vira
 * desvio; uma resposta aceita escrita depois ainda vale.
 */
export type CallResult = { turn: Turn; listed: boolean; stop?: CallStop; seconds: number; problem: string };

/**
 * A saída de uma chamada. Uma chamada comum começa o arquivo do zero. Um lembrete acrescenta a ele, depois de uma linha
 * `--- ovenbird: lembrete N ---` que começa numa linha nova, e devolve de onde a chamada deve ler: só o que ela escreve.
 */
function openStream(file: string, reminder: number | undefined): { out: number; from: number } {
  if (reminder === undefined) return { out: fs.openSync(file, 'w'), from: 0 };
  const last = readTail(file, 1);
  const out = fs.openSync(file, 'a');
  const breakFirst = last !== '' && last !== '\n' ? '\n' : '';
  fs.writeSync(out, `${breakFirst}${reminderLine(reminder)}\n`);
  return { out, from: fs.fstatSync(out).size };
}

/**
 * Roda uma chamada do opencode até ele sair ou algo mandar parar. A saída vai direto para um arquivo, como no Claude
 * Code. `listed` é uma função: a lista de ferramentas só é lida depois da saída, em cada volta. `session` é a conversa
 * que a chamada continua, e `reminder` o número do lembrete que ela leva: sem ele, a saída começa do zero.
 */
export async function runOpencode(options: {
  box: string[]; args: string[]; prompt: string; streamPath: string; logPath: string; lockPath: string; cwd: string;
  seconds: number; isCancelled: () => boolean; listed: () => boolean;
  /** O id da conversa que a chamada continua, com `--session`: um evento com outro id encerra a chamada. */
  session?: string;
  /** O número do lembrete, se a chamada é um. A saída e o log são acrescentados, e só o que ela escreve conta. */
  reminder?: number;
  /**
   * A hora, no relógio de `performance.now()`, do último byte do provedor ou do último comando do agente; `-Infinity`
   * se não houve. Obrigatória, como `activeAt` de `callProgram`: esquecida, um programa que só espera um comando
   * passaria por calado.
   */
  heardAt: () => number;
  /** Quantos segundos sem avanço encerram a chamada. Só o teste troca o padrão. */
  silentSeconds?: number;
}): Promise<CallResult> {
  const { out, from } = openStream(options.streamPath, options.reminder);
  const log = fs.openSync(options.logPath, 'a');
  // O log é dividido pelas chamadas do passo: o que `exitProblem` lê é só o que esta chamada escreveu.
  const logFrom = fs.fstatSync(log).size;
  const started = performance.now();
  const elapsed = (): number => (performance.now() - started) / 1000;
  const reader = follow(options.streamPath, emptyTurn(options.session), readTurnLine, from);
  let pulse = startPulse();
  // O primeiro motivo de encerrar, com a lista de ferramentas como estava nessa hora. Um cancelamento depois dele vale.
  // Com `provider_silent`, `then` é o resumo dessa hora: a saída continua a crescer depois do sinal.
  let ended: { reason: CallEnd; listed: boolean; then?: Turn } | undefined;
  let killAt = Infinity;
  // Lê `ended` por uma função: dentro do laço a variável muda, e o TypeScript não vê a mudança depois do `await`.
  const decision = (): { reason: CallEnd; listed: boolean; then?: Turn } | undefined => ended;
  try {
    const box = openBox({
      args: options.box, command: [...BRIDGE_COMMAND, ...options.args], cwd: options.cwd, input: options.prompt, stdout: out, stderr: log, lockPath: options.lockPath,
    });
    const watch = setInterval(() => {
      // A saída é lida antes da lista. Na ordem contrária, um programa que pede a lista e fala entre as duas leituras
      // seria dado como aberto errado.
      const turn = reader.read();
      const listed = options.listed();
      const heard = (options.heardAt() - started) / 1000;
      const at = elapsed();
      pulse = beat(pulse, { turn, at, heard });
      const reason = callEnd({
        turn, listed, cancelled: options.isCancelled(), seconds: at, limit: options.seconds, stuck: isStuck(pulse, at, options.silentSeconds),
      });
      // Cada motivo manda um SIGINT só. O cancelamento vale por cima de outro motivo que já estava encerrando.
      if (reason !== undefined && (ended === undefined || (reason === 'cancelled' && ended.reason !== 'cancelled'))) {
        ended = { reason, listed: ended?.listed ?? listed, ...(reason === 'provider_silent' ? { then: { ...turn } } : {}) };
        killAt = Math.min(killAt, elapsed() + (reason === 'cancelled' ? CANCEL_GRACE_SECONDS : GRACE_SECONDS));
        box.interrupt();
      }
      if (elapsed() >= killAt) box.kill();
    }, CHECK_EVERY_MS);
    const { code, signal } = await box.closed.finally(() => clearInterval(watch));
    const end = reader.end();
    const decided = decision();
    const silent = decided?.reason === 'provider_silent' && decided.then !== undefined;
    // Com silêncio, o resumo é o de `silencedTurn`, e a lista vale como verdadeira: na hora de encerrar não havia desvio.
    const turn = silent ? silencedTurn(end, decided.then!) : end;
    const listed = silent ? true : (decided?.listed ?? options.listed());
    const reason = decided?.reason;
    const stop = reason === 'broken' || reason === 'answered' || reason === undefined ? undefined : reason;
    return {
      turn, listed, ...(stop === undefined ? {} : { stop }), seconds: elapsed(), problem: exitProblem(options.logPath, { code, signal }, logFrom),
    };
  } finally {
    reader.close();
    fs.closeSync(out);
    fs.closeSync(log);
  }
}
