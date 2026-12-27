#!/bin/sh
# build.sh <work folder> <atlas size> <samples> [public folder]
# Models the desk, bakes its light and develops it. With a public folder it also compresses the
# result into it (Meshopt for the model, WebP for the light).
set -eu
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../.." && pwd)
work=$(cd "$1" && pwd)

# Blender keeps going (and exits 0) when a script fails unless it is told otherwise.
blender() {
  flatpak run --filesystem="$work" --filesystem="$repo" org.blender.Blender -b --python-exit-code 1 -P "$@"
}
blender "$here/puesto.py" -- "$work" "$2" "$3"
blender "$here/develop.py" -- "$work"

[ $# -ge 4 ] || exit 0
mkdir -p "$4"
"${GLTF_TRANSFORM:-gltf-transform}" meshopt "$work/puesto.glb" "$4/puesto.glb" --level high
for name in equipo mesa suelo; do
  for time in dia noche; do
    ffmpeg -v error -y -i "$work/bake/$name-$time.png" -c:v libwebp -quality 84 -compression_level 6 "$4/$name-$time.webp"
  done
done
