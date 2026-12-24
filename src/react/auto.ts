import { watchErrors } from '../core/errors.ts'
import { install } from './hook.ts'

// Runs before the app, so errors while it starts are seen too.
watchErrors()
install()
