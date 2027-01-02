import { createHash } from 'node:crypto';
import { oneLine } from './errors.ts';

/** As línguas em que o Ovenbird sabe escrever a entrega. */
export type Language = 'en' | 'pt';

const MAX_SHOWN = 2000;

/** O que aparece no lugar do que foi cortado. */
export const CUT = ' [cortado]';

/** Um texto que pode ser enorme, para uma linha. */
export function shorten(text: string, limit = MAX_SHOWN): string {
  const letters = [...oneLine(text)];
  return letters.length > limit ? `${letters.slice(0, limit).join('')}${CUT}` : letters.join('');
}

/** O que conta como a mesma resposta: a quebra de linha no fim e o tipo do espaço não mudam o que se vê. */
export function normalize(text: string): string {
  return text.replace(/[\r\n]+$/, '').replace(/[\u00a0\u202f]/g, ' ');
}

const MAX_NAMES = 5;

/** Os primeiros nomes de uma lista, e quantos ficaram. */
export function joinSome(items: readonly string[], language: Language = 'pt'): string {
  const left = items.length - MAX_NAMES;
  return `${items.slice(0, MAX_NAMES).join(', ')}${left <= 0 ? '' : language === 'en' ? ` and ${left} more` : ` e mais ${left}`}`;
}

export const shortId = (commit: string): string => commit.slice(0, 12);

export function sha256(text: string | Buffer): string {
  return createHash('sha256').update(text).digest('hex');
}
