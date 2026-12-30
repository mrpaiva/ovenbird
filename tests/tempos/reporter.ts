import fs from 'node:fs';
import path from 'node:path';
import type { TestEvent } from 'node:test/reporters';

/** Um teste que terminou. `ms` é inteiro, arredondado para cima, ou `null` no pulado. `inside` é o que fica dentro de outro ou de um grupo. */
export type Timed = { file: string; name: string; ms: number | null; inside?: true };
/** Por que cada teste lento precisa demorar: arquivo, nome e motivo. */
export type Reasons = Record<string, Record<string, string>>;

const GOAL_MS = 2000;
const SLOW_MS = 5000;
const REASONS = 'tests/tempos/motivos.json';

/** O teste que o evento conta, ou nada, quando ele é de um grupo ou do arquivo inteiro. */
export function timed({ type, data }: TestEvent): Timed | undefined {
  if (type !== 'test:pass' && type !== 'test:fail') return undefined;
  if (data.details.type === 'suite') return undefined;
  const file = data.file ?? '';
  // Um arquivo sem teste, ou que quebra ao ser importado, vem como um teste com o caminho dele no nome.
  if (path.resolve(data.name) === file) return undefined;
  const ms = data.skip === undefined ? Math.ceil(data.details.duration_ms) : null;
  return { file: path.basename(file), name: data.name, ms, ...(data.nesting > 0 ? { inside: true } : {}) };
}

/** O resumo que a pessoa lê, uma linha por item. `unread` diz por que os motivos não foram lidos. */
export function summary(tests: readonly Timed[], reasons: Reasons, part?: string, unread?: string): string[] {
  const ran = tests.flatMap(({ ms, ...test }) => (ms === null ? [] : [{ ...test, ms }]));
  const slow = ran.filter(({ ms }) => ms > SLOW_MS).sort((a, b) => b.ms - a.ms);
  const good = ran.filter(({ ms }) => ms <= GOAL_MS).length;
  const lines = [
    `Tempo dos testes${part ? `, parte ${part}` : ''}: meta de 2 s, aviso acima de 5 s. O aviso não reprova o CI.`,
    `${slow.length} acima de 5 s, ${ran.length - slow.length - good} entre 2 e 5 s, ${good} até 2 s, ${tests.length - ran.length} pulados`,
    ...(unread === undefined ? [] : [`não li ${REASONS}: ${unread}`]),
    ...slow.flatMap(({ file, name, ms }) => {
      const reason = reasonOf(reasons, file, name);
      return [`${seconds(ms)} s  ${file}: ${name}`, `        ${reason === '' ? 'sem motivo escrito' : `motivo: ${reason}`}`];
    }),
    ...unsafe(tests).map((test) => `o rápido pode deixar de fora sem contar: ${test}`),
  ];
  return lines.map((line) => line.replace(/\r\n|\r|\n/g, ' '));
}

/** Os motivos de um texto JSON. Recusa o que não tem o formato de `Reasons`. */
export function readReasons(text: string): Reasons {
  const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null && !Array.isArray(value);
  const value: unknown = JSON.parse(text);
  if (!isObject(value)) throw new Error('esperava um objeto com os arquivos de teste');
  for (const [file, names] of Object.entries(value)) {
    if (!isObject(names)) throw new Error(`em ${file}, esperava um objeto com os nomes dos testes`);
    for (const [name, reason] of Object.entries(names)) {
      if (typeof reason !== 'string') throw new Error(`em ${file}, o motivo de "${name}" não é um texto`);
    }
  }
  return value as Reasons;
}

function reasonOf(reasons: Reasons, file: string, name: string): string {
  // Um teste pode se chamar `constructor`: só vale o que está escrito no arquivo.
  const names = reasons[file] ?? {};
  return Object.hasOwn(names, name) ? names[name]!.trim() : '';
}

/** Décimos de segundo, para cima: 5.001 ms não pode aparecer como 5,0. */
function seconds(ms: number): string {
  return (Math.ceil(ms / 100) / 10).toFixed(1).replace('.', ',');
}

/** Os testes que o filtro por nome do Node pode tirar junto com outro: nome repetido no arquivo, ou teste dentro de outro. */
function unsafe(tests: readonly Timed[]): string[] {
  const seen = new Set<string>();
  const found = new Set<string>();
  for (const { file, name, inside } of tests) {
    const test = `${file}: ${name}`;
    if (inside || seen.has(test)) found.add(test);
    seen.add(test);
  }
  return [...found];
}

function because(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  return (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'o arquivo não existe' : error.message;
}

/** O tempo de cada teste no registro do CI e o resumo da parte, no registro e na página da rodada. Um erro que saísse daqui reprovaria a parte, então o de ler os motivos e o de escrever a página viram texto. */
export default async function* (events: AsyncIterable<TestEvent>): AsyncGenerator<string> {
  const tests: Timed[] = [];
  for await (const event of events) {
    const test = timed(event);
    if (test !== undefined) tests.push(test);
  }
  for (const test of tests) yield `tempo ${JSON.stringify(test)}\n`;

  let reasons: Reasons = {};
  let unread: string | undefined;
  try {
    reasons = readReasons(fs.readFileSync(path.join(import.meta.dirname, 'motivos.json'), 'utf8'));
  } catch (error) {
    unread = because(error);
  }
  const text = `${summary(tests, reasons, process.env.PARTE, unread).join('\n')}\n`;
  yield text;

  const page = process.env.GITHUB_STEP_SUMMARY;
  if (!page) return;
  try {
    fs.appendFileSync(page, `\`\`\`\n${text}\`\`\`\n`);
  } catch (error) {
    yield `não escrevi o resumo na página: ${because(error)}\n`;
  }
}
