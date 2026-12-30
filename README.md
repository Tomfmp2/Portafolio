# Portafolio de Tomás Medina

Mi sitio personal: <https://medinaprada.dev>

Son siete secciones y cada una está hecha de un material distinto. No hay videos: todo se dibuja en el equipo de quien lo visita, y casi todo se puede tocar.

| Sección | Qué se ve | Dónde está |
| --- | --- | --- |
| Portada | Mi nombre en globos. Cada letra se infla a partir de su tipografía, así que funciona con cualquier palabra. Si se le mete demasiado aire, a veces estalla. | `lib/air` |
| OCAP | Una pared de concreto fundida con el nombre del proyecto. El sol se mueve con el cursor y de noche contesta un agente. | `lib/ocap`, `lib/concrete.ts` |
| Feria Mágica | Una nube de pelotas y tres lámparas. Las sombras escriben el nombre de la feria. | `lib/feria` |
| API | Un número gigante que es el código de respuesta de una API de verdad, la que está en este repositorio. | `lib/api`, `lib/flight`, `app/api/flight` |
| Taller | Una placa troquelada que pasa por los estados de una orden de reparación. | `lib/taller` |
| Trayectoria | Un Renault 4 baja de noche hacia Bucaramanga hasta que amanece. | `lib/trayectoria` |
| Escríbeme | Arena en la que se puede dibujar, y el formulario. | `lib/contacto`, `app/api/contact` |

## Correrlo

Hace falta Node 20.9 o más nuevo.

```bash
npm install
npm run dev        # http://localhost:3000
npm run typecheck
npm run build && npm start
```

Todo funciona sin configurar nada, menos el envío del formulario. Para eso, copia `.env.example` en `.env.local`:

| Variable | Para qué |
| --- | --- |
| `GMAIL_USER` | La cuenta de Gmail que envía los mensajes |
| `GMAIL_APP_PASSWORD` | Una contraseña de aplicación de esa cuenta, no la normal |
| `CONTACT_TO` | Quién los recibe; varios correos van separados por comas |

Vercel publica lo que llega a `main` e instala con pnpm. Si cambia una dependencia hay que actualizar `package-lock.json` y `pnpm-lock.yaml`, o el despliegue falla.

## Cómo está hecho

Next.js 16, React 19, TypeScript estricto y CSS Modules. Los dibujos usan WebGL2 directamente, sin Three.js ni librerías de animación: cada sección necesita pocos sombreadores muy concretos, y así la portada completa baja 329 KB.

**El texto es HTML.** Los lienzos solo dibujan. Sin WebGL, o si algo falla, cada sección tiene una versión plana con el mismo contenido. Con `prefers-reduced-motion` nada se mueve solo y las secciones van una debajo de otra. Los controles se alcanzan con el teclado, y la sección que los tiene aparece sola.

**El desplazamiento es el del navegador.** Una sección se abre encima de la anterior con animaciones de CSS ligadas al scroll. `lib/pace.ts` dice cuánto dura cada una, y el navegador que no las tenga las muestra seguidas.

**La pantalla de un teléfono cambia de alto.** Al bajar, el navegador esconde sus barras y aparecen hasta 136 px más. Cada escena mide la pantalla sin barras (`100lvh`), porque con menos se vería el fondo de la página por debajo. Lo que hay dentro ocupa lo que se ve en cada momento (`100dvh`, `lib/screen.ts`) y se acomoda en un tercio de segundo cuando las barras van y vienen. Solo el concreto se queda quieto, porque ya está fundido.

**Preparar una sección no se debe notar.** Mientras compila un sombreador, la tarjeta gráfica no dibuja nada más. Al principio se compilaban todos juntos y la página se congelaba 917 ms al llegar a la carretera. Ahora van de uno en uno, cuando nadie está moviendo nada, y primero los de la sección que está en pantalla (`lib/calm.ts`, `lib/gl.ts`).

**Lo pesado se calcula aparte.** Inflar las letras, rasgarlas y repartir las pelotas de la Feria se hace en Web Workers. Las letras son la solución de una ecuación de Poisson sobre la silueta de cada una. La nube parte de la idea de [Shadow Art](https://graphics.stanford.edu/~niloy/research/shadowArt/shadowArt_sigA_09.html) (Mitra y Pauly, 2009).

**La API vende sillas de un avión inventado.** Responde 201, 409, 422 o 429 según lo que se le pida, con errores en el formato de la RFC 9457. Cada visitante tiene su propio vuelo en la memoria del servidor. Con dinero de por medio, la reserva sería una inserción contra un índice único en la base de datos.

**El formulario tiene límites.** Valida en el servidor, descarta a los bots con un campo oculto y acepta 5 mensajes por IP y 30 en total cada 10 minutos.

## Medidas

Versión de producción servida en local, sin red de por medio, en Chrome y con una Intel UHD integrada.

| | 928 × 885 | 390 × 760, densidad 2 |
| --- | --- | --- |
| Contenido principal (LCP) | 240 ms | 212 ms |
| Peso hasta ver la portada completa | 329 KB | 329 KB |
| Peso de la página entera | 1,2 MB | 1,2 MB |
| 95 de cada 100 cuadros, ya cargada | 16,8 ms o menos | 16,8 ms o menos |
| El peor cuadro, ya cargada | 33 ms | 33 ms |

La segunda columna es una pantalla de celular emulada en el mismo computador, no un teléfono. En la primera visita todavía hay algún cuadro de unos 200 ms mientras se compila la carretera.

## Créditos

- El Renault 4 parte de [un modelo de boitaloran](https://sketchfab.com/3d-models/renault-4-gtl-ad9eb4be145d45889bb6e79c51336c70), con licencia [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Lo reduje a 32.000 triángulos y rehíce sus materiales.
- El asfalto, la hierba y los árboles salen de materiales de [Poly Haven](https://polyhaven.com), de dominio público (CC0).
- Las montañas salen de los datos de elevación de la NASA, en [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/).
