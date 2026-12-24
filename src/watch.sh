#!/bin/sh
# Vigia: abre o condutor e percebe quando ele morre sem conseguir avisar.
# Uso: watch.sh <node> <pasta da execução>, com a trava no descritor 3.
here=${0%/*}
"$1" "$here/conductor.ts" "$2" &
conductor=$!
# A trava pertence ao condutor. Se o vigia a segurasse, a execução pareceria viva depois da queda.
exec 3>&-
wait "$conductor"
[ $? -eq 0 ] && exit 0
"$1" "$here/after-crash.ts" "$2" >/dev/null 2>&1
# Nada do passo pode ficar neste grupo de processos. Encerra o grupo inteiro, inclusive este vigia.
kill -KILL 0
