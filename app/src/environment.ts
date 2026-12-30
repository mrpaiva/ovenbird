/**
 * O ambiente que o Electron recebe: o da pessoa, menos o que muda o próprio Electron.
 * As variáveis `ELECTRON_*` podem desligar o isolamento ou fazê-lo rodar como Node, `CHROME_DEVEL_SANDBOX` troca o auxiliar
 * de isolamento, e `NODE_OPTIONS` pode abrir uma porta de depuração.
 */
export function cleanEnvironment(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([name]) => !name.startsWith('ELECTRON_') && name !== 'CHROME_DEVEL_SANDBOX' && name !== 'NODE_OPTIONS'));
}
