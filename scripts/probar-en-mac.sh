#!/bin/bash
# Prueba la Botonera instalada en esta Mac y deja un informe en el Escritorio.
# No instala nada: baja las pruebas a una carpeta temporal, que se borra al terminar.
#
#   curl -fsSL https://raw.githubusercontent.com/gbordenabe/botonera/main/scripts/probar-en-mac.sh | bash
#
# BOTONERA_PRUEBAS cambia de dónde baja las pruebas; por ejemplo, file:///carpeta/pruebas.tar.gz
#
# El bash de macOS es el 3.2: si después de $nombre viene un carácter que no es inglés, lo toma como
# parte del nombre y corta. Entre texto va siempre ${nombre}.
set -euo pipefail

REPO=https://github.com/gbordenabe/botonera

fail() {
  echo
  echo "No pude hacer las pruebas. $1"
  exit 1
}

# Todo adentro de una función: así bash lee el archivo entero antes de empezar, aunque llegue por curl.
main() {
  local app=/Applications/Botonera.app
  [ -d "$app" ] || app="$HOME/Applications/Botonera.app"
  [ -d "$app" ] || fail "No encontré Botonera en Aplicaciones. Instalala primero: ${REPO}#en-mac"
  local exe="$app/Contents/MacOS/Botonera"

  if pgrep -xq Botonera; then fail "Cerrá Botonera (Cmd + Q) y volvé a pegar la línea."; fi
  if pgrep -xq Discord; then fail "Cerrá Discord (Cmd + Q) y volvé a pegar la línea: las pruebas mandan sonidos por el cable."; fi
  ELECTRON_RUN_AS_NODE=1 "$exe" -e 0 2>/dev/null \
    || fail "macOS no deja abrir Botonera. Abrila una vez a mano, siguiendo la guía de instalación, y volvé a pegar la línea."

  local version
  version=$(defaults read "$app/Contents/Info" CFBundleShortVersionString)
  FOLDER=$(mktemp -d)
  trap 'rm -rf "$FOLDER"' EXIT
  echo "Bajando las pruebas de Botonera ${version}…"
  curl -fsSL "${BOTONERA_PRUEBAS:-${REPO}/releases/download/v${version}/Botonera-Pruebas-Mac.tar.gz}" | tar -xz -C "$FOLDER" \
    || fail "No pude bajar las pruebas de la versión ${version}. Fijate si hay internet, o instalá la última versión."

  # Se vacía antes de empezar: así nunca se manda por error el informe de otra vez.
  local report="$HOME/Desktop/Botonera-informe.md"
  { : >"$report"; } 2>/dev/null || report="$HOME/Botonera-informe.md"
  { : >"$report"; } 2>/dev/null || fail "No pude escribir el informe en ${report}."

  echo "Si macOS pregunta si la Terminal puede usar el micrófono, aceptá: las pruebas lo necesitan."
  # Las preguntas se contestan por teclado, y la entrada normal la ocupa curl.
  local keyboard=/dev/null
  if { : </dev/tty; } 2>/dev/null; then keyboard=/dev/tty; fi
  local result=0
  ELECTRON_RUN_AS_NODE=1 BOTONERA_EXE="$exe" "$exe" "$FOLDER/test/informe/index.js" "$report" <"$keyboard" || result=$?

  [ -s "$report" ] || fail "Se cortó antes de escribir el informe. Mandá una captura de lo que quedó en la Terminal."
  echo
  echo "Mandale este archivo a quien te pasó Botonera: ${report}"
  if [ "$keyboard" = /dev/tty ]; then open -R "$report" || true; fi
  return "$result"
}

main
