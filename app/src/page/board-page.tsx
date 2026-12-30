import logo from '../../../docs/marca/logo.png';
import nest from '../../../docs/marca/ninho.png';
import type { Board, Card, Column, Mark, Row } from '../../../src/board.ts';

/** Sem nenhum dos dois, o leitor ainda não respondeu. */
type Props = { board?: Board; error?: string };

const COLUMNS: { column: Column; name: string }[] = [
  { column: 'queue', name: 'Na fila' },
  { column: 'proof', name: 'Prova' },
  { column: 'code', name: 'Código' },
  { column: 'check', name: 'Conferência' },
  { column: 'you', name: 'Sua vez' },
  { column: 'delivered', name: 'Entregue' },
];

/** As fatias de 1/4, 1/2 e 3/4 a partir do alto, nas colunas de prova, código e conferência. */
const SLICES: Partial<Record<Column, string>> = {
  proof: 'M7 7V3a4 4 0 0 1 4 4z',
  code: 'M7 3a4 4 0 0 1 0 8z',
  check: 'M7 7V3a4 4 0 1 1-4 4z',
};

/** Os desenhos de cada resultado de caso: certo, xis e traço, em 24 × 24, só com traço. */
const MARKS: Record<Mark, string> = { passed: 'M20 6 9 17l-5-5', failed: 'M18 6 6 18M6 6l12 12', unknown: 'M5 12h14' };

/** Os desenhos do menu, em 24 × 24, com o traço da página: a bandeja de `Sua vez`, o quadro e a pasta de cada projeto. */
const ICONS = {
  tray: 'M22 12h-6l-2 3h-4l-2-3H2M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z',
  board: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM8 7v7M12 7v4M16 7v9',
  folder: 'M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z',
};

/** A cor de `Sua vez` vai no elemento, e não numa classe: no CSS, um teste do critério 9 só a aceita nas regras da coluna. */
const YOURS = { color: 'var(--you)' };

/** A regra de `oneLine`, em `src/errors.ts`. O aplicativo só importa tipos do motor, por isso ela é repetida aqui. */
const clean = (text: string): string =>
  text
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ')
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, (char) => `<U+${char.charCodeAt(0).toString(16).toUpperCase()}>`)
    .trim();

/** Conta no `Sua vez` e no menu: só sai o cartão marcado com `counted` falso. */
const isCounted = (card: Card): boolean => card.counted !== false;

/** O nome do projeto como aparece no menu e no cartão: com `beside` entre parênteses, quando ele vem preenchido. */
function projectName({ name, beside }: Board['projects'][number]): string {
  const other = clean(beside ?? '');
  return other === '' ? clean(name) : `${clean(name)} (${other})`;
}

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

/** O que ficou fora do quadro, somado de todos os projetos: as entregas antigas e as canceladas. Vazio quando não há nenhuma. */
function outsideText(projects: Board['projects']): string {
  const old = projects.reduce((sum, project) => sum + project.old, 0);
  const cancelled = projects.reduce((sum, project) => sum + project.cancelled, 0);
  const parts: string[] = [];
  if (old > 0) parts.push(old === 1 ? '1 entrega antiga' : `${old} entregas antigas`);
  if (cancelled > 0) parts.push(cancelled === 1 ? '1 cancelada' : `${cancelled} canceladas`);
  return parts.length === 0 ? '' : `Fora do quadro: ${parts.join(' e ')}`;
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

/** Um item do menu: o desenho, o nome, o ponto magenta quando espera a pessoa, e o número, que é magenta só em `Sua vez`. */
function Item({ icon, label, title, count, isWaiting }: { icon: keyof typeof ICONS; label: string; title?: string; count: number; isWaiting: boolean }) {
  return (
    <li>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={ICONS[icon]} />
      </svg>
      <span className="label" title={title}>{label}</span>
      {isWaiting && <span className="dot" style={YOURS} aria-hidden="true" />}
      <span className="number" style={isWaiting && icon === 'tray' ? YOURS : undefined}>{count}</span>
    </li>
  );
}

/** A ordem dos projetos: sem diferenciar maiúsculas nem acentos, como no português. */
const ORDER = new Intl.Collator('pt-BR', { sensitivity: 'base' });

/** O menu: `Sua vez`, `Quadro` e os projetos que têm cartão. Só informa: nada nele é botão. */
function Menu({ board }: { board: Board }) {
  const waiting = board.cards.filter((card) => card.column === 'you' && isCounted(card)).length;
  const projects = board.projects
    .map((project) => ({ project, cards: board.cards.filter((card) => card.project === project.key) }))
    .filter(({ cards }) => cards.length > 0)
    .sort((a, b) => ORDER.compare(clean(a.project.name), clean(b.project.name)) || ORDER.compare(clean(a.project.beside ?? ''), clean(b.project.beside ?? '')));
  return (
    <>
      <ul>
        <Item icon="tray" label="Sua vez" count={waiting} isWaiting={waiting > 0} />
        <Item icon="board" label="Quadro" count={board.cards.length} isWaiting={false} />
      </ul>
      {board.projects.length === 0 && <p>Nenhum projeto ainda</p>}
      {projects.length > 0 && (
        <>
          <p className="projects">Projetos</p>
          <ul className="list">
            {projects.map(({ project, cards }) => (
              <Item
                key={project.key}
                icon="folder"
                label={projectName(project)}
                title={projectName(project)}
                count={cards.length}
                isWaiting={cards.some((card) => card.column === 'you' && isCounted(card))}
              />
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function Lane({ column, name, cards, projects }: { column: Column; name: string; cards: Card[]; projects: Board['projects'] }) {
  const counted = cards.filter(isCounted).length;
  const outside = column === 'delivered' ? outsideText(projects) : '';
  return (
    <section className={column}>
      <h2>
        <Drawing column={column} />
        <span>{name}</span>
        <span className="count">{counted}</span>
      </h2>
      {column === 'you' && cards.length === 0 ? (
        <div className="empty">
          <img src={nest} alt="" />
          <p className="calm">Nada espera você aqui</p>
          <p>Quando um ticket parar para perguntar, ele aparece nesta coluna.</p>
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

/** A página inteira, menos a barra da janela. Recebe o quadro pronto e só o desenha; sem quadro, mostra que ele ainda não chegou, ou por que não veio. */
export function BoardPage({ board, error }: Props) {
  return (
    <>
      <nav>
        <div className="brand">
          <img src={logo} alt="" />
          <span className="name">ovenbird</span>
        </div>
        {board !== undefined && <Menu board={board} />}
      </nav>
      <main>
        <div className="scroll">
          <div className="board">
            {board === undefined ? (
              <p className="reading">{error === undefined ? 'Lendo as execuções…' : `Não consegui ler as execuções: ${clean(error)}.`}</p>
            ) : (
              COLUMNS.map(({ column, name }) => (
                <Lane key={column} column={column} name={name} cards={board.cards.filter((card) => card.column === column)} projects={board.projects} />
              ))
            )}
          </div>
        </div>
      </main>
    </>
  );
}
