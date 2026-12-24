'use client'

import { useEffect } from 'react'
import type { Options } from '../index.ts'

/** Adds the widget after the app is interactive, so it stays out of the measured load. */
export function Pulsewharf({ runs }: Options): null {
  useEffect(() => {
    void import('pulsewharf').then((m) => m.mount({ runs }))
  }, [runs])
  return null
}
