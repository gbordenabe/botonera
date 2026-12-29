# Filtro de ruido

Copia sin cambios de `@workadventure/noise-suppression` 0.2.0, solo la parte de DeepFilterNet3.
No es una dependencia de npm porque arrastra más de 150 MB que la app no usa.

Para actualizarlo: `npm pack @workadventure/noise-suppression@<versión>`, copiar estos archivos desde `dist/` y correr `npm run test:e2e`.

| Archivo | SHA-256 |
|---|---|
| `deepfilternet.js` | `15cd594b524ad214dce371f6f3a4ae4955ff2176f50cf4aaf5e4ca0a1091a60e` |
| `assets/deepfilternet-worklet-processor.js` | `e91ddfeb95288e1359d61c1828c39e46474e06c8bbb4789bcd7da32c4593bb52` |
| `assets/deepfilternet/df_bg.wasm` | `8ebf2b217b80fc128505b993c8d7d7d892df5a845ab7a2516fed74b76e7fe708` |
| `assets/deepfilternet/DeepFilterNet3_onnx.tar.gz` | `c94d91f70911001c946e0fabb4aa9adc37045f45a03b56008cb0c8244cb63616` |

El modelo es idéntico al que publica <https://github.com/Rikorose/DeepFilterNet>.
