# Bingo en familia

Una web para jugar al bingo de 90 bolas con toda la familia, cada uno con su móvil. No hay que instalar nada.

## Cómo se juega

1. **El que saca las bolas** abre la web y pulsa **Crear partida**. Le sale un QR y un código.
2. **Cada jugador** escanea el QR, pone su nombre (o el de la pareja), dice cuántos cartones tiene y les hace una foto. La app lee los números y se pueden corregir a mano. Ve cuánto apuesta y cuánto ganaría con línea o bingo.
3. **El administrador** ve un dibujo de su bingo. Pulsa **Sacar bola** y la bola baja por el canal. Para saber qué número es puede:
   - enseñársela a la cámara (botón **📷 Cámara**: se queda pequeñita en una esquina),
   - cantarla en voz alta (botón **🎤 Escuchar mi voz**),
   - o tocar su agujero en el dibujo.
   El agujero de esa bola se ilumina en **azul** para ponerla ahí.
4. Todos los móviles ven la bola al momento (y la oyen cantada), y sus cartones se tachan solos. Cuando alguien hace **línea** o **bingo**, al administrador le sale un aviso para confirmar el premio.

En **Jugadores** se ve lo que ha apostado cada uno y se puede marcar quién ha pagado. En **Bote** se elige el precio del cartón y el reparto entre línea y bingo.

Si se quiere dejar otro móvil fijo como cámara, en **Invitar** hay un segundo QR solo para eso.

## Cómo funciona

- Web con Vite + React. Rutas con `#`: `#/admin/CODIGO`, `#/j/CODIGO`, `#/cam/CODIGO/CLAVE`.
- Tiempo real con **Supabase Realtime** (solo Broadcast, no se guarda nada en la base de datos). El móvil del administrador tiene la partida (en `localStorage`) y la reenvía a todos; por eso tiene que tener la web abierta.
- Números de bolas y cartones con **Tesseract.js** en el propio móvil (la primera vez descarga unos MB). Para los cartones, `src/lib/digits.ts` borra la cuadrícula y los colores antes de leer.
- Voz con el reconocimiento de voz del navegador (Chrome, Safari).

```bash
npm install
npm run dev        # http://localhost:5173
npm test
npm run typecheck
npm run build
```
