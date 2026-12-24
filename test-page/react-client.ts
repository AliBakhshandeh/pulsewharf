import '../src/react/auto.ts'
import { createElement } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { App } from './react-app.ts'

hydrateRoot(document.querySelector('#root')!, createElement(App))
