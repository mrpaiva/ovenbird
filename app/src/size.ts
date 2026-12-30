/** Abaixo disso, a pessoa não consegue diminuir. */
export const MINIMUM = { minWidth: 960, minHeight: 600 };

type Size = { width: number; height: number };

/** 1440 × 900, ou o tamanho da tela se ela for menor. */
export function initialSize(screen: Size): Size {
  return { width: Math.min(1440, screen.width), height: Math.min(900, screen.height) };
}
