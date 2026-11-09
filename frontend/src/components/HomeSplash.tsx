import { lazy, Suspense, useState } from 'react'
import HomeDiscover from './HomeDiscover'
import SplashAlien from './SplashAlien'
import './HomeSplash.css'

// The scene behind the alien is only downloaded if someone is about to poke it.
const loadScene = () => import('./SplashScene')
const SplashScene = lazy(loadScene)

// Read once, since the page only needs it to decide whether the aliens
// move at all. The CSS handles the same setting for the animations.
function prefersReducedMotion() {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

/**
 * The landing page's header: a short welcome, with a green alien leaning on
 * the question mark at the end of the heading. Pressing it is an easter egg, a
 * short silent film (see SplashScene.tsx). Pressing it again, or Escape, skips
 * the rest.
 *
 * The aliens are decoration, so they are hidden from screen readers, apart
 * from the button around the one that can be poked, and a sentence saying what
 * happens when it is. For users who asked for less motion the alien stays
 * where it is and isn't a button.
 */
function HomeSplash() {
  const [playing, setPlaying] = useState(false)
  const [reducedMotion] = useState(prefersReducedMotion)
  const [hero, setHero] = useState<HTMLElement | null>(null)

  return (
    <section
      ref={setHero}
      className="splash"
      aria-labelledby="splash-heading"
      data-playing={playing || undefined}
    >
      <div className="splash__intro">
        {/* The label stands in for the content, so the alien's button inside
            doesn't become part of the heading's name. */}
        <h1 id="splash-heading" aria-label="Something up there?">
          Something up there
          <span className="splash__anchor">
            <span className="splash__mark">?</span>
            {reducedMotion ? (
              <span className="splash__leaner">
                <SplashAlien variant="green" />
              </span>
            ) : (
              <button
                type="button"
                className="splash__leaner"
                aria-label={playing ? 'Skip the scene' : 'Poke the alien'}
                onPointerEnter={() => void loadScene()}
                onFocus={() => void loadScene()}
                onClick={() => setPlaying((value) => !value)}
              >
                <SplashAlien variant="green" />
              </button>
            )}
          </span>
        </h1>
        <p>
          Browse UFO sightings reported from all over the world, or report the
          one you saw.
        </p>
        <p className="splash__status" role="status">
          {playing &&
            'A flying saucer beams down a purple alien, which chases the green one around the page.'}
        </p>
      </div>
      <HomeDiscover />
      {playing && hero && (
        <Suspense fallback={null}>
          <SplashScene hero={hero} onEnd={() => setPlaying(false)} />
        </Suspense>
      )}
    </section>
  )
}

export default HomeSplash
