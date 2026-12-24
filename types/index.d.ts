export interface Options {
  /** Page loads of one mobile or desktop test, 1 to 20. Default 3. */
  runs?: number
}
/** Adds the widget to the page once. Called again, it only applies the options. Does nothing on a server. */
export function mount(options?: Options): void
