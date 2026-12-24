# Changelog

All notable changes to this project. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [semver](https://semver.org).

## Unreleased

### Added

- A browser extension for Chrome and Firefox, not in the stores yet: its toolbar button opens the widget on any page, without installing anything in the project. In Chrome it also tests any site as mobile or desktop by itself, without `pulsewharf serve`. Build it with `npm run build` and load the folder `dist-extension`.

### Changed

- Without the extension, the tests as mobile or desktop are only shown on local pages, because `pulsewharf serve` tests nothing else.

### Fixed

- The widget had no styles on pages whose Content Security Policy blocks inline styles.

## 1.1.0 - 2026-12-24

### Added

- **Vitals** can test the page as mobile or desktop, with a chosen network and CPU slowdown, and shows both next to this load. It needs `npx pulsewharf serve` running on the same machine, because a page cannot slow its own browser down.
- `runs`: how many page loads such a test takes, 1 to 20, default 3. Set it with `<Pulsewharf runs={5} />`, `mount({ runs: 5 })` or `data-runs="5"` on the script tag.
- `--network` and `--cpu` for the command line. Without them it tests as before.

### Fixed

- The widget no longer runs in a page that the command line is measuring, so its own work stays out of the numbers.

## 1.0.0 - 2026-12-24

The API is now stable: breaking changes only come with a new major version. Nothing to change when you come from 0.1.0.

### Changed

- Accessibility and SEO are checked once per page after it has loaded, not only when the widget is opened. The SEO check requests the page's own HTML one more time; the widget leaves that request out of its results.

### Fixed

- The closed button said "all good" on pages with accessibility or SEO problems. It now counts them, and says "measuring" until every check is done.
- Installing the package next to an older Playwright added a second `playwright-core`, which could break the types of Playwright tests. Any `playwright-core` from 1.50 is now accepted.

## 0.1.0 - 2026-12-24

First release.

### Added

- The widget: issues with causes and fixes, web vitals, load timeline, network, errors, accessibility, SEO with tags, headings, links and media, memory, React re-renders and comparison with a saved run.
- "Copy prompt" on every issue, and a check after the next load that says whether the change worked.
- `mount()` for any framework, `<Pulsewharf />` for React, and a script tag with `data-auto` for plain pages.
- The `pulsewharf` command: median of several loads on a simulated phone, code profile, budgets, baselines, memory leaks and sitemap scans.
