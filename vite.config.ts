import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const packageJson = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  name: string;
  version: string;
}
let commit = process.env.GITHUB_SHA ?? 'unknown'
if (commit === 'unknown') {
  try {
    commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
  } catch {
    commit = 'unknown'
  }
}
const generator = { name: packageJson.name, version: packageJson.version, commit }

// https://vite.dev/config/
export default defineConfig({
  base: '/azure-mc-builder/',
  plugins: [react()],
  define: {
    __MC_BUILDER_GENERATOR__: JSON.stringify(generator),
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
