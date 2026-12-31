// Uma chamada do opencode: abre o programa na caixa, entrega o pedido, acompanha a saída e o encerra na hora certa.
// Quem decide se encerra é `callEnd`, em opencode.ts; aqui fica o que abre processo e lê arquivo.
import fs from 'node:fs';
import { CANCEL_GRACE_SECONDS, exitProblem, follow, GRACE_SECONDS } from './claude.ts';
import { type CallEnd, callEnd, emptyTurn, readTurnLine, type Turn } from './opencode.ts';
import { CHECK_EVERY_MS } from './runner.ts';
import { BRIDGE_COMMAND, openBox } from './sandbox.ts';

/** O que uma chamada devolve: o resumo da saída, se a lista já tinha sido pedida, e por que parou antes do fim. */
export type CallResult = { turn: Turn; listed: boolean; stop?: 'cancelled' | 'time_limit'; seconds: number; problem: string };

/**
 * Roda uma chamada do opencode até ele sair ou algo mandar parar. A saída vai direto para um arquivo, como no Claude
 * Code. `listed` é uma função: a lista de ferramentas só é lida depois da saída, em cada volta.
 */
export async function runOpencode(options: {
  box: string[]; args: string[]; prompt: string; streamPath: string; logPath: string; lockPath: string; cwd: string;
  seconds: number; isCancelled: () => boolean; listed: () => boolean;
}): Promise<CallResult> {
  const out = fs.openSync(options.streamPath, 'w');
  const log = fs.openSync(options.logPath, 'a');
  const started = performance.now();
  const elapsed = (): number => (performance.now() - started) / 1000;
  const reader = follow(options.streamPath, emptyTurn(), readTurnLine);
  // O primeiro motivo de encerrar, com a lista de ferramentas como estava nessa hora. Um cancelamento depois dele vale.
  let ended: { reason: CallEnd; listed: boolean } | undefined;
  let killAt = Infinity;
  // Lê `ended` por uma função: dentro do laço a variável muda, e o TypeScript não vê a mudança depois do `await`.
  const decision = (): { reason: CallEnd; listed: boolean } | undefined => ended;
  try {
    const box = openBox({
      args: options.box, command: [...BRIDGE_COMMAND, ...options.args], cwd: options.cwd, input: options.prompt, stdout: out, stderr: log, lockPath: options.lockPath,
    });
    const watch = setInterval(() => {
      // A saída é lida antes da lista. Na ordem contrária, um programa que pede a lista e fala entre as duas leituras
      // seria dado como aberto errado.
      const turn = reader.read();
      const listed = options.listed();
      const reason = callEnd({ turn, listed, cancelled: options.isCancelled(), seconds: elapsed(), limit: options.seconds });
      // Cada motivo manda um SIGINT só. O cancelamento vale por cima de outro motivo que já estava encerrando.
      if (reason !== undefined && (ended === undefined || (reason === 'cancelled' && ended.reason !== 'cancelled'))) {
        ended = { reason, listed: ended?.listed ?? listed };
        killAt = Math.min(killAt, elapsed() + (reason === 'cancelled' ? CANCEL_GRACE_SECONDS : GRACE_SECONDS));
        box.interrupt();
      }
      if (elapsed() >= killAt) box.kill();
    }, CHECK_EVERY_MS);
    const { code, signal } = await box.closed.finally(() => clearInterval(watch));
    const turn = reader.end();
    const decided = decision();
    const listed = decided?.listed ?? options.listed();
    const stop = decided?.reason === 'cancelled' || decided?.reason === 'time_limit' ? decided.reason : undefined;
    return {
      turn, listed, ...(stop === undefined ? {} : { stop }), seconds: elapsed(), problem: exitProblem(options.logPath, { code, signal }),
    };
  } finally {
    reader.close();
    fs.closeSync(out);
    fs.closeSync(log);
  }
}
