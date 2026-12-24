// The smallest app per framework, set up the way its guide in docs/ says. Each runs on its own dev server, where people use the widget.
export interface App {
  deps: Record<string, string>
  files: Record<string, string>
  /** the dev server; $PORT is replaced */
  dev: string
  /** the app loads the React hook, so renders must be seen */
  hook?: boolean
}

const VITE = '^8.4.5'
const MOUNT = `if (import.meta.env.DEV) import('pulsewharf').then(({ mount }) => mount())\n`
const html = (entry: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Test app</title></head><body><div id="app"></div><script type="module" src="${entry}"></script></body></html>`
const config = (plugin: string, call: string) => `import { defineConfig } from 'vite'\nimport ${plugin}\nexport default defineConfig({ plugins: [${call}] })\n`

const vite = (deps: Record<string, string>, files: Record<string, string>, entry = '/main.js'): App => ({
  deps: { vite: VITE, ...deps },
  files: { 'index.html': html(entry), ...files },
  dev: 'vite --port $PORT --strictPort --host 127.0.0.1',
})

const REACT = { react: '^19.3.1', 'react-dom': '^19.3.1' }
const REACT_TYPES = { typescript: '^5.9.3', '@types/react': '^19.3.4', '@types/node': '^22.20.8' }

export const apps: Record<string, App> = {
  vanilla: vite({}, { 'main.js': `${MOUNT}document.querySelector('#app').innerHTML = '<h1>Hello</h1>'\n` }),

  react: {
    ...vite(
      { ...REACT, '@vitejs/plugin-react': '^6.0.0' },
      {
        'vite.config.js': config(`react from '@vitejs/plugin-react'`, 'react()'),
        'main.jsx': `import 'pulsewharf/react-hook'
import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Pulsewharf } from 'pulsewharf/react'

function App() {
  const [ready, setReady] = useState(false)
  useEffect(() => setReady(true), [])
  return <><h1>Hello {String(ready)}</h1>{import.meta.env.DEV && <Pulsewharf />}</>
}
createRoot(document.querySelector('#app')).render(<App />)
`,
      },
      '/main.jsx',
    ),
    hook: true,
  },

  vue: vite(
    { vue: '^3.5.48', '@vitejs/plugin-vue': '^6.1.2' },
    {
      'vite.config.js': config(`vue from '@vitejs/plugin-vue'`, 'vue()'),
      'App.vue': `<template><h1>Hello</h1></template>\n`,
      'main.js': `import { createApp } from 'vue'\nimport App from './App.vue'\ncreateApp(App).mount('#app')\n${MOUNT}`,
    },
  ),

  svelte: vite(
    { svelte: '^5.63.0', '@sveltejs/vite-plugin-svelte': '^7.4.0' },
    {
      'vite.config.js': config(`{ svelte } from '@sveltejs/vite-plugin-svelte'`, 'svelte()'),
      'App.svelte': `<h1>Hello</h1>\n`,
      'main.js': `import { mount as mountApp } from 'svelte'\nimport App from './App.svelte'\nmountApp(App, { target: document.querySelector('#app') })\n${MOUNT}`,
    },
  ),

  solid: vite(
    { 'solid-js': '^1.9.0', 'vite-plugin-solid': '^2.11.17' },
    {
      'vite.config.js': config(`solid from 'vite-plugin-solid'`, 'solid()'),
      'main.jsx': `import { render } from 'solid-js/web'\nrender(() => <h1>Hello</h1>, document.querySelector('#app'))\n${MOUNT}`,
    },
    '/main.jsx',
  ),

  preact: vite(
    { preact: '^10.27.0', '@preact/preset-vite': '^2.10.6' },
    {
      'vite.config.js': config(`preact from '@preact/preset-vite'`, 'preact()'),
      'main.jsx': `import { render } from 'preact'\nrender(<h1>Hello</h1>, document.querySelector('#app'))\n${MOUNT}`,
    },
    '/main.jsx',
  ),

  lit: vite(
    { lit: '^3.3.3' },
    {
      'main.js': `import { html, LitElement } from 'lit'
customElements.define('my-app', class extends LitElement { render() { return html\`<h1>Hello</h1>\` } })
document.querySelector('#app').innerHTML = '<my-app></my-app>'
${MOUNT}`,
    },
  ),

  next: {
    deps: { next: '^16.5.3', ...REACT, ...REACT_TYPES },
    files: {
      'instrumentation-client.ts': `if (process.env.NODE_ENV === 'development') require('pulsewharf/react-hook')\n`,
      'app/layout.tsx': `import { Pulsewharf } from 'pulsewharf/react'
import type { ReactNode } from 'react'

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en"><body>{children}{process.env.NODE_ENV === 'development' && <Pulsewharf />}</body></html>
}
`,
      'app/page.tsx': `export default function Page() { return <h1>Hello</h1> }\n`,
    },
    dev: 'next dev -p $PORT -H 127.0.0.1',
    hook: true,
  },

  nuxt: {
    deps: { nuxt: '^4.7.1' },
    files: {
      'nuxt.config.ts': `export default defineNuxtConfig({ compatibilityDate: '2026-01-01', telemetry: false })\n`,
      'app/app.vue': `<template><h1>Hello</h1></template>\n`,
      'app/plugins/pulsewharf.client.ts': `export default defineNuxtPlugin(() => {\n  if (import.meta.dev) import('pulsewharf').then(({ mount }) => mount())\n})\n`,
    },
    dev: 'nuxt dev --port $PORT --host 127.0.0.1',
  },

  sveltekit: {
    deps: { vite: VITE, svelte: '^5.63.0', '@sveltejs/kit': '^3.7.0', '@sveltejs/vite-plugin-svelte': '^7.4.0' },
    files: {
      'vite.config.js': config(`{ sveltekit } from '@sveltejs/kit/vite'`, 'sveltekit()'),
      'src/app.html': `<!doctype html><html lang="en"><head>%sveltekit.head%</head><body><div>%sveltekit.body%</div></body></html>`,
      'src/routes/+page.svelte': `<h1>Hello</h1>\n`,
      'src/hooks.client.js': `import { dev } from '$app/environment'\n\nif (dev) import('pulsewharf').then(({ mount }) => mount())\n`,
    },
    dev: 'vite dev --port $PORT --strictPort --host 127.0.0.1',
  },

  astro: {
    deps: { astro: '^7.5.3' },
    files: {
      'src/pages/index.astro': `<html lang="en"><head><title>Test app</title></head><body><h1>Hello</h1><script>\n${MOUNT}</script></body></html>\n`,
    },
    dev: 'astro dev --port $PORT --host 127.0.0.1',
  },

  'react-router': {
    deps: { ...REACT, ...REACT_TYPES, vite: VITE, 'react-router': '^8.5.5', '@react-router/dev': '^8.5.5', '@react-router/node': '^8.5.5', isbot: '^5.1.0' },
    files: {
      'vite.config.ts': config(`{ reactRouter } from '@react-router/dev/vite'`, 'reactRouter()'),
      'app/routes.ts': `import { index } from '@react-router/dev/routes'\nexport default [index('home.tsx')]\n`,
      'app/home.tsx': `export default function Home() { return <h1>Hello</h1> }\n`,
      'app/root.tsx': `import { Pulsewharf } from 'pulsewharf/react'
import { Meta, Outlet, Scripts } from 'react-router'

export default function Root() {
  return <html lang="en"><head><Meta /></head><body><Outlet />{import.meta.env.DEV && <Pulsewharf />}<Scripts /></body></html>
}
`,
    },
    dev: 'react-router dev --port $PORT --host 127.0.0.1',
  },

  angular: {
    deps: { '@angular/core': '^22.3.4', '@angular/common': '^22.3.4', '@angular/compiler': '^22.3.4', '@angular/platform-browser': '^22.3.4', '@angular/build': '^22.0.0', '@angular/cli': '^22.0.0', '@angular/compiler-cli': '^22.3.4', rxjs: '^7.8.0', tslib: '^2.8.0' },
    files: {
      'angular.json': JSON.stringify({
        version: 1,
        cli: { analytics: false },
        projects: {
          app: {
            projectType: 'application',
            root: '',
            sourceRoot: 'src',
            architect: {
              build: { builder: '@angular/build:application', options: { browser: 'src/main.ts', index: 'src/index.html', tsConfig: 'tsconfig.json', optimization: false } },
              serve: { builder: '@angular/build:dev-server', options: { buildTarget: 'app:build' } },
            },
          },
        },
      }),
      'tsconfig.json': JSON.stringify({ compilerOptions: { target: 'ES2022', module: 'preserve', moduleResolution: 'bundler', strict: true, skipLibCheck: true, experimentalDecorators: true }, files: ['src/main.ts'] }),
      'src/index.html': `<!doctype html><html lang="en"><head><title>Test app</title><base href="/"></head><body><app-root></app-root></body></html>`,
      'src/main.ts': `import { Component, isDevMode } from '@angular/core'
import { bootstrapApplication } from '@angular/platform-browser'

@Component({ selector: 'app-root', template: '<h1>Hello</h1>' })
class App {}

bootstrapApplication(App)
if (isDevMode()) import('pulsewharf').then(({ mount }) => mount())
`,
    },
    dev: 'ng serve --port $PORT --host 127.0.0.1',
  },
}
