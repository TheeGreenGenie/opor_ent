// @ts-check
import { defineConfig } from 'astro/config';

// GitHub Pages serves project sites from /<repo>/. The deploy workflow sets
// BASE_PATH (e.g. "/opor-site/") and SITE_URL; locally both default to the root.
const base = process.env.BASE_PATH || '/';

export default defineConfig({
  site: process.env.SITE_URL || 'http://localhost:4321',
  base,
  trailingSlash: 'always',
  build: { format: 'directory' },
  prefetch: { prefetchAll: true, defaultStrategy: 'hover' },
  devToolbar: { enabled: false },
});
