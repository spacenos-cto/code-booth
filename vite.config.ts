import { defineConfig } from 'vite';

// GitHub Pages serves the site at /code-booth/; local dev serves at /.
export default defineConfig({
  base: process.env.PAGES_BASE ?? '/',
});
