// O painel aberto sobre o quadro: a execução lida, o lugar dela no quadro e os botões que trocam de execução e fecham. Quem guarda a leitura e faz o pedido é `use-desk.ts`.
import { type ReactNode, useEffect, useRef } from 'react';
import type { RunReading } from '../controls.ts';
import { RunView } from './run-page.tsx';
import type { Turn } from './stop-box.tsx';
import { clean, type Place } from './view.ts';

/** Os desenhos dos botões, em 24 × 24: as setas para cima e para baixo, e o xis. */
const DRAWINGS = { up: 'm18 15-6-6-6 6', down: 'm6 9 6 6 6-6', close: 'M18 6 6 18M6 6l12 12' };

/** A cor de `Sua vez` vai no elemento, e não no CSS: um teste só a aceita em regras de `.you `. */
const YOURS = { color: 'var(--you)' };

function Button({ name, drawing, isOff = false, onClick }: { name: string; drawing: keyof typeof DRAWINGS; isOff?: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-label={name} title={name} disabled={isOff} onClick={onClick}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={DRAWINGS[drawing]} />
      </svg>
    </button>
  );
}

type Props = { reading?: RunReading['reading']; turn?: Turn; place?: Place; mark?: ReactNode; open: (run: string) => void; close: () => void };

/** O fim do cabeçalho: o lugar no quadro, com as vizinhas em `Sua vez`, e o botão que fecha. */
function Actions({ place, open, close }: Pick<Props, 'place' | 'open' | 'close'>) {
  const turn = place?.turn;
  const go = (run: string | undefined): void => {
    if (run !== undefined) open(run);
  };
  return (
    <div className="sheet-actions">
      {turn !== undefined ? (
        <>
          <span className="sheet-place" style={YOURS}>
            <span className="sheet-turn" aria-hidden="true" />
            {`Sua vez, ${turn.at} de ${turn.of}`}
          </span>
          <Button name="Pergunta anterior" drawing="up" isOff={turn.previous === undefined} onClick={() => go(turn.previous)} />
          <Button name="Próxima pergunta" drawing="down" isOff={turn.next === undefined} onClick={() => go(turn.next)} />
        </>
      ) : place !== undefined ? <span className="sheet-place">{place.name}</span> : null}
      <span className="sheet-gap" aria-hidden="true" />
      <Button name="Fechar o painel" drawing="close" onClick={close} />
    </div>
  );
}

/**
 * Só desenha o que recebe: quem pede a leitura é `RunPanel`. Com uma caixa, mostra a execução dela, que pode ser a de antes de uma
 * mudança que a pessoa ainda não viu. Um erro ou um problema da leitura vem antes.
 */
export function PanelView({ reading, mark, turn, ...actions }: Props) {
  const isUnread = reading !== undefined && 'error' in reading;
  const read = isUnread ? { v: 1 as const, type: 'problem' as const, text: reading.error } : reading?.run;
  const run = read?.type === 'problem' ? read : turn?.box.run ?? read;
  return (
    <>
      {/* Fica sempre na página: o leitor de tela só anuncia o texto que entra num lugar que ele já conhece. */}
      <div className="stale" role="status">{isUnread ? undefined : reading?.stale}</div>
      <RunView run={run} turn={turn} mark={mark} actions={<Actions {...actions} />} />
    </>
  );
}

/** Pede a leitura de `run`, e a encerra ao sair. Muda de execução sem sair do lugar. */
export function RunPanel({ run, onTitle, onNews, ...rest }: Props & { run: string; onTitle: (title: string) => void; onNews: (news: RunReading) => void }) {
  const panel = useRef<HTMLDivElement>(null);
  const { close, place, reading } = rest;
  const turn = place?.turn;
  const isOff = rest.turn?.box.isOff;
  const read = reading !== undefined && 'run' in reading && reading.run.type === 'run' ? reading.run : undefined;
  const isRead = read !== undefined;
  const title = clean(read?.title ?? '');

  useEffect(() => {
    const stop = window.ovenbird.onRun(onNews);
    window.ovenbird.openRun(run);
    return stop;
  }, [run, onNews]);
  useEffect(() => () => window.ovenbird.closeRun(), []);
  useEffect(() => panel.current?.focus({ preventScroll: true }), []);
  useEffect(() => {
    // O botão que a pessoa usou se desliga, na ponta ou com o pedido a caminho, ou some: o foco volta ao painel, e não se perde na página.
    const at = document.activeElement;
    if (at === document.body || at?.matches(':disabled') === true) panel.current?.focus({ preventScroll: true });
  }, [run, turn?.previous, turn?.next, isOff, isRead]);
  useEffect(() => {
    if (title !== '') onTitle(title);
  }, [title, onTitle]);
  useEffect(() => {
    const press = ({ key, repeat }: KeyboardEvent): void => {
      // Com a confirmação de cancelar aberta, Esc fecha só ela, também se a pessoa segura a tecla.
      if (key === 'Escape' && !repeat && document.querySelector('dialog[open]') === null) close();
    };
    document.addEventListener('keydown', press);
    return () => document.removeEventListener('keydown', press);
  }, [close]);

  return (
    <>
      <div className="sheet-scrim" aria-hidden="true" onClick={close} />
      <div className="sheet" role="dialog" aria-label="Ticket" tabIndex={-1} ref={panel}>
        {/* Sem `key`: outra execução começa do alto porque passa por "Lendo…", e os botões do cabeçalho guardam o foco. */}
        <PanelView {...rest} />
      </div>
    </>
  );
}
