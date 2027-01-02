// Decide se o planejador que volta continua a conversa da última resposta dele, ou abre outra. Função pura: sem disco nem relógio.
import { windowOf, type Stream } from './claude.ts';
import type { RunState, TalkPiece } from '../run/index.ts';

/** O cache de 1 hora do login do plano, com 5 minutos de folga: 55 minutos desde a última escrita em que o modelo falou. */
const MAX_AGE_MS = 55 * 60 * 1000;

/** Um trecho da conversa: o que o programa gravou, e a hora da última escrita na saída (em milissegundos), ou `undefined` se a saída não existe. */
export type Piece = { stream: Stream; wroteAt: number };

/** `new`: abrir outra conversa. `go_on`: seguir de onde a visita parou. `continue`: a mensagem de quem volta, na mesma conversa. */
export type Talk =
  | { how: 'new' }
  | { how: 'go_on'; session: string; counted: number }
  | { how: 'continue'; session: string; counted: number; trees: string[] };

/** A conversa que a decisão olha: a da visita interrompida, ou a da última resposta. Quem chama lê do disco os trechos dela. */
export function talkInQuestion(state: RunState): string | undefined {
  return state.started ? state.session : state.replied?.session;
}

export function chooseTalk({ state, now, saved, pieces }: { state: RunState; now: number; saved: boolean; pieces: readonly (Piece | undefined)[] }): Talk {
  const session = talkInQuestion(state);
  if (session === undefined || !saved) return { how: 'new' };
  const counted = state.sessions.get(session) ?? 0;
  const replied = state.replied;
  // Só numa visita interrompida de conversa que ainda não tem resposta: seguir de onde parou.
  if (replied === undefined || replied.session !== session) return { how: 'go_on', session, counted };
  const turns = (state.talks.get(session) ?? []).map((start, i) => ({ start, piece: pieces[i] }));
  // O trecho é desta visita se ela ainda está em andamento, e ele começou nela ou depois do começo dela. O número da visita não serve:
  // ele se repete quando uma nova prova é abandonada.
  const thisVisit = (start: TalkPiece): boolean => state.started && start.seq >= state.visitSeq!;

  // Depois de uma espera que o planejador apontou, ou de uma travada dele, a conversa não é continuada: vale a nova.
  if (replied.waited === true || replied.stalled === true || replied.base !== state.base || replied.proof !== state.proof?.proof.number) return { how: 'new' };
  if (replied.path !== state.path || replied.version !== state.ticket?.version) return { how: 'new' };
  if (turns.some(({ piece }) => piece === undefined)) return { how: 'new' };
  // Um gasto não dito conta, menos o de um trecho desta visita: esse conta na próxima.
  if (turns.some(({ start }) => !start.told && !thisVisit(start))) return { how: 'new' };
  if (turns.some(({ piece }) => piece!.stream.compacted === true)) return { how: 'new' };

  const spoken = turns.filter(({ piece }) => piece!.stream.said !== undefined);
  const last = spoken.at(-1);
  if (last === undefined) return { how: 'new' };
  const { stream, wroteAt } = last.piece!;
  const said = stream.said!;
  if (now - wroteAt >= MAX_AGE_MS) return { how: 'new' };
  if (said.shortCache || said.size === undefined) return { how: 'new' };
  // A janela pode vir de qualquer saída da conversa, a partir da mais nova.
  let limit: number | undefined;
  for (const { piece } of [...turns].reverse()) limit ??= windowOf(piece!.stream, said.model);
  if (limit === undefined || said.size * 2 > limit) return { how: 'new' };

  if (turns.some(({ start, piece }) => thisVisit(start) && piece!.stream.said !== undefined)) return { how: 'go_on', session, counted };
  // As árvores do começo de cada trecho, sem repetir uma igual à anterior.
  const trees: string[] = [];
  for (const { start } of turns) if (start.tree !== undefined && start.tree !== trees.at(-1)) trees.push(start.tree);
  return { how: 'continue', session, counted, trees };
}
