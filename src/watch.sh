#!/bin/sh
# Vigia: abre o condutor e percebe quando ele morre sem conseguir avisar.
# Uso: watch.sh <comando do condutor...>, com a trava no descritor 3.
"$@" &
conductor=$!
# A trava pertence ao condutor. Se o vigia a segurasse, a execução pareceria viva depois da queda.
exec 3>&-
wait "$conductor"
[ $? -eq 0 ] && exit 0
# O condutor morreu. Se ele caiu enquanto o bwrap ainda se preparava, algo do passo pode ter sobrado
# neste mesmo grupo de processos; encerra o grupo inteiro, inclusive este vigia.
kill -KILL 0
