import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('.', import.meta.url))
const packageJson = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))
const commit = process.env.GITHUB_SHA ?? execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()

// https://vite.dev/config/
export default defineConfig({
  base: '/azure-mc-builder/',
  plugins: [react()],
  define: {
    __MC_BUILDER_VERSION__: JSON.stringify(packageJson.version),
    __MC_BUILDER_COMMIT__: JSON.stringify(commit),
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (id.includes('node_modules')) {
            if (id.includes('@fluentui')) return 'vendor-fluent';
            if (id.includes('react-dom') || id.includes('/react/')) return 'vendor-react';
            if (id.includes('jszip') || id.includes('uuid') || id.includes('zustand')) return 'vendor-utils';
          }
        },
      },
    },
  },
})
