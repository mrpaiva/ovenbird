// O painel de uma execução: o projeto, o título, o resumo, as etiquetas e os passos, ou o aviso de que ela não pode ser lida; e, na
// coluna da direita, a tabela dos casos com o que cada prova viu, o que fica de fora, os limites, a origem, os avisos e o ticket inteiro.
// Quando a execução espera a pessoa, a caixa de "Sua vez", de `stop-box.tsx`, fica embaixo dela. Quem o abre sobre o quadro é `run-panel.tsx`.
import { type ReactNode, useState } from 'react';
import type { PanelCell, PanelProblem, PanelProof, PanelStep, PanelStop, PanelTicket, PanelUsage, RunPanel } from '../../../src/window/index.ts';
import { AnswerBox, ApprovalBox, Notes, ResumeBox, TerminalBox, type Turn } from './stop-box.tsx';
import { type Arrow, arrowsOf, clean, cleanLines } from './view.ts';

/** O traço de `ICONS.arrow`, de `board-page.tsx`, copiado porque aquele arquivo não o exporta. */
const ARROW = 'M9 18l6-6-6-6';

/** A cor de `Sua vez` vai no elemento, e não no CSS: um teste só a aceita em regras de `.you `. */
const YOURS = { color: 'var(--you)' };

/** Os desenhos de cada tipo de passo, em 24 × 24, de `Pergunta.dc.html`: uma pessoa, uma faísca e um `>_`. */
const KINDS: Record<PanelStep['kind'], string> = {
  person: 'M7 8a5 5 0 1 0 10 0a5 5 0 1 0-10 0M20 21a8 8 0 0 0-16 0',
  agent: 'M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594zM20 2v4M22 4h-4M2 20a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
  script: 'M12 19h8M4 17l6-6-6-6',
};

/** O triângulo de aviso. */
const ALERT = 'M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01';

/** Os traços de certo e de errado, de `MARKS`, em `board-page.tsx`, copiados porque aquele arquivo não os exporta. */
const SIGNS: Partial<Record<PanelCell['mark'], { d: string; label: string }>> = {
  '✓': { d: 'M20 6 9 17l-5-5', label: 'passou' },
  '✕': { d: 'M18 6 6 18M6 6l12 12', label: 'falhou' },
};

/** Um desenho de 12 × 12, só com traço e sem texto. Sem `label` ele é enfeite, escondido de quem lê; com ele, é uma imagem com esse nome. */
function Icon({ d, label }: { d: string; label?: string }) {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" role={label === undefined ? undefined : 'img'} aria-label={label} aria-hidden={label === undefined ? 'true' : undefined}>
      <path d={d} />
    </svg>
  );
}

/** Um texto que cabe em 4 linhas: o que passa sai cortado com reticências, e o clique nele o abre inteiro, que também vai no `title`. Vazio não deixa elemento. */
function Cut({ text, className }: { text?: string; className?: string }) {
  const [isOpen, setOpen] = useState(false);
  const shown = clean(text ?? '');
  if (shown === '') return null;
  return <p className={className === undefined ? 'run-cut' : `run-cut ${className}`} title={shown} data-open={isOpen || undefined} onClick={() => setOpen(true)}>{shown}</p>;
}

/** Uma célula da tabela das provas: o sinal, com o nome dele para quem lê, e o que se viu. */
function SeenCell({ cell }: { cell: PanelCell }) {
  const sign = SIGNS[cell.mark];
  return (
    <td data-mark={cell.mark}>
      <div className="run-cell">
        {sign === undefined ? <span>{cell.mark}</span> : <Icon d={sign.d} label={sign.label} />}
        <Cut text={cell.text} />
      </div>
    </td>
  );
}

/**
 * A tabela dos casos. Com `proof`, uma linha por item de `proof.rows`, na ordem dela, com a ação do caso de mesmo `id` no ticket; sem
 * `proof`, uma linha por caso do ticket, só com o `Caso` e o `Tem que dar`. Sem linha nenhuma, não há tabela.
 */
function CasesTable({ ticket, proof }: Pick<RunPanel, 'ticket' | 'proof'>) {
  const cases = ticket?.cases ?? [];
  const rows: (PanelProof['rows'][number] & { action?: string })[] =
    proof === undefined
      ? cases.map(({ id, action, expected }) => ({ id, action, expected, cells: [] }))
      : proof.rows.map((row) => ({ ...row, action: cases.find((item) => item.id === row.id)?.action }));
  if (rows.length === 0) return null;
  return (
    <div className="run-table">
      <table className={proof === undefined ? 'run-cases' : 'run-cases run-proof'}>
        <thead>
          <tr>
            <th scope="col">Caso</th>
            <th scope="col">Tem que dar</th>
            {(proof?.labels ?? []).map((label, index) => (
              <th scope="col" key={index}>{clean(label)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index}>
              <th scope="row">
                {clean(row.id) === '' ? null : <p className="run-case">{clean(row.id)}</p>}
                <Cut className="run-action" text={row.action} />
              </th>
              <td>
                <Cut text={row.expected} />
              </td>
              {(row.cells ?? []).map((cell, cellIndex) => (
                <SeenCell key={cellIndex} cell={cell} />
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** O que houve antes da pergunta: o resumo do último passo e, se o agente parou, o motivo e o que ele já tentou. Cada texto comprido abre com um clique. */
function Found({ stop: { why, reason, tried = [] } }: { stop: PanelStop }) {
  const items = tried.map(clean).filter((item) => item !== '');
  if (clean(why ?? '') === '' && clean(reason ?? '') === '' && items.length === 0) return null;
  return (
    <div className="run-found">
      <Cut text={why} />
      <Cut text={reason} />
      {items.length === 0 ? null : (
        <>
          <p>Já tentei:</p>
          <ul>
            {items.map((item, index) => <li key={index}><Cut text={item} /></li>)}
          </ul>
        </>
      )}
    </div>
  );
}

/** O que já foi usado de um limite, com a barra contra o que foi liberado. Sem limite, só o que foi usado. */
function Meter({ name, used, limit, write, isLeast }: { name: string; used: number; limit?: number; write: (amount: number) => string; isLeast: boolean }) {
  const share = limit === undefined ? 0 : limit === 0 ? 1 : Math.min(used / limit, 1);
  return (
    <div className="run-meter" data-over={share === 1 || undefined}>
      <p>{name}</p>
      <p>
        {isLeast ? 'ao menos ' : null}<b>{write(used)}</b>{limit === undefined ? null : ` de ${write(limit)}`}
      </p>
      {limit === undefined ? null : <span aria-hidden="true"><i style={{ width: `${share * 100}%` }} /></span>}
    </div>
  );
}

const minutes = (amount: number): string => `${String(amount).replace('.', ',')} min`;
const dollars = (amount: number): string => `US$ ${amount.toFixed(2).replace('.', ',')}`;

/** O tempo e o gasto de uma parada por limite. */
function Usage({ usage }: { usage: PanelUsage }) {
  const isLeast = usage.at_least === true;
  return (
    <div className="run-usage">
      <Meter name="Tempo de trabalho" used={usage.minutes} limit={usage.of_minutes} write={minutes} isLeast={isLeast} />
      <Meter name="Gasto" used={usage.usd} limit={usage.of_usd} write={dollars} isLeast={isLeast} />
    </div>
  );
}

/** O aviso de uma queda ou de uma falha: o que houve, e onde ou por quê. */
function Alert({ text, why }: { text: string; why?: string }) {
  return (
    <div className="run-alert">
      <Icon d={ALERT} />
      <div>
        <p>{text}</p>
        <Cut text={why} />
      </div>
    </div>
  );
}

/** Abaixo da tabela, só o que veio: o que fica de fora, os limites, a origem, os avisos e o ticket inteiro, que abre sem código. */
function TicketRest({ ticket }: { ticket?: PanelTicket }) {
  const facts = [
    { name: 'Fica de fora', text: cleanLines(ticket?.outside ?? ''), className: 'run-outside' },
    { name: 'Limite', text: clean(ticket?.limits ?? ''), className: undefined },
    { name: 'De onde veio', text: clean(ticket?.source ?? ''), className: undefined },
  ].filter((fact) => fact.text !== '');
  const warnings = (ticket?.warnings ?? []).map(clean).filter((warning) => warning !== '');
  const whole = cleanLines(ticket?.whole ?? '');
  return (
    <>
      {facts.length === 0 ? null : (
        <div className="run-facts">
          {facts.map((fact) => (
            <div className="run-fact" key={fact.name}>
              <p className="run-fact-name">{fact.name}</p>
              <p className={fact.className === undefined ? 'run-fact-text' : `run-fact-text ${fact.className}`}>{fact.text}</p>
            </div>
          ))}
        </div>
      )}
      {warnings.map((warning, index) => (
        <p className="run-warning" key={index}>{warning}</p>
      ))}
      {whole === '' ? null : (
        <details className="run-whole">
          <summary>Ler o ticket inteiro</summary>
          <pre>{whole}</pre>
        </details>
      )}
    </>
  );
}

/** Um passo: o desenho, o nome, o tempo, o ponto de `Sua vez`, o motivo da volta e, no fim da seta, a ponta. */
function StepItem({ step, arrow }: { step: PanelStep; arrow?: Arrow }) {
  const time = clean(step.time ?? '');
  const back = clean(step.back ?? '');
  return (
    <li className="run-step" data-kind={step.kind} data-state={step.state} data-arrow={arrow} aria-current={step.state === 'you' || step.state === 'now' ? 'step' : undefined}>
      <span className="run-mark">
        <Icon d={KINDS[step.kind]} />
      </span>
      <span className="run-name">{clean(step.name)}</span>
      {time === '' ? null : <span className="run-time">{time}</span>}
      {step.state === 'you' ? <span className="run-dot" style={YOURS} aria-hidden="true" /> : null}
      {back === '' ? null : <p className="run-back" title={back}>{back}</p>}
      {arrow === 'end' ? (
        <svg className="run-tip" width="5" height="9" viewBox="0 0 5 9" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M.5 1l4 3.5-4 3.5" />
        </svg>
      ) : null}
    </li>
  );
}

/** O que a janela põe no cabeçalho, antes do projeto e no fim da linha. */
export type Frame = { mark?: ReactNode; actions?: ReactNode };

/** O cabeçalho. Sem execução, só o que a janela põe; sem nada, não há cabeçalho. */
function Head({ run, mark, actions }: Frame & { run?: RunPanel }) {
  if (run === undefined && mark === undefined && actions === undefined) return null;
  const project = clean(run?.project ?? '');
  const title = clean(run?.title ?? '');
  return (
    <div className="run-head">
      {mark}
      {project === '' ? null : <span className="run-project" title={project}>{project}</span>}
      {title === '' ? null : (
        <>
          <Icon d={ARROW} />
          <h2 className="run-title" title={title}>{title}</h2>
        </>
      )}
      {actions}
    </div>
  );
}

/** A caixa de cada parada. */
function StopBox({ stop, isTold, turn }: { stop: NonNullable<RunPanel['stop']>; isTold: boolean; turn: Turn }) {
  switch (stop.act) {
    case 'approve':
      return <ApprovalBox stop={stop} {...turn} />;
    case 'answer':
      return <AnswerBox stop={stop} {...turn} />;
    case 'resume':
      return <ResumeBox stop={stop} isTold={isTold} {...turn} />;
    case 'terminal':
      return <TerminalBox stop={stop} {...turn} />;
  }
}

/**
 * Os passos à esquerda; à direita, o passo atual, a tabela e o resto do ticket, e por último a caixa de "Sua vez", ou a linha do
 * terminal onde a janela ainda não sabe responder. As frases de um pedido ficam no alto quando a caixa dele já não está.
 */
function Columns({ run, turn }: { run: RunPanel; turn?: Turn }) {
  const summary = clean(run.summary ?? '');
  const chips = run.chips.map(clean).filter((chip) => chip !== '');
  const arrows = arrowsOf(run.steps);
  const hasYou = run.steps.some((step) => step.state === 'you');
  const heading = clean(run.heading ?? '');
  const intro = clean(run.intro ?? '');
  // Uma pergunta sem resposta que a janela possa dar fica com a linha do terminal.
  const stop = run.stop?.act === 'answer' && !(run.stop.options?.length > 0) ? undefined : run.stop;
  // Numa queda ou falha, a frase de abertura é o aviso. Uma parada por tempo ou gasto também tem frase, e vem sempre com o que foi usado.
  const isBroken = stop?.act === 'resume' && run.usage === undefined && intro !== '';
  return (
    <div className="run-columns">
      <div className="run-side">
        {summary === '' && chips.length === 0 ? null : (
          <div className="run-about">
            {summary === '' ? null : <p className="run-summary" title={summary}>{summary}</p>}
            {chips.length === 0 ? null : (
              <div className="run-chips">
                {chips.map((chip, index) => (
                  <span className="run-chip" key={index}>{chip}</span>
                ))}
              </div>
            )}
          </div>
        )}
        {run.steps.length === 0 ? null : (
          <>
            <p className="run-heading">Passos</p>
            <ol className="run-steps">
              {run.steps.map((step, index) => (
                <StepItem key={index} step={step} arrow={arrows[index]} />
              ))}
            </ol>
          </>
        )}
      </div>
      <div className="run-main">
        {turn === undefined || stop !== undefined ? null : <Notes {...turn} />}
        {heading === '' && (intro === '' || isBroken) ? null : (
          <div className="run-now">
            {heading === '' ? null : <h3>{heading}</h3>}
            {intro === '' || isBroken ? null : <p>{intro}</p>}
          </div>
        )}
        {isBroken ? <Alert text={intro} why={stop.why} /> : null}
        {run.usage === undefined ? null : <Usage usage={run.usage} />}
        {stop?.act === 'answer' ? <Found stop={stop} /> : null}
        <CasesTable ticket={run.ticket} proof={run.proof} />
        <TicketRest ticket={run.ticket} />
        {turn !== undefined && stop !== undefined ? <StopBox key={`${run.run} ${run.seen}`} stop={stop} isTold={isBroken} turn={turn} /> : hasYou ? (
          <p className="run-terminal">
            No terminal: <code>{`ovenbird status ${clean(run.run)}`}</code>
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** Em vez das colunas, só texto: a espera, ou o problema com o motivo, se veio. */
function Note({ run }: { run?: PanelProblem }) {
  const why = clean(run?.why ?? '');
  return (
    <div className="run-note">
      <p>{run === undefined ? 'Lendo a execução…' : clean(run.text)}</p>
      {why === '' ? null : <p>{why}</p>}
    </div>
  );
}

/** O painel. O cabeçalho fica no mesmo lugar lendo, com um problema e com a execução: se fosse refeito, os botões dele perderiam o foco. */
export function RunView({ run, turn, ...frame }: Frame & { run?: RunPanel | PanelProblem; turn?: Turn }) {
  return (
    <div className="run-view">
      <Head run={run?.type === 'run' ? run : undefined} {...frame} />
      {run?.type === 'run' ? <Columns run={run} turn={turn} /> : (
        <>
          {/* Sem a caixa à vista, o que houve com o pedido continua dito. O botão dela não teria o que mostrar. */}
          {turn === undefined || turn.box.notes.length === 0 ? null : <Notes {...turn} box={{ ...turn.box, canLook: false }} />}
          <Note run={run} />
        </>
      )}
    </div>
  );
}
