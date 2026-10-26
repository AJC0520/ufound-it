import { useEffect, useRef, useState } from 'react'

/**
 * Tells whether an element has come within `rootMargin` of the viewport.
 * It stays true once it has, so content is not unmounted and fetched again
 * when the user scrolls back. Without IntersectionObserver (old browsers,
 * jsdom) it is true from the start, so the content always shows.
 */
export function useInView<T extends Element>(rootMargin = '0px') {
  const ref = useRef<T>(null)
  const [inView, setInView] = useState(
    () => typeof IntersectionObserver === 'undefined',
  )

  useEffect(() => {
    const element = ref.current
    if (inView || !element) return

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setInView(true)
          observer.disconnect()
        }
      },
      { rootMargin },
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [inView, rootMargin])

  return [ref, inView] as const
}
