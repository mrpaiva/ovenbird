// A caixa de "Sua vez": a pergunta, as respostas que o motor aceita, ou o botão de retomar, a confirmação de cancelar, e o que houve com o pedido. Só desenha: o estado vem de `box.ts`.
import { type KeyboardEvent as Press, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { PanelCancel, PanelResume, PanelStop, PanelTerminal } from '../../../src/window/index.ts';
import { type Box, CANCEL, type Wanted } from './box.ts';
import type { Draft } from './desk.ts';
import { clean, cleanLines } from './view.ts';

/** O que a caixa precisa para responder: o estado dela, o que a pessoa já escreveu e o que os botões e o campo fazem. */
export type Turn = { box: Box; draft: Draft; type: (text: string) => void; send: (option: Wanted, text?: string) => void; look: () => void };

/** As duas respostas que aprovam. As outras leem o ticket de novo. */
const APPROVING: readonly string[] = ['approved', 'approved_short'];
/** A cor de `Sua vez` vai no elemento, e não no CSS: um teste só a aceita em regras de `.you `. */
const YOURS = { color: 'var(--you)' };
/** O máximo de caracteres do texto, como o motor o confere. */
const TEXT_LIMIT = 10_000;
const LOCK = 'M5 11h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2zM7 11V7a5 5 0 0 1 10 0v4';
const PLAY = 'M6 4v16l13-8z';
const SENDING = 'Enviando…';

/** Por quanto tempo uma caixa nova não aceita cliques. */
const SETTLE_MS = 500;

/**
 * Diz se a caixa acabou de aparecer. Ela entra no lugar de outra, e o segundo clique de um clique duplo em "Ver o que mudou" cairia
 * num botão dela, respondendo ao que a pessoa ainda não leu.
 */
function useFresh(): boolean {
  const [isFresh, setFresh] = useState(false);
  // Antes de a janela desenhar: um efeito comum deixaria a caixa ligada por um instante.
  useLayoutEffect(() => {
    setFresh(true);
    const settle = setTimeout(() => setFresh(false), SETTLE_MS);
    return () => clearTimeout(settle);
  }, []);
  return isFresh;
}

/** As frases do pedido. O lugar fica sempre na página: o leitor de tela só anuncia o texto que entra num lugar que ele já conhece. */
export function Notes({ box: { notes, canLook }, look }: Pick<Turn, 'box' | 'look'>) {
  return (
    <div className="run-notes" role="status">
      {notes.map((note, index) => <p key={index}>{clean(note)}</p>)}
      {canLook ? <button type="button" className="run-plain" onClick={look}>Ver o que mudou</button> : null}
    </div>
  );
}

/**
 * A confirmação de cancelar, sobre a janela inteira. Nada é pedido até o botão vermelho. O segundo clique de um clique duplo não pode
 * valer: ao abrir, o botão vermelho e o clique fora começam desligados; ao fechar, ela some na hora, mas ainda segura os cliques por um
 * instante, porque embaixo dela há botões que aprovam, respondem e fecham o painel.
 */
export function Confirm({ cancel: { title, line, points = [], button }, isOff, confirm, close }: { cancel: PanelCancel; isOff: boolean; confirm: () => void; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const isFresh = useFresh();
  const [isClosing, setClosing] = useState(false);
  /** Onde a pessoa apertou: selecionar um texto e soltar fora não é um clique fora. */
  const pressedAt = useRef<EventTarget>(null);
  const name = useId();
  useLayoutEffect(() => dialog.current?.showModal(), []);
  // Com o pedido a caminho, ou a execução mudada por fora, não há mais o que confirmar.
  useLayoutEffect(() => {
    if (isOff) setClosing(true);
  }, [isOff]);
  useEffect(() => {
    if (!isClosing) return;
    // Fechar pelo elemento, e não só o tirar da página, devolve o foco ao botão que o abriu.
    const shut = setTimeout(() => dialog.current?.close(), SETTLE_MS);
    return () => clearTimeout(shut);
  }, [isClosing]);
  const back = (): void => setClosing(true);
  return (
    <dialog
      className="confirm"
      aria-labelledby={name}
      data-closing={isClosing || undefined}
      ref={dialog}
      onClose={close}
      onCancel={(event) => {
        event.preventDefault();
        back();
      }}
      onMouseDown={(event) => {
        pressedAt.current = event.target;
        // Um aperto fora não tira o foco de "Voltar".
        if (event.target === dialog.current) event.preventDefault();
      }}
      onClick={({ target }) => !isFresh && target === dialog.current && pressedAt.current === target && back()}
    >
      <div>
        <h3 id={name}>{clean(title)}</h3>
        <p>{clean(line)}</p>
        {points.length === 0 ? null : <ul>{points.map((point, index) => <li key={index}>{clean(point)}</li>)}</ul>}
        <div className="confirm-go">
          <button type="button" className="run-plain" autoFocus onClick={back}>Voltar</button>
          <button type="button" className="run-danger" disabled={isFresh || isClosing} onClick={confirm}>{clean(button)}</button>
        </div>
      </div>
    </dialog>
  );
}

/** O botão que abre a confirmação. Se a caixa se desliga com ela aberta, porque a execução mudou por fora, ela fecha sem pedir nada. */
function Cancel({ cancel, box, isOff, send }: Pick<Turn, 'box' | 'send'> & { cancel?: PanelCancel; isOff: boolean }) {
  const [isAsking, setAsking] = useState(false);
  if (cancel === undefined) return null;
  const close = (): void => {
    setAsking(false);
    // O botão que a abriu pode estar desligado, com o pedido a caminho: o foco fica no painel, e não se perde na página.
    const at = document.activeElement;
    if (at === document.body || at?.closest('dialog') != null) document.querySelector<HTMLElement>('.sheet')?.focus({ preventScroll: true });
  };
  return (
    <>
      <button type="button" className="run-plain" aria-haspopup="dialog" disabled={isOff} onClick={() => setAsking(true)}>{box.sending === CANCEL ? SENDING : clean(cancel.button)}</button>
      {isAsking ? <Confirm cancel={cancel} isOff={isOff} confirm={() => send(CANCEL)} close={close} /> : null}
    </>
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

/** O alto da caixa: a espera e a pergunta. */
function Question({ stop }: { stop: Pick<PanelStop, 'ago' | 'question'> }) {
  const ago = clean(stop.ago ?? '');
  return (
    <div className="run-question">
      <p className="run-ago" style={YOURS}><span aria-hidden="true" />{ago === '' ? 'Sua vez' : `Sua vez, ${ago}`}</p>
      <h3>{clean(stop.question)}</h3>
    </div>
  );
}

/** A caixa de uma aprovação. Com erros, ela não oferece aprovar. Quem a chama troca a `key` a cada pergunta, e a escolha recomeça na sugerida. */
export function ApprovalBox({ stop, box, draft, send, look }: Omit<Turn, 'type'> & { stop: PanelStop }) {
  const isOff = useFresh() || box.isOff;
  const approving = stop.options.filter(({ verdict }) => APPROVING.includes(verdict));
  const rest = stop.options.filter(({ verdict }) => !APPROVING.includes(verdict));
  const suggested = stop.paths?.chosen === 'short' ? 'approved_short' : 'approved';
  // Enquanto a pessoa não escolhe, vale a sugestão de agora: ela pode sumir com um erro do ticket e voltar depois.
  const [picked, pick] = useState<string>();
  // Com um pedido a caminho, vale o que foi mandado, também se o painel fechou e voltou.
  const wanted = typeof box.sending === 'string' && APPROVING.includes(box.sending) ? box.sending : picked ?? suggested;
  const chosen = (approving.find(({ verdict }) => verdict === wanted) ?? approving[0])?.verdict;
  return (
    <div className="run-turn" role="group" aria-label="Sua vez">
      <Question stop={stop} />
      {stop.errors === undefined || stop.errors.length === 0 ? null : <div className="run-errors">{stop.errors.map((error, index) => <p key={index}>{clean(error)}</p>)}</div>}
      {stop.paths === undefined || chosen === undefined ? null : <Paths paths={stop.paths} approving={approving} chosen={chosen} isOff={isOff} choose={pick} />}
      <Before draft={draft} />
      <Notes box={box} look={look} />
      <div className="run-go">
        {chosen === undefined ? null : <button type="button" className="run-act" disabled={isOff} onClick={() => send(chosen)}>{box.sending === chosen ? SENDING : 'Aprovar e começar'}</button>}
        <Cancel cancel={stop.cancel} box={box} isOff={isOff} send={send} />
      </div>
      {rest.map(({ verdict, title, help }) => (
        <div className="run-other" key={verdict}>
          <p title={clean(help ?? '') || undefined}>{clean(help ?? '')}</p>
          <button type="button" className="run-plain" disabled={isOff} onClick={() => send(verdict)}>{box.sending === verdict ? SENDING : clean(title)}</button>
        </div>
      ))}
    </div>
  );
}

/** O motivo que o quadro dá para a parada, embaixo da pergunta. Comprido, ele rola: a caixa não pode cobrir o painel. */
function Why({ text }: { text?: string }) {
  const why = clean(text ?? '');
  return why === '' ? null : <p className="run-why">{why}</p>;
}

/** A caixa de uma parada que se retoma: o botão diz o que libera. `isTold` diz que o motivo já está no aviso de cima. */
export function ResumeBox({ stop, isTold, box, draft, send, look }: Omit<Turn, 'type'> & { stop: PanelResume; isTold: boolean }) {
  const isOff = useFresh() || box.isOff;
  return (
    <div className="run-turn" role="group" aria-label="Sua vez">
      <Question stop={stop} />
      <Why text={isTold ? '' : stop.why} />
      <Why text={stop.resume.line} />
      <Before draft={draft} />
      <Notes box={box} look={look} />
      <div className="run-go">
        <button type="button" className="run-act" disabled={isOff} onClick={() => send('resume')}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={PLAY} />
          </svg>
          {box.sending === null || box.sending === CANCEL ? clean(stop.resume.label) : SENDING}
        </button>
        <Cancel cancel={stop.cancel} box={box} isOff={isOff} send={send} />
      </div>
    </div>
  );
}

/** A caixa de uma parada que só o terminal resolve: a pergunta, o motivo e os comandos. O único pedido que ela faz é abandonar uma nova prova que parou pela metade. */
export function TerminalBox({ stop, box, draft, send, look }: Omit<Turn, 'type'> & { stop: PanelTerminal }) {
  const isOff = useFresh() || box.isOff;
  const hint = clean(stop.hint ?? '');
  const commandAt = hint.indexOf('ovenbird ');
  return (
    <div className="run-turn" role="group" aria-label="Sua vez">
      <Question stop={stop} />
      <Why text={stop.why} />
      <Before draft={draft} />
      <Notes box={box} look={look} />
      <div className="run-commands">
        <p className="run-terminal">No terminal: <code>{`ovenbird status ${clean(box.run.run)}`}</code></p>
        {hint === '' ? null : <p className="run-terminal">{hint.slice(0, Math.max(commandAt, 0))}<code>{hint.slice(Math.max(commandAt, 0))}</code></p>}
      </div>
      <div className="run-go"><Cancel cancel={stop.cancel} box={box} isOff={isOff} send={send} /></div>
    </div>
  );
}

/** O que a pessoa escreveu para uma pergunta anterior, para copiar. */
function Before({ draft }: Pick<Turn, 'draft'>) {
  const text = cleanLines(draft.before ?? '');
  return text === '' ? null : (
    <div className="run-before">
      <p>Você tinha escrito:</p>
      <pre>{text}</pre>
    </div>
  );
}

/** O campo do texto livre, que vai com a resposta em que a pessoa clicar. `usual` é a que "Enviar" usa. */
function Words({ usual, isOff, draft, type, submit, isSending }: Pick<Turn, 'draft' | 'type'> & { usual: string; isOff: boolean; submit: () => void; isSending: boolean }) {
  const canSend = !isOff && draft.text.trim() !== '';
  const press = (event: Press): void => {
    if (event.key !== 'Enter' || !event.ctrlKey || !canSend) return;
    event.preventDefault();
    submit();
  };
  const help = useId();
  return (
    <div className="run-words">
      <div className="run-field">
        {/* Com o pedido a caminho ou a caixa travada, o texto não muda, e ainda dá para copiar. */}
        <textarea rows={1} maxLength={TEXT_LIMIT} placeholder="Ou escreva do seu jeito" aria-label="Ou escreva do seu jeito" aria-describedby={help} value={draft.text} readOnly={isOff} onChange={({ target }) => type(target.value)} onKeyDown={press} />
        <button type="button" className="run-plain" disabled={!canSend} onClick={submit}>{isSending ? SENDING : 'Enviar'}</button>
      </div>
      <p id={help}>{`O texto vai junto com a opção que você clicar. Enviar usa “${usual}”.${draft.text.length < TEXT_LIMIT ? '' : ' O texto chegou ao limite de 10.000 caracteres, e o resto não entra.'}`}</p>
    </div>
  );
}

/** A caixa de uma pergunta: uma linha por resposta que o motor aceita, com a tecla que leva até ela, e o campo do texto livre. */
export function AnswerBox({ stop, box, draft, type, send, look }: Turn & { stop: PanelStop }) {
  const list = useRef<HTMLDivElement>(null);
  // Diz qual botão mostra "Enviando…": o da resposta, ou "Enviar", que usa a mesma.
  const [isTyped, setTyped] = useState(false);
  const isOff = useFresh() || box.isOff;
  const options = stop.options ?? [];
  const usual = options.find(({ verdict }) => verdict === stop.textGoesTo);
  const go = (verdict: string, isFromField: boolean): void => {
    setTyped(isFromField);
    send(verdict, draft.text);
  };
  useEffect(() => {
    // As teclas só levam o foco à opção: quem responde é Enter ou Espaço. Num campo, são texto.
    const press = (event: KeyboardEvent): void => {
      if (!/^[1-9]$/.test(event.key) || event.ctrlKey || event.altKey || event.metaKey) return;
      if (event.target instanceof Element && event.target.closest('textarea, input') !== null) return;
      list.current?.querySelectorAll('button')[Number(event.key) - 1]?.focus();
    };
    document.addEventListener('keydown', press);
    return () => document.removeEventListener('keydown', press);
  }, []);
  const wasOff = useRef(false);
  useEffect(() => {
    // Recusada a resposta, o foco volta ao texto que a pessoa vai acertar. No painel, a tecla 1 e um espaço responderiam.
    if (wasOff.current && !box.isOff && draft.text !== '') list.current?.parentElement?.querySelector('textarea')?.focus({ preventScroll: true });
    wasOff.current = box.isOff;
  }, [box.isOff, draft.text]);
  return (
    <div className="run-turn" role="group" aria-label="Sua vez">
      <Question stop={stop} />
      <div className="run-options" ref={list}>
        {options.map(({ verdict, title, help }, index) => (
          <button type="button" className="run-option" key={verdict} disabled={isOff} onClick={() => go(verdict, false)}>
            <span className="run-option-title">{box.sending === verdict && !isTyped ? SENDING : clean(title)}</span>
            <span className="run-option-help">{clean(help ?? '')}</span>
            {index < 9 ? <kbd aria-hidden="true">{index + 1}</kbd> : null}
          </button>
        ))}
      </div>
      <Notes box={box} look={look} />
      <Before draft={draft} />
      <div className="run-go"><Cancel cancel={stop.cancel} box={box} isOff={isOff} send={send} /></div>
      {usual === undefined ? null : <Words usual={clean(usual.title)} isOff={isOff} draft={draft} type={type} submit={() => go(usual.verdict, true)} isSending={box.sending !== null && box.sending !== CANCEL && isTyped} />}
    </div>
  );
}
