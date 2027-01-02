#!/bin/sh
# Teste com o Claude de verdade: o mesmo ticket duas vezes, a segunda com uma queda no meio.
# Gasta do plano de quem está logado, até cerca de US$ 0,45 por vez a preço de API.
# Uso: testar.sh [pasta]. Sem pasta, usa ~/ovenbird-teste-agente, que não pode existir.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
dir=${1:-$HOME/ovenbird-teste-agente}
ovenbird() { node "$here/../../src/cli.ts" "$@"; }
state() { ovenbird status "$1" --json | sed -n 's/^  "state": "\(.*\)",$/\1/p'; }
wait_end() {
  while [ "$(state "$1")" = running ]; do sleep 2; printf .; done
  echo
}
stop() {
  echo "PAROU: $1"
  ovenbird status "$2"
  echo "Para encerrar: node $here/../../src/cli.ts cancel $2"
  exit 1
}

[ ! -e "$dir" ] || { echo "a pasta $dir já existe; apague ou passe outra"; exit 2; }
mkdir -p "$dir"
cp -R "$here/repo" "$here/flow" "$here/project.json" "$here/claude.json" "$here/ticket.md" "$dir/"
# O exemplo não traz limite: este é o máximo prometido antes do Enter.
node -e 'const fs = require("node:fs"); const [, file] = process.argv; const runtime = JSON.parse(fs.readFileSync(file, "utf8")); fs.writeFileSync(file, JSON.stringify({ ...runtime, limits: { usd: 0.45, minutes: 15 } }));' "$dir/claude.json"
git -C "$dir/repo" init -q
git -C "$dir/repo" add .
git -C "$dir/repo" -c user.name=teste -c user.email=teste@example.com -c commit.gpgsign=false -c core.hooksPath=/dev/null commit -q -m 'exemplo'

ovenbird check "$dir/project.json" "$dir/ticket.md"
printf 'O teste vai chamar o Claude, até cerca de US$ 0,90 somando as duas vezes. Enter para continuar, Ctrl+C para desistir: '
read -r _

# O `node` do PATH pode ser um atalho de um gerenciador de versões, que não funciona fora do lugar.
node=$(node -p process.execPath)
# O que o agente escreveu roda sem rede, sem escrita e sem a pasta pessoal.
frete() {
  bwrap --ro-bind / / --tmpfs "$HOME" --tmpfs /tmp --tmpfs /run --ro-bind "$node" /tmp/node --ro-bind "$1" /tmp/repo \
    --unshare-all --die-with-parent --clearenv --chdir /tmp \
    /tmp/node --input-type=module -e "import { frete } from '/tmp/repo/src/frete.js'; console.log(frete(100))"
}

for round in normal queda; do
  id=$(ovenbird run "$dir/project.json" "$dir/ticket.md")
  echo "== $round: execução $id"
  while [ "$(state "$id")" != waiting ]; do sleep 0.2; done
  ovenbird answer "$id" approved
  if [ "$round" = queda ]; then
    until ovenbird status "$id" --json | grep -q '"role": "implementer"'; do
      [ "$(state "$id")" = running ] || break
      sleep 0.2
    done
    if pkill -9 -f "conductor.ts .*/$id\$"; then
      echo 'condutor morto no meio do implementador; retomando'
      while [ "$(state "$id")" = running ]; do sleep 0.2; done
      sleep 1
      ovenbird resume "$id"
    else
      echo 'AVISO: o implementador terminou antes da queda; a segunda parte não foi testada'
    fi
  fi
  wait_end "$id"
  [ "$(state "$id")" = delivered ] || stop 'a execução não terminou em delivered' "$id"
  ovenbird status "$id"
  patch=$HOME/.local/state/ovenbird/runs/$id/changes.patch
  check=$dir/conferir-$round
  git -C "$dir/repo" -c core.hooksPath=/dev/null worktree add -q --detach "$check"
  before=$(frete "$check")
  git -C "$check" apply "$patch"
  after=$(frete "$check")
  echo "frete(100) antes da mudança: $before; depois: $after"
  [ "$before" = 15 ] && [ "$after" = 0 ] || stop 'a mudança não corrige o defeito' "$id"
done

echo
# O ambiente vazio é o mesmo que o Ovenbird usa: vale o login da pasta pessoal, e nada do terminal.
if env -i HOME="$HOME" PATH="$PATH" claude auth status >/dev/null 2>&1; then echo 'login do Claude: continua valendo'; else echo 'FALHOU: o login do Claude caiu; entre de novo com: claude auth login'; exit 1; fi
echo 'TUDO CERTO'
