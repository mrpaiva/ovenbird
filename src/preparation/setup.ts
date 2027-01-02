import { isDependency } from '../ticket/index.ts';
import { isRecord, own, type Project, type ProjectCheck } from '../run/index.ts';
import { oneLine, shellWord } from '../system/index.ts';

/** O que o repositório mostra, no commit de onde as execuções vão partir. */
export type Seen = { files: readonly string[]; packageJson?: string; hasModules: boolean };
/** Um valor da configuração, com o que levou a ele. */
type Deduced = { field: string; text: string };
export type Setup = Pick<Project, 'protected' | 'checks'> & { deduced: Deduced[]; warnings: string[] };

const REPORT = '/out/junit.xml';
/** Os nomes de script que costumam conferir tipos. O primeiro que existe vale. */
const TYPES = ['typecheck', 'type-check', 'check-types', 'types', 'tsc'];

/** Onde cada servidor de CI guarda o que roda. O nome de uma pasta vale para tudo dentro dela. */
const CI = [
  /^\.github\/(workflows|actions)(?=\/)/, /^\.(gitlab|circleci|azuredevops|azure-pipelines|buildkite|woodpecker|teamcity)(?=\/)/,
  /^\.?(gitlab-ci|travis|drone|woodpecker|cirrus|appveyor|bitbucket-pipelines|buildspec|cloudbuild|azure-pipelines[^/]*)\.ya?ml$/, /^Jenkinsfile[^/]*$/,
];
/** Quem roda os testes, pelo nome do arquivo em que ele é configurado. */
const TEST_CONFIG = [
  /^(vite|vitest|jest|playwright|cypress|ava|web-test-runner|wdio|karma)[\w.-]*\.(conf|config|workspace)\.([cm]?[jt]s|json)$/,
  /^\.(mocharc|nycrc|c8rc|taprc)(\.\w+)?$/, /^(pytest|tox)\.ini$/, /^conftest\.py$/, /^phpunit\.xml(\.dist)?$/, /\.runsettings$/,
];

/** Os arquivos que o agente não pode mudar: de que o projeto depende, o que o CI roda e como os testes rodam. */
function protect(files: readonly string[]): string[] {
  const found = files.flatMap((file) => {
    const ci = CI.map((pattern) => pattern.exec(file)?.[0]).find((name) => name !== undefined);
    if (ci !== undefined) return [ci];
    const name = file.split('/').at(-1)!;
    return isDependency(file) || TEST_CONFIG.some((pattern) => pattern.test(name)) ? [file] : [];
  });
  // Um padrão não aceita estes caracteres, e `?` vale por qualquer um deles.
  return [...new Set(found)].map((file) => file.replace(/[{}[\]*]|^!/g, '?')).sort();
}

/** As palavras de um comando simples. Nada, se ele precisa de um shell: aí só o `npm` sabe rodá-lo. */
function words(command: string): string[] | undefined {
  const parts = command.trim().match(/(?:"[^"]*"|'[^']*'|[^\s"'])+|["']/g) ?? [];
  const list = parts.map((part) => part.replace(/^(["'])([^"']*)\1$/, '$2'));
  // Aspas no meio de uma palavra, variável antes do comando e o que o shell trocaria: `$X`, `a && b`, `> saída`, `{a,b}`.
  return list.length === 0 || /^\w+=/.test(list[0]!) || list.some((word) => /["'`$\\;&|<>(){}~#]/.test(word)) ? undefined : list;
}

/** O comando dos testes com relatório, quando se sabe pedir um. */
function withReport(command: string): string[] | undefined {
  const list = words(command);
  if (list === undefined || list.some((word) => /^--?(test-)?reporter|^--output-?file/i.test(word) || word === '--watch' || word === '-w' || word === '--ui')) return undefined;
  const start = list[0] === 'npx' ? 1 : 0;
  if (list[start] === 'vitest') {
    const rest = list.slice(start + 1 + (list[start + 1] === 'run' ? 1 : 0));
    if (rest[0] !== undefined && ['watch', 'dev', 'related', 'bench', 'list', 'init'].includes(rest[0])) return undefined;
    // Com `node_modules` só para leitura, o Vitest não consegue gravar a configuração compilada ao lado dele.
    return ['npx', 'vitest', 'run', ...(rest.some((word) => word.startsWith('--configLoader')) ? [] : ['--configLoader', 'runner']), '--reporter=junit', `--outputFile=${REPORT}`, ...rest];
  }
  const at = list.indexOf('--test');
  if (list[0] !== 'node' || at === -1) return undefined;
  return [...list.slice(0, at + 1), '--test-reporter=junit', `--test-reporter-destination=${REPORT}`, ...list.slice(at + 1)];
}

/** O que `npm init` escreve no lugar dos testes. */
const isEmptyTest = (command: string): boolean => /no test specified/.test(command);

function readScripts(text: string): Record<string, string> | undefined {
  try {
    const given: unknown = JSON.parse(text);
    const scripts = isRecord(given) ? given.scripts ?? {} : undefined;
    return isRecord(scripts) ? Object.fromEntries(Object.entries(scripts).filter((entry): entry is [string, string] => typeof entry[1] === 'string')) : undefined;
  } catch {
    return undefined;
  }
}

/** O que faz um programa gravar o conserto. */
const FIXES = /(^|[\s"'])--(fix|write|apply|apply-unsafe)(?![\w-])/;
/** Nestes, `-w` grava, ou fica vigiando e nunca termina. No npm, ele é só a pasta de um pacote. */
const WRITERS = /(^|[\s"'(;&|])(prettier|gofmt|shfmt|tsc)\s([^;&]*\s)?-w(?![\w-])/;
const CHECKS_ONLY = /\s--check(?![\w-])/;
/** Como um script chama outro, com o nome dele no grupo. O npm só aceita o nome depois de `run`. */
const CALLS = [
  /\b(?:npm|pnpm|yarn|bun)\s+(?:-\S+\s+)*(?:run|run-script)\s+(?:-\S+\s+)*["']?([\w:.*-]+)/g, /\b(?:pnpm|yarn|bun)\s+(?:-\S+\s+)*([\w:.-]+)/g,
  /\bnode\s+--run[ =]([\w:.-]+)/g, /\bnpm:([\w:.*-]+)/g,
];
const RUN_MANY = /\b(?:run-s|run-p|npm-run-all)\s([^;&|)]*)/g;

/** Os scripts que este texto chama. Num nome, `*` vale por um trecho entre dois pontos, e `**`, por qualquer coisa. */
function calledIn(text: string, names: readonly string[]): string[] {
  const said = [...CALLS.flatMap((call) => [...text.matchAll(call)].map(([, name]) => name!)), ...[...text.matchAll(RUN_MANY)].flatMap(([, many]) => many!.split(/[\s"']+/))];
  return said.flatMap((name) => {
    if (!name.includes('*')) return names.filter((other) => other === name);
    const pattern = new RegExp(`^${name.split(/(\*+)/).map((part) => (part === '*' ? '[^:]*' : /^\*+$/.test(part) ? '.*' : part.replace(/[.\\^$+?()[\]{}|]/g, '\\$&'))).join('')}$`);
    return names.filter((other) => pattern.test(other));
  });
}

/** O script muda arquivos, ou chama outro que muda? Ele alteraria o código em vez de conferi-lo. O npm roda junto o que vem antes e depois. */
function fixes(scripts: Record<string, string>, name: string): boolean {
  const seen = new Set<string>();
  const left = [name];
  for (let next = left.pop(); next !== undefined; next = left.pop()) {
    if (seen.has(next)) continue;
    seen.add(next);
    for (const text of [`pre${next}`, next, `post${next}`].map((one) => own(scripts, one) ?? '')) {
      if (FIXES.test(text) || (WRITERS.test(text) && !CHECKS_ONLY.test(text))) return true;
      left.push(...calledIn(text, Object.keys(scripts)));
    }
  }
  return false;
}

/** Os testes, os tipos e o lint, pelos scripts do `package.json`. Nenhum deles é executado aqui. */
function readChecks(packageJson: string | undefined): { checks: (ProjectCheck & { why: string })[]; warnings: string[] } {
  const none = (why: string): string => `aviso: ${why}, então nenhum teste do projeto vai rodar; se ele tem testes, escreva o comando em checks`;
  if (packageJson === undefined) return { checks: [], warnings: [none('não há package.json na raiz')] };
  const scripts = readScripts(packageJson);
  if (scripts === undefined) return { checks: [], warnings: [none('não consegui ler o package.json')] };
  const run = (name: string): string[] => (name === 'test' ? ['npm', 'test'] : ['npm', 'run', name]);
  const test = own(scripts, 'test');
  const hooked = ['pretest', 'posttest'].filter((name) => own(scripts, name) !== undefined);
  const checks: (ProjectCheck & { why: string })[] = [];
  const warnings: string[] = [];
  if (test === undefined || isEmptyTest(test)) warnings.push(none('o package.json não tem o script test'));
  else {
    // O que vem antes dos testes só roda pelo npm.
    const command = hooked.length === 0 ? withReport(test) : undefined;
    if (command !== undefined) checks.push({ name: 'testes', command, junit: true, why: 'do script test, com o resultado de cada teste' });
    else checks.push({ name: 'testes', command: run('test'), why: `do script test${hooked.length === 0 ? '' : `, com o ${hooked.join(' e o ')}`}, só pelo código de saída` });
  }
  const types = TYPES.find((name) => own(scripts, name) !== undefined);
  for (const [name, script] of [['tipos', types], ['lint', own(scripts, 'lint') === undefined ? undefined : 'lint']] as const) {
    if (script === undefined) continue;
    if (fixes(scripts, script)) warnings.push(`aviso: o script ${script} muda arquivos em vez de só conferir, então ficou fora de checks`);
    else checks.push({ name, command: run(script), why: `do script ${script}, só pelo código de saída` });
  }
  return { checks, warnings };
}

/** A configuração que o repositório pede, com o motivo de cada coisa. Só decide: quem lê e grava é quem chama. */
export function deduce({ files, packageJson, hasModules }: Seen): Setup {
  const { checks, warnings } = readChecks(packageJson);
  const guarded = protect(files);
  return {
    protected: guarded,
    checks: checks.map(({ why: _, ...check }) => check),
    deduced: [
      ...(hasModules ? [{ field: 'readonly', text: 'node_modules, a pasta que já está instalada' }] : []),
      ...checks.map(({ name, command, why }) => ({ field: 'checks', text: `${name}: ${command.map(shellWord).join(' ')} (${why})` })),
      { field: 'protected', text: guarded.length === 0 ? 'nada: não achei arquivo de dependência, de CI nem de configuração de teste' : guarded.map(oneLine).join(', ') },
    ],
    warnings: [
      ...warnings,
      ...(packageJson !== undefined && !hasModules && checks.length > 0 ? ['aviso: não há node_modules; se os testes dependem dele, instale e escreva a pasta em readonly'] : []),
      'aviso: cada item de checks precisa terminar em 10 minutos, sem rede e sem abrir outra caixa',
    ],
  };
}
