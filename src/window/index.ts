/** A porta do módulo `window`: só o que os outros módulos usam. */
export {
  type PanelCancel, type PanelCell, type PanelProblem, type PanelProof, type PanelResume, type PanelStep, type PanelStop, type PanelTerminal,
  type PanelTicket, type PanelUsage, type RunPanel,
} from './panel.ts';
export { runFeed } from './run-feed.ts';
export { runOrder } from './run-order.ts';
