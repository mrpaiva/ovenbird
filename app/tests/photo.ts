// Tira as fotos da janela que o README mostra e as grava em docs/imagens/: escreve execuções de exemplo numa pasta pessoal
// temporária, abre a janela de verdade e guarda o que ela desenha. Nada aqui lê as execuções da pessoa. Uso: npm run photo
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ELECTRON } from '../src/start.ts';
import { runsOf } from './runs.ts';

const APP = path.join(import.meta.dirname, '..');
const FLOW = JSON.parse(fs.readFileSync(path.join(APP, '../examples/entrega/flow/flow.json'), 'utf8')) as object;
const MINUTE = 60_000;
const NOW = Date.now();

/** Cada evento diz há quantos minutos aconteceu. */
type Past = { ago: number; type: string; [field: string]: unknown };

const started = (ago: number, step: string, visit = 1): Past => ({ ago, type: 'step_started', step, visit, interrupted: false, ...(step === 'prove' ? { tree: `t${visit}` } : {}) });
const finished = (ago: number, step: string, verdict: string, more: object = {}): Past => ({ ago, type: 'step_finished', step, verdict, ...more });
const spent = (usd: number, seconds: number): object => ({ usage: { usd, seconds, models: ['claude-opus-5-6'] } });
/** O que se esperava e o que veio num caso que falha, e o que veio num que passa. */
type Results = { expected: string; observed: string; right: string };
/** `x` falha, e qualquer outra letra passa. */
const cases = (marks: string, { expected, observed, right }: Results = { expected: '0', observed: '15', right: '0' }): object[] =>
  [...marks].map((mark, i) => ({ case: `case-${i + 1}`, ...(mark === 'x' ? { outcome: 'failed', why: 'different', expected, observed } : { outcome: 'passed', observed: right }) }));

/** Do começo até a prova no código de hoje. */
function proofReady(ago: number, marks: string, usd: number, seen?: Results): Past[] {
  return [
    started(ago, 'write_proof'),
    finished(ago - 1, 'write_proof', 'proof_ready', { data: { proof: { number: 1, programs: {}, unwritten: [], changed: [], replaced: {} } }, ...spent(usd, 60) }),
    started(ago - 1, 'prove_old'),
    finished(ago - 1, 'prove_old', 'ready', { data: { side: 'old', proof: 1, cases: cases(marks, seen) } }),
  ];
}

/** Uma tentativa inteira, do plano à prova dela, em 2 minutos. */
function attempt(ago: number, visit: number, marks: string, usd: number, seen?: Results): Past[] {
  const verdict = marks.includes('x') ? 'failed' : 'passed';
  return [
    started(ago, 'plan', visit),
    finished(ago - 1, 'plan', 'planned', spent(usd / 2, 60)),
    started(ago - 1, 'implement', visit),
    finished(ago - 2, 'implement', 'done', spent(usd / 2, 60)),
    started(ago - 2, 'prove', visit),
    finished(ago - 2, 'prove', verdict, { data: { side: 'new', proof: 1, cases: cases(marks, seen), checks: [] } }),
  ];
}

const delivered = (ago: number, usd: number): Past[] => [
  started(ago, 'review'),
  finished(ago - 2, 'review', 'clean', { data: { review: { number: 1, findings: [], notes: [], rules: [] } }, ...spent(usd, 120) }),
  started(ago - 2, 'deliver'),
  finished(ago - 2, 'deliver', 'done'),
  { ago: ago - 2, type: 'ended', state: 'delivered', changes: 'saved' },
];
const accepted = (ago: number): Past => ({ ago, type: 'reviewed', result: 'accepted', text: '', compared: { files: [] } });

type Example = { id: string; project: string; title: string; events: Past[]; holds?: 'agent' | 'proof'; approves?: number; written?: Written; limits?: object };
/** O ticket escrito por inteiro, para a foto do painel: `cases` traz o nome, a ação e o resultado de cada caso, na ordem da prova. */
type Written = { problem: string; cases: [string, string, string][]; outside: string };
const BASELINE = { type: 'baseline', checks: [], evidence: 'x' };

/** Os mesmos projetos e pedidos dos desenhos da janela. */
const EXAMPLES: Example[] = [
  { id: 'k3x9ab', project: 'loja', title: 'Mostrar quanto falta para o frete grátis', events: [{ ago: 1, type: 'queued', step: 'write_proof', slot: 'agent' }], holds: 'agent' },
  { id: 't7m2qd', project: 'loja', title: 'Achar “café” digitando “cafe”', events: [started(2, 'write_proof')], holds: 'agent' },
  { id: 'p20xza', project: 'loja', title: 'Foto do produto não abre no celular', events: [...proofReady(6, 'x.', 0.22), started(5, 'plan')], holds: 'agent' },
  {
    id: 'h5w8rn', project: 'agenda', title: 'Lembrete chega uma hora antes', holds: 'agent',
    events: [...proofReady(5, 'xx.', 0.12), started(4, 'plan'), finished(2, 'plan', 'planned', spent(0.06, 120)), started(2, 'implement')],
  },
  {
    id: 'c4j6vy', project: 'loja', title: 'Botão some no tema escuro', holds: 'proof',
    written: {
      problem: 'No tema escuro, o botão de comprar fica da cor do fundo, e quem compra à noite não o acha.',
      cases: [['contraste', 'abrir o produto no tema escuro e medir o contraste do botão', 'ao menos 4,5'], ['tema-claro', 'abrir o produto no tema claro', 'igual']],
      outside: 'As cores dos outros botões.',
    },
    events: [...proofReady(8, 'x.', 0.09, { expected: '4,5', observed: '1,1', right: 'igual' }), ...attempt(7, 1, 'x.', 0.17, { expected: '4,5', observed: '4,1', right: 'igual' }), started(5, 'plan', 2),
      finished(3, 'plan', 'planned', spent(0.08, 120)), started(3, 'implement', 2), finished(1, 'implement', 'done', spent(0.07, 120)), started(1, 'prove', 2)],
  },
  {
    id: 'z8f3ke', project: 'loja', title: 'Juntar canecas iguais no carrinho',
    written: {
      problem: 'Quem põe a mesma caneca duas vezes no carrinho passa a ver uma linha só, com a quantidade somada.',
      cases: [['duas-iguais', 'pôr duas canecas azuis no carrinho', '1 linha, com 2 canecas'], ['uma-so', 'pôr uma caneca no carrinho', '1 linha, com 1 caneca']],
      outside: 'Juntar produtos diferentes num kit.',
    },
    events: [...proofReady(22, 'x.', 0.1, { expected: '1 linha, com 2 canecas', observed: '2 linhas', right: '1 linha, com 1 caneca' }), started(20, 'plan'), finished(17, 'plan', 'product_question', { summary: 'Caneca azul e caneca verde: uma linha ou duas?', ...spent(0.09, 180) }),
      { ago: 17, type: 'asked', step: 'ask_work', question: 'Como seguir?', options: ['continue', 'cancel'] }],
  },
  {
    id: 'n4s8tc', project: 'loja', title: 'Avisar quando o produto volta', limits: { usd: 2, minutes: 30 },
    written: {
      problem: 'Quem achou o produto esgotado deixa o e-mail e passa a receber um aviso quando ele volta.',
      cases: [['volta-ao-estoque', 'pôr 3 canecas no estoque, com 1 pedido de aviso', '1 aviso enviado'], ['sem-pedido', 'pôr 3 canecas no estoque, sem pedido de aviso', 'nenhum aviso']],
      outside: 'Avisar pelo celular.',
    },
    events: [...proofReady(44, 'x.', 0.3, { expected: '1 aviso enviado', observed: 'nenhum aviso', right: 'nenhum aviso' }), started(42, 'plan'), finished(36, 'plan', 'planned', spent(0.32, 360)), started(36, 'implement'),
      { ago: 13, type: 'paused', step: 'implement', reason: 'time_limit', detail: 'o tempo chegou ao limite no meio do passo', ...spent(0.5, 1380) }],
  },
  {
    id: 'm1d7us', project: 'agenda', title: 'Repetir um evento toda semana', approves: 4,
    written: {
      problem: 'O evento passa a se repetir no mesmo dia da semana, até a data escolhida.',
      cases: [['toda-terca', 'repetir toda terça, até 19 de janeiro', '3 eventos: dias 5, 12 e 19'], ['virada-do-ano', 'começar na terça, 29 de dezembro', 'o próximo cai em 5 de janeiro'], ['apagar-um', 'apagar só o do dia 12', 'os dias 5 e 19 continuam'], ['sem-repeticao', 'criar um evento sem repetição', '1 evento, como hoje']],
      outside: 'Repetir a cada duas semanas ou todo mês.',
    },
    events: [{ ago: 2, type: 'asked', step: 'approve', question: 'Aprova o ticket e o roteiro?', options: ['approved', 'cancel'] }],
  },
  { id: 'b9q4lt', project: 'loja', title: 'Exportar pedidos em CSV', events: [...proofReady(40, 'x..', 0.2), ...attempt(38, 1, '...', 0.39), ...delivered(36, 0.3)] },
  {
    id: 'x2n5go', project: 'loja', title: 'Cupom vencido ainda vale',
    events: [...proofReady(74, 'x..', 0.2), ...attempt(72, 1, '.x.', 0.25), ...attempt(69, 2, '..x', 0.22), ...attempt(66, 3, '...', 0.2), ...delivered(63, 0.25), accepted(50)],
  },
  { id: 'r6y1wp', project: 'blog', title: 'Data do post em português', events: [...proofReady(100, 'x.', 0.06), ...attempt(98, 1, '..', 0.12), ...delivered(96, 0.1), accepted(90)] },
];

const TICKET_CASES = (count: number): string => Array.from({ length: count }, (_, i) =>
  `### case-${i + 1}\n\n- criterion: 1\n- level: api\n- action: chamar \`repetir(${i + 1})\`\n- expected: devolve \`${i + 1}\`\n`).join('\n');
/** O ticket de `written`, com as seções que o painel mostra. */
const whole = (title: string, { problem, cases, outside }: Written): string =>
  `# ${title}\n\n**Kind**: fix\n\n## Problem\n\n${problem}\n\n## Cases\n\n${cases.map(([name, action, expected]) => `### ${name}\n\n- criterion: 1\n- level: command\n- action: ${action}\n- expected: ${expected}\n`).join('\n')}\n## Out of scope\n\n${outside}\n`;
const ticket = (title: string, count: number): string =>
  `# ${title}\n\n**Kind**: feature\n\n## Problem\n\nExemplo.\n\n## Criteria\n\n### S1: Exemplo (P1)\n\n**Acceptance Criteria**\n\n1. WHEN pedido THEN the system SHALL responder\n\n## Cases\n\n${TICKET_CASES(count)}`;

const holders: ChildProcess[] = [];
/** Prende o arquivo, como o condutor faz com a trava e com a vaga dele. */
function hold(file: string): void {
  fs.writeFileSync(file, '');
  holders.push(spawn('flock', [file, 'sleep', '120'], { stdio: 'ignore', detached: true }));
}

function write(home: string, { id, project, title, events, holds, approves = 0, written, limits }: Example, index: number): void {
  const dir = path.join(runsOf(home), id);
  fs.mkdirSync(path.join(dir, 'flow'), { recursive: true });
  // Só num ticket com versão o painel mostra o que cada prova viu.
  const isVersioned = approves > 0 || written !== undefined;
  const text = written === undefined ? ticket(title, approves) : whole(title, written);
  fs.writeFileSync(path.join(dir, 'ticket.md'), text);
  fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify({ version: 1, name: project, repository: `/exemplo/${project}`, flow: 'flow.json' }));
  fs.writeFileSync(path.join(dir, 'flow/flow.json'), JSON.stringify(isVersioned ? FLOW : { ...FLOW, start: 'write_proof' }));
  if (limits !== undefined) {
    const { roles } = JSON.parse(fs.readFileSync(path.join(APP, '../examples/entrega/claude.json'), 'utf8')) as { roles: object };
    fs.writeFileSync(path.join(dir, 'runtime.json'), JSON.stringify({ version: 1, roles, limits }));
  }
  const first = events[0]!.ago;
  const approved: Past[] = written === undefined || approves > 0 ? [] : [{ ago: first, type: 'asked', step: 'approve', question: 'q', options: ['approved'] }, { ago: first, type: 'answered', step: 'approve', verdict: 'approved', text: '' }];
  const version = isVersioned ? { ticket: { version: 1, sha256: createHash('sha256').update(text).digest('hex'), found: {}, source: 'ticket.md' } } : {};
  const all: Past[] = [{ ago: first, type: 'run_created', project, flow: 'com-entrega', ...version }, ...approved, ...(approves > 0 ? [] : [{ ago: first, ...BASELINE }]), ...events];
  /** Os eventos chamam os casos de `case-1`, `case-2`; num ticket escrito por inteiro, cada um tem o nome dele. */
  const named = (line: string): string => line.replace(/"case-(\d+)"/g, (name, n) => (written === undefined ? name : JSON.stringify(written.cases[Number(n) - 1]![0])));
  // Meio minuto a mais, para um tempo não cair na virada do minuto enquanto a janela abre.
  fs.writeFileSync(path.join(dir, 'events.jsonl'), all.map(({ ago, ...event }, i) =>
    named(`${JSON.stringify({ v: 1, seq: i + 1, at: new Date(NOW - (ago + 0.3) * MINUTE).toISOString(), ...event })}\n`)).join(''));
  if (holds === undefined) return void fs.writeFileSync(path.join(dir, 'lock'), '');
  hold(path.join(dir, 'lock'));
  const slots = path.join(runsOf(home), '../slots', holds);
  fs.mkdirSync(slots, { recursive: true });
  // Quem espera chegou por último.
  hold(path.join(slots, `${String(index === 0 ? 99 : index).padStart(9, '0')}-${id}`));
}

for (const program of ['flock', 'xvfb-run']) {
  if (spawnSync('sh', ['-c', `command -v ${program}`]).status === 0) continue;
  console.error(`falta o ${program}`);
  process.exit(1);
}
const other = process.env.OVENBIRD_APP_ELECTRON;
const electron = other === undefined ? ELECTRON : path.resolve(other);
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ovenbird-foto-'));

function kill({ pid }: ChildProcess): void {
  try {
    process.kill(-pid!, 'SIGTERM');
  } catch { /* Já terminou. */ }
}

let screen: ChildProcess | undefined;
// Sem isto, um Ctrl+C deixaria para trás a pasta e quem segura as travas. A janela termina, e a limpeza é a de sempre.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => screen !== undefined && kill(screen));
try {
  EXAMPLES.forEach((example, i) => write(home, example, i));
  const { WAYLAND_DISPLAY: _, XDG_CONFIG_HOME: __, XDG_STATE_HOME: ___, ...env } = process.env;
  screen = spawn('xvfb-run', ['-a', '-s', '-screen 0 2880x1800x24', process.execPath, path.join(import.meta.dirname, 'open.ts'), electron, path.join(import.meta.dirname, 'probe-photo.cjs')], {
    env: { ...env, HOME: home, XDG_SESSION_TYPE: 'x11', DBUS_SESSION_BUS_ADDRESS: 'disabled:', PROBE_OUT: path.join(APP, '../docs/imagens') }, stdio: ['ignore', 'inherit', 'inherit'], detached: true,
  });
  const late = setTimeout(() => {
    console.error('a janela não terminou em 60 s');
    kill(screen!);
  }, 60_000);
  const [code] = await once(screen, 'close') as [number | null];
  clearTimeout(late);
  process.exitCode = code ?? 1;
} finally {
  holders.forEach(kill);
  fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
