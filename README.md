# 🧠 Mente Sincro

Juego de cartas **cooperativo, online y multijugador** (2–8 jugadores) en el que el equipo debe jugar todas sus cartas en orden ascendente **sin comunicarse**. Estética cartoon en naranja y negro.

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

### Reglas personalizables (las elige el anfitrión en la sala)
Número de niveles, tamaño del mazo (50–200), vidas y estrellas iniciales y máximas, activar/desactivar estrellas, recompensas, ver cuántas cartas tiene cada uno y descartar las cartas menores tras un fallo. El número de niveles se limita automáticamente para que el mazo alcance.

## Ejecutar en local
```bash
npm install
npm start
```
Abre http://localhost:3000, crea una sala y comparte el código o el enlace.

## Desplegar

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy)

El repo incluye `render.yaml`: en Render elige "New > Blueprint", selecciona este repo y en un par de minutos tendrás una URL pública para jugar.
Es una app Node (Express + Socket.IO) sin base de datos: funciona en Render, Railway, Fly.io, etc. Comando de arranque `npm start`; usa la variable `PORT` si existe.

## Tests
```bash
npm test
```

## Estructura
- `game.js` — lógica del juego (pura, testeable)
- `server.js` — salas, sincronización en tiempo real y reconexión
- `public/` — cliente (HTML, CSS, JS)

Licencia MIT.
