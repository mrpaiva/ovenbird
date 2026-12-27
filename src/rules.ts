import { oneLine } from './errors.ts';
import { shorten } from './proof.ts';

/** Uma regra do repositório que o planejador diz valer para a mudança. `broken` é o motivo de ela não ser seguida. */
export type PlanRule = { text: string; at: string; broken: string; unfound?: true };

/** O nome do arquivo que um agente cita, a partir da raiz: ele o vê em `/work`, e pode dizer também a linha ou a seção. */
export function citedFile(at: string): string {
  return at.trim().replace(/^`|`$/g, '').replace(/^\/work\//, '').replace(/^\.\//, '').replace(/(:\d+(-\d+)?|#\S*)$/, '');
}

/** O que sobra de um texto sem o que muda quando alguém o copia: espaço, quebra de linha e marca de Markdown. */
function bare(text: string): string {
  return text.normalize('NFC').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[\s*_`~#>|\\-]+/g, '');
}

/** O trecho está mesmo neste texto? Um trecho sem nenhuma letra não está em lugar nenhum. */
export function isQuoted(quote: string, text: string): boolean {
  return /[\p{L}\p{N}]/u.test(quote) && bare(text).includes(bare(quote));
}

const MAX_SHOWN = 300;
const notFound = ({ at, unfound }: { at: string; unfound?: true }): string => (unfound === true ? `; não achei este trecho em ${oneLine(at)}` : '');

/** As linhas do `status` para as regras do plano. */
export function planRuleLines(rules: readonly PlanRule[]): string[] {
  return ['regras que valem para esta mudança:', ...rules.map((rule) => (
    `- \`${shorten(rule.text, MAX_SHOWN)}\` (${oneLine(rule.at)})${rule.broken === '' ? '' : `: não seguida: ${shorten(rule.broken, MAX_SHOWN)}`}${notFound(rule)}`
  ))];
}
