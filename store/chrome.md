# Chrome Web Store

What to fill in at <https://chrome.google.com/webstore/devconsole>. Make the package with `npm run pack:extension`.

## Store listing

- **Title** and **summary**: from the manifest
- **Category**: Developer Tools
- **Language**: English
- **Store icon**: `extension/icons/128.png`
- **Screenshots**: `store/1-overview.png`, `store/2-mobile-desktop.png`, `store/3-issue.png`
- **Small promo tile**: `store/promo-440x280.png`
- **Homepage URL**: https://alibakhshandeh.github.io/pulsewharf/
- **Support URL**: https://github.com/AliBakhshandeh/pulsewharf/issues

**Description**

> Find out why a web page is slow, and how to fix it.
>
> Press the toolbar button on any page. A small panel shows a score for each web vital, the problems it found, the evidence for each one and a concrete fix.
>
> WHAT YOU GET
> • LCP, INP, CLS, FCP and TTFB, with the element, file or script behind the number
> • Tests as mobile or desktop, with a slower network and CPU, shown side by side
> • A timeline of the page load that points at what holds it up
> • Images, scripts and fonts that are too big, late or not needed
> • Accessibility problems, marked on the page
> • SEO: title, description, headings, links, structured data and social previews
> • Page errors, and slow or repeated API requests
> • A ready prompt for each problem, to paste into your AI assistant
>
> PRIVATE
> Nothing leaves your browser. No account, no analytics, no server. It runs on a page only after you press the button.
>
> While a mobile or desktop test runs, Chrome shows a bar that says pulsewharf is debugging the browser. That is how Chrome allows an extension to slow the network and CPU of a page. The bar goes away when the test ends.
>
> Open source under the MIT license. Also available as an npm package and a command line tool.

## Privacy practices

**Single purpose**

> Measures the speed, accessibility and SEO of the web page the user is on, and shows the causes of problems and how to fix them.

**Permission justifications**

- `activeTab`:
  > Lets the extension add its results panel to the current page, only when the user presses the toolbar button.
- `scripting`:
  > Adds the results panel to the current page after the user presses the toolbar button. All scripts are part of the package.
- `debugger`:
  > Used only when the user presses "Run test". The extension opens the current page in its own window, slows the network and CPU and sets the screen size of that window (Network.emulateNetworkConditions, Emulation.setCPUThrottlingRate, Emulation.setDeviceMetricsOverride), measures the load and closes the window. No other extension API can simulate a phone. It never attaches to the user's own tabs.
- `storage`:
  > Keeps the last 20 test reports in session storage, so the user can open them. They are deleted when the browser closes.

**Remote code**: No, I am not using remote code.

**Data usage**

- *Website content*: tick it. The extension reads the page to analyse it. It stays on the device.
- *User activity*: tick it. The extension measures how fast the page reacts to clicks and key presses. It stays on the device.
- *Web history*: tick it. Reports contain the address of the tested page. They stay on the device.
- Tick all three certifications.

**Privacy policy URL**: https://alibakhshandeh.github.io/pulsewharf/reference/privacy/

## Distribution

Public, all regions, free.

## Test instructions for the reviewer

> No account is needed. 1. Open any public website. 2. Press the pulsewharf button in the toolbar: a panel opens. 3. Open "Vitals", choose Mobile and press "Run test". A window opens, loads the page 3 times and closes. The results appear in the panel. "Causes and fixes" opens the full report.
