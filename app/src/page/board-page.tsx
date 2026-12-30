import logo from '../../../docs/marca/logo.png';
import nest from '../../../docs/marca/ninho.png';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import type { Board, Card, Column, Mark, Row } from '../../../src/board.ts';
import { type Chosen, clean, type LaneView, lanesOf, projectName, projectsOf, type ProjectView, waitingIn } from './view.ts';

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

/** O cartão de `Sua vez`: há quanto tempo a execução espera, o projeto, o título, a pergunta, o motivo e o comando para ver o resto. Cada texto que não veio não deixa elemento. */
function YourTurn({ card, name }: { card: Card; name: string }) {
  const title = clean(card.title);
  const ago = clean(card.wait?.ago ?? '');
  const question = clean(card.wait?.question ?? '');
  const why = clean(card.wait?.why ?? '');
  return (
    <article>
      <div className="head">
        {ago !== '' && <p className="ago"><span aria-hidden="true" />{ago}</p>}
        <p className="project" title={name}>{name}</p>
      </div>
      <h3 title={title}>{title}</h3>
      {question !== '' && <p className="question" title={question}>{question}</p>}
      {why !== '' && <p className="why" title={why}>{why}</p>}
      <p className="terminal">No terminal: <code>{`ovenbird status ${clean(card.run)}`}</code></p>
    </article>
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
function Tabs({ board, projects, chosen, choose }: Choice) {
  return (
    <div className="tabs" role="group" aria-label="Projetos">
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
function Heading({ name }: { name?: string }) {
  return (
    <h1>
      <Icon icon="board" />
      <span>Quadro</span>
      <Icon icon="arrow" size={12} />
      <span className="label" title={name}>{name ?? 'Todos os projetos'}</span>
    </h1>
  );
}

function Lane({ lane: { column, name, cards, count, outside }, projects, isFiltered }: { lane: LaneView; projects: Board['projects']; isFiltered: boolean }) {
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
            if (column === 'you') return <YourTurn key={card.run} card={card} name={project} />;
            return (
              <article key={card.run}>
                <p>{project}</p>
                <h3 title={clean(card.title)}>{clean(card.title)}</h3>
                <Details {...card} />
              </article>
            );
          })}
        </div>
      )}
      {outside !== '' && <p className="outside">{outside}</p>}
    </section>
  );
}

/** A página de um quadro com a escolha já feita. Só desenha: quem guarda a escolha é `BoardPage`. */
export function BoardView({ board, stale, error, isMenuHidden = false, chosen, choose }: Props & { chosen?: Chosen; choose: Choose }) {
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
            <Heading name={projects.find(({ project }) => project.key === chosen?.key)?.name} />
            <Tabs board={board} projects={projects} chosen={chosen} choose={choose} />
          </>
        )}
        <div className="scroll">
          <div className="board">
            {board === undefined ? (
              <p className="reading">{error === undefined ? 'Lendo as execuções…' : clean(error)}</p>
            ) : (
              lanesOf(board, chosen).map((lane) => <Lane key={lane.column} lane={lane} projects={board.projects} isFiltered={chosen !== undefined} />)
            )}
          </div>
        </div>
      </main>
    </>
  );
}

/** A página inteira, menos a barra da janela. O projeto escolhido vive só aqui: não vai ao processo principal nem é gravado. */
export function BoardPage(props: Props) {
  const [chosen, choose] = useState<Chosen>();
  return <BoardView {...props} chosen={chosen} choose={choose} />;
}
