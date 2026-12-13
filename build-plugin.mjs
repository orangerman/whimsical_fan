import { build } from 'vite'

const outDir = 'plugins/personal-board/runtime'

// Keep the installed copy independent of the checkout and its node_modules.
await build({
  publicDir: false,
  ssr: { noExternal: true, external: ['vite', 'bufferutil', 'utf-8-validate'] },
  build: {
    ssr: 'server.mjs',
    outDir,
    emptyOutDir: true,
    rolldownOptions: { output: { entryFileNames: 'server.mjs' } },
  },
})
await build({ build: { outDir: outDir + '/dist' } })
