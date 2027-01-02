// O que a página mostra de um quadro e de uma execução, com todos os projetos ou com um só. Funções puras, sem React nem janela.
import type { Board, Card, Column } from '../../../src/board/index.ts';
import type { PanelStep } from '../../../src/window/index.ts';

type Project = Board['projects'][number];
/** O projeto escolhido. O nome fica junto da chave, porque um quadro novo pode não trazer mais o projeto. */
export type Chosen = Pick<Project, 'key' | 'name' | 'beside'>;

const COLUMNS: { column: Column; name: string }[] = [
  { column: 'queue', name: 'Na fila' },
  { column: 'proof', name: 'Prova' },
  { column: 'code', name: 'Código' },
  { column: 'check', name: 'Conferência' },
  { column: 'you', name: 'Sua vez' },
  { column: 'delivered', name: 'Entregue' },
];

/** A regra de `oneLine`, em `src/system/errors.ts`. O aplicativo só importa tipos do motor, por isso ela é repetida aqui. */
export const clean = (text: string): string =>
  text
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ')
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, (char) => `<U+${char.charCodeAt(0).toString(16).toUpperCase()}>`)
    .trim();

/** Um texto com quebras de linha: cada linha passa por `clean`, e o recuo de espaços e tabulações do começo dela fica como veio. */
export const cleanLines = (text: string): string => {
  if (clean(text) === '') return '';
  return text
    .split(/\r\n|\r|\n/)
    .map((line) => `${/^[ \t]*/.exec(line)![0]}${clean(line)}`)
    .join('\n');
};

/** Conta em `Sua vez`: só sai o cartão marcado com `counted` falso. */
const isCounted = (card: Card): boolean => card.counted !== false;
export const waitingIn = (cards: readonly Card[]): number => cards.filter((card) => card.column === 'you' && isCounted(card)).length;

/** O nome do projeto como a pessoa o lê: com `beside` entre parênteses, quando ele vem preenchido. */
export function projectName({ name, beside }: Pick<Project, 'name' | 'beside'>): string {
  const other = clean(beside ?? '');
  return other === '' ? clean(name) : `${clean(name)} (${other})`;
}

/** O que ficou fora do quadro, somado dos projetos: as entregas antigas e as canceladas. Vazio quando não há nenhuma. */
function outsideText(projects: readonly Project[]): string {
  const old = projects.reduce((sum, project) => sum + project.old, 0);
  const cancelled = projects.reduce((sum, project) => sum + project.cancelled, 0);
  const parts: string[] = [];
  if (old > 0) parts.push(old === 1 ? '1 entrega antiga' : `${old} entregas antigas`);
  if (cancelled > 0) parts.push(cancelled === 1 ? '1 cancelada' : `${cancelled} canceladas`);
  return parts.length === 0 ? '' : `Fora do quadro: ${parts.join(' e ')}`;
}

export type LaneView = { column: Column; name: string; cards: Card[]; count: number; outside: string };

/** As seis colunas com os cartões, a contagem e o pé de `Entregue`: de todos os projetos, ou só do escolhido. */
export function lanesOf(board: Board, chosen?: Chosen): LaneView[] {
  const isShown = (key: string): boolean => chosen === undefined || key === chosen.key;
  const outside = outsideText(board.projects.filter(({ key }) => isShown(key)));
  return COLUMNS.map(({ column, name }) => {
    const cards = board.cards.filter((card) => card.column === column && isShown(card.project));
    return { column, name, cards, count: cards.filter(isCounted).length, outside: column === 'delivered' ? outside : '' };
  });
}

/** Onde uma execução está no quadro à vista. Em `Sua vez`, o lugar dela na coluna, a partir de 1, e as vizinhas; nas outras, só a coluna. */
export type Place = { column: Column; name: string; turn?: { at: number; of: number; previous?: string; next?: string } };

/** O lugar de uma execução, com o filtro do quadro; nada, se nenhum cartão à vista é o dela. */
export function placeOf(board: Board, run: string, chosen?: Chosen): Place | undefined {
  const lane = lanesOf(board, chosen).find(({ cards }) => cards.some((card) => card.run === run));
  if (lane === undefined) return undefined;
  const { column, name, cards } = lane;
  if (column !== 'you') return { column, name };
  const at = cards.findIndex((card) => card.run === run);
  return { column, name, turn: { at: at + 1, of: cards.length, previous: cards[at - 1]?.run, next: cards[at + 1]?.run } };
}

/** A ordem dos projetos: sem diferenciar maiúsculas nem acentos, como no português. */
const ORDER = new Intl.Collator('pt-BR', { sensitivity: 'base' });

export type ProjectView = { project: Chosen; name: string; count: number; isWaiting: boolean };

/** Os projetos do menu e das abas: os que têm cartão no quadro inteiro, e o escolhido, mesmo sem cartão ou fora da lista. */
export function projectsOf(board: Board, chosen?: Chosen): ProjectView[] {
  const isGone = chosen !== undefined && board.projects.every(({ key }) => key !== chosen.key);
  return [...board.projects, ...(isGone ? [chosen] : [])]
    .map((project) => ({ project, cards: board.cards.filter((card) => card.project === project.key) }))
    .filter(({ project, cards }) => cards.length > 0 || project.key === chosen?.key)
    .sort((a, b) => ORDER.compare(clean(a.project.name), clean(b.project.name)) || ORDER.compare(clean(a.project.beside ?? ''), clean(b.project.beside ?? '')))
    .map(({ project, cards }) => ({ project, name: projectName(project), count: cards.length, isWaiting: waitingIn(cards) > 0 }));
}

/** A parte da seta de uma volta num passo: `start` no que voltou, `end` no que recebeu, `middle` nos que estão entre os dois. */
export type Arrow = 'start' | 'middle' | 'end';

/**
 * A seta da última volta, passo a passo. Vale o último passo com `to` inteiro, de 0 em diante, para um passo antes dele; o motor manda
 * só uma volta, e esta conta só tem de dar uma resposta definida quando vierem mais. Sem volta, todos vêm `undefined`.
 */
export function arrowsOf(steps: readonly Pick<PanelStep, 'to'>[]): (Arrow | undefined)[] {
  const arrows: (Arrow | undefined)[] = steps.map(() => undefined);
  const from = steps.findLastIndex(({ to }, index) => to !== undefined && Number.isInteger(to) && to >= 0 && to < index);
  if (from === -1) return arrows;
  const to = steps[from]!.to!;
  for (let index = to; index <= from; index++) arrows[index] = index === from ? 'start' : index === to ? 'end' : 'middle';
  return arrows;
}
