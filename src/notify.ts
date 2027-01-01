import { spawnSync } from 'node:child_process';
import { oneLine } from './errors.ts';

/** O final de todo aviso que pede algo para onde ver. O corte nunca alcança ele. */
export const ENDING = '; veja com ovenbird pending';

/**
 * Avisar é cortesia: se falhar ou travar, a execução segue como estava.
 * Todo aviso é `critical`: um `normal` passa sem ser visto atrás da pergunta que ainda está na tela.
 */
export function notify(title: string, reason: string): void {
  // Um aviso que acaba no final corta o motivo, e nunca o final. A conta é antes de escapar.
  const line = oneLine(reason);
  const ending = line.endsWith(ENDING) ? ENDING : '';
  const cut = line.slice(0, line.length - ending.length).trimEnd().slice(0, 500 - ending.length) + ending;
  // O corpo do aviso aceita marcação, então o texto que veio do fluxo ou do script é escapado.
  const body = cut.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const args = ['--app-name=Ovenbird', '--urgency=critical', '--', title, body];
  spawnSync('notify-send', args, { stdio: 'ignore', timeout: 2000, killSignal: 'SIGKILL' });
}
