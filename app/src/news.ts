// O que a janela mostra, do que ouviu do leitor. Funções puras: quem junta os fatos é o processo principal, e o relógio vem de fora.
import type { Board } from '../../src/board.ts';
import type { Reading } from './controls.ts';

/** O que se ouve do leitor: um quadro, um sinal de vida, o fim dele, com o motivo, ou uma linha que a janela não entende. */
export type News = { board: Board } | 'alive' | { ended: string } | 'strange';

/** A hora de uma notícia. `clock` conta milissegundos e não volta, e mede a espera; `wall` é a hora do computador, e só vai para o texto. */
export type Moment = { clock: number; wall: Date };

/** O que a janela sabe. Sem `board`, nenhum quadro chegou; `ended` é o motivo do fim do último leitor, até haver outra notícia. */
export type Facts = { board?: Board; heard?: Moment; ended?: string; isStrange?: true };

/** Com mais que isto sem notícia, o quadro pode estar velho. O leitor manda um sinal de vida a cada 5 s. */
export const SILENCE_MS = 10_000;

const DIFFERENT = 'A janela e o motor são de versões diferentes. Feche, rode npm run build em app/ e abra de novo.';

/** Os fatos depois de uma notícia. Depois de uma linha estranha, nenhuma outra vale. */
export function hear(facts: Facts, news: News, now: Moment): Facts {
  if (facts.isStrange) return facts;
  if (news === 'strange') return { isStrange: true };
  // Sem quadro, um sinal de vida não tem o que manter: o que aparece continua igual.
  if (news === 'alive') return facts.board === undefined ? facts : { board: facts.board, heard: now };
  if ('ended' in news) return { ...facts, ended: news.ended };
  return { board: news.board, heard: now };
}

const hour = (at: Date): string => [at.getHours(), at.getMinutes()].map((part) => String(part).padStart(2, '0')).join(':');

/** O que a página mostra agora; nada, enquanto o primeiro leitor não respondeu. */
export function shown({ board, heard, ended, isStrange }: Facts, clock: number): Reading | undefined {
  if (isStrange) return { error: DIFFERENT };
  if (board === undefined || heard === undefined) return ended === undefined ? undefined : { error: `Não consegui ler as execuções: ${ended}. Tentando de novo.` };
  const isStale = ended !== undefined || clock - heard.clock > SILENCE_MS;
  return isStale ? { board, stale: `Sem notícias do Ovenbird desde ${hour(heard.wall)}. O quadro pode estar velho.` } : { board };
}
