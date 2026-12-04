// @ts-check
import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';

const site = process.env.PUBLIC_SITE_URL || 'https://studio-recorder.example.com';

export default defineConfig({
  site,
  output: 'static',
  integrations: [react(), sitemap()],
  vite: {
    plugins: [tailwindcss()],
    resolve: {
      dedupe: ['react', 'react-dom'],
    },
    optimizeDeps: {
      include: ['@dnd-kit/core', '@dnd-kit/utilities', '@ffmpeg/ffmpeg', '@ffmpeg/util', 'mediabunny', 'react', 'react-dom/client'],
    },
  },
});
