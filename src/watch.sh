#!/bin/sh
# Vigia: abre o condutor e avisa se ele morrer sem conseguir avisar.
# Uso: watch.sh <título> <aviso> <comando do condutor...>, com a trava no descritor 3.
title=$1
reason=$2
shift 2
"$@" &
conductor=$!
# A trava pertence ao condutor. Se o vigia a segurasse, a execução pareceria viva depois da queda.
exec 3>&-
wait "$conductor"
[ $? -eq 0 ] && exit 0
timeout -k 1 5 notify-send --app-name=Ovenbird --urgency=critical -- "$title" "$reason" >/dev/null 2>&1
# Se o condutor caiu enquanto o bwrap ainda se preparava, algo do passo pode ter sobrado neste mesmo
# grupo de processos. Encerra o grupo inteiro, inclusive este vigia.
kill -KILL 0
