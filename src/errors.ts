/** O pedido foi entendido e recusado: saída 1, com um motivo por linha. */
export class Refused extends Error {
  constructor(...reasons: string[]) {
    super(reasons.join('\n'));
  }
}

/** Os argumentos estão errados: saída 2. */
export class BadUsage extends Error {}

/** Texto que veio de fora não pode trazer quebra de linha nem sequência de controle ao terminal. */
export function oneLine(text: string): string {
  return text.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').trim();
}
