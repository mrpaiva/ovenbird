import fs from 'node:fs';
import path from 'node:path';

// O PR 3 aparece durante o envio, e o `gh` falha ao abrir outro.
const write = fs.writeFileSync;
fs.writeFileSync = (file, text, ...rest) => {
  if (!String(file).endsWith('hooks/post-receive')) return write(file, text, ...rest);
  const home = path.join(path.dirname(String(file)), '../../../..');
  const now = JSON.parse(fs.readFileSync(path.join(home, 'gh.json'), 'utf8'));
  const pull = { repo: 'dono/loja', head: 'fix/frete-gratis-abc123', baseRefName: 'main', title: 'x', body: '', url: 'https://github.com/dono/loja/pull/3', isCrossRepository: false };
  write(path.join(home, 'depois.json'), JSON.stringify({ ...now, pulls: [pull] }));
  return write(file, String(text).replace(/exit 0\n$/, `cp '${home}/depois.json' '${home}/gh.json'\nexit 0\n`), ...rest);
};
const { countNotices, publish, record } = await import('../publicar.mjs');
const { lines } = await publish({ broken: true });
record(lines.at(-1) === 'PR: https://github.com/dono/loja/pull/3' ? String(countNotices(lines)) : lines.join('\n'));
