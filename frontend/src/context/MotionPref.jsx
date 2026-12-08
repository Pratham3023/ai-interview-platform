import React, { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { MotionConfig } from 'framer-motion'

/*
 * Motion preference.
 * By default we follow the system setting (prefers-reduced-motion). People can
 * override it either way with the motion button in the nav; the choice is kept
 * in localStorage. The result is applied two ways:
 *  - html.reduce-motion, which the stylesheet uses to stop CSS animation;
 *  - framer-motion's MotionConfig and the useReducedMotion() hook below.
 * index.html sets the class before first paint so nothing flashes.
 */

const KEY = 'motion-pref' // 'full' | 'reduced' | absent = follow the system
const QUERY = '(prefers-reduced-motion: reduce)'

const MotionPrefContext = createContext({ reduced: false, pref: 'system', setPref: () => {}, toggle: () => {} })

const readPref = () => {
  try { return localStorage.getItem(KEY) || 'system' } catch { return 'system' }
}

export function MotionPrefProvider({ children }) {
  const [pref, setPrefState] = useState(readPref)
  const [systemReduce, setSystemReduce] = useState(() => typeof window !== 'undefined' && window.matchMedia(QUERY).matches)

  useEffect(() => {
    const mq = window.matchMedia(QUERY)
    const on = () => setSystemReduce(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])

  const reduced = pref === 'reduced' || (pref === 'system' && systemReduce)

  useEffect(() => {
    document.documentElement.classList.toggle('reduce-motion', reduced)
  }, [reduced])

  const value = useMemo(() => {
    const setPref = (p) => {
      setPrefState(p)
      try { p === 'system' ? localStorage.removeItem(KEY) : localStorage.setItem(KEY, p) } catch { /* private mode */ }
    }
    // the button flips between on and off; landing back on the system value clears the override
    const toggle = () => {
      const next = reduced ? 'full' : 'reduced'
      setPref((next === 'reduced') === systemReduce ? 'system' : next)
    }
    return { reduced, pref, setPref, toggle }
  }, [reduced, pref, systemReduce])

  return (
    <MotionPrefContext.Provider value={value}>
      <MotionConfig reducedMotion={reduced ? 'always' : 'never'}>
        {children}
      </MotionConfig>
    </MotionPrefContext.Provider>
  )
}

export const useMotionPref = () => useContext(MotionPrefContext)

/** Drop-in for framer-motion's useReducedMotion that also honours the in-app switch. */
export const useReducedMotion = () => useContext(MotionPrefContext).reduced
