// O painel de uma execução: o projeto, o título, o resumo, as etiquetas e os passos, ou o aviso de que ela não pode ser lida. Nada aqui
// abre o painel ainda; a janela o liga na parte 1-5.
import type { PanelProblem, PanelStep, RunPanel } from '../../../src/panel.ts';
import { type Arrow, arrowsOf, clean } from './view.ts';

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

/** Um desenho de 12 × 12, só com traço e sem texto. */
function Icon({ d }: { d: string }) {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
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

/** Sem execução, a espera; com um problema, o texto e, se veio, o motivo; com uma execução, o cabeçalho, os passos e a linha do terminal. */
export function RunView({ run }: { run?: RunPanel | PanelProblem }) {
  if (run === undefined) {
    return (
      <div className="run-note">
        <p>Lendo a execução…</p>
      </div>
    );
  }
  if (run.type === 'problem') {
    const why = clean(run.why ?? '');
    return (
      <div className="run-note">
        <p>{clean(run.text)}</p>
        {why === '' ? null : <p>{why}</p>}
      </div>
    );
  }
  const project = clean(run.project);
  const title = clean(run.title);
  const summary = clean(run.summary ?? '');
  const chips = run.chips.map(clean).filter((chip) => chip !== '');
  const arrows = arrowsOf(run.steps);
  const hasYou = run.steps.some((step) => step.state === 'you');
  return (
    <div className="run-view">
      <div className="run-head">
        {project === '' ? null : <span className="run-project" title={project}>{project}</span>}
        {title === '' ? null : (
          <>
            <Icon d={ARROW} />
            <h2 className="run-title" title={title}>{title}</h2>
          </>
        )}
      </div>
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
          {hasYou ? (
            <p className="run-terminal">
              No terminal: <code>{`ovenbird status ${clean(run.run)}`}</code>
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
