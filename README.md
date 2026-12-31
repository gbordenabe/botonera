# Botonera

Mezcla sonidos con tu micrófono para que los escuchen en Discord u otro chat de voz.

**[Descargar para Windows](https://github.com/gbordenabe/botonera/releases/latest/download/Botonera-Instalador.exe)** · **[Descargar para Mac](https://github.com/gbordenabe/botonera/releases/latest/download/Botonera-Mac.dmg)** (en prueba) · [Qué trae cada versión](https://github.com/gbordenabe/botonera/releases)

- **Windows** avisa que el instalador no es conocido, porque no está firmado: **Más información → Ejecutar de todas formas**.
- **Mac**: para instalarla y configurarla, seguí [En Mac](#en-mac).

Desde la 1.7.0, Botonera avisa cuando hay una versión nueva y se actualiza con un botón. Si tenés una anterior, instalá la nueva encima por última vez. Tus sonidos quedan.

```
Micrófono → filtro de ruido ─┐
                    Sonidos ─┴→ cable virtual → Discord
                    Sonidos ──→ tus auriculares (tu voz nunca)
```

## 1. Instalar el cable virtual (una sola vez)

Es **VB-CABLE**, gratis, desde <https://vb-audio.com/Cable/>.

1. Descargá el zip y descomprimilo entero.
2. Clic derecho en `VBCABLE_Setup_x64.exe` → **Ejecutar como administrador** → **Install Driver**.
3. Reiniciá la computadora.
4. Fijate en Configuración → Sistema → Sonido que la **salida** siga siendo tus auriculares. Si quedó en CABLE Input, cambiala: si no, tus amigos escuchan todo lo que suena en tu PC. La app también te avisa.

## 2. Configurar Discord

En Ajustes de usuario → Voz y video (Voice & Video):

| Opción | Valor |
|---|---|
| Micrófono (Microphone) | **CABLE Output (VB-Audio Virtual Cable)**. Si queda en Windows Default o en tu micrófono, los sonidos no llegan |
| Altavoz (Speaker) | Tus auriculares, nunca el cable |
| Perfil de entrada (Input Profile) | **Studio** |

![Perfil de entrada de Discord con Studio elegido](docs/discord-studio.png)

**Studio** manda el audio tal cual. **Voice Isolation** toma los sonidos por ruido y los corta, aunque en Botonera se escuchen bien.

**¿Querés que no se escuche tu teclado o los perros?** No lo prendas en Discord: activá **Filtrar ruido de fondo** en Botonera, en **Ajustes → Audio**. Limpia solo tu voz y no toca los sonidos.

Si preferís **Custom**, apagá a mano la supresión de ruido, la cancelación de eco y el control automático de ganancia, y poné la sensibilidad de entrada manual, con el control bien a la izquierda.

## 3. Usar la app

**Cómo se usa**, abajo a la izquierda, tiene tres sonidos de práctica para probar los clics sin que los escuche nadie, y un resumen de esta guía. En **Ajustes**, al lado, está lo que se toca de vez en cuando.

- **Encendido / Apagado**, arriba a la izquierda, dice si te escuchan, y se cambia con un clic. Pasa a Encendido cuando el audio sale de verdad por el cable: la app lo elige sola y lo comprueba con un tono que no se oye. Si no llega, no manda nada, así tu voz nunca termina en los parlantes.
- **La X no la cierra**: la esconde al lado del reloj, en la flechita **^**, y tu voz y los atajos siguen andando. Para volver, tocá su ícono.
  - Para cerrarla del todo: clic derecho en el ícono → **Salir**. Ahí sí se corta tu voz, porque la que la manda a Discord es Botonera. Si preferís no tenerla abierta, elegí en Discord tu micrófono de verdad.
- **Ajustes → Arranque** la deja lista al prender la PC: **Iniciar Botonera con Windows** y, si querés, **Arrancar minimizada**, al lado del reloj y sin abrir la ventana. Si la abrís vos, la ventana se ve siempre. Lo mismo está en el clic derecho del ícono.
- **Buscar actualizaciones**, en **Ajustes → Versión**, se fija si hay una versión nueva. También se fija sola al abrirse y una vez por día. No baja ni instala nada hasta que toques **Actualizar**: ahí la baja, comprueba que sea la publicada, se cierra, se instala y se vuelve a abrir. En ese momento se corta tu voz.
- El micrófono, el monitor y el cable se eligen solos. Para cambiarlos, **Ajustes → Audio**. Al enchufar o desenchufar un dispositivo, la app vuelve a comprobarlo y tu voz se corta un instante.
- **Filtrar ruido de fondo**, en **Ajustes → Audio**, saca teclado, perros y ventiladores de tu voz antes de mezclarla con los sonidos. No saca otras voces. Tu voz sale 0,07 segundos más tarde, y se corta un instante la primera vez que lo prendés.
- Al pasar el mouse por un sonido aparecen sus botones: la **estrella**, **Solo yo** y **Editar**.
- **Ajustes → Aspecto** cambia el tamaño de los sonidos: chicos, normales o grandes. Más chicos, entran más a la vez.
- El volumen de **Sonidos** es el que les llega a tus amigos, y también cambia lo que oís vos. Viene en 10 %, bajo a propósito: subilo hasta donde les quede bien. Con el **Monitor** al 100 %, como viene, los oís igual que ellos. **Solo yo** sirve para probar un sonido sin que lo escuchen.
- **Agregar sonidos** abre un menú con todas las formas: archivos, un link, grabar, o una grabación guardada. Los archivos también se pueden arrastrar: mp3, wav, ogg, m4a y flac. Cada uno dura hasta 1 minuto. Se abre el editor, aunque el audio sea muy corto. Si agregás varios juntos, se abre solo con los de más de 10 segundos, y el resto entra directo:
  - **Elegir tramos**: lo guardás entero, si no pasa el minuto, o te quedás con un pedazo. Con **Agregar otro tramo** sacás varios de una vez, estén donde estén (uno del minuto 5 y otro del 15), cada uno con su nombre. Un clic en la vista general, la franja de arriba, lleva el tramo a ese momento.
  - **Dividir todo**: lo divide completo, en partes iguales (5 segundos, 10, 15 o los que quieras) o con la duración que le pongas a cada una. Cada parte empieza donde termina la anterior, y las que destildes no se guardan. Comparten color, de más claro a más oscuro.
- **Desde un link** trae el audio de un video de YouTube, TikTok, Instagram, X y otras páginas, y lo abre en el editor. También podés pegar el link directo sobre el tablero.
  - El video tiene que ser público. Lo privado, lo que pide edad y lo que está en vivo no se puede: para eso está **Grabar lo que suena**.
  - Si el link trae el momento (en YouTube, Compartir → Empezar en), el tramo arranca ahí. Si el video dura más de 20 minutos, elegís desde qué minuto, y entran 20 por vez.
  - **Guardar y buscar en otro minuto**, en esos videos largos, guarda lo elegido y te deja ir a otro momento sin volver a bajar el video.
  - La primera vez tarda un poco más, porque baja [yt-dlp](https://github.com/yt-dlp/yt-dlp), el programa que hace el trabajo. Después se actualiza solo. Botonera se conecta a internet únicamente para esto y para fijarse si hay una versión nueva.
  - Si dice que la página frenó la descarga, no es por el video: YouTube a veces desconfía de una conexión por un tiempo. Probá más tarde o con otra.
  - Un link que ya bajaste no se baja de nuevo: se abre en el momento, aunque lo copies de otra forma.
  - Usalo con contenido tuyo o que tengas permiso de usar: los términos de YouTube no permiten descargar por fuera de sus botones.
- **Grabar lo que suena**, en Agregar sonidos, es para lo que no se puede traer con un link. Tocalo, reproducí la parte que quieras y tocá **Detener y recortar**: se abre el editor, sin el silencio del principio.
  - Entra todo lo que suena, también las voces de una llamada y los avisos de Windows. Si estás en Discord, ensordecete mientras grabás. No entran tu voz ni los sonidos de Botonera.
  - Podés seguir usando Botonera, o minimizarla. Para no salir de lo que estás viendo, ponele una tecla en **Ajustes → Atajos**: con la misma empieza y termina.
  - Graba hasta 20 minutos, y ocupa unos 2 MB por minuto.
  - Quedan enteras hasta que las borres: con Agregar sonidos → **De una grabación guardada** sacás otro sonido cuando quieras. Si borrás una, sus sonidos siguen sonando, pero ya no se pueden alargar.
  - Usalo con contenido tuyo o que tengas permiso de usar.
- **Recortar o alargar**, en Editar, cambia el tramo de un sonido ya hecho. Se abre el audio original entero con el tramo actual marcado, y el sonido conserva nombre, lugar, atajo, color, volumen y estrella.
  - Para eso Botonera guarda el audio original de lo que recortás, y lo borra sola cuando borrás el último sonido que salió de él. Las grabaciones no: esas las borrás vos.
  - Los sonidos hechos antes de la 1.9.0, y los importados de un `.zip`, no lo tienen: se pueden acortar, pero no alargar.
  - **Ajustes → Espacio** muestra cuánto ocupa cada original y qué sonidos salieron de él, y borra los que elijas. Esos sonidos siguen sonando igual, pero ya no se pueden alargar, y sus links se bajan de nuevo si los volvés a pegar.
- **Atajo**, en Editar, le pone una tecla a un sonido. Anda con un juego adelante y con cualquier tablero abierto, así que cada combinación sirve para un solo sonido. Lleva Ctrl o Alt (por ejemplo, Alt + 1), salvo las teclas F y el teclado numérico, que necesita Bloq Num activado.
- **Ajustes → Atajos** los muestra todos juntos para cambiarlos o quitarlos, también el de detener y el de grabar.
- La tecla de un atajo no les llega a los juegos ni a otros programas mientras la app esté abierta.
- Si tocás un sonido que ya está sonando, vuelve a empezar. Los que son distintos se superponen.
- **Clic derecho** en un sonido: si está sonando, lo para, y sigue el próximo de la cola. Si está sonando otro, lo pone al final de la cola. Si no suena nada, lo reproduce.
- **En cola**, arriba, hace que suenen en orden: cada sonido que toques, con clic o con su atajo, espera a que termine el anterior. El número en cada sonido es su turno. Si tocás uno que ya suena, se suma otra vez al final. «Solo yo» no espera.
  - Los que esperan aparecen en una línea, abajo. La ✕ saca uno, arrastrarlos cambia el orden, y **Vaciar** los saca a todos sin cortar el que suena.
- **Reproducir en cola (▶▶)**, sobre un sonido con partes que le siguen, las hace sonar a todas en orden: desde «relato 4», la 4, la 5 y las demás. Son las del mismo tablero con el mismo nombre y un número más alto. El botón se ve siempre en la primera parte, y en las otras al pasar el mouse.
- **Detener audio actual**, o **Ctrl + Shift + F9**, frena lo que suena y vacía la cola. Se enciende solo cuando hay algo que detener. La tecla se cambia en **Ajustes → Atajos**.
- **Para acomodar los sonidos, arrastralos**: entre otros dos, para cambiarlos de lugar, o sobre el nombre de un tablero, para pasarlos ahí. Si hay varios elegidos, van todos juntos. Conservan su atajo, su color, su volumen y su estrella.
  - Sin arrastrar: **Mover**, al seleccionar, o **Tablero**, en Editar.
  - En Favoritos no se cambia el orden, porque junta los de todos los tableros, pero sí se pueden pasar de uno a otro.
- La **estrella** suma el sonido a Favoritos, que junta los de todos los tableros.
- **Seleccionar**, o Ctrl + clic en un sonido, permite elegir varios para moverlos, borrarlos, archivarlos, exportarlos o marcarlos como favoritos juntos. Escape sale.
- **Archivar** esconde un sonido sin borrarlo, y su atajo deja de andar. Está en Editar y al seleccionar. Desde Archivados se puede devolver a su tablero.

Todo se guarda en `%APPDATA%\Botonera`, con una copia de cada audio y los originales. Desinstalar la app no borra esa carpeta.

## 4. Pasarle los sonidos a un amigo

1. **Exportar todo**, en **Ajustes → Importar y exportar**, guarda un `.zip` con los sonidos de todos los tableros, menos los archivados. El nombre lleva la fecha y la hora, por ejemplo `29-12-2026-sonidos-botonera-22-23.zip`. Para mandar solo algunos, usá Seleccionar → Exportar.
2. Subí ese `.zip` a Drive y pasale el link, junto con el de esta página: <https://github.com/gbordenabe/botonera>.
3. Tu amigo descarga Botonera, la instala, sigue los pasos 1 y 2 de esta guía, y suma los sonidos con **Importar**, en el mismo lugar, o arrastrando el `.zip` a la ventana.

Viajan el nombre, el color, el volumen y el tablero de cada sonido. Los atajos y los favoritos no: cada uno pone los suyos. Los audios originales tampoco, para que el archivo no pese de más.

- Importar no repite: si el audio ya está, lo saltea aunque tenga otro nombre. Cuando sumes sonidos, exportá de nuevo y que importen el `.zip` nuevo: se agrega solo lo que falta.
- También sirve un `.zip` cualquiera con audios, como el que arma Drive al descargar una carpeta. Esos sonidos van al último tablero abierto.
- Los audios de más de 1 minuto no se importan. Agregalos sueltos para recortarlos.
- Si hay sonidos de más de 10 segundos, tu amigo necesita la versión 1.5.0 o superior: las anteriores los saltean.

## En Mac

Sirve para Mac con chip Apple o Intel, con macOS 13 o superior. **Está en prueba**: si algo no anda, mandá [el informe](#probarla-y-mandar-un-informe).

### Instalarla

1. Abrí `Botonera-Mac.dmg` y arrastrá Botonera a Aplicaciones.
2. Abrila. macOS va a decir que no pudo verificarla, porque no está firmada con una cuenta paga de Apple. Tocá **Listo**, no «Mover a la papelera».
3. Andá a **Configuración del Sistema → Privacidad y seguridad**, bajá hasta Seguridad y tocá **Abrir igualmente** (o **Abrir de todos modos**). Pide tu contraseña. Es una sola vez por versión.
4. Cuando pregunte por el **micrófono**, aceptá: sin eso no puede mandar nada. Si lo rechazaste, habilitala en Privacidad y seguridad → Micrófono y volvé a abrirla. Al actualizar puede preguntar de nuevo.

### Instalar BlackHole

Es el cable virtual, y se instala una sola vez.

1. Descargá **[BlackHole 2ch](https://existential.audio/downloads/BlackHole2ch-0.7.1.pkg)** del sitio de su autor. Es gratis; si te sirve, podés donarle en [su página](https://existential.audio/blackhole/).
2. Abrilo, instalalo y **reiniciá la Mac**.
3. Fijate en Configuración del Sistema → Sonido que la **salida** siga siendo tus auriculares, no BlackHole.

Si la app dice que el audio no llega por BlackHole, abrí Configuración de Audio MIDI, elegí BlackHole 2ch y subile el volumen al máximo.

### Configurar Discord

Igual que [en Windows](#2-configurar-discord), pero el **Micrófono** es **BlackHole 2ch**. El perfil de entrada también es **Studio**.

### Qué cambia respecto de Windows

- Los atajos llevan **Cmd**, **Control** u **Option** en lugar de Ctrl y Alt. Algunas versiones de macOS no dejan usar Option solo: sumale Cmd o Control.
- **Detener audio actual** es **Cmd + Shift + 0**. Si venís de la 1.4.0 queda Control + Shift + F9: cambialo en **Ajustes → Atajos**.
- Si al elegir una combinación no pasa nada, la está usando macOS: probá otra.
- Si tus teclas F cambian el brillo y el volumen, apretalas junto con **fn**.
- Para elegir varios sonidos es **Cmd + clic**. Control + clic es lo mismo que el clic derecho.
- El botón rojo esconde la ventana y tu voz sigue andando: para volver, tocá Botonera en el Dock. Para cerrarla del todo es **Cmd + Q**.
- **Grabar lo que suena** necesita macOS 14.2 o superior. La primera vez pregunta si Botonera puede grabar el audio del sistema: aceptá. Si lo rechazaste, habilitala en Privacidad y seguridad → Grabación de pantalla y audio del sistema.
- En **Arranque**, puede que macOS no acepte iniciarla con la Mac, porque no está firmada. La app te avisa: en ese caso agregala a mano en Configuración del Sistema → General → Ítems de inicio.
- **Actualizar** baja la versión nueva y la abre, pero falta un paso a mano: arrastrarla a Aplicaciones, elegir **Reemplazar** y volver a abrirla. macOS solo deja que se actualicen solas las apps firmadas con una cuenta paga de Apple.
- Todo se guarda en `~/Library/Application Support/Botonera`. Para desinstalar la app, mandala a la papelera: esa carpeta queda.

### Probarla y mandar un informe

Revisa la app en tu Mac y deja `Botonera-informe.md` en el Escritorio. No instala nada y no toca tus sonidos.

1. Hacé antes los pasos de arriba, y abrí Botonera al menos una vez.
2. Cerrá Botonera y Discord con Cmd + Q. Las pruebas mandan sonidos por el cable: que no haya ninguna llamada abierta.
3. Abrí la app **Terminal**, pegá esta línea y apretá Enter:

   ```bash
   curl -fsSL https://raw.githubusercontent.com/gbordenabe/botonera/main/scripts/probar-en-mac.sh | bash
   ```

4. Si pregunta si la Terminal puede usar el micrófono o el Escritorio, aceptá.
5. Contestá las preguntas del principio y leé algo en voz alta cuando te lo pida. Después corre sola entre 5 y 10 minutos, abriendo y cerrando ventanas: no uses la Mac hasta que termine.
6. Mandale el archivo por privado a quien te pasó Botonera. Lleva el modelo de tu Mac y los nombres de tus dispositivos de audio, pero no tu usuario.

## Desarrollo

Hace falta Node 22.12 o superior.

```bash
npm install
npm start          # corre la app
npm test           # pruebas de lógica
npm run test:app   # pruebas sobre la app real; en Windows no tapa nada ni saca el foco
npm run test:e2e   # lo mismo, y además aprieta teclas de verdad
npm run test:links # trae audios de links de verdad, menos de YouTube, que bloquea la conexión si se lo prueba seguido
npm run test:update # en Windows, actualiza de punta a punta una «Botonera Prueba»; no toca la instalada
npm run dist       # genera el instalador en dist/
npm run release    # prueba, genera los instaladores y los publica en GitHub con su etiqueta
```

Para publicar una versión: contar qué trae en `CAMBIOS.md`, subir el número con `npm version 1.8.0 --no-git-tag-version`, hacer commit y correr `npm run release`. Hace falta Windows y [GitHub CLI](https://cli.github.com/) con la sesión iniciada.

La versión de Mac no se puede armar desde Windows: `npm run release` la pide a dos Mac de GitHub, uno con chip Apple y otro Intel (`.github/workflows/mac.yml`), que la instalan, le corren las pruebas y generan el informe. Son gratis en repos públicos, y corren solo cuando se publica. A veces no hay uno libre: alcanza con que la apruebe el otro.

La letra es Barlow Semi Condensed, con licencia OFL (`src/renderer/fonts/LICENSE.txt`). El filtro de ruido es DeepFilterNet3, con licencia MIT; su origen y cómo actualizarlo están en `src/renderer/ruido/ORIGEN.md`. Los `.zip` se leen y escriben con yauzl y yazl, y en Windows se actualiza con electron-updater, los tres con licencia MIT. El audio de los links lo trae yt-dlp, que no viene en el instalador: la app lo baja de su página oficial y comprueba su suma antes de usarlo.
