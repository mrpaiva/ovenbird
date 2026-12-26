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

/** Uma pasta dentro de um texto: `/home/ana` não é achada em `/home/ana2`, nem em `/srv/home/ana`. */
export function pathPattern(dir: string): RegExp {
  return new RegExp(`(?<![\\p{L}\\p{N}_.~-])${dir.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')}(?![\\p{L}\\p{N}_-])`, 'gu');
}

export function mentions(text: string, dir: string): boolean {
  return pathPattern(dir).test(text);
}
