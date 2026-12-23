import { defineConfig } from 'vite'

// GitHub Pages publishes this repository under /chian3d/.
// Override VITE_BASE when deploying to a different path or custom domain.
export default defineConfig({
  base: process.env.VITE_BASE || '/',
})
