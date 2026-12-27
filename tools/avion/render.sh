#!/usr/bin/env bash
# render.sh <avion|sillas|nubes|pared> [muestras] [escala]
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
out=${SALIDA:-$HOME/evidencias/mi-portafolio/avion}
mkdir -p "$out"
nice -n 10 flatpak run --filesystem="$here" --filesystem="$out" org.blender.Blender -b -P "$here/avion.py" -- "$out" "$1" "${2:-48}" "${3:-1}" > "$out/$1.log" 2>&1
! grep -A6 "Traceback\|Error:" "$out/$1.log"
