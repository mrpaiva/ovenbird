#!/bin/sh
# Teste da prova com o Claude de verdade: um ticket, do testador ao revisor.
# Gasta do plano de quem está logado, até cerca de US$ 2 a preço de API.
# Uso: testar.sh [pasta]. Sem pasta, usa ~/ovenbird-teste-prova, que não pode existir.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
dir=${1:-$HOME/ovenbird-teste-prova}
ovenbird() { node "$here/../../src/cli.ts" "$@"; }
state() { ovenbird status "$1" --json | sed -n 's/^  "state": "\(.*\)",$/\1/p'; }

[ ! -e "$dir" ] || { echo "a pasta $dir já existe; apague ou passe outra"; exit 2; }
mkdir -p "$dir"
cp -R "$here/repo" "$here/flow" "$here/project.json" "$here/claude.json" "$here/ticket.md" "$dir/"
# O exemplo não traz limite: este é o máximo prometido antes do Enter.
node -e 'const fs = require("node:fs"); const [, file] = process.argv; const runtime = JSON.parse(fs.readFileSync(file, "utf8")); fs.writeFileSync(file, JSON.stringify({ ...runtime, limits: { usd: 2, minutes: 30 } }));' "$dir/claude.json"
git -C "$dir/repo" init -q
git -C "$dir/repo" add .
git -C "$dir/repo" -c user.name=teste -c user.email=teste@example.com -c commit.gpgsign=false -c core.hooksPath=/dev/null commit -q -m 'exemplo'

ovenbird check "$dir/project.json" "$dir/ticket.md"
printf 'O teste vai chamar o Claude, até cerca de US$ 2. Enter para continuar, Ctrl+C para desistir: '
read -r _

id=$(ovenbird run "$dir/project.json" "$dir/ticket.md")
echo "execução $id"
while [ "$(state "$id")" = running ]; do sleep 0.2; done
ovenbird answer "$id" approved
while [ "$(state "$id")" = running ]; do sleep 2; printf .; done
echo
ovenbird status "$id"
if [ "$(state "$id")" != delivered ]; then
  echo "PAROU: a execução não terminou em delivered"
  echo "Para encerrar: node $here/../../src/cli.ts cancel $id"
  exit 1
fi

# O caso do ticket, escrito à mão, no commit de partida e no conserto. O que o agente escreveu roda sem rede e sem a pasta pessoal.
node=$(node -p process.execPath)
frete() {
  bwrap --ro-bind / / --tmpfs "$HOME" --tmpfs /tmp --tmpfs /run --ro-bind "$node" /tmp/node --ro-bind "$1" /tmp/repo \
    --unshare-all --die-with-parent --clearenv --chdir /tmp \
    /tmp/node --input-type=module -e "import { frete } from '/tmp/repo/src/frete.js'; console.log(frete(100))"
}
check=$dir/conferir
git -C "$dir/repo" -c core.hooksPath=/dev/null worktree add -q --detach "$check"
before=$(frete "$check")
git -C "$check" apply "$HOME/.local/state/ovenbird/runs/$id/changes.patch"
after=$(frete "$check")
echo "frete(100) antes da mudança: $before; depois: $after"
[ "$before" = 15 ] && [ "$after" = 0 ] || { echo 'PAROU: a mudança não corrige o defeito'; exit 1; }
echo 'TUDO CERTO'
