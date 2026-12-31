import path from 'node:path';
import { PROOF_DIR } from './paths.ts';
import { failureOf, type Ran, REVIEW_DIR } from './proof.ts';
import { normalize, shorten } from './text.ts';
import { returnedLines, type ReviewedRule } from './rules.ts';

/** Um defeito que o revisor aponta: o programa que o mostra, e o que ele veria se o código estivesse certo. */
export type GivenFinding = { text: string; at: string; criterion?: string; command: string[]; expected: string };
/** Uma linha do que o ticket diz que nunca pode acontecer, segundo o revisor. */
export type Guard = { never: string; code: string; test: string };

/** `id` é o da revisão em que ele nasceu, e continua o mesmo quando ele é rodado de novo. */
export type Finding = GivenFinding & {
  id: string;
  confirmed: boolean;
  /** Por que não bloqueia. Só sem `confirmed`. */
  reason?: string;
  observed?: string;
  /** Por que não há o que ele viu no código novo. */
  why?: 'silent' | 'not_started';
  detail?: string;
};

export type ReviewResult = {
  /** Dá nome à pasta dos programas. Ausente quando só os achados de antes foram rodados. */
  number?: number;
  findings: Finding[];
  notes: string[];
  guards: Guard[];
  files?: Record<string, string>;
  evidence?: string;
  /** Regras do repositório que a mudança não segue, fora as que o plano já trazia assim. */
  rules?: ReviewedRule[];
  /** Arquivos de regra que a mudança altera e que o revisor não pôde ver como eram: a diferença não coube no pedido. */
  unread?: string[];
  /** Alguma delas voltou ao planejador. Acontece uma vez por versão do ticket. */
  returned?: true;
};
/** Um achado confirmado e onde estão os programas dele. */
export type Kept = { finding: Finding; number: number };

/** O que impede um achado de ser conferido, antes de rodar qualquer coisa. */
export function findingProblem({ text, criterion, command, expected }: GivenFinding, criteria: readonly string[], files: Record<string, string>): string | undefined {
  if (text.trim() === '') return 'o achado não diz o que está errado';
  if (criterion !== undefined && !criteria.includes(criterion)) return `o critério ${shorten(criterion, 50)} não existe no ticket`;
  if (normalize(expected).trim() === '') return 'o achado não diz o que devia aparecer';
  if (command.some((arg) => arg.includes('\0'))) return 'o comando dele tem um caractere nulo';
  return namedFiles(command, files).length > 0 ? undefined : `nenhum programa dele está em ${REVIEW_DIR}/`;
}

/** Os arquivos guardados de uma revisão que um comando cita, também por dentro de um shell: `sh -c 'node .ovenbird/review/a.mjs'`. */
export function namedFiles(command: readonly string[], files: Record<string, string>): string[] {
  const paths = command.map((arg) => path.posix.relative('/work', path.posix.resolve('/work', arg)));
  return Object.keys(files).filter((name) => paths.includes(`${PROOF_DIR}/${name}`) || command.some((arg) => arg.includes(`${PROOF_DIR}/${name}`)));
}

/**
 * Um achado só bloqueia se o Ovenbird o vê: o código novo não responde o esperado, e isso fere um critério do ticket ou
 * quebra algo que funcionava. O resto é a opinião do revisor, e vira observação.
 */
export function judgeFinding(given: GivenFinding, id: string, now: Ran, before: Ran): Finding {
  const finding = { ...given, id };
  const note = (reason: string): Finding => ({ ...finding, confirmed: false, reason, ...describeRan(now) });
  if (now.state === 'not_started') return note(`a máquina não conseguiu rodar o programa: ${shorten(now.last, 300)}`);
  if (answers(now, given.expected)) return note('o código novo responde o esperado');
  const confirmed = (): Finding => ({ ...finding, confirmed: true, ...describeRan(now) });
  if (now.state === 'answered' && given.criterion !== undefined) return confirmed();
  if (before.state === 'not_started') return note(`a máquina não conseguiu rodar o programa no código antigo: ${shorten(before.last, 300)}`);
  // Um programa encerrado não mostra o que o código antigo respondia.
  if (before.state === 'memory') return note(`o programa ${before.last} no código antigo, e não deu para comparar`);
  if (now.state !== 'answered' && before.state !== 'answered') return note('o programa não responde em nenhum dos dois códigos');
  if (given.criterion !== undefined || answers(before, given.expected)) return confirmed();
  return note('o código antigo já não respondia o esperado, e nenhum critério do ticket fala disso');
}

/** Um achado já confirmado, rodado de novo. Se a máquina não conseguiu, ele continua valendo: ninguém viu o conserto. */
export function judgeAgain(finding: Finding, now: Ran): Finding {
  const { observed: _, why: __, detail: ___, ...rest } = finding;
  const fixed = answers(now, finding.expected);
  return { ...rest, confirmed: !fixed, ...(fixed ? { reason: 'foi consertado: o código novo responde o esperado' } : {}), ...describeRan(now) };
}

function answers(ran: Ran, expected: string): boolean {
  return ran.state === 'answered' && normalize(ran.observed) === normalize(expected);
}

function describeRan(ran: Ran): Pick<Finding, 'observed' | 'why' | 'detail'> {
  if (ran.state === 'answered') return { observed: ran.observed };
  if (ran.state === 'not_started') return { why: 'not_started', detail: ran.last };
  return { why: 'silent', ...(ran.state === 'memory' ? { detail: ran.last } : {}) };
}

/** `returned`: as regras que voltam ao planejador. Sozinhas, elas não têm nome de falha: só voltam uma vez, e não há o que repetir. */
export function judgeReview(findings: readonly Finding[], returned: readonly ReviewedRule[] = []): { verdict: 'clean' | 'defect'; summary: string; failure?: string } {
  const confirmed = findings.filter((finding) => finding.confirmed);
  const rules = returnedLines(returned);
  if (confirmed.length === 0) return rules.length === 0 ? { verdict: 'clean', summary: 'nenhum defeito confirmado' } : { verdict: 'defect', summary: rules.join('\n') };
  // A resposta pode trazer hora ou caminho: o que diz se é o mesmo defeito é o achado.
  const ids = confirmed.map(({ id }) => id).sort();
  return { verdict: 'defect', summary: [...confirmed.map(findingLine), ...rules].join('\n'), failure: failureOf(confirmed.map(({ text }) => shorten(text, 60)).join(', '), ids) };
}

/** Um defeito confirmado, para o planejador. */
function findingLine({ id, text, at, criterion, expected, ...seen }: Finding): string {
  const where = at.trim() === '' ? '' : ` (${shorten(at, 200)})`;
  return `${id}: ${shorten(text)}${where}: esperado ${shorten(expected)}, ${seenText(seen)}${criterion === undefined ? '' : `; critério ${criterion}`}`;
}

/** O que o Ovenbird viu ao rodar um achado, para uma linha. */
export function seenText({ observed, why, detail = '' }: Pick<Finding, 'observed' | 'why' | 'detail'>): string {
  if (why === 'silent') return `não respondeu${detail === '' ? '' : `: ${shorten(detail, 300)}`}`;
  return why === 'not_started' ? `a máquina não conseguiu rodar de novo: ${shorten(detail, 300)}` : `veio ${shorten(observed ?? '')}`;
}
