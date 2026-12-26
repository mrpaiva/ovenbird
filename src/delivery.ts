/** O nome da branch da entrega. O título só ajuda a reconhecê-la: sem nenhuma letra comum, fica só a execução. */
export function branchName(run: string, title: string): string {
  const words = title.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const slug = words.replace(/^-/, '').slice(0, 40).replace(/-$/, '');
  return `ovenbird/${run}${slug === '' ? '' : `-${slug}`}`;
}

/** A última linha diz de onde o commit veio, no formato que o git sabe ler. */
export function commitMessage({ title, run }: { title: string; run: string }): string {
  return `${title}\n\nOvenbird-Run: ${run}\n`;
}
