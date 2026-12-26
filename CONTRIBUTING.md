# Contributing

Thanks for helping. For a bug or a small fix, open a pull request directly. For a new feature, open an issue first so we can agree on it before you spend time. Please follow the [code of conduct](CODE_OF_CONDUCT.md).

## Setup

You need Node 22.18 or newer (the tests run TypeScript directly).

```sh
npm ci
npm run check   # lint, type-check, tests with coverage, build, package checks
```

Try it on pages with known problems:

```sh
npm run demo    # http://localhost:4173
```

## Where things are

| Path | What it does |
|---|---|
| `src/index.ts` | `mount()` and the script tag |
| `src/core/` | measures, finds causes, builds issues. No interface code |
| `src/ui/` | the `<pulse-wharf>` element and its pages |
| `src/react/` | the React component and the re-render hook |
| `src/cli/` | the command line |
| `types/` | the public types |
| `test-page/` | pages with known problems, and one with none |

The rules for code are in [AGENTS.md](AGENTS.md#code-rules).

## Documenting changes

Every change follows the documentation contract in [AGENTS.md](AGENTS.md), for people and AI agents alike: user-facing changes go into [CHANGELOG.md](CHANGELOG.md) with Before/After code when users must adapt, docs are updated in place, and non-obvious decisions get a record in [docs/src/content/docs/decisions/](docs/src/content/docs/decisions/index.md). CI checks the changelog part.

## Docs site

The site at [alibakhshandeh.github.io/pulsewharf](https://alibakhshandeh.github.io/pulsewharf/) is built with [Starlight](https://starlight.astro.build) from `docs/`. Pages are Markdown or MDX files in `docs/src/content/docs/`; the folder decides the sidebar group. It is deployed when `main` changes.

```sh
cd docs
npm install
npm run dev     # http://localhost:4321/pulsewharf/
```

## Tests

```sh
npm test                                   # unit tests
npm run build && npm run test:browser      # the widget and the command line in real browsers
npm run build && npm run test:frameworks   # one small app per framework
node test/frameworks/run.ts vue nuxt       # only these
```

The browser tests need `npx playwright install chromium firefox webkit`, and Chrome for the command line. `BROWSERS=chromium` limits them to one browser. CI runs everything.

`src/core/fuzz.test.ts` gives random input to the code that reads what a page, a server or a file says, and runs with the unit tests. A failure prints the smallest input that breaks the rule: fix the cause, and add that input as a normal test. To search longer: `FUZZ_RUNS=100000 node --test src/core/fuzz.test.ts`.

`npm run test:coverage` fails under 65% of lines. Code that only runs in a browser is covered by the browser tests and not counted.

`npm run size` fails when the widget grows past the budget in `scripts/bundle-size.ts`. If the growth is worth it, raise the budget in the same pull request and say why.

## Pull requests

Keep one topic per pull request and make sure `npm run check` passes. `main` accepts changes only through pull requests, and a pull request can be merged only when CI passes. Versions follow [semver](https://semver.org).

## Releasing

Maintainers release in two steps:

1. A pull request sets the new `version` in `package.json` (and `package-lock.json`), and moves the `Unreleased` entries of `CHANGELOG.md` under that version with the date.
2. After it is merged, push a tag for that version on `main`:

   ```sh
   git switch main && git pull --ff-only
   git tag v1.0.1 && git push origin v1.0.1
   ```

The [Release workflow](.github/workflows/release.yml) checks that the tag is on `main` and matches `package.json`, runs `npm run check`, and stages the version on npm with [trusted publishing](https://docs.npmjs.com/trusted-publishers): no npm token, and npm shows where the package was built. Nobody publishes from their own machine.

3. A maintainer opens the package on npmjs.com, checks the staged version and approves it with their 2FA. Only then can people install it. A staged version that is wrong is rejected, and nothing is published.
4. The workflow also drafts a GitHub release with that version's changelog. Once the version is live on npm, open **Releases**, check the draft and publish it: people who watch the releases, and Dependabot pull requests, get these notes. If the version was rejected, delete the draft.

### The browser extension

It has its own version, in `extension/manifest.json`, and is not part of the npm package. Raise that version, run `npm run pack:extension`, and upload `pulsewharf-chrome.zip` to the Chrome Web Store. The texts and images for the store are in [store/](store/chrome.md).
