import { useCallback, useSyncExternalStore } from "react"

const MOBILE_BREAKPOINT = 768

/**
 * True while the viewport is narrower than `breakpoint` CSS pixels
 * (768 by default, the phone layout). Pages with a split view can pass a
 * wider breakpoint to stay single-column on tablets. Right from the first
 * render, so phones never flash the wide layout.
 */
export function useIsMobile(breakpoint: number = MOBILE_BREAKPOINT) {
  const query = `(max-width: ${breakpoint - 1}px)`
  const subscribe = useCallback(
    (onChange: () => void) => {
      const mql = window.matchMedia(query)
      mql.addEventListener("change", onChange)
      return () => mql.removeEventListener("change", onChange)
    },
    [query],
  )
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches)
}
