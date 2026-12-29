# Botonera

Mezcla sonidos con tu micrófono para que los escuchen en Discord u otro chat de voz.

```
Micrófono → filtro de ruido ─┐
                    Sonidos ─┴→ cable virtual → Discord
                    Sonidos ──→ tus auriculares (tu voz nunca)
```

## 1. Instalar el cable virtual (una sola vez)

**Windows: VB-CABLE**, gratis, desde <https://vb-audio.com/Cable/>.

1. Descargá el zip y descomprimilo entero.
2. Clic derecho en `VBCABLE_Setup_x64.exe` → **Ejecutar como administrador** → **Install Driver**.
3. Reiniciá la computadora.
4. Fijate en Configuración → Sistema → Sonido que la **salida** siga siendo tus auriculares. Si quedó en CABLE Input, cambiala: si no, tus amigos escuchan todo lo que suena en tu PC. La app también te avisa.

**macOS: BlackHole 2ch**, desde <https://existential.audio/blackhole/>. El soporte para macOS está escrito, pero no se probó.

## 2. Configurar Discord

En Ajustes de usuario → Voz y video:

| Opción | Valor |
|---|---|
| Dispositivo de entrada | **CABLE Output (VB-Audio Virtual Cable)** |
| Dispositivo de salida | Tus auriculares, nunca el cable |
| Supresión de ruido | Ninguna |
| Cancelación de eco | Apagada |
| Control automático de ganancia | Apagado |
| Sensibilidad de entrada | Automática **apagada**, con el control bien a la izquierda |

Las tres opciones apagadas y la sensibilidad manual importan: están pensadas para voz y se comen los sonidos. Para sacar el ruido de tu micrófono usá el filtro de Botonera, que no los toca.

## 3. Usar la app

- **Al aire** se enciende cuando el audio sale de verdad por el cable. La app lo elige sola y lo comprueba con un tono que no se oye. Si no llega, no manda nada, así tu voz nunca termina en los parlantes.
- Al enchufar o desenchufar un dispositivo de audio, vuelve a comprobarlo y tu voz se corta un instante.
- **Filtrar ruido de fondo** saca teclado, perros y ventiladores de tu voz antes de mezclarla con los sonidos. No saca otras voces. Tu voz sale 0,07 segundos más tarde, y se corta un instante la primera vez que lo prendés.
- Agregá sonidos con el botón o arrastrándolos: mp3, wav, ogg, m4a y flac. Si duran más de 10 segundos, se abre el editor:
  - **Un tramo**: te quedás con un pedazo.
  - **Varias partes**: lo divide completo, en partes iguales o con la duración que le pongas a cada una. Cada parte empieza donde termina la anterior, y las que destildes no se guardan.
- Los atajos funcionan con un juego adelante y valen para el tablero abierto. Llevan Ctrl o Alt, salvo las teclas F y el teclado numérico, que necesita Bloq Num activado.
- La tecla de un atajo no le llega al juego mientras la app esté abierta.
- **Ctrl + Shift + F9** corta todo. Se cambia haciendo clic en el atajo, arriba a la derecha.

Todo se guarda en `%APPDATA%\Botonera`, con una copia de cada audio. Desinstalar la app no borra esa carpeta.

## Desarrollo

Hace falta Node 22.12 o superior.

```bash
npm install
npm start          # corre la app
npm test           # pruebas de lógica
npm run test:e2e   # pruebas sobre la app real; abre ventanas y aprieta teclas
npm run dist       # genera el instalador en dist/
```

El instalador no está firmado, así que Windows va a mostrar un aviso de SmartScreen: **Más información → Ejecutar de todas formas**.

La letra es Barlow Semi Condensed, con licencia OFL (`src/renderer/fonts/LICENSE.txt`). El filtro de ruido es DeepFilterNet3, con licencia MIT; su origen y cómo actualizarlo están en `src/renderer/ruido/ORIGEN.md`.
