import { build } from 'vite';

await build({
  configFile: false,
  publicDir: false,
  build: {
    ssr: 'src/node/cli.ts',
    outDir: 'dist/cli',
    emptyOutDir: true,
    rolldownOptions: { output: { entryFileNames: 'mc-builder.js' } },
  },
});
