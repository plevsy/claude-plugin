import { copyFileSync } from 'node:fs'
import { defineConfig } from 'tsup'

// The signed catalog status prices from offline goes beside each build, read
// at run time (src/catalog/source.ts) rather than compiled in: the plugin is
// one file the hook loads, and a catalog inside it would be loaded on every
// hook for nothing.
const copyCatalog = (to: string) => async () => copyFileSync('src/catalog/catalog.json', `${to}/catalog.json`)

// Two builds of the same source:
// - dist/: the npm package. @plevsy/sdk stays a dependency, and each command
//   is its own chunk, so `plevsy-dev hook` loads only what the hook needs.
// - plugin/dist/: one self-contained file for the Claude Code plugin, which is
//   installed from this repository by `claude plugin install` without npm.
export default defineConfig([
  {
    entry: { cli: 'src/cli.ts' },
    format: ['esm'],
    platform: 'node',
    target: 'node20',
    splitting: true,
    treeshake: true,
    clean: true,
    sourcemap: false,
    external: ['@plevsy/sdk'],
    banner: { js: '#!/usr/bin/env node' },
    onSuccess: copyCatalog('dist'),
  },
  {
    entry: { 'plevsy-dev': 'src/cli.ts' },
    outDir: 'plugin/dist',
    outExtension: () => ({ js: '.mjs' }),
    format: ['esm'],
    platform: 'node',
    target: 'node20',
    splitting: false,
    treeshake: true,
    clean: true,
    noExternal: [/.*/],
    // Development may link the SDK from a checkout of its own; esbuild names a
    // bundled module by its path, and following the link would name that
    // checkout's path in the published file. Kept as linked, it is
    // node_modules/@plevsy/sdk, as an install has it.
    esbuildOptions(options) {
      options.preserveSymlinks = true
    },
    banner: { js: '#!/usr/bin/env node' },
    onSuccess: copyCatalog('plugin/dist'),
  },
])
