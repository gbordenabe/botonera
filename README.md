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
- **Atajo**, debajo de cada sonido, le pone una tecla. Anda con un juego adelante y con cualquier tablero abierto, así que cada combinación sirve para un solo sonido. Lleva Ctrl o Alt (por ejemplo, Alt + 1), salvo las teclas F y el teclado numérico, que necesita Bloq Num activado.
- La tecla de un atajo no les llega a los juegos ni a otros programas mientras la app esté abierta.
- Si tocás un sonido que ya está sonando, vuelve a empezar. Los que son distintos se superponen.
- **En cola**, arriba, hace que suenen en orden: cada sonido que toques, con clic o con su atajo, espera a que termine el anterior. El número en cada sonido es su turno. Si tocás uno que ya suena, se suma otra vez al final. «Solo yo» no espera.
- **Cortar todo**, o **Ctrl + Shift + F9**, frena lo que suena y vacía la cola. La tecla se cambia haciendo clic en ella, arriba a la derecha.
- La **estrella** suma el sonido a Favoritos, que junta los de todos los tableros.
- **Seleccionar**, o Ctrl + clic en un sonido, permite elegir varios para borrarlos, archivarlos, exportarlos o marcarlos como favoritos juntos. Escape sale.
- **Archivar** esconde un sonido sin borrarlo, y su atajo deja de andar. Está en Editar y al seleccionar. Desde Archivados se puede devolver a su tablero.

Todo se guarda en `%APPDATA%\Botonera`, con una copia de cada audio. Desinstalar la app no borra esa carpeta.

## 4. Pasarle los sonidos a un amigo

1. **Exportar todo** guarda un `.zip` con los sonidos de todos los tableros, menos los archivados. Para mandar solo algunos, usá Seleccionar → Exportar.
2. Subí ese `.zip` a Drive junto con el instalador, y pasale el link.
3. Tu amigo instala Botonera, sigue los pasos 1 y 2 de esta guía, y suma los sonidos con **Importar** o arrastrando el `.zip` a la ventana. Windows va a avisar que el instalador no es conocido: **Más información → Ejecutar de todas formas**.

Viajan el nombre, el color, el volumen y el tablero de cada sonido. Los atajos y los favoritos no: cada uno pone los suyos.

- Importar no repite: si el audio ya está, lo saltea aunque tenga otro nombre. Cuando sumes sonidos, exportá de nuevo y que importen el `.zip` nuevo: se agrega solo lo que falta.
- También sirve un `.zip` cualquiera con audios, como el que arma Drive al descargar una carpeta. Esos sonidos van al último tablero abierto.
- Los audios de más de 10 segundos no se importan. Agregalos sueltos para recortarlos.

## Desarrollo

Hace falta Node 22.12 o superior.

```bash
npm install
npm start          # corre la app
npm test           # pruebas de lógica
npm run test:e2e   # pruebas sobre la app real; abre ventanas y aprieta teclas
npm run dist       # genera el instalador en dist/
```

El instalador no está firmado, así que Windows muestra un aviso de SmartScreen.

La letra es Barlow Semi Condensed, con licencia OFL (`src/renderer/fonts/LICENSE.txt`). El filtro de ruido es DeepFilterNet3, con licencia MIT; su origen y cómo actualizarlo están en `src/renderer/ruido/ORIGEN.md`. Los `.zip` se leen y escriben con yauzl y yazl, con licencia MIT.
