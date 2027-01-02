import logo from '../../../docs/marca/logo.png';
import nest from '../../../docs/marca/ninho.png';
import { type KeyboardEvent, type MouseEvent, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import type { Board, Card, Column, Mark, Row } from '../../../src/board/index.ts';
import type { RunReading } from '../controls.ts';
import type { Wanted } from './box.ts';
import { RunPanel } from './run-panel.tsx';
import { useDesk } from './use-desk.ts';
import { draftOf, type Notice } from './desk.ts';
import { type Chosen, clean, type LaneView, lanesOf, placeOf, projectName, projectsOf, type ProjectView, waitingIn } from './view.ts';

/** Sem `board` nem `error`, o leitor ainda não respondeu. */
type Props = { board?: Board; stale?: string; error?: string; isMenuHidden?: boolean };
/** Sem projeto, todos. */
type Choose = (project?: Chosen) => void;

/** As fatias de 1/4, 1/2 e 3/4 a partir do alto, nas colunas de prova, código e conferência. */
const SLICES: Partial<Record<Column, string>> = {
  proof: 'M7 7V3a4 4 0 0 1 4 4z',
  code: 'M7 3a4 4 0 0 1 0 8z',
  check: 'M7 7V3a4 4 0 1 1-4 4z',
};

/** Os desenhos de cada resultado de caso: certo, xis e traço, em 24 × 24, só com traço. */
const MARKS: Record<Mark, string> = { passed: 'M20 6 9 17l-5-5', failed: 'M18 6 6 18M6 6l12 12', unknown: 'M5 12h14' };

/** Os desenhos do menu, em 24 × 24, com o traço da página: a bandeja de `Sua vez`, o quadro e a pasta de cada projeto. A setinha é a do cabeçalho. */
const ICONS = {
  tray: 'M22 12h-6l-2 3h-4l-2-3H2M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z',
  board: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM8 7v7M12 7v4M16 7v9',
  folder: 'M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z',
  arrow: 'M9 18l6-6-6-6',
};

/** A cor de `Sua vez` vai no elemento, e não numa classe: no CSS, um teste do critério 9 só a aceita nas regras da coluna. */
const YOURS = { color: 'var(--you)' };

/** O desenho de cada coluna: 14 × 14, sem texto, na cor que o CSS der. */
function Drawing({ column }: { column: Column }) {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
      {column === 'delivered' ? (
        <>
          <circle cx="7" cy="7" r="7" fill="currentColor" />
          <path className="tick" d="M4.2 7.2l1.9 1.9l3.7-4" strokeWidth="1.6" />
        </>
      ) : column === 'you' ? (
        <>
          <circle cx="7" cy="7" r="6" stroke="currentColor" strokeWidth="1.5" />
          <circle cx="7" cy="7" r="2.5" fill="currentColor" />
        </>
      ) : column === 'queue' ? (
        <circle cx="7" cy="7" r="6" stroke="currentColor" strokeWidth="1.5" strokeDasharray="1.4 1.74" strokeDashoffset="-0.7" />
      ) : (
        <>
          <circle cx="7" cy="7" r="6" stroke="currentColor" strokeWidth="1.5" />
          <path fill="currentColor" d={SLICES[column]} />
        </>
      )}
    </svg>
  );
}

/** O desenho da coluna no cabeçalho do painel, na cor dela. */
function Where({ column }: { column: Column }) {
  return <span className="sheet-column" style={column === 'you' ? YOURS : undefined}><Drawing column={column} /></span>;
}

/** Um desenho de 12 × 12 px: certo, xis ou traço. Sem `className`, ele herda a cor de apoio. */
function Sign({ mark, className }: { mark: Mark; className?: Mark }) {
  return (
    <svg className={className} width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={MARKS[mark]} />
    </svg>
  );
}

/** Uma linha de casos: o rótulo, e um desenho por caso, na ordem recebida. Quem lê a tela lê o total de certos pelo `aria-label`. */
function Cases({ label, cases }: Row) {
  const name = clean(label);
  const right = cases.filter(({ mark }) => mark === 'passed').length;
  const what = cases.length === 1 ? 'caso certo' : 'casos certos';
  return (
    <div className="row" role="img" aria-label={`${name}: ${right} de ${cases.length} ${what}`}>
      <span>{name}</span>
      {cases.length > 0 && (
        <span className="marks">
          {/* A chave é o índice: nada garante que os `id` não se repitam. */}
          {cases.map(({ mark }, index) => <Sign key={index} mark={mark} className={mark} />)}
        </span>
      )}
    </div>
  );
}

/** O que o cartão conta além do projeto e do título, na ordem: a frase, os casos, o motivo da volta, a avaliação e o tempo com o custo. Só vem o que existe. */
function Details({ line, rows = [], back, review, foot }: Card) {
  const phrase = clean(line ?? '');
  const reason = clean(back ?? '');
  const rated = clean(review ?? '');
  const time = clean(foot ?? '');
  return (
    <>
      {phrase !== '' && <p className="line">{phrase}</p>}
      {rows.length > 0 && (
        <div>
          {rows.map((row, index) => <Cases key={index} {...row} />)}
        </div>
      )}
      {reason !== '' && <p className="back" title={reason}>{reason}</p>}
      {rated !== '' && (
        <p className="review">
          {rated.startsWith('✓') && <Sign mark="passed" />}
          <span>{rated.replace(/^✓\s*/, '')}</span>
        </p>
      )}
      {time !== '' && <p>{time}</p>}
    </>
  );
}

/** O que o botão de um cartão de `Sua vez` diz: o que a pessoa vai fazer no painel. */
const DOES = { approve: 'Ler e aprovar', answer: 'Ler e responder', look: 'Ver a parada' };

type Open = (run: string) => void;

/** Até quantos px o ponteiro pode andar entre apertar e soltar, e ainda ser um clique. */
const CLICK_PX = 4;

/**
 * Um cartão, que abre o painel com o clique em qualquer ponto dele, também no botão, e com o Enter quando tem o foco. Arrastar o
 * ponteiro para selecionar um texto do cartão não é um clique.
 */
function Opener({ run, open, children }: { run: string; open: Open; children: ReactNode }) {
  const pressed = useRef({ x: 0, y: 0 });
  const click = ({ currentTarget, target, clientX, clientY }: MouseEvent<HTMLElement>): void => {
    const selection = getSelection();
    const isSelected = selection !== null && !selection.isCollapsed && selection.containsNode(currentTarget, true);
    const isDrag = Math.hypot(clientX - pressed.current.x, clientY - pressed.current.y) > CLICK_PX;
    if (!(isSelected && isDrag) || (target as Element).closest('button') !== null) open(run);
  };
  // O Enter no botão já vira um clique.
  const press = ({ key, currentTarget, target }: KeyboardEvent<HTMLElement>): void => {
    if (key === 'Enter' && target === currentTarget) open(run);
  };
  return (
    <article tabIndex={0} data-run={run} onMouseDown={({ clientX, clientY }) => (pressed.current = { x: clientX, y: clientY })} onClick={click} onKeyDown={press}>
      {children}
    </article>
  );
}

/** O cartão de `Sua vez`: há quanto tempo a execução espera, o projeto, o título, a pergunta, o motivo e o botão que abre o painel. Cada texto que não veio não deixa elemento. */
function YourTurn({ card, name, open }: { card: Card; name: string; open: Open }) {
  const title = clean(card.title);
  const ago = clean(card.wait?.ago ?? '');
  const question = clean(card.wait?.question ?? '');
  const why = clean(card.wait?.why ?? '');
  return (
    <Opener run={card.run} open={open}>
      <div className="head">
        {ago !== '' && <p className="ago"><span aria-hidden="true" />{ago}</p>}
        <p className="project" title={name}>{name}</p>
      </div>
      <h3 title={title}>{title}</h3>
      {question !== '' && <p className="question" title={question}>{question}</p>}
      {why !== '' && <p className="why" title={why}>{why}</p>}
      <button type="button">{DOES[card.act ?? 'look']}</button>
    </Opener>
  );
}

/** Um desenho do menu ou do cabeçalho. */
function Icon({ icon, size = 16 }: { icon: keyof typeof ICONS; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICONS[icon]} />
    </svg>
  );
}

const WAITING = <span className="dot" style={YOURS} aria-hidden="true" />;

type ItemProps = { icon: keyof typeof ICONS; label: string; title?: string; count: number; isWaiting?: boolean; isChosen?: boolean; onClick: () => void };

/** Um item do menu: o desenho, o nome, o ponto magenta quando espera a pessoa, e o número, que é magenta só em `Sua vez`. */
function Item({ icon, label, title, count, isWaiting = false, isChosen = false, onClick }: ItemProps) {
  return (
    <li>
      <button type="button" aria-current={isChosen ? 'true' : undefined} onClick={onClick}>
        <Icon icon={icon} />
        <span className="label" title={title}>{label}</span>
        {isWaiting && WAITING}
        <span className="number" style={isWaiting && icon === 'tray' ? YOURS : undefined}>{count}</span>
      </button>
    </li>
  );
}

type Choice = { board: Board; projects: ProjectView[]; chosen?: Chosen; choose: Choose };

/** O que o gasto de hoje diz no `title`: é estimativa, e o trecho que roda ainda não entrou. */
const COST = 'Gasto dos agentes, estimado a preço de API. O trecho que está rodando entra quando termina.';

/**
 * O pé do menu: as vagas e o gasto de hoje. São de todos os projetos, e não mudam com o filtro. Um dado que não veio não deixa
 * linha; sem nenhum, não há pé. Com `problem`, as vagas viram uma linha com o erro, e a mensagem vai no `title`.
 */
function Footer({ slots, today }: Pick<Board, 'slots' | 'today'>) {
  if (slots === undefined && today === undefined) return null;
  return (
    <footer>
      {slots !== undefined && ('problem' in slots ? (
        <div title={clean(slots.problem)}>Vagas: machine.json tem um erro</div>
      ) : (
        ([['Agentes', slots.agent], ['Provas', slots.proof]] as const).map(([name, { busy, total }]) => (
          <div key={name}>{`${name}: ${busy} de ${total} ${total === 1 ? 'vaga' : 'vagas'}`}</div>
        ))
      ))}
      {today !== undefined && (
        <div title={COST}>{`${today.at_least === true ? 'ao menos ' : ''}US$ ${today.usd.toFixed(2).replace('.', ',')} hoje`}</div>
      )}
    </footer>
  );
}

/** O menu: `Sua vez`, `Quadro`, os projetos que têm cartão e, no pé, as vagas e o gasto. As contagens são sempre de todos os projetos. */
function Menu({ board, projects, chosen, choose, showYours }: Choice & { showYours: () => void }) {
  const waiting = waitingIn(board.cards);
  return (
    <>
      <ul>
        <Item icon="tray" label="Sua vez" count={waiting} isWaiting={waiting > 0} onClick={showYours} />
        <Item icon="board" label="Quadro" count={board.cards.length} isChosen={chosen === undefined} onClick={() => choose()} />
      </ul>
      {board.projects.length === 0 && projects.length === 0 && <p>Nenhum projeto ainda</p>}
      {projects.length > 0 && (
        <>
          <p className="projects">Projetos</p>
          <ul className="list">
            {projects.map(({ project, name, count, isWaiting }) => (
              <Item key={project.key} icon="folder" label={name} title={name} count={count} isWaiting={isWaiting} isChosen={project.key === chosen?.key} onClick={() => choose(project)} />
            ))}
          </ul>
        </>
      )}
      <Footer slots={board.slots} today={board.today} />
    </>
  );
}

function Tab({ label, title, count, isChosen, onClick, children }: { label: string; title?: string; count: number; isChosen: boolean; onClick: () => void; children?: ReactNode }) {
  return (
    <button type="button" aria-pressed={isChosen} onClick={onClick}>
      <span className="label" title={title}>{label}</span>
      <span className="number">{count}</span>
      {children}
    </button>
  );
}

/** As abas: os mesmos projetos do menu, na mesma ordem, depois de `Todos`. */
function Tabs({ board, projects, chosen, choose, isCovered }: Choice & { isCovered: boolean }) {
  return (
    <div className="tabs" role="group" aria-label="Projetos" inert={isCovered}>
      <Tab label="Todos" count={board.cards.length} isChosen={chosen === undefined} onClick={() => choose()} />
      {projects.map(({ project, name, count, isWaiting }) => (
        <Tab key={project.key} label={name} title={name} count={count} isChosen={project.key === chosen?.key} onClick={() => choose(project)}>
          {isWaiting && WAITING}
        </Tab>
      ))}
    </div>
  );
}

/** O caminho no alto do quadro: `Quadro`, a setinha, e o que está à vista. */
function Heading({ name, isCovered }: { name?: string; isCovered: boolean }) {
  return (
    <h1 inert={isCovered}>
      <Icon icon="board" />
      <span>Quadro</span>
      <Icon icon="arrow" size={12} />
      <span className="label" title={name}>{name ?? 'Todos os projetos'}</span>
    </h1>
  );
}

function Lane({ lane: { column, name, cards, count, outside }, projects, isFiltered, open }: { lane: LaneView; projects: Board['projects']; isFiltered: boolean; open: Open }) {
  return (
    <section className={column}>
      <h2>
        <Drawing column={column} />
        <span>{name}</span>
        <span className="count">{count}</span>
      </h2>
      {column === 'you' && cards.length === 0 ? (
        <div className="empty">
          <img src={nest} alt="" />
          <p className="calm">Nada espera você aqui</p>
          <p>{isFiltered ? 'Quando um ticket deste projeto parar para perguntar, ele aparece nesta coluna.' : 'Quando um ticket parar para perguntar, ele aparece nesta coluna.'}</p>
        </div>
      ) : (
        <div className="cards">
          {cards.map((card) => {
            const found = projects.find((one) => one.key === card.project);
            const project = found === undefined ? 'projeto desconhecido' : projectName(found);
            if (column === 'you') return <YourTurn key={card.run} card={card} name={project} open={open} />;
            return (
              <Opener key={card.run} run={card.run} open={open}>
                <p>{project}</p>
                <h3 title={clean(card.title)}>{clean(card.title)}</h3>
                <Details {...card} />
              </Opener>
            );
          })}
        </div>
      )}
      {outside !== '' && <p className="outside">{outside}</p>}
    </section>
  );
}

type ViewProps = Props & { chosen?: Chosen; choose: Choose; open?: Open; children?: ReactNode };

/** A página de um quadro com a escolha já feita. Só desenha: quem guarda a escolha é `BoardPage`. Com `children`, o painel cobre o quadro, que não responde. */
export function BoardView({ board, stale, error, isMenuHidden = false, chosen, choose, open = NOTHING, children }: ViewProps) {
  const isCovered = children !== undefined;
  const main = useRef<HTMLElement>(null);
  const projects = board === undefined ? [] : projectsOf(board, chosen);
  const showYours = (): void => {
    choose();
    // A coluna é a mesma antes e depois da troca, e a largura do quadro também: dá para rolar já.
    main.current?.querySelector('.you')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };
  // Quem escolhe num dos dois lugares precisa ver a marca no outro, que pode estar rolado.
  useEffect(() => {
    for (const marked of document.querySelectorAll('[aria-pressed="true"], [aria-current="true"]')) marked.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [chosen?.key, isMenuHidden]);
  return (
    <>
      <nav hidden={isMenuHidden}>
        <div className="brand">
          <img src={logo} alt="" />
          <span className="name">ovenbird</span>
        </div>
        {board !== undefined && <Menu board={board} projects={projects} chosen={chosen} choose={choose} showYours={showYours} />}
      </nav>
      <main ref={main}>
        {/* Fica sempre na página: o leitor de tela só anuncia o texto que entra num lugar que ele já conhece. */}
        <div className="stale" role="status">{stale}</div>
        {board !== undefined && (
          <>
            <Heading name={projects.find(({ project }) => project.key === chosen?.key)?.name} isCovered={isCovered} />
            <Tabs board={board} projects={projects} chosen={chosen} choose={choose} isCovered={isCovered} />
          </>
        )}
        <div className="scroll" inert={isCovered}>
          <div className="board">
            {board === undefined ? (
              <p className="reading">{error === undefined ? 'Lendo as execuções…' : clean(error)}</p>
            ) : (
              lanesOf(board, chosen).map((lane) => <Lane key={lane.column} lane={lane} projects={board.projects} isFiltered={chosen !== undefined} open={open} />)
            )}
          </div>
        </div>
        {children}
      </main>
    </>
  );
}

const NOTHING = (): void => {};

/** Os avisos de pedidos cuja resposta chegou com o painel fechado ou em outra execução, no alto da janela. O lugar fica sempre na página. */
export function Notices({ notices, dismiss }: { notices: readonly Notice[]; dismiss: (id: number) => void }) {
  return (
    <div className="notices" role="status">
      {notices.map(({ id, title, lines }) => (
        <div key={id}>
          <div>
            <p className="notice-title">{clean(title)}</p>
            {lines.map((line, index) => <p key={index}>{clean(line)}</p>)}
          </div>
          <button type="button" onClick={() => dismiss(id)}>Fechar o aviso</button>
        </div>
      ))}
    </div>
  );
}

/**
 * A página inteira, menos a barra da janela. O projeto escolhido, a execução aberta e os pedidos vivem só aqui, e não são gravados. `onTitle` recebe o título do ticket aberto, e nada quando o painel fecha.
 */
export function BoardPage({ onTitle = NOTHING, ...props }: Props & { onTitle?: (title?: string) => void }) {
  const [chosen, setChosen] = useState<Chosen>();
  const { desk, tell, send } = useDesk();
  const { opened } = desk;
  const last = useRef<string>(undefined);
  const { board } = props;
  const show = (run: string): void => {
    last.current = run;
    const title = clean(board?.cards.find((card) => card.run === run)?.title ?? '');
    onTitle(title === '' ? undefined : title);
    tell({ type: 'open', run });
  };
  const close = useCallback((): void => {
    tell({ type: 'close' });
    onTitle(undefined);
  }, [onTitle, tell]);
  const hear = useCallback((news: RunReading) => tell({ type: 'news', ...news }), [tell]);
  // O foco volta ao cartão depois de o quadro voltar a responder, sem rolar nada.
  useEffect(() => {
    if (opened !== undefined) return;
    // O painel também fecha sozinho, quando a pessoa cancela a execução dele.
    onTitle(undefined);
    if (last.current === undefined) return;
    [...document.querySelectorAll<HTMLElement>('article')].find((card) => card.dataset.run === last.current)?.focus({ preventScroll: true });
    last.current = undefined;
  }, [opened, onTitle]);
  const choose = (project?: Chosen): void => {
    // O menu continua à vista com o painel aberto, e leva de volta ao quadro: o foco fica nele.
    if (opened !== undefined) {
      last.current = undefined;
      close();
    }
    setChosen(project);
  };
  const dismiss = (id: number): void => {
    // O botão some com o aviso: o foco vai para o painel aberto, se houver, e não se perde na página.
    document.querySelector<HTMLElement>('.sheet')?.focus({ preventScroll: true });
    tell({ type: 'dismiss', id });
  };
  const place = board === undefined || opened === undefined ? undefined : placeOf(board, opened, chosen);
  const box = opened === undefined ? undefined : desk.boxes.get(opened);
  const turn = box && {
    box,
    draft: draftOf(desk, box.run),
    type: (text: string) => tell({ type: 'typed', run: box.run.run, seen: box.run.seen, text }),
    send: (option: Wanted, text?: string) => send(box, option, text),
    look: () => tell({ type: 'look' }),
  };
  return (
    <>
      <Notices notices={desk.notices} dismiss={dismiss} />
      <BoardView {...props} chosen={chosen} choose={choose} open={show}>
        {opened === undefined ? undefined : (
          <RunPanel run={opened} place={place} mark={place && <Where column={place.column} />} open={show} close={close} onTitle={onTitle} reading={desk.reading} turn={turn} onNews={hear} />
        )}
      </BoardView>
    </>
  );
}
