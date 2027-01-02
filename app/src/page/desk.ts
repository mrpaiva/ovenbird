// O que a janela guarda dos pedidos: a caixa da execução aberta, as dos pedidos que ainda andam com o painel fechado ou em outra, e os
// avisos das respostas que chegaram assim, e o que a pessoa escreveu e ainda não mandou. Funções puras: sem React, sem relógio e sem `window`. Quem manda o pedido é `use-desk.ts`.
import type { Outcome } from '../order.ts';
import type { RunReading } from '../controls.ts';
import { type Box, CANCEL, type Wanted, nextBox, openBox } from './box.ts';

/** O aviso de uma resposta que chegou sem o painel dela à vista. Fica até a pessoa o fechar. */
export type Notice = { id: number; title: string; lines: string[] };
/** O que a pessoa escreveu para uma pergunta. `seen` diz qual; `before` é o que ela tinha escrito para uma anterior da mesma execução. */
export type Draft = { seen: number; text: string; before?: string };
/** `reading` é a última notícia da execução aberta. `boxes` tem uma caixa por execução: a da aberta e as que têm pedido a caminho. `drafts` tem um texto por execução, e não some ao fechar o painel: só com o sim do motor. */
export type Desk = { opened?: string; reading?: RunReading['reading']; boxes: ReadonlyMap<string, Box>; notices: readonly Notice[]; told: number; drafts: ReadonlyMap<string, Draft> };
export type DeskEvent =
  | { type: 'open'; run: string }
  | { type: 'close' }
  | ({ type: 'news' } & RunReading)
  | { type: 'typed'; run: string; seen: number; text: string }
  | { type: 'sent'; run: string; option: Wanted }
  | { type: 'slow'; run: string }
  | { type: 'answered'; run: string; outcome: Outcome }
  | { type: 'look' }
  | { type: 'dismiss'; id: number };

export const EMPTY_DESK: Desk = { boxes: new Map(), notices: [], told: 0, drafts: new Map() };

/** O texto da pergunta à vista: o que foi escrito para outra não passa para o campo dela, e vira `before`. */
export function draftOf(desk: Desk, { run, seen }: { run: string; seen: number }): Draft {
  const draft = desk.drafts.get(run);
  if (draft === undefined) return { seen, text: '' };
  if (draft.seen === seen) return draft;
  const before = draft.text.trim() === '' ? draft.before : draft.text;
  return { seen, text: '', ...(before === undefined ? {} : { before }) };
}

/** As caixas com a de `run` trocada, ou tirada. */
function withBox(boxes: Desk['boxes'], run: string, box: Box | undefined): Desk['boxes'] {
  const next = new Map(boxes);
  if (box === undefined) next.delete(run);
  else next.set(run, box);
  return next;
}

/** Ao trocar de execução ou fechar, só fica a caixa que ainda espera a resposta do motor. */
function leave(desk: Desk, opened: string | undefined): Desk {
  const boxes = new Map([...desk.boxes].filter(([, box]) => box.sending !== null));
  return { boxes, notices: desk.notices, told: desk.told, drafts: desk.drafts, ...(opened === undefined ? {} : { opened }) };
}

/** Uma notícia da execução aberta. A mesma leitura pode voltar só com outro aviso de que está velha: ela não conta como uma nova. */
function onNews(desk: Desk, { id, reading }: RunReading): Desk {
  if (id !== desk.opened) return desk;
  const next: Desk = { ...desk, reading };
  if ('error' in reading || reading.run.type !== 'run') return next;
  const { run } = reading;
  const box = desk.boxes.get(id);
  if (box?.latest.at === run.at) return next;
  return { ...next, boxes: withBox(desk.boxes, id, box === undefined ? openBox(run) : nextBox(box, { type: 'read', run })) };
}

/** Sem o texto de `run`: o motor já o gravou. */
function forget(desk: Desk, run: string): Desk {
  return { ...desk, drafts: new Map([...desk.drafts].filter(([id]) => id !== run)) };
}

/** A resposta do motor. Com o painel em outro lugar, o sim não diz nada, e o resto vira um aviso com o título do ticket. */
function onAnswered(before: Desk, run: string, outcome: Outcome): Desk {
  const box = before.boxes.get(run);
  if (box === undefined) return before;
  // A aprovação não leva texto: o que foi escrito para uma pergunta de antes continua à vista.
  const desk = 'done' in outcome && box.run.stop?.act === 'answer' ? forget(before, run) : before;
  const answered = { type: 'answered', outcome } as const;
  // Cancelada, a execução não tem mais o que mostrar: o painel fecha.
  if (run === desk.opened && 'done' in outcome && box.sending === CANCEL) return leave({ ...desk, boxes: withBox(desk.boxes, run, undefined) }, undefined);
  if (run === desk.opened) return { ...desk, boxes: withBox(desk.boxes, run, nextBox(box, answered)) };
  const boxes = withBox(desk.boxes, run, undefined);
  if ('done' in outcome) return { ...desk, boxes };
  const { notes } = nextBox({ ...box, latest: box.run }, answered);
  return { ...desk, boxes, notices: [...desk.notices, { id: desk.told, title: box.run.title, lines: notes }], told: desk.told + 1 };
}

/** O estado seguinte. Um acontecimento que não se aplica devolve o mesmo. */
export function nextDesk(desk: Desk, event: DeskEvent): Desk {
  const step = (run: string | undefined, boxEvent: Parameters<typeof nextBox>[1]): Desk => {
    const box = run === undefined ? undefined : desk.boxes.get(run);
    return box === undefined ? desk : { ...desk, boxes: withBox(desk.boxes, run!, nextBox(box, boxEvent)) };
  };
  switch (event.type) {
    case 'open':
      return event.run === desk.opened ? desk : leave(desk, event.run);
    case 'close':
      return leave(desk, undefined);
    case 'news':
      return onNews(desk, event);
    case 'typed':
      return { ...desk, drafts: new Map(desk.drafts).set(event.run, { ...draftOf(desk, event), text: event.text }) };
    case 'sent':
      return step(event.run, { type: 'sent', option: event.option });
    case 'slow':
      return step(event.run, { type: 'slow' });
    case 'answered':
      return onAnswered(desk, event.run, event.outcome);
    case 'look':
      return step(desk.opened, { type: 'look' });
    case 'dismiss':
      return { ...desk, notices: desk.notices.filter(({ id }) => id !== event.id) };
  }
}
