// O que a janela mostra, do que ouviu de um leitor: o do quadro ou o do painel. Funções puras: quem junta os fatos é o processo principal,
// e o relógio vem de fora.
import type { Board } from '../../src/board/index.ts';
import type { PanelProblem, RunPanel } from '../../src/window/index.ts';
import type { Shown } from './controls.ts';

/** O que cada leitor escreve: o do quadro, um quadro; o do painel, uma execução. */
export type Said = { board: Board } | { run: RunPanel | PanelProblem };

/** O que se ouve de um leitor: o que ele escreve, um sinal de vida, o fim dele, com o motivo, ou uma linha que a janela não entende. */
export type News<S extends Said = { board: Board }> = S | 'alive' | { ended: string } | 'strange';

/** A hora de uma notícia. `clock` conta milissegundos e não volta, e mede a espera; `wall` é a hora do computador, e só vai para o texto. */
export type Moment = { clock: number; wall: Date };

/** O que a janela sabe. Sem `said`, o leitor ainda não escreveu nada; `ended` é o motivo do fim do último leitor, até haver outra notícia. */
export type Facts<S extends Said = { board: Board }> = { said?: S; heard?: Moment; ended?: string; isStrange?: true };

/** As duas frases que mudam de um leitor para o outro: a de quem não leu nada, e a do que pode estar velho. */
export type Words = { unread: string; old: string };
export const BOARD_WORDS: Words = { unread: 'Não consegui ler as execuções', old: 'O quadro' };
export const RUN_WORDS: Words = { unread: 'Não consegui ler a execução', old: 'O painel' };

/** Com mais que isto sem notícia, o que aparece pode estar velho. O leitor manda um sinal de vida a cada 5 s. */
export const SILENCE_MS = 10_000;

const DIFFERENT = 'A janela e o motor são de versões diferentes. Feche, rode npm run build em app/ e abra de novo.';

/** Os fatos depois de uma notícia. Depois de uma linha estranha, nenhuma outra vale. */
export function hear<S extends Said>(facts: Facts<S>, news: News<S>, now: Moment): Facts<S> {
  if (facts.isStrange) return facts;
  if (news === 'strange') return { isStrange: true };
  // Sem nada escrito, um sinal de vida não tem o que manter: o que aparece continua igual.
  if (news === 'alive') return facts.said === undefined ? facts : { said: facts.said, heard: now };
  if ('ended' in news) return { ...facts, ended: news.ended };
  return { said: news, heard: now };
}

const hour = (at: Date): string => [at.getHours(), at.getMinutes()].map((part) => String(part).padStart(2, '0')).join(':');

/** O que a página mostra agora; nada, enquanto o primeiro leitor não respondeu. */
export function shown<S extends Said>({ said, heard, ended, isStrange }: Facts<S>, clock: number, words = BOARD_WORDS): Shown<S> | undefined {
  if (isStrange) return { error: DIFFERENT };
  if (said === undefined || heard === undefined) return ended === undefined ? undefined : { error: `${words.unread}: ${ended}. Tentando de novo.` };
  const isStale = ended !== undefined || clock - heard.clock > SILENCE_MS;
  return isStale ? { ...said, stale: `Sem notícias do Ovenbird desde ${hour(heard.wall)}. ${words.old} pode estar velho.` } : said;
}
