// A caixa de "Sua vez": a pergunta, as respostas que o motor aceita e o que houve com o pedido. Só desenha: o estado vem de `box.ts`.
import { useId, useState } from 'react';
import type { PanelStop } from '../../../src/panel.ts';
import type { Box } from './box.ts';
import { clean } from './view.ts';

/** O que a caixa precisa para responder: o estado dela e o que os botões fazem. */
export type Turn = { box: Box; send: (option: string) => void; look: () => void };

/** As duas respostas que aprovam. As outras leem o ticket de novo. */
const APPROVING: readonly string[] = ['approved', 'approved_short'];
/** A cor de `Sua vez` vai no elemento, e não no CSS: um teste só a aceita em regras de `.you `. */
const YOURS = { color: 'var(--you)' };
const LOCK = 'M5 11h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2zM7 11V7a5 5 0 0 1 10 0v4';
const SENDING = 'Enviando…';

/** As frases do pedido. O lugar fica sempre na página: o leitor de tela só anuncia o texto que entra num lugar que ele já conhece. */
export function Notes({ box: { notes, canLook }, look }: Pick<Turn, 'box' | 'look'>) {
  return (
    <div className="run-notes" role="status">
      {notes.map((note, index) => <p key={index}>{clean(note)}</p>)}
      {canLook ? <button type="button" className="run-plain" onClick={look}>Ver o que mudou</button> : null}
    </div>
  );
}

type PathProps = { title: string; help?: string; isSuggested?: boolean; isLocked?: boolean; isChosen: boolean; isOff: boolean; group: string; choose?: () => void };

/** Um dos dois caminhos. O trancado aparece desligado, com o cadeado. */
function Path({ title, help = '', isSuggested = false, isLocked = false, isChosen, isOff, group, choose }: PathProps) {
  return (
    <label className="run-path" data-locked={isLocked || undefined}>
      <input type="radio" name={group} checked={isChosen} disabled={isOff || isLocked} onChange={() => choose?.()} />
      <span>
        <span className="run-path-name">
          {clean(title)}
          {isSuggested ? <span className="run-pill">Sugerido</span> : null}
          {isLocked ? (
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={LOCK} />
            </svg>
          ) : null}
        </span>
        {clean(help) === '' ? null : <span className="run-path-help">{clean(help)}</span>}
      </span>
    </label>
  );
}

type PathsProps = { paths: NonNullable<PanelStop['paths']>; approving: PanelStop['options']; chosen: string; isOff: boolean; choose: (verdict: string) => void };

/** O bloco "Caminho": o motivo do motor, as duas escolhas e o que muda entre elas. */
function Paths({ paths, approving, chosen, isOff, choose }: PathsProps) {
  const group = useId();
  const why = clean(paths.why ?? '');
  const suggested = paths.chosen === 'short' ? 'approved_short' : 'approved';
  return (
    <div className="run-paths">
      <p><span className="run-paths-name">Caminho.</span>{` ${clean(paths.line)}`}</p>
      <div role="radiogroup" aria-label="Caminho">
        {paths.locked ? <Path title="Curto" help={why} isLocked isChosen={false} isOff group={group} /> : null}
        {approving.map(({ verdict, title, help }) => (
          <Path key={verdict} title={title} help={help} isSuggested={!paths.locked && verdict === suggested} isChosen={verdict === chosen} isOff={isOff} group={group} choose={() => choose(verdict)} />
        ))}
      </div>
      {paths.locked || why === '' ? null : <p>{why}</p>}
    </div>
  );
}

/** A caixa de uma aprovação. Com erros, ela não oferece aprovar. Quem a chama troca a `key` a cada pergunta, e a escolha recomeça na sugerida. */
export function ApprovalBox({ stop, box, send, look }: Turn & { stop: PanelStop }) {
  const approving = stop.options.filter(({ verdict }) => APPROVING.includes(verdict));
  const rest = stop.options.filter(({ verdict }) => !APPROVING.includes(verdict));
  const suggested = stop.paths?.chosen === 'short' ? 'approved_short' : 'approved';
  // Enquanto a pessoa não escolhe, vale a sugestão de agora: ela pode sumir com um erro do ticket e voltar depois.
  const [picked, pick] = useState<string>();
  // Com um pedido a caminho, vale o que foi mandado, também se o painel fechou e voltou.
  const wanted = box.sending !== null && APPROVING.includes(box.sending) ? box.sending : picked ?? suggested;
  const chosen = (approving.find(({ verdict }) => verdict === wanted) ?? approving[0])?.verdict;
  const ago = clean(stop.ago ?? '');
  return (
    <div className="run-turn" role="group" aria-label="Sua vez">
      <div className="run-question">
        <p className="run-ago" style={YOURS}><span aria-hidden="true" />{ago === '' ? 'Sua vez' : `Sua vez, ${ago}`}</p>
        <h3>{clean(stop.question)}</h3>
      </div>
      {stop.errors === undefined || stop.errors.length === 0 ? null : <div className="run-errors">{stop.errors.map((error, index) => <p key={index}>{clean(error)}</p>)}</div>}
      {stop.paths === undefined || chosen === undefined ? null : <Paths paths={stop.paths} approving={approving} chosen={chosen} isOff={box.isOff} choose={pick} />}
      <Notes box={box} look={look} />
      {chosen === undefined ? null : (
        <div className="run-go">
          <button type="button" className="run-act" disabled={box.isOff} onClick={() => send(chosen)}>{box.sending === chosen ? SENDING : 'Aprovar e começar'}</button>
        </div>
      )}
      {rest.map(({ verdict, title, help }) => (
        <div className="run-other" key={verdict}>
          <p title={clean(help ?? '') || undefined}>{clean(help ?? '')}</p>
          <button type="button" className="run-plain" disabled={box.isOff} onClick={() => send(verdict)}>{box.sending === verdict ? SENDING : clean(title)}</button>
        </div>
      ))}
    </div>
  );
}
