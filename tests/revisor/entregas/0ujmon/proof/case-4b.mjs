import { countOverall, delivery, observe, withHome } from './lib.mjs';

withHome([delivery('aaaaaa', 'loja', 'accepted'), delivery('bbbbbb', 'demo', 'accepted')], (ovenbird) => {
  const lines = ovenbird('stats');
  // Zero só diz algo se o comando leu as duas execuções.
  const read = ['projeto: demo', 'projeto: loja'].every((line) => lines.includes(line));
  observe(read ? countOverall(lines) : `os dois projetos não apareceram: ${lines.join('/')}`);
});
