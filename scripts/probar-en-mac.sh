#!/bin/bash
# Prueba la Botonera instalada en esta Mac y deja un informe en el Escritorio.
# No instala nada: baja las pruebas a una carpeta temporal, que se borra al terminar.
#
#   curl -fsSL https://raw.githubusercontent.com/gbordenabe/botonera/main/scripts/probar-en-mac.sh | bash
#
# BOTONERA_PRUEBAS puede apuntar a un archivo de pruebas ya descargado.
set -euo pipefail

REPO=https://github.com/gbordenabe/botonera
REPORT="$HOME/Desktop/Botonera-informe.md"

fail() {
  echo
  echo "No pude hacer las pruebas. $1"
  exit 1
}

# Todo adentro de una función: así bash lee el archivo entero antes de empezar, aunque llegue por curl.
main() {
  local app=/Applications/Botonera.app
  [ -d "$app" ] || app="$HOME/Applications/Botonera.app"
  [ -d "$app" ] || fail "No encontré Botonera en Aplicaciones. Instalala primero: $REPO#readme"
  local exe="$app/Contents/MacOS/Botonera"

  pgrep -xq Botonera && fail "Cerrá Botonera (Cmd + Q) y volvé a pegar la línea."
  pgrep -xq Discord && fail "Cerrá Discord (Cmd + Q) y volvé a pegar la línea: las pruebas mandan sonidos por el cable."
  ELECTRON_RUN_AS_NODE=1 "$exe" -e 0 2>/dev/null \
    || fail "macOS no deja abrir Botonera. Abrila una vez a mano, siguiendo la guía de instalación, y volvé a pegar la línea."

  local version
  version=$(defaults read "$app/Contents/Info" CFBundleShortVersionString)
  FOLDER=$(mktemp -d)
  trap 'rm -rf "$FOLDER"' EXIT
  if [ -n "${BOTONERA_PRUEBAS:-}" ]; then
    tar -xzf "$BOTONERA_PRUEBAS" -C "$FOLDER"
  else
    echo "Bajando las pruebas de Botonera $version…"
    curl -fsSL "$REPO/releases/download/v$version/Botonera-Pruebas-Mac.tar.gz" | tar -xz -C "$FOLDER" \
      || fail "No pude bajar las pruebas de la versión $version. Fijate si hay internet, o instalá la última versión."
  fi

  echo "Si macOS pregunta si la Terminal puede usar el micrófono, aceptá: las pruebas lo necesitan."
  mkdir -p "$(dirname "$REPORT")"
  # Las preguntas se contestan por teclado, y la entrada normal la ocupa curl.
  local keyboard=/dev/null
  { : </dev/tty; } 2>/dev/null && keyboard=/dev/tty
  local result=0
  ELECTRON_RUN_AS_NODE=1 BOTONERA_EXE="$exe" "$exe" "$FOLDER/test/informe/index.js" "$REPORT" <"$keyboard" || result=$?

  [ -f "$REPORT" ] || fail "Se cortó antes de escribir el informe. Mandá una captura de lo que quedó en la Terminal."
  echo
  echo "Mandale a quien te pasó Botonera el archivo Botonera-informe.md, que quedó en el Escritorio."
  [ "$keyboard" = /dev/null ] || open -R "$REPORT"
  return "$result"
}

main
