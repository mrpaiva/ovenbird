import { spawnSync } from 'node:child_process';
import { oneLine } from './errors.ts';

/** O final de todo aviso que pede algo para onde ver. O corte nunca alcança ele. */
export const ENDING = '; veja com ovenbird pending';

/** O corte do aviso. Num GNOME 50.1 apareceram só seis linhas, perto de 400 letras; 300 deixa folga. */
const MAX = 300;

/** Quantas letras do fim ficam num aviso sem `ENDING`: é onde ele diz o comando a usar. */
const TAIL = 100;

/**
 * Avisar é cortesia: se falhar ou travar, a execução segue como estava.
 * Todo aviso é `critical`: um `normal` passa sem ser visto atrás da pergunta que ainda está na tela.
 */
export function notify(title: string, reason: string): void {
  // Um aviso que acaba no final corta o motivo, e nunca o final; sem o final, o corte é no meio. A conta é antes de escapar.
  const line = oneLine(reason);
  const cut = line.endsWith(ENDING)
    ? line.slice(0, -ENDING.length).trimEnd().slice(0, MAX - ENDING.length) + ENDING
    : line.length <= MAX ? line : `${line.slice(0, MAX - TAIL - 1)}…${line.slice(-TAIL)}`;
  // O corpo do aviso aceita marcação, então o texto que veio do fluxo ou do script é escapado.
  const body = cut.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const args = ['--app-name=Ovenbird', '--urgency=critical', '--', title, body];
  spawnSync('notify-send', args, { stdio: 'ignore', timeout: 2000, killSignal: 'SIGKILL' });
}
