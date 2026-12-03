import { defineConfig } from 'vite';
import { boothStt } from './tools/stt/vite-plugin';

// GitHub Pages serves the site at /code-booth/; local dev serves at /.
// Local dev also serves /stt: speech-to-text on this machine (tools/stt).
export default defineConfig({
  base: process.env.PAGES_BASE ?? '/',
  plugins: [boothStt(__dirname)],
});
