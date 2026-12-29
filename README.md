# Botonera

Mezcla sonidos con tu micrófono para que los escuchen en Discord u otro chat de voz.

**[Descargar Botonera para Windows](https://github.com/gbordenabe/botonera/releases/latest/download/Botonera-Instalador.exe)** · [Qué trae cada versión](https://github.com/gbordenabe/botonera/releases)

Windows avisa que el instalador no es conocido, porque no está firmado: **Más información → Ejecutar de todas formas**. Para actualizar, instalá la versión nueva encima: tus sonidos quedan.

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

En Ajustes de usuario → Voz y video (Voice & Video):

| Opción | Valor |
|---|---|
| Micrófono (Microphone) | **CABLE Output (VB-Audio Virtual Cable)**. Si queda en Windows Default o en tu micrófono, los sonidos no llegan |
| Altavoz (Speaker) | Tus auriculares, nunca el cable |
| Perfil de entrada (Input Profile) | **Studio** |

![Perfil de entrada de Discord con Studio elegido](docs/discord-studio.png)

**Studio** manda el audio tal cual. **Voice Isolation** toma los sonidos por ruido y los corta, aunque en Botonera se escuchen bien.

**¿Querés que no se escuche tu teclado o los perros?** No lo prendas en Discord: activá **Filtrar ruido de fondo** en Botonera, abajo a la izquierda. Limpia solo tu voz y no toca los sonidos.

Si preferís **Custom**, apagá a mano la supresión de ruido, la cancelación de eco y el control automático de ganancia, y poné la sensibilidad de entrada manual, con el control bien a la izquierda.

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
2. Subí ese `.zip` a Drive y pasale el link, junto con el de esta página: <https://github.com/gbordenabe/botonera>.
3. Tu amigo descarga Botonera, la instala, sigue los pasos 1 y 2 de esta guía, y suma los sonidos con **Importar** o arrastrando el `.zip` a la ventana.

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
npm run test:app   # pruebas sobre la app real; abre ventanas
npm run test:e2e   # lo mismo, y además aprieta teclas de verdad
npm run dist       # genera el instalador en dist/
npm run release    # prueba, genera el instalador y lo publica en GitHub con su etiqueta
```

Para publicar una versión: contar qué trae en `CAMBIOS.md`, subir el número con `npm version 1.4.0 --no-git-tag-version`, hacer commit y correr `npm run release`. Hace falta Windows y [GitHub CLI](https://cli.github.com/) con la sesión iniciada.

La letra es Barlow Semi Condensed, con licencia OFL (`src/renderer/fonts/LICENSE.txt`). El filtro de ruido es DeepFilterNet3, con licencia MIT; su origen y cómo actualizarlo están en `src/renderer/ruido/ORIGEN.md`. Los `.zip` se leen y escriben con yauzl y yazl, con licencia MIT.
