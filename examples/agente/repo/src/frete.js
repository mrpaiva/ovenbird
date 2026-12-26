/** Valor do frete, em reais, para uma compra. */
export function frete(compra) {
  return compra > 100 ? 0 : 15;
}
