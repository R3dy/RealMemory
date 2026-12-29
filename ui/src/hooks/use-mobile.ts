import * as React from "react"

const MOBILE_BREAKPOINT = 768

/**
 * True while the viewport is narrower than `breakpoint` CSS pixels
 * (768 by default, the phone layout). Pages with a split view can pass a
 * wider breakpoint to stay single-column on tablets.
 */
export function useIsMobile(breakpoint: number = MOBILE_BREAKPOINT) {
  const [isMobile, setIsMobile] = React.useState<boolean | undefined>(undefined)

  React.useEffect(() => {
    const mql = window.matchMedia(`(max-width: ${breakpoint - 1}px)`)
    const onChange = () => {
      setIsMobile(window.innerWidth < breakpoint)
    }
    mql.addEventListener("change", onChange)
    setIsMobile(window.innerWidth < breakpoint)
    return () => mql.removeEventListener("change", onChange)
  }, [breakpoint])

  return !!isMobile
}
