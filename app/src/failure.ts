export const NOT_ISOLATED = 'O Linux não deixou isolar a janela, e o Ovenbird não abre sem isso. O conserto está em app/README.md, em Isolamento.';

/** O que dizer quando o Electron termina antes de a janela abrir. `ended` conta como ele terminou, para quando não escreveu erro. */
export function failure(stderr: string, ended: string): string {
  // Depois de um erro fatal, o Chromium lista endereços de memória, que não explicam nada.
  const lines = stderr.split('\n').map((line) => line.trim()).filter((line) => line !== '' && !/^#\d+ 0x/.test(line));
  if (lines.some((line) => /FATAL:.*sandbox/i.test(line))) return NOT_ISOLATED;
  return `A janela não abriu: ${lines.at(-1) ?? ended}`;
}
