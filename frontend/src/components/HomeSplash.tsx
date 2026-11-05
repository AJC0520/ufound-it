import { useEffect, useState } from 'react'
import './HomeSplash.css'

// 'peek': the green alien leans on the end of the heading. 'chase': it was poked, so
// both aliens run out of the box. 'away': nobody is there for a while.
type Phase = 'peek' | 'chase' | 'away'

// How long the chase lasts, and how long the box stays empty after it.
const CHASE_MS = 3800
const AWAY_MS = 3500

// Read once, since the page only needs it to decide whether the aliens
// move at all. The CSS handles the same setting for the animations.
function prefersReducedMotion() {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

type Variant = 'green' | 'purple'

/**
 * An alien, drawn so its feet are at y = 0. Its size follows the font size
 * of the heading it sits in. Running swings its arms and legs. Leaning has
 * one hand reaching out to the left, to rest on the question mark, and the
 * other on its hip, which waves when the alien is hovered or focused.
 */
function Alien({
  variant,
  pose = 'run',
}: {
  variant: Variant
  pose?: 'run' | 'lean'
}) {
  return (
    <svg
      className={`splash__alien splash__alien--${variant}`}
      viewBox="-30 -100 60 100"
      aria-hidden="true"
      focusable="false"
    >
      <g className="splash__leg splash__leg--a">
        <path className="splash__limb" d="M-6 -24 L-8 -2" />
      </g>
      <g className="splash__leg splash__leg--b">
        <path className="splash__limb" d="M6 -24 L8 -2" />
      </g>
      {pose === 'lean' ? (
        <>
          <path className="splash__limb" d="M-12 -42 Q-20 -46 -26 -48" />
          <circle className="splash__skin" cx="-27" cy="-48" r="4.5" />
          {/* The free arm, resting on the hip until the alien is hovered. */}
          <g className="splash__raise">
            <g className="splash__wave">
              <path className="splash__limb" d="M12 -42 Q28 -38 21 -21" />
              <circle className="splash__skin" cx="21" cy="-21" r="5" />
            </g>
          </g>
        </>
      ) : (
        <>
          <g className="splash__arm splash__arm--a">
            <path className="splash__limb" d="M-12 -42 Q-22 -34 -20 -26" />
          </g>
          <g className="splash__arm splash__arm--b">
            <path className="splash__limb" d="M12 -42 Q22 -34 20 -26" />
          </g>
        </>
      )}
      <ellipse className="splash__skin" cx="0" cy="-35" rx="14" ry="15" />
      {variant === 'green' ? (
        <>
          <path className="splash__limb" d="M0 -82 L0 -92" />
          <circle className="splash__skin" cx="0" cy="-94" r="4" />
        </>
      ) : (
        <>
          <path className="splash__limb" d="M-8 -80 Q-13 -90 -19 -92" />
          <path className="splash__limb" d="M8 -80 Q13 -90 19 -92" />
          <circle className="splash__skin" cx="-20" cy="-93" r="3.5" />
          <circle className="splash__skin" cx="20" cy="-93" r="3.5" />
        </>
      )}
      <ellipse className="splash__skin" cx="0" cy="-64" rx="23" ry="20" />
      <ellipse
        className="splash__eye"
        cx="-10"
        cy="-64"
        rx="6"
        ry="9"
        transform="rotate(18 -10 -64)"
      />
      <ellipse
        className="splash__eye"
        cx="10"
        cy="-64"
        rx="6"
        ry="9"
        transform="rotate(-18 10 -64)"
      />
      <circle className="splash__glint" cx="-12" cy="-68" r="1.8" />
      <circle className="splash__glint" cx="8" cy="-68" r="1.8" />
      <path className="splash__mouth" d="M-5 -52 Q0 -48 5 -52" />
    </svg>
  )
}

/**
 * The landing page's header: a short welcome, with a green alien leaning
 * on the question mark at the end of the heading. Pressing it is an easter egg. A purple alien
 * joins it and chases it out of the box, and a while later the green one
 * leans on the question mark again.
 *
 * The aliens are decoration, so they are hidden from screen readers, apart
 * from the button around the one that can be poked. For users who asked for
 * less motion the alien stays where it is and isn't a button. The chase
 * takes under four seconds and only starts when it is asked for, so it
 * needs no pause button.
 */
function HomeSplash() {
  const [phase, setPhase] = useState<Phase>('peek')
  const [reducedMotion] = useState(prefersReducedMotion)

  // The chase and the empty box end by themselves.
  useEffect(() => {
    if (phase === 'peek') return
    const timer = setTimeout(
      () => setPhase(phase === 'chase' ? 'away' : 'peek'),
      phase === 'chase' ? CHASE_MS : AWAY_MS,
    )
    return () => clearTimeout(timer)
  }, [phase])

  function poke() {
    if (phase === 'peek') setPhase('chase')
  }

  return (
    <section
      className="splash"
      aria-labelledby="splash-heading"
      data-phase={phase}
    >
      {/* The label stands in for the content, so the alien's button inside
          doesn't become part of the heading's name. */}
      <h1 id="splash-heading" aria-label="Something up there?">
        Something up there
        <span className="splash__anchor">
          ?
          {reducedMotion ? (
            <span className="splash__leaner">
              <Alien variant="green" pose="lean" />
            </span>
          ) : (
            <>
              {/* Stays in place while the aliens are away, so keyboard
                  focus isn't lost, but then does nothing. */}
              <button
                type="button"
                className="splash__leaner"
                aria-label="Poke the alien"
                aria-disabled={phase !== 'peek'}
                onClick={poke}
              >
                <Alien variant="green" pose="lean" />
              </button>
              {phase === 'chase' && (
                <>
                  <span className="splash__runner splash__runner--green">
                    <Alien variant="green" />
                  </span>
                  <span className="splash__runner splash__runner--purple">
                    <Alien variant="purple" />
                  </span>
                </>
              )}
            </>
          )}
        </span>
      </h1>
      <p>
        Browse UFO sightings reported from all over the world, or report the one
        you saw.
      </p>
    </section>
  )
}

export default HomeSplash
