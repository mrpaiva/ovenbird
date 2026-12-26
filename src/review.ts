import { BadUsage, oneLine } from './errors.ts';

/** O que a pessoa pediu ao `review`, já conferido. */
export type ReviewRequest = { result: 'accepted'; text: string };

/** Lê os argumentos depois do nome da execução. */
export function parseReview([verb, ...args]: string[]): ReviewRequest {
  if (verb === undefined) throw new BadUsage('faltam a execução e a avaliação');
  if (verb !== 'aceitaria') throw new BadUsage(`avaliação desconhecida: ${oneLine(verb)}`);
  if (args.length > 1) throw new BadUsage('texto com espaços precisa vir entre aspas');
  if (args[0]?.trim() === '') throw new BadUsage('o texto está vazio');
  return { result: 'accepted', text: args[0]?.trim() ?? '' };
}
