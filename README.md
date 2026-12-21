# 🧠 Mente Sincro

Juego de cartas **cooperativo, online y multijugador** (2–12 jugadores), jugable directamente desde GitHub Pages, en el que el equipo debe jugar todas sus cartas en orden ascendente **sin comunicarse**. Estética cartoon en naranja y negro.

## Cómo se juega
- Mazo de cartas del 1 al 100. En el nivel N cada jugador recibe N cartas.
- Todos pulsan **✋ Mano en la mesa** para sincronizarse; cuando están todos, empieza la ronda.
- No hay turnos: quien crea tener la carta más baja de la mesa la juega (clic o barra espaciadora).
- Si alguien tenía una carta menor: el grupo pierde **1 vida**, se descartan las cartas menores y se vuelve a sincronizar.
- **Estrella ★**: cualquiera la propone; si todos aceptan, cada jugador descarta (y muestra) su carta más baja.
- Recompensas: nivel 2, 5 y 8 → +1 ★ · nivel 3, 6 y 9 → +1 ♥ (máx. 5 ♥ y 3 ★).
- Victoria al superar el último nivel; derrota al perder la última vida.

| Jugadores | Niveles | Vidas | Estrellas |
|-----------|---------|-------|-----------|
| 2 | 12 | 2 | 1 |
| 3 | 10 | 3 | 1 |
| 4 | 8 | 4 | 1 |
| 5 | 7 | 5 | 1 |
| 6 | 6 | 5 | 2 |
| 7 | 6 | 5 | 2 |
| 8 | 5 | 5 | 2 |
| 9 | 5 | 5 | 2 |
| 10 | 4 | 5 | 2 |
| 11 | 4 | 5 | 2 |
| 12 | 4 | 5 | 2 |

### Reglas personalizables (las elige el anfitrión en la sala)
Número de niveles, tamaño del mazo (50–200), vidas y estrellas iniciales y máximas, activar/desactivar estrellas, recompensas, ver cuántas cartas tiene cada uno, descartar las cartas menores tras un fallo y qué pasa al perder todas las vidas (fin de la partida, repetir el nivel desde 0 o volver al nivel 1). El número de niveles se limita automáticamente para que el mazo alcance.

## Jugar online (GitHub Pages)
El juego es una **web estática**: no necesita servidor propio. Se publica con GitHub Pages:
*Settings → Pages → Deploy from branch*, rama `main`, carpeta `/ (root)`.

Para jugar, alguien pulsa **Crear sala** y comparte el enlace o el código de 4 letras.

### Cómo funciona el multijugador sin servidor
- El navegador de quien crea la sala (el **anfitrión**) hace de servidor: guarda la partida y aplica las reglas.
- Los demás se conectan directamente a él por **WebRTC**, con [PeerJS](https://peerjs.com/).
- El servidor público y gratuito de PeerJS solo sirve para que los navegadores se encuentren. Las jugadas viajan de navegador a navegador.
- Si el anfitrión recarga la página, recupera la sala y los demás se reconectan solos. Si cierra la pestaña, la partida termina.
- Si un invitado pierde la conexión o recarga, vuelve a entrar en su sitio.

## En el móvil
- La partida cabe en una sola pantalla, en vertical y en horizontal. Cuando no caben todas tus cartas, se solapan y la más baja queda siempre encima y entera.
- El botón **⛶** (arriba a la derecha) pone el juego en pantalla completa.
- **iPhone:** Safari no permite la pantalla completa en webs. Usa *Compartir → Añadir a pantalla de inicio* y abre el juego desde el icono: se abre como una app, sin barras. El botón ⛶ explica estos pasos.
- **Android:** también puedes instalarlo desde el menú de Chrome con *Añadir a pantalla de inicio*.
- Durante la partida la pantalla no se apaga sola, y el móvil vibra al fallar una carta (solo en Android).

## Ejecutar en local
```bash
python3 -m http.server 8080
```
Abre http://localhost:8080. Para probar sin internet, levanta un servidor PeerJS local (`npx peer --port 9000`) y abre `http://localhost:8080/?peer=127.0.0.1:9000`.

## Tests
```bash
npm test
```

## Estructura
- `index.html`, `style.css`, `client.js`: la interfaz
- `game.js`: la lógica del juego (pura y testeable, funciona en el navegador y en Node)
- `net.js`: la red P2P. El anfitrión gestiona la sala y los invitados se conectan a él
- `manifest.webmanifest`, `icons/`: para instalarlo como app en el móvil
- `vendor/peerjs.min.js`: PeerJS 1.5.4 (licencia MIT)

Licencia MIT.
