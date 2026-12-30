import fs from 'node:fs';
import path from 'node:path';

export type FileRun = { file: string; tests: number; skipped: number; seconds: number };

/** O que impede de dizer que as partes, juntas, rodaram a suíte inteira. Vazio quando nada impede. */
export function problems(files: readonly string[], runs: readonly FileRun[]): string[] {
  const times = (file: string): number => runs.filter((run) => run.file === file).length;
  return [
    ...files.filter((file) => times(file) === 0).map((file) => `não rodou em nenhuma parte: ${file}`),
    ...files.filter((file) => times(file) > 1).map((file) => `rodou em ${times(file)} partes: ${file}`),
    ...runs.filter(({ file }) => !files.includes(file)).map(({ file }) => `rodou, mas não está em tests/: ${file}`),
    ...runs.filter(({ tests }) => tests === 0).map(({ file }) => `rodou sem nenhum teste: ${file}`),
  ];
}

if (import.meta.main) {
  const { RESULTADO: result, SABOTAGENS: sabotages, JANELA: app, PARTES: outputs } = process.env;
  if (result === undefined || sabotages === undefined || app === undefined || outputs === undefined) throw new Error('faltam as variáveis RESULTADO, SABOTAGENS, JANELA e PARTES, que o CI preenche');
  const parts = Object.entries(JSON.parse(outputs) as Record<string, string>).sort(([a], [b]) => a.localeCompare(b))
    .map(([name, text]) => ({ name, runs: text === '' ? [] : JSON.parse(text) as FileRun[] }));
  const sum = (runs: FileRun[], key: 'tests' | 'skipped' | 'seconds'): number => runs.reduce((total, run) => total + run[key], 0);
  for (const { name, runs } of parts) {
    console.log(`${name}: ${runs.length} arquivos, ${sum(runs, 'tests')} testes, ${sum(runs, 'seconds')} s somados`);
  }
  const all = parts.flatMap(({ runs }) => runs);
  const files = fs.readdirSync(path.join(import.meta.dirname, '..')).filter((name) => name.endsWith('.test.ts'));
  console.log(`total: ${all.length} de ${files.length} arquivos, ${sum(all, 'tests')} testes, ${sum(all, 'skipped')} pulados`);
  const found = problems(files, all);
  if (app !== 'success') found.unshift(`a janela não passou: ${app}`);
  if (sabotages !== 'success') found.unshift(`as sabotagens não passaram: ${sabotages}`);
  if (result !== 'success') found.unshift(`alguma parte não passou: ${result}`);
  for (const problem of found) console.error(problem);
  if (found.length > 0) process.exitCode = 1;
}
