<div align="center">

<img src="https://raw.githubusercontent.com/AliBakhshandeh/pulsewharf/main/.github/assets/logo.svg" alt="" width="140">

# pulsewharf

**Finds why your page is slow, and tells you how to fix it.**<br>
Web vitals, SEO, accessibility, network and errors, in one dev widget and one command line.

<a href="https://alibakhshandeh.github.io/pulsewharf/"><img src="https://img.shields.io/badge/docs-alibakhshandeh.github.io%2Fpulsewharf-16a34a" alt="Documentation"></a> <a href="https://github.com/AliBakhshandeh/pulsewharf/actions/workflows/ci.yml"><img src="https://github.com/AliBakhshandeh/pulsewharf/actions/workflows/ci.yml/badge.svg" alt="CI"></a> <a href="https://scorecard.dev/viewer/?uri=github.com/AliBakhshandeh/pulsewharf"><img src="https://api.scorecard.dev/projects/github.com/AliBakhshandeh/pulsewharf/badge" alt="OpenSSF Scorecard"></a> <a href="https://www.bestpractices.dev/projects/18675"><img src="https://www.bestpractices.dev/projects/18675/badge" alt="OpenSSF Best Practices"></a> <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License: MIT"></a> <img src="https://img.shields.io/badge/types-included-3178c6?logo=typescript&logoColor=white" alt="Types included">

[**Documentation**](https://alibakhshandeh.github.io/pulsewharf/) · [Quick start](#quick-start) · [Command line](#command-line) · [Contributing](CONTRIBUTING.md)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/AliBakhshandeh/pulsewharf/main/.github/assets/widget-dark.png">
  <img src="https://raw.githubusercontent.com/AliBakhshandeh/pulsewharf/main/.github/assets/widget-light.png" alt="The widget: a score per web vital, the first problem to fix, and the timeline of the page load with a fix under each problem" width="860">
</picture>

</div>

---

- **Causes, not only scores.** "The LCP image is lazy-loaded", with the element, the time it cost and the line to change.
- **From problem to fix.** Copy a complete prompt for your AI assistant, reload, and see whether the change worked.
- **Any framework, or none.** Tested on every change with React, Next.js, React Router, Vue, Nuxt, Svelte, SvelteKit, Angular, Solid, Preact, Lit, Astro and plain JavaScript.
- **Budgets in CI.** Fail the build when a page gets slower, larger or less accessible.
- **Private.** The widget sends nothing anywhere, and removes query values such as `?token=…` from reports.

## Quick start

A plain page needs one tag:

```html
<script src="https://cdn.jsdelivr.net/npm/pulsewharf@1.2.1/dist/pulsewharf.min.js" data-auto></script>
```

With a bundler:

```sh
npm install --save-dev pulsewharf
```

```js
// the entry file of a Vite app
if (import.meta.env.DEV) import('pulsewharf').then(({ mount }) => mount())
```

In React and Next.js, render the component once near the root:

```tsx
import { Pulsewharf } from 'pulsewharf/react'

{process.env.NODE_ENV === 'development' && <Pulsewharf />}
```

There is a [guide for each framework](https://alibakhshandeh.github.io/pulsewharf/start/quick-start/).

## Browser extension

The same widget on any site, from a button in the toolbar, without adding it to a project. In Chrome it also tests the page as mobile or desktop, with a slower network and CPU. It is not in the stores yet: [install it from the source](https://alibakhshandeh.github.io/pulsewharf/reference/extension/).

## Command line

```sh
npx pulsewharf https://example.com                          # median of 5 loads on a slow phone
npx pulsewharf https://example.com --budget budget.json     # exits with 1 over a limit
npx pulsewharf https://example.com --memory '#open' --memory '#close'
npx pulsewharf --sitemap https://example.com/sitemap.xml    # every page, worst first
```

It needs Node 22 or newer and Chrome, and writes a report you can open in any browser. [Every option](https://alibakhshandeh.github.io/pulsewharf/reference/cli/).

## Reading the results

- "measured" was seen on this page load. "likely" is a cause to check.
- Scores use the official Web Vitals limits. They do not equal Lighthouse scores.
- Test a production build: numbers from a dev server are not comparable.
- Automatic accessibility checks find only part of all problems.
- Chromium gives the most detail. Browsers without a metric show "No support", never zero.

## License

[MIT](LICENSE)
