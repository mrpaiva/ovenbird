#!/bin/bash
# Põe o Electron em /opt, onde só o administrador escreve, e instala o perfil que o deixa isolar a janela.
#
#   sudo bash app/instalar-electron.sh            instala; pode rodar de novo
#   sudo bash app/instalar-electron.sh desfazer   tira tudo o que este script pôs
set -euo pipefail
umask 022

VERSION=45.8.2
# A soma que o Electron publica para este arquivo, a mesma do checksums.json do pacote do npm.
SHA256=fac4e412c83c71d4fe78c098aba46486db84e76e7511bce28dfe914ee2c737a3
URL="https://github.com/electron/electron/releases/download/v$VERSION/electron-v$VERSION-linux-x64.zip"

BASE=/opt/ovenbird-electron
TARGET="$BASE/$VERSION"
PROFILE=/etc/apparmor.d/ovenbird-electron
LOADED=/sys/kernel/security/apparmor/profiles

stop() { echo "$1" >&2; exit 1; }

[ "$(id -u)" = 0 ] || stop "Falta ser administrador. Rode: sudo bash app/instalar-electron.sh"
[ "$#" = 0 ] || [ "$*" = desfazer ] || stop "Não conheço \"$*\". Use sem nada, para instalar, ou com: desfazer"

if [ "$*" = desfazer ]; then
  if grep -q '^ovenbird-electron ' "$LOADED"; then apparmor_parser --remove "$PROFILE"; fi
  rm -f "$PROFILE"
  rm -rf "$TARGET"
  if [ -d "$BASE" ]; then rmdir --ignore-fail-on-non-empty "$BASE"; fi
  echo "Pronto: tirei o perfil e $TARGET."
  exit
fi

[ "$(uname -m)" = x86_64 ] || stop "Só sei instalar em x86_64, e esta máquina é $(uname -m)."
for tool in curl unzip sha256sum apparmor_parser; do
  command -v "$tool" > /dev/null || stop "Falta o programa $tool."
done

if [ -d "$TARGET" ]; then
  echo "O Electron $VERSION já está em $TARGET. Só vou pôr o perfil de novo."
else
  mkdir -p "$BASE"
  # Numa pasta que só o administrador alcança: ninguém troca o arquivo entre a conferência e a cópia.
  work=$(mktemp -d "$BASE/.instalando-XXXXXX")
  trap 'rm -rf "$work"' EXIT
  echo "Baixando o Electron $VERSION, 124 MB..."
  curl --fail --location --silent --show-error --output "$work/electron.zip" "$URL"
  echo "$SHA256  $work/electron.zip" | sha256sum --check --quiet || stop "O arquivo baixado não é o que o Electron publicou. Não instalei nada."
  unzip -q "$work/electron.zip" -d "$work/electron"
  chmod -R u=rwX,go=rX "$work/electron"
  # Inteiro ou nada: a pasta da versão só existe depois de completa.
  mv "$work/electron" "$TARGET"
fi

install -m 644 "$(dirname "$0")/apparmor/ovenbird-electron" "$PROFILE"
apparmor_parser --replace "$PROFILE"

[ "$(cat "$TARGET/version")" = "$VERSION" ] || stop "$TARGET não tem o Electron $VERSION. Rode com desfazer e instale de novo."
grep -q '^ovenbird-electron ' "$LOADED" || stop "O perfil não ficou ativo."
echo "Pronto: o Electron $VERSION está em $TARGET, e o perfil está ativo."
