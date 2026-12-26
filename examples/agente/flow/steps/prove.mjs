// Prova os casos do ticket no código que o agente deixou. Roda na caixa sem rede, com a cópia em `worktree`.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

const { worktree } = JSON.parse(fs.readFileSync(0, 'utf8'));

/** Cada caso roda num processo próprio: o código do agente não fala no lugar da prova. */
function frete(compra) {
  const code = `import { frete } from ${JSON.stringify(`${worktree}/src/frete.js`)}; process.exitCode = frete(${compra});`;
  return spawnSync('node', ['--input-type=module', '-e', code]).status;
}

const failed = [['case-1', 100, 0], ['case-2', 99.99, 15]].find(([, compra, expected]) => frete(compra) !== expected);
const suite = spawnSync('node', ['--test'], { cwd: worktree, encoding: 'utf8' });
console.error(suite.stdout);

if (failed !== undefined) {
  const [name, compra, expected] = failed;
  reply({ verdict: 'failed', failure: name, summary: `frete(${compra}) devolveu ${frete(compra)}, e o esperado era ${expected}` });
} else if (suite.status !== 0) reply({ verdict: 'failed', failure: 'suite', summary: suite.stdout.slice(-2000) });
else reply({ verdict: 'passed', summary: 'os dois casos e a suíte do projeto passaram' });

function reply(verdict) {
  fs.writeSync(1, JSON.stringify(verdict));
}
