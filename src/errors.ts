/** O pedido foi entendido e recusado: saída 1, com um motivo por linha. */
export class Refused extends Error {
  constructor(...reasons: string[]) {
    super(reasons.join('\n'));
  }
}

/** Os argumentos estão errados: saída 2. */
export class BadUsage extends Error {}

/**
 * Texto que veio de fora não pode trazer quebra de linha nem sequência de controle ao terminal.
 * Os caracteres que invertem a direção do texto aparecem pelo código: eles fariam a tela mostrar outra coisa.
 */
export function oneLine(text: string): string {
  return text
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ')
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, (char) => `<U+${char.charCodeAt(0).toString(16).toUpperCase()}>`)
    .trim();
}

/** Uma palavra pronta para colar num comando do terminal. */
export function shellWord(text: string): string {
  return /^[\p{L}\p{N}_./-]+$/u.test(text) ? text : `'${oneLine(text).replaceAll("'", "'\\''")}'`;
}

/**
 * O que pode vir colado antes de um caminho sem fazer parte dele: nada, um sinal, uma opção como `-I`, uma cor do terminal ou
 * um `\n` escrito por extenso.
 */
const BEFORE = '(?<=^|[^\\p{L}\\p{N}_.~-]|(?<![\\p{L}\\p{N}_./~-])--?\\p{L}*|\\[[\\d;]*m|\\\\[nrt])';
const literal = (text: string): string => text.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');

/** Uma pasta dentro de um texto: `/home/ana` não é achada em `/home/ana2`, nem em `/srv/home/ana`. */
export function pathPattern(dir: string): RegExp {
  return new RegExp(`${BEFORE}${literal(dir)}(?![\\p{L}\\p{N}_-])`, 'gu');
}

/** O começo de uma pasta que um corte partiu no meio, logo antes de `mark`. */
export function cutPattern(dir: string, mark: string): RegExp {
  const letters = [...dir].map(literal);
  const start = letters.slice(1).reduceRight((rest, letter) => `(?:${letter}${rest})?`, '');
  return new RegExp(`${BEFORE}${letters[0]}${start}(?=${literal(mark)})`, 'gu');
}

export function mentions(text: string, dir: string): boolean {
  return pathPattern(dir).test(text);
}
