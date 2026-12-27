import { oneLine } from './errors.ts';
import { shorten } from './proof.ts';

/** Uma regra do repositório que o planejador diz valer para a mudança. `broken` é o motivo de ela não ser seguida. */
export type PlanRule = { text: string; at: string; broken: string; unfound?: true };
/** Uma que o revisor viu a mudança não seguir. Sem `where`, ela não é sobre o código, e só aparece. */
export type ReviewedRule = { text: string; at: string; where: string; why: string; unfound?: true };
/** Uma regra que ficou de fora, e quem disse. */
export type UnmetRule = { text: string; at: string; where?: string; why: string; by: 'planner' | 'reviewer'; unfound?: true; unseen?: true };
/** `unread`: arquivos de regra que a mudança altera, e cuja diferença não coube no pedido. `unchecked`: ninguém conferiu nenhuma. */
export type RuleReport = { unmet: UnmetRule[]; unread: string[]; unchecked: boolean };

/** O nome do arquivo que um agente cita, a partir da raiz: ele o vê em `/work`, e pode dizer também a linha ou a seção. */
export function citedFile(at: string): string {
  return at.trim().replace(/^`|`$/g, '').replace(/`?((:\d+(-\d+)?)+|#\S*)$/, '').replace(/^\/work\//, '').replace(/^\.\//, '');
}

/** O que sobra de um texto sem o que muda quando alguém o copia: espaço, quebra de linha e marca de Markdown. */
function bare(text: string): string {
  return text.normalize('NFC').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[\s*_`~#>|\\-]+/g, '');
}

/** O trecho está mesmo neste texto? Um trecho sem nenhuma letra não está em lugar nenhum. */
export function isQuoted(quote: string, text: string): boolean {
  return /[\p{L}\p{N}]/u.test(quote) && bare(text).includes(bare(quote));
}

/** Um trecho sem o que alguém põe em volta dele ao citá-lo: aspas, pontuação, o número do item e o título da seção. */
function core(quote: string): string {
  const said = quote.split('\n').filter((line) => !/^\s*#{1,6}\s/.test(line)).join('\n');
  return bare(said.trim() === '' ? quote : said).replace(/^[^\p{L}\p{N}]*(\d+[.)])?[^\p{L}\p{N}]*|[^\p{L}\p{N}]+$/gu, '');
}

/**
 * As que o revisor aponta e o plano ainda não trazia como não seguidas: a mesma regra não conta duas vezes. É a mesma só se
 * tudo o que ele cita já estava no trecho do plano: o que ele cita a mais pode ser outra regra.
 */
export function newRules(reviewed: readonly ReviewedRule[], planned: readonly PlanRule[]): ReviewedRule[] {
  const known = planned.filter(({ broken }) => broken !== '');
  return reviewed.filter((rule) => core(rule.text) === '' || !known.some(({ text, at }) => at === rule.at && core(text).includes(core(rule.text))));
}

/** As que podem voltar ao planejador: estão mesmo escritas no repositório, e o revisor disse onde a mudança não as segue. */
export function returnable(rules: readonly ReviewedRule[]): ReviewedRule[] {
  return rules.filter(({ where, unfound }) => unfound !== true && where.trim() !== '');
}

/** O que o planejador lê de cada uma que voltou. */
export function returnedLines(rules: readonly ReviewedRule[]): string[] {
  return rules.map(({ text, at, where, why }) => `regra do repositório não seguida: ${shorten(text)} (${oneLine(at)}), em ${shorten(where, 200)}: ${shorten(why)}`);
}

type Reviewed = { rules?: ReviewedRule[]; unread?: string[]; returned?: true };

/** O que ficou de fora, pelo que o plano e a última revisão dizem. Sem `review`, ninguém conferiu. `ended`: a mudança já foi entregue, ou está sendo. */
export function reportRules(planned: readonly PlanRule[], review: Reviewed | undefined, ended: boolean): RuleReport {
  const unmet: UnmetRule[] = planned.filter(({ broken }) => broken !== '').map(({ broken, ...rule }) => ({ ...rule, why: broken, by: 'planner' as const }));
  for (const { where, ...rule } of newRules(review?.rules ?? [], planned)) {
    unmet.push({ ...rule, ...(where.trim() === '' ? {} : { where }), by: 'reviewer', ...(ended && review!.returned === true && where.trim() !== '' && rule.unfound !== true ? { unseen: true as const } : {}) });
  }
  return { unmet, unread: review?.unread ?? [], unchecked: review === undefined && planned.length > 0 };
}

/** Uma linha para cada coisa. `quote` escreve o que não é do Ovenbird. */
export function ruleReportLines({ unmet, unread, unchecked }: RuleReport, quote: (text: string) => string): string[] {
  return [
    ...unmet.map(({ text, at, where, why, by, unfound, unseen }) => (
      `regra não seguida: ${quote(text)} (${quote(at)})${where === undefined ? '' : `, em ${quote(where)}`}: ${quote(why)}, disse o ${by === 'planner' ? 'planejador' : 'revisor'}`
      + `${unfound === true ? `; não achei este trecho em ${quote(at)}` : ''}${unseen === true ? '; ninguém conferiu depois do ajuste' : ''}`
    )),
    ...unread.map((file) => `regras de ${quote(file)}: a diferença era grande demais, e ninguém conferiu`),
    ...(unchecked ? ['regras: ninguém conferiu se a mudança as segue'] : []),
  ];
}

const MAX_SHOWN = 300;
const notFound = ({ at, unfound }: { at: string; unfound?: true }): string => (unfound === true ? `; não achei este trecho em ${oneLine(at)}` : '');

/** As linhas do `status` para as regras do plano. */
export function planRuleLines(rules: readonly PlanRule[]): string[] {
  return ['regras que valem para esta mudança:', ...rules.map((rule) => (
    `- \`${shorten(rule.text, MAX_SHOWN)}\` (${oneLine(rule.at)})${rule.broken === '' ? '' : `: não seguida: ${shorten(rule.broken, MAX_SHOWN)}`}${notFound(rule)}`
  ))];
}
