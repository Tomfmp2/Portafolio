# El puesto 3D de la portada

Fuente del modelo y de las texturas de `public/3d/`. El sitio no necesita nada de esta carpeta para compilar.

## Por qué así

- **La luz se calcula una vez en Blender (Cycles), de día y de noche**, y se guarda en texturas. En el navegador solo se mezclan las dos y se suma el brillo, así que va fluido en gráficas integradas.
- **El modelo es código** (`puesto.py`): se regenera entero y no hay que guardar un `.blend`.
- **Tres texturas por momento**: `equipo` (computador y teclado), `mesa` (lo demás) y `suelo`. La de día del suelo es cuánta luz quitan los objetos, para multiplicarla por el color de la página.
- **Cada tecla lleva su número en el segundo UV**: el teclado entero es una sola llamada de dibujo y aun así se mueve tecla a tecla. El orden sale de `lib/keyboard.json`, que también usa el sitio.

## Piezas de terceros

De [Poly Haven](https://polyhaven.com/license), licencia CC0 (uso libre, sin atribución obligatoria): `desk_lamp_arm_01` y `potted_plant_04`, en glTF a 1K.

## Regenerar

Hace falta Blender 5.2 (Flatpak), Chrome, ffmpeg con libwebp y `gltf-transform` (fuera de las dependencias del sitio; `GLTF_TRANSFORM` indica dónde está). La carpeta de trabajo, `$W`, va fuera del repo:

- `$W/cc0/<modelo>/`: los dos modelos de Poly Haven.
- `$W/fuentes/`: copia de `decals.html` y, en `fonts/`, `geo.woff2` (Montserrat) y `script.woff2` (Kaushan Script).

```sh
cd tools/puesto-3d
node decals.mjs $W/fuentes $W/decals        # letras de las teclas, firma, lomos y pegatinas
./build.sh $W 512 6                         # prueba, un minuto
./build.sh $W 2048 48 ../../public/3d       # definitivo, unos quince minutos

# Con el sitio en marcha: la imagen que se ve mientras carga el 3D, o en su lugar.
node still.mjs http://localhost:3000 $W/puesto.png
ffmpeg -i $W/puesto.png -c:v libwebp -quality 84 ../../public/3d/puesto.webp
```

Si cambia `VIEW` en `components/site/three/Desk.tsx`, hay que repetir la imagen fija.

## El video del monitor

El sitio de la Feria prohíbe que lo incrusten (`frame-ancestors 'none'`) y así debe seguir: lo que se ve es una grabación del sitio publicado, y `feria.jpg` es su primer fotograma.

```sh
node record.mjs <url> $W/video <segundos> <px de scroll>
ffmpeg -f concat -i $W/video/frames.txt -ss 0.4 -t 12.4 \
  -vf "fps=30,crop=1270:794:0:2,scale=1280:800:flags=lanczos+accurate_rnd+full_chroma_int:in_range=pc:in_color_matrix=bt601:out_range=tv:out_color_matrix=bt709,format=yuv420p" \
  -c:v libx264 -crf 28 -preset slow -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv \
  -movflags +faststart ../../public/3d/feria.mp4
```

Sin la matriz de color explícita, el video se ve más oscuro que la imagen fija y se nota el cambio al arrancar. En Chrome sin ventana la decodificación por la gráfica falla: para probar el video ahí hay que abrirlo con `--disable-accelerated-video-decode`.
