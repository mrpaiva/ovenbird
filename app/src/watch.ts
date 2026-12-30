import type { Reading } from './controls.ts';
import { type Facts, hear, type News, shown, SILENCE_MS } from './news.ts';

/** Quanto a janela espera, depois do fim de um leitor, para abrir outro. */
const RETRY_MS = 5000;

/**
 * Mantém um leitor aberto e conta à página o que muda no que ela mostra. `open` abre um leitor e devolve como encerrá-lo. Outro só é
 * aberto depois do fim do anterior. Um leitor vivo e calado não é trocado. Devolve como parar, sem abrir mais nenhum.
 */
export function watch(open: (tell: (news: News) => void) => () => void, show: (reading: Reading) => void): () => void {
  let facts: Facts = {};
  let last: Reading | undefined;
  let silence: NodeJS.Timeout | undefined;
  let retry: NodeJS.Timeout | undefined;
  let stop = (): void => {};

  const look = (): void => {
    const now = performance.now();
    const next = shown(facts, now);
    clearTimeout(silence);
    // Olha de novo quando o silêncio passar do limite, se até lá nada chegar.
    if (next !== undefined && 'board' in next && next.stale === undefined) silence = setTimeout(look, Math.max(1, facts.heard!.clock + SILENCE_MS - now + 1));
    if (next === undefined || JSON.stringify(next) === JSON.stringify(last)) return;
    last = next;
    show(next);
  };
  const start = (): void => {
    stop = open((news) => {
      facts = hear(facts, news, { clock: performance.now(), wall: new Date() });
      if (typeof news === 'object' && 'ended' in news) retry = setTimeout(start, RETRY_MS);
      look();
    });
  };
  start();
  return () => {
    clearTimeout(silence);
    clearTimeout(retry);
    stop();
  };
}
