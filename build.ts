import { build } from 'esbuild'

const web = { bundle: true, logLevel: 'info' } as const
await Promise.all([
  build({ ...web, entryPoints: ['src/index.ts'], format: 'esm', outfile: 'dist/pulsewharf.js' }),
  build({ ...web, entryPoints: ['src/index.ts'], format: 'iife', minify: true, outfile: 'dist/pulsewharf.min.js' }),
  build({ ...web, entryPoints: ['src/react/index.ts'], format: 'esm', external: ['react', 'pulsewharf'], outfile: 'dist/react.js' }),
  build({ ...web, entryPoints: ['src/react/auto.ts'], format: 'esm', outfile: 'dist/react-hook.js' }),
  build({ ...web, entryPoints: ['src/react/auto.ts'], format: 'iife', minify: true, outfile: 'dist/react-hook.min.js' }),
  build({ ...web, entryPoints: ['src/cli/inject.ts'], format: 'iife', minify: true, outfile: 'dist/inject.js' }),
  build({ ...web, entryPoints: ['src/cli/main.ts'], format: 'esm', platform: 'node', packages: 'external', outfile: 'dist/cli.js' }),
])
