export const THEMES = { auto: 'Auto', light: 'Light', dark: 'Dark' }
export const LAYOUTS = { panel: 'Floating panel', drawer: 'Side drawer', tour: 'Guided tour' }
export const NAVS = { home: 'Home page', rail: 'Icon rail', tabs: 'Tabs' }

export interface Settings {
  theme: keyof typeof THEMES
  /** where the widget sits on the page */
  layout: keyof typeof LAYOUTS
  /** how to move between its pages */
  nav: keyof typeof NAVS
}

export const DEFAULTS: Settings = { theme: 'auto', layout: 'panel', nav: 'home' }

const KEY = 'pulsewharf:settings'

export function loadSettings(): Settings {
  let saved: Partial<Settings> | null = null
  try {
    saved = JSON.parse(localStorage.getItem(KEY) ?? 'null')
  } catch {
    // Blocked or damaged storage: use the defaults.
  }
  const pick = <T extends object>(options: T, value: unknown, fallback: keyof T) => (typeof value === 'string' && Object.hasOwn(options, value) ? (value as keyof T) : fallback)
  return { theme: pick(THEMES, saved?.theme, DEFAULTS.theme), layout: pick(LAYOUTS, saved?.layout, DEFAULTS.layout), nav: pick(NAVS, saved?.nav, DEFAULTS.nav) }
}

export const isDefault = (s: Settings) => s.theme === DEFAULTS.theme && s.layout === DEFAULTS.layout && s.nav === DEFAULTS.nav

export function saveSettings(settings: Settings) {
  try {
    if (isDefault(settings)) localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, JSON.stringify(settings))
  } catch {
    // The choice still holds until the page is reloaded.
  }
}
