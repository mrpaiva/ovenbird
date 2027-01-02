// Um leitor falso, que o teste põe no lugar de `src/board-feed.ts` e, com os arquivos dele começados por `painel-`, no de `src/run-feed.ts`. Faz o que está escrito em `modo`, na pasta dele, e muda junto com o arquivo:
// `vivo` manda um quadro e um sinal de vida por segundo; `calado` fica vivo sem dizer nada; `morre` termina com erro; `versao` manda uma linha de outra versão; `prova`, só no painel, manda uma execução com quatro colunas de prova; `aprova-N`, só no painel, manda uma à espera da aprovação, no evento N; `erro-N`, a mesma com um erro no ticket; `limite-N`, só no painel, manda uma parada por tempo, que se retoma; `presa-N`, uma que só o terminal resolve; `metade-N`, uma nova prova abandonada pela metade. As que se cancelam trazem a confirmação.
// Com um arquivo `duas`, o quadro tem também a execução `bbbbb1`. Anota em `aberturas` a hora em que abriu e quantos outros leitores estavam vivos.
import fs from 'node:fs';
import path from 'node:path';

const [asked] = process.argv.slice(2);
/** O leitor do painel recebe a execução antes de `--follow`. */
const run = asked === '--follow' ? undefined : asked;
const at = (name: string): string => path.join(import.meta.dirname, `${run === undefined ? '' : 'painel-'}${name}`);
const isAlive = (pid: string): boolean => {
  try {
    return process.kill(Number(pid), 0);
  } catch {
    return false;
  }
};
const before = fs.existsSync(at('aberturas')) ? fs.readFileSync(at('aberturas'), 'utf8').trimEnd().split('\n').map((line) => line.split(' ')[0]!) : [];
fs.appendFileSync(at('aberturas'), `${process.pid} ${Date.now()} ${before.filter(isAlive).length}\n`);

const say = (value: object): void => void process.stdout.write(`${JSON.stringify({ v: 1, at: new Date().toISOString(), ...value })}\n`);
let mode = '';
let spoke = 0;
const look = (): void => {
  const now = fs.readFileSync(at('modo'), 'utf8');
  if (now === 'morre') throw new Error('EACCES: sem permissão');
  if (now === 'versao' && mode !== now) say({ v: 2, type: 'board', cards: [], projects: [] });
  if (now === 'prova' && mode !== now) {
    const cells = Array.from({ length: 4 }, () => ({ mark: '✕', text: 'frete cobrado errado' }));
    say({ type: 'run', run, seen: 2, project: 'loja', title: `Ticket ${run}`, chips: [], steps: [], ticket: { cases: [{ id: 'um', action: 'pedir', expected: '0' }] }, proof: { labels: ['Hoje', '1ª', '2ª', '3ª'], rows: [{ id: 'um', expected: '0', cells }] } });
  }
  if (/^(aprova|erro)-/.test(now) && mode !== now) {
    const isBroken = now.startsWith('erro-');
    const seen = Number(now.slice(now.indexOf('-') + 1));
    const options = [{ verdict: 'approved', title: 'Completo', help: 'planeja antes' }, { verdict: 'approved_short', title: 'Curto', help: 'vai direto ao código' }, { verdict: 'change_ticket', title: 'Ler o ticket de novo', help: 'Para mudar o ticket, edite /x/ticket.md e clique aqui.' }];
    const paths = { chosen: 'short', locked: false, line: 'Sugiro o curto: 1 caso.', why: 'O completo planeja antes.' };
    say({ type: 'run', run, seen, project: 'loja', title: `Ticket ${run}`, chips: [], steps: [], heading: 'Aprovar', stop: { question: `Aprova no evento ${seen}?`, act: 'approve', ...(isBroken ? { errors: ['o arquivo mudou'], options: options.slice(2) } : { options, paths }) } });
  }
  if (/^(limite|presa|metade)-/.test(now) && mode !== now) {
    const seen = Number(now.slice(now.indexOf('-') + 1));
    const stop = now.startsWith('presa-')
      ? { act: 'terminal', question: `Presa no evento ${seen}.`, why: 'A outra espera você.', hint: `Para cancelar: ovenbird cancel ${run}` }
      : now.startsWith('metade-')
      ? { act: 'terminal', question: `Metade no evento ${seen}.`, cancel: { title: 'Abandonar a nova prova?', line: 'Volta a valer na branch x.', button: 'Abandonar a nova prova' } }
      : { act: 'resume', question: `O tempo acabou no evento ${seen}. Continuo?`, resume: { label: 'Retomar com mais 30 min', line: 'Retomar continua a mesma conversa.' }, cancel: { title: 'Cancelar esta execução?', line: 'Ela sai do quadro.', points: ['O ticket fica guardado.'], button: 'Cancelar a execução' } };
    say({ type: 'run', run, seen, project: 'loja', title: `Ticket ${run}`, chips: [], steps: [{ name: 'Implementar', kind: 'agent', state: 'you' }], heading: 'Implementar', ...(stop.act === 'resume' ? { intro: 'Parei no limite de tempo.', usage: { minutes: 30, of_minutes: 30, usd: 1.12, of_usd: 2 } } : {}), stop });
  }
  if (/^(aprova|erro|limite|presa|metade)-/.test(now) && Date.now() - spoke >= 1000) {
    say({ type: 'alive' });
    spoke = Date.now();
  }
  if (now === 'vivo') {
    if (spoke === 0 && run !== undefined) say({ type: 'run', run, seen: 1, project: 'loja', title: `Ticket ${run}`, chips: [], steps: [] });
    else if (spoke === 0) say({ type: 'board', cards: [{ run: 'aaaaa1', project: 'k', title: `Leitor ${before.length + 1}`, column: 'code' }, ...(fs.existsSync(at('duas')) ? [{ run: 'bbbbb1', project: 'k', title: 'Outra', column: 'code' }] : [])], projects: [{ key: 'k', name: 'loja', cancelled: 0, old: 0 }] });
    else if (Date.now() - spoke >= 1000) say({ type: 'alive' });
    if (spoke === 0 || Date.now() - spoke >= 1000) spoke = Date.now();
  }
  mode = now;
};
look();
setInterval(look, 20);
process.stdin.resume().on('end', () => process.exit(0));
