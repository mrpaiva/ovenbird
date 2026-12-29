import fs from 'node:fs';

const { DraftWorld } = await import('/work/tests/drafts.ts');
const world = new DraftWorld({ after() {} });
// A caixa não abre outra: este bwrap só responde às conferências do começo, e o modelo nunca roda.
fs.writeFileSync(world.path('bin/bwrap'), `#!/bin/sh
case "$*" in
*--version*) echo '2.1.358 (Claude Code)' ;;
*'auth status'*) echo '{"loggedIn":true,"authMethod":"claude.ai"}' ;;
*) echo 'conferido: ' ;;
esac
`, { mode: 0o755 });
// Uma pasta com o nome do arquivo que seria gravado: a gravação falha.
fs.mkdirSync(world.ticket('25.preparo.json.novo'), { recursive: true });
const { err } = world.cli('ticket', 'loja', '25');
fs.writeFileSync('/out/observed', /EISDIR/.test(err) ? 'disse que não gravou' : 'não disse nada da gravação');
