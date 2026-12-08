import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Os arquivos de app/public (pedal_core.wasm, core-glue.js, pedal-worklet.js, irs/) são servidos como estão:
// o AudioWorklet os carrega por URL, fora do bundle.
export default defineConfig({
  plugins: [react()],
  base: './',
  server: { port: 5173, strictPort: false },
});
