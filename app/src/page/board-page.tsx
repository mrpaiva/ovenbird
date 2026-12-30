import logo from '../../../docs/marca/logo.png';
import nest from '../../../docs/marca/ninho.png';
import type { Board, Card, Column } from '../../../src/board.ts';

/** Um cartão. `counted` é opcional: o motor passa a mandá-lo na terceira parte da #94; sem ele, o cartão conta. */
type Shown = Card & { counted?: boolean };
type Projects = Board['projects'];
type Props = { board: (Omit<Board, 'cards'> & { cards: Shown[] }) | undefined };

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

/** A regra de `oneLine`, em `src/errors.ts`. O aplicativo só importa tipos do motor, por isso ela é repetida aqui. */
const clean = (text: string): string =>
  text
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ')
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, (char) => `<U+${char.charCodeAt(0).toString(16).toUpperCase()}>`)
    .trim();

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

function Lane({ column, name, cards, projects }: { column: Column; name: string; cards: Shown[]; projects: Projects }) {
  const counted = cards.filter((card) => card.counted !== false).length;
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
          {cards.map((card) => (
            <article key={card.run}>
              <p>{clean(projects.find((project) => project.key === card.project)?.name ?? 'projeto desconhecido')}</p>
              <h3>{clean(card.title)}</h3>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

/** A página inteira, menos a barra da janela. Recebe o quadro pronto e só o desenha; sem quadro, mostra que ele ainda não chegou. */
export function BoardPage({ board }: Props) {
  return (
    <>
      <nav>
        <div className="brand">
          <img src={logo} alt="" />
          <span className="name">ovenbird</span>
        </div>
        {board !== undefined && board.projects.length === 0 && <p>Nenhum projeto ainda</p>}
      </nav>
      <main>
        <div className="scroll">
          <div className="board">
            {board === undefined ? (
              <p className="reading">Lendo as execuções…</p>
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
