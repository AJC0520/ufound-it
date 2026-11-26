import { useEffect, useLayoutEffect, useRef } from 'react'
import { direct } from './splash-choreography'
import SplashAlien from './SplashAlien'
import './SplashScene.css'

// The scene itself, and what it shows when, is in splash-choreography.ts.

interface SplashSceneProps {
  hero: HTMLElement
  onEnd: () => void
}

/**
 * The stage and the actors that are only there during the scene. Green is not
 * one of them. It is the alien on the page, so it starts from where it stands
 * and is back there at the end, with nothing to swap.
 */
function SplashScene({ hero, onEnd }: SplashSceneProps) {
  const stageRef = useRef<HTMLDivElement>(null)
  const onEndRef = useRef(onEnd)
  useEffect(() => {
    onEndRef.current = onEnd
  })

  useLayoutEffect(() => {
    const stage = stageRef.current
    if (!stage || typeof stage.animate !== 'function') {
      onEndRef.current()
      return
    }
    const animations = direct(hero, stage)
    let stopped = false
    Promise.all(animations.map((animation) => animation.finished))
      .then(() => {
        if (!stopped) onEndRef.current()
      })
      .catch(() => {})
    return () => {
      stopped = true
      animations.forEach((animation) => animation.cancel())
    }
  }, [hero])

  useEffect(() => {
    function skip(event: KeyboardEvent) {
      if (event.key === 'Escape') onEndRef.current()
    }
    document.addEventListener('keydown', skip)
    return () => document.removeEventListener('keydown', skip)
  }, [])

  return (
    <div ref={stageRef} className="scene" aria-hidden="true">
      <div className="scene__dim" />
      <div className="scene__origin">
        <div className="scene__saucer">
          <div className="scene__beam" />
          <svg
            className="scene__saucer-body"
            viewBox="16 30 88 30"
            focusable="false"
          >
            {/* The saucer from the logo. */}
            <path className="scene__dome" d="M43 47 a17 15 0 0 1 34 0 Z" />
            <ellipse className="scene__hull" cx="60" cy="50" rx="42" ry="10" />
            <ellipse className="scene__deck" cx="60" cy="48" rx="42" ry="7" />
            <circle className="scene__light" cx="34" cy="52" r="2.6" />
            <circle className="scene__light" cx="60" cy="55" r="2.6" />
            <circle className="scene__light" cx="86" cy="52" r="2.6" />
          </svg>
        </div>
        <span className="scene__shadow scene__shadow--green" />
        <span className="scene__shadow scene__shadow--purple" />
        <svg className="scene__pow" viewBox="-30 -30 60 60" focusable="false">
          <path d="M0 -28 L7 -10 L24 -17 L13 -2 L28 8 L9 9 L8 27 L-3 12 L-19 21 L-12 4 L-28 -5 L-10 -8 Z" />
        </svg>
        <div className="scene__purple">
          <SplashAlien variant="purple" />
        </div>
      </div>
      <div className="scene__bar scene__bar--top" />
      <div className="scene__bar scene__bar--bottom" />
    </div>
  )
}

export default SplashScene
