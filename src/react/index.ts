'use client'

import { useEffect } from 'react'

/** Adds the widget after the app is interactive, so it stays out of the measured load. */
export function Pulsewharf(): null {
  useEffect(() => {
    void import('pulsewharf').then((m) => m.mount())
  }, [])
  return null
}
