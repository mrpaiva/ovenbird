import { setTimeout as sleep } from 'node:timers/promises';
import { killOrphans, notify } from '../system/index.ts';
import { reasonToNotify } from './notice.ts';
import { isAwaiting, runDir, viewRun } from '../run/index.ts';

/**
 * Chamado pelo vigia quando o condutor morre. O motivo vem do estado, e não da morte: se o condutor
 * caiu enquanto avisava que terminou, o que aconteceu com a execução continua sendo ter terminado.
 */
export async function afterCrash(dir: string): Promise<void> {
  const run = runDir(dir);
  killOrphans(run.lock);
  let view = viewRun(run);
  // A trava leva um instante para soltar. Se continuar presa, alguém já retomou, e não há o que avisar.
  for (let i = 0; i < 40 && (view.state?.status === 'running' || (view.state !== undefined && isAwaiting(view.state))); i++) {
    await sleep(25);
    view = viewRun(run);
  }
  const reason = view.flow && view.state && reasonToNotify(view.flow, view.state);
  if (reason !== undefined) notify(view.title, reason);
}
