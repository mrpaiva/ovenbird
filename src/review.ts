import { isDeepStrictEqual } from 'node:util';
import { BadUsage, oneLine, Refused } from './system/index.ts';
import type { Compared } from './journal.ts';
import { type Item, type Review, reviewState } from './state.ts';
import { isDocs } from './short-path.ts';

/** Há algum arquivo que não é documentação entre os que diferem do que foi provado? Um teste também conta. */
export function isAdjusted(compared: Compared | undefined): boolean {
  return compared !== undefined && 'files' in compared && compared.files.some((file) => !isDocs(file));
}

/** O que a pessoa pediu ao `review`, com os argumentos já conferidos. */
export type ReviewRequest =
  | { verb: 'aceitaria' | 'recusaria' | 'defeito'; text: string }
  | { verb: 'caso'; item: number; file: string }
  | { verb: 'sem-caso' | 'engano'; item: number; text: string };

/** Lê os argumentos depois do nome da execução. */
export function parseReview([verb, ...args]: string[]): ReviewRequest {
  switch (verb) {
    case undefined:
      throw new BadUsage('faltam a execução e a avaliação');
    case 'aceitaria':
      return { verb, text: args.length === 0 ? '' : lastText(args, 'o texto está vazio') };
    case 'recusaria':
      return { verb, text: lastText(args, 'falta o motivo') };
    case 'defeito':
      return { verb, text: lastText(args, 'falta dizer o que aconteceu') };
    case 'caso':
      return { verb, item: itemNumber(args), file: lastText(args.slice(1), 'falta o arquivo do caso') };
    case 'sem-caso':
    case 'engano':
      return { verb, item: itemNumber(args), text: lastText(args.slice(1), 'falta o motivo') };
    default:
      throw new BadUsage(`avaliação desconhecida: ${oneLine(verb)}; use aceitaria, recusaria, defeito, caso, sem-caso ou engano`);
  }
}

function lastText([text, ...extra]: string[], missing: string): string {
  if (extra.length > 0) throw new BadUsage('texto com espaços precisa vir entre aspas');
  if (text === undefined || text.trim() === '') throw new BadUsage(missing);
  return text.trim();
}

function itemNumber([number]: string[]): number {
  if (number === undefined) throw new BadUsage('falta o número do item');
  if (!/^\d+$/.test(number)) throw new BadUsage(`o número do item precisa ser só o número, como 14, e veio ${oneLine(number) || 'vazio'}`);
  return Number(number);
}

/**
 * Confere se o pedido cabe na avaliação de agora. Devolve `false` quando ele não mudaria nada. Um aceite repetido só vale
 * de novo se a comparação com o que foi provado deu outra coisa, ou se nunca foi feita.
 */
export function fits(id: string, review: Review, request: ReviewRequest, compared?: Compared): boolean {
  const { accepted, items } = review;
  const state = reviewState(review);
  const standing = (kind: Item['kind'], text: string): boolean => items.some((item) => item.kind === kind && item.text === text);
  switch (request.verb) {
    case 'aceitaria':
      if (items.length === 0) return accepted === undefined || !isDeepStrictEqual(accepted.compared, compared);
      throw new Refused(
        `a entrega ${id} já tem ${items.length === 1 ? 'um registro' : 'registros'} contra ela; se foi engano, retire antes:`,
        ...newest(items).map((item) => `${itemText(item)}: ovenbird review ${id} engano ${item.seq} <motivo>`),
      );
    case 'recusaria':
      return !standing('refusal', request.text);
    case 'defeito':
      if (state !== 'accepted' && state !== 'defective') {
        throw new Refused(`a entrega ${id} ${state === 'refused' ? 'foi recusada' : 'ainda não foi aceita'}; o que há de errado nela entra com: ovenbird review ${id} recusaria <motivo>`);
      }
      return !standing('defect', request.text);
    case 'caso':
    case 'sem-caso':
      findItem(id, items, request.item);
      return true;
    case 'engano':
      if (accepted?.seq !== request.item) {
        findItem(id, items, request.item);
        return true;
      }
      if (items.length === 0) return true;
      throw new Refused(`o aceite #${accepted.seq} tem registros depois dele; retire antes:`, ...newest(items).map(itemText));
  }
}

export function findItem(id: string, items: Item[], number: number): Item {
  const item = items.find(({ seq }) => seq === number);
  if (item !== undefined) return item;
  throw new Refused(`a entrega ${id} não tem o registro #${number}`, ...newest(items).map(itemText));
}

export function newest(items: Item[]): Item[] {
  return items.toSorted((a, b) => b.seq - a.seq);
}

const KINDS = { refusal: 'recusa', defect: 'defeito' } as const;

export function itemText({ seq, kind, text }: Pick<Item, 'seq' | 'kind' | 'text'>): string {
  return `#${seq} (${KINDS[kind]}): ${oneLine(text)}`;
}

/** O que falta fazer com um item em aberto. */
export function missingCase(id: string, item: number): string {
  return `falta o caso de #${item}: ovenbird review ${id} caso ${item} <arquivo>, ou sem-caso ${item} <motivo>`;
}
