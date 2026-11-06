import { useEffect, useLayoutEffect, useRef } from 'react'
import SplashAlien from './SplashAlien'
import './SplashScene.css'

/*
 * The easter egg behind the alien on the home page: a small silent film, about
 * 15 seconds long, played on top of the hero. This file is only downloaded if
 * someone is about to poke the alien, so nobody else pays for it.
 *
 * It uses the browser's Web Animations API and no library. Everything moves on
 * one clock, so every cue below is simply a time in milliseconds, and the
 * scene can be stopped at any moment by cancelling the animations, which puts
 * every part back in its resting pose.
 *
 *    0  Green is poked and jumps. The question mark springs, let go of.
 * 1250  The lights go down. A saucer banks in, and Green's eyes follow it.
 * 2300  It beams Purple down, who lands with a squash. The saucer leaves.
 * 3900  An awkward stare. A blink, a sweat drop.
 * 4700  Purple winds up and lunges. Green somersaults over it, and Purple
 *       runs face first into the question mark.
 * 5900  Green's legs spin in place, and it is gone. Purple shakes off the
 *       stars and runs after it, and the stage is empty for a moment.
 * 8200  Green sprints back and ducks below the line, antenna still showing.
 * 9200  Purple skids in and searches. The antenna twitches, and drops just
 *       as Purple looks.
 * 11100 The saucer comes back for Purple, who is lifted away, flailing.
 * 13000 Eyes rise from behind the line and check both ways. Green climbs out,
 *       wipes its brow and leans on the question mark again.
 */
const LENGTH = 15400

// How things start and stop. Rising slows down and falling speeds up, as with
// gravity. Back overshoots a little, as anything with some weight does.
const IN = 'cubic-bezier(.6, 0, .85, .3)'
const OUT = 'cubic-bezier(.2, .8, .3, 1)'
const IN_OUT = 'cubic-bezier(.45, 0, .55, 1)'
const RISE = 'cubic-bezier(.15, .6, .4, 1)'
const FALL = 'cubic-bezier(.6, 0, .85, .4)'
const BACK = 'cubic-bezier(.34, 1.7, .64, 1)'

/** Where an actor is, in em from where Green stands, and how near it seems. */
const at = (x: number, y = 0, size = 1) =>
  `translate(${x}em, ${y}em) scale(${size})`
/** How the body leans and is squashed. Sizes multiply to about 1, like jelly. */
const pose = (lean = 0, wide = 1, tall = 1) =>
  `rotate(${lean}deg) scale(${wide}, ${tall})`
const turn = (degrees: number) => `rotate(${degrees}deg)`
const look = (x: number, y = 0) => `translate(${x}px, ${y}px)`
const stretch = (x: number, y = x) => `scale(${x}, ${y})`
/** A shadow on the ground, which gets smaller as its owner leaves the ground. */
const shadow = (x: number, size = 1) => `translate(${x}em, 0) scale(${size})`
const ship = (x: number, y: number, degrees: number) =>
  `translate(${x}em, ${y}em) rotate(${degrees}deg)`

/**
 * One property of one part, written as a series of moves on the shared clock.
 * Each move holds the last value until it starts, so nothing drifts between
 * two cues. A move that starts before the last one ended starts when it ends.
 */
class Track {
  private frames: { time: number; value: string; easing?: string }[] = []
  private time = 0
  private value: string
  private readonly element: Element | null
  private readonly property: string

  constructor(element: Element | null, property: string, first: string) {
    this.element = element
    this.property = property
    this.value = first
  }

  to(from: number, until: number, value: string, easing = IN_OUT) {
    const start = Math.max(from, this.time)
    const end = Math.max(until, start)
    this.frames.push(
      { time: start, value: this.value, easing },
      { time: end, value },
    )
    this.value = value
    this.time = end
    return this
  }

  /** A sudden change, as a cut in a film. */
  cut(time: number, value: string) {
    return this.to(time, time, value)
  }

  /** Two quick shut eyes. Only for a track of eyelids that are open. */
  blink(time: number) {
    const open = this.value
    return this.to(time, time + 60, stretch(1, 0.08)).to(
      time + 60,
      time + 140,
      open,
    )
  }

  /** Swings to both sides and settles, for what hangs on after a jolt. */
  wobble(time: number, size: number, step = 110) {
    return this.to(time, time + step, turn(size), OUT)
      .to(time + step, time + step * 2, turn(-size * 0.6))
      .to(time + step * 2, time + step * 3, turn(size * 0.3))
      .to(time + step * 3, time + step * 4, turn(0))
  }

  play(): Animation | null {
    if (!this.element) return null
    const keyframes: Keyframe[] = [
      { offset: 0, [this.property]: this.frames[0]?.value ?? this.value },
      ...this.frames.map(({ time, value, easing }) => ({
        offset: time / LENGTH,
        [this.property]: value,
        ...(easing && { easing }),
      })),
      { offset: 1, [this.property]: this.value },
    ]
    return this.element.animate(keyframes, { duration: LENGTH, fill: 'both' })
  }
}

/** Runs the whole scene and returns its animations, which can be cancelled. */
function direct(hero: HTMLElement, stage: HTMLElement): Animation[] {
  const button = hero.querySelector<HTMLElement>('.splash__leaner')
  const mark = hero.querySelector('.splash__mark')
  const heading = hero.querySelector('h1')
  const origin = stage.querySelector<HTMLElement>('.scene__origin')
  const purpleRoot = stage.querySelector('.scene__purple .alien')
  const greenRoot = button?.querySelector('.alien')
  if (!button || !heading || !origin || !purpleRoot || !greenRoot) return []

  // The stage is measured, since the room to play in depends on the screen.
  // Everything else is in em, so it scales with the heading.
  const em = parseFloat(getComputedStyle(heading).fontSize)
  const heroBox = hero.getBoundingClientRect()
  const spot = button.getBoundingClientRect()
  origin.style.left = `${spot.left - heroBox.left}px`
  origin.style.top = `${spot.bottom - heroBox.top}px`
  origin.style.fontSize = `${em}px`

  const room = (heroBox.right - spot.left) / em
  const headroom = (spot.bottom - heroBox.top) / em
  const exit = room + 1.2
  // Where Purple lands, and where Green comes down after jumping over it.
  const landing = Math.min(Math.max(1.25, room * 0.42), 2.6)
  const beyond = Math.min(landing + 1.25, room - 0.45)
  const search = Math.min(1.05, landing)
  // High enough to look like a real jump, low enough to stay in the picture.
  const apex = Math.max(0.25, Math.min(0.55, headroom - 1.34))
  // The saucer hovers just under the top of the stage. In a short hero it stays
  // clear of Purple's head, even if the top of the dome is then out of view.
  const sky = -Math.max(headroom - 0.68, 1.12)
  const away = ship(room + 2, sky - 1.4, -18)
  const shipFor = (x: number) => x - 0.27
  stage.style.setProperty('--beam', `${-sky}em`)

  const green = (name: string) => greenRoot.querySelector(`.alien__${name}`)
  const purple = (name: string) => purpleRoot.querySelector(`.alien__${name}`)
  const part = (name: string) => stage.querySelector(`.scene__${name}`)

  const tracks: Track[] = [
    // Picture: the film look comes in and leaves again.
    new Track(part('bar--top'), 'transform', 'translateY(-100%)')
      .to(0, 450, 'translateY(0)', OUT)
      .to(14900, 15400, 'translateY(-100%)', IN),
    new Track(part('bar--bottom'), 'transform', 'translateY(100%)')
      .to(0, 450, 'translateY(0)', OUT)
      .to(14900, 15400, 'translateY(100%)', IN),
    new Track(part('dim'), 'opacity', '0')
      .to(1100, 1700, '1')
      .to(13000, 13600, '0'),

    // The question mark: let go of, hit, and leaned on again.
    new Track(mark, 'transform', turn(0))
      .wobble(60, 5)
      .wobble(5250, -17, 120)
      .to(15120, 15220, turn(-3), OUT)
      .to(15220, 15360, turn(0)),

    // The shadows tie the actors to the ground. They follow the moves below.
    new Track(part('shadow--green'), 'transform', shadow(0))
      .to(140, 320, shadow(0.04, 0.55), RISE)
      .to(320, 500, shadow(0.08), FALL)
      .to(5060, 5340, shadow((0.08 + beyond) / 2, 0.6), RISE)
      .to(5340, 5620, shadow(beyond), FALL)
      .to(6150, 6800, shadow(exit), IN)
      .to(8200, 8880, shadow(0.02), OUT)
      .to(14350, 14620, shadow(0), BACK),
    new Track(part('shadow--green'), 'opacity', '0')
      .to(0, 200, '1')
      .to(9050, 9300, '0')
      .to(14350, 14620, '1')
      .to(15000, 15300, '0'),
    new Track(part('shadow--purple'), 'transform', shadow(landing, 0.1))
      .to(2320, 3120, shadow(landing), 'cubic-bezier(.4, 0, .7, 1)')
      .to(5020, 5260, shadow(0.14), IN)
      .to(5260, 5450, shadow(0.55, 0.7), RISE)
      .to(5450, 5620, shadow(0.8), FALL)
      .to(6520, 7350, shadow(exit + 0.7), IN)
      .to(9200, 9900, shadow(search), OUT)
      .to(11900, 12520, shadow(search, 0.1)),
    new Track(part('shadow--purple'), 'opacity', '0')
      .to(2320, 2900, '1')
      .to(12100, 12520, '0'),

    // The flash when Purple hits the question mark.
    new Track(part('pow'), 'opacity', '0').cut(5250, '1').to(5330, 5430, '0'),
    new Track(part('pow'), 'transform', stretch(0.2)).to(
      5250,
      5340,
      stretch(1.15),
      OUT,
    ),

    // Green.
    new Track(greenRoot, 'transform', at(0))
      .to(140, 320, at(0.04, -0.42), RISE)
      .to(320, 500, at(0.08), FALL)
      .to(5060, 5340, at((0.08 + beyond) / 2, -apex), RISE)
      .to(5340, 5620, at(beyond), FALL)
      .to(6150, 6800, at(exit), IN)
      .to(8200, 8880, at(0.02), OUT)
      .to(9050, 9300, at(0.02, 0.93), IN)
      .to(10700, 10780, at(0.02, 0.86))
      .to(10780, 10860, at(0.02, 0.93))
      .to(10960, 11020, at(0.02, 1.16), IN)
      .to(13000, 13300, at(0.02, 0.93), OUT)
      .to(13500, 13800, at(0.02, 0.6))
      .to(14350, 14620, at(0), BACK),
    // While it ducks, everything below the line of the text is cut off.
    new Track(button, 'clipPath', 'inset(-3000%)')
      .cut(9040, 'inset(-3000% -3000% 0% -3000%)')
      .cut(14625, 'inset(-3000%)'),
    new Track(green('body'), 'transform', pose(-8))
      .to(0, 130, pose(-8, 1.18, 0.72), OUT)
      .to(130, 240, pose(0, 0.9, 1.13), OUT)
      .to(320, 500, pose())
      .to(500, 570, pose(0, 1.16, 0.8), OUT)
      .to(570, 700, pose(0, 0.96, 1.05), OUT)
      .to(700, 800, pose())
      .to(4300, 4600, pose(-5, 0.97, 0.97))
      .to(4800, 5060, pose(-6, 1.2, 0.7))
      .to(5060, 5160, pose(8, 0.9, 1.13), OUT)
      .to(5160, 5340, pose(0, 0.9, 1.1))
      .to(5620, 5690, pose(0, 1.22, 0.72), OUT)
      .to(5690, 5820, pose(0, 0.96, 1.06), OUT)
      .to(5820, 5900, pose())
      .to(5900, 6120, pose(-16, 1.06, 0.92))
      .to(6150, 6260, pose(22, 0.92, 1.08), OUT)
      .cut(8190, pose(-20))
      .to(8760, 8880, pose(18, 1.05, 0.95), OUT)
      .to(8880, 9000, pose(0, 1.12, 0.85))
      .to(9300, 9400, pose())
      .to(14620, 14700, pose(0, 1.08, 0.92), OUT)
      .to(14700, 14800, pose())
      .to(15050, 15300, pose(-8)),
    new Track(green('spin'), 'transform', turn(0))
      .to(5100, 5560, turn(360), 'cubic-bezier(.3, .1, .5, 1)')
      .cut(5600, turn(0)),
    new Track(green('arm--a'), 'transform', turn(85))
      .to(0, 180, turn(145), OUT)
      .to(320, 700, turn(8), OUT)
      .to(4800, 5060, turn(-20))
      .to(5060, 5200, turn(130), OUT)
      .to(5500, 5620, turn(8))
      .to(15000, 15280, turn(85)),
    new Track(green('arm--b'), 'transform', turn(0))
      .to(0, 180, turn(-140), OUT)
      .to(320, 700, turn(0), OUT)
      .to(4800, 5060, turn(20))
      .to(5060, 5200, turn(-130), OUT)
      .to(5500, 5620, turn(0))
      // Phew.
      .to(14760, 14920, turn(-125))
      .to(14920, 15000, turn(-105))
      .to(15000, 15080, turn(-130))
      .to(15080, 15300, turn(0)),
    new Track(green('eyes'), 'transform', look(0))
      // Straight at the audience, then up at the saucer as it comes in.
      .to(1250, 1400, look(4, -2))
      .to(1750, 2150, look(3, -4))
      .to(2400, 3100, look(4, 0))
      .to(3900, 4200, look(4, 1))
      .to(5660, 5740, look(-4))
      .to(6100, 6160, look(4))
      .cut(8190, look(-4))
      .to(8880, 9000, look(0))
      // Checks both ways before it comes out.
      .to(13800, 13900, look(4))
      .to(14050, 14150, look(-4))
      .to(14300, 14400, look(0)),
    new Track(green('blink'), 'transform', stretch(1))
      .to(0, 120, stretch(1.25, 1.3), OUT)
      .to(700, 900, stretch(1))
      .blink(1020)
      .blink(1180)
      .blink(4130)
      .to(4300, 4400, stretch(1.15, 1.2))
      .to(5620, 5800, stretch(1))
      .to(13500, 13600, stretch(1.15, 1.2))
      .to(14300, 14400, stretch(1))
      .blink(14640),
    new Track(green('mouth'), 'opacity', '1')
      .cut(10, '0')
      .cut(800, '1')
      .cut(4300, '0')
      .cut(14700, '1'),
    new Track(green('gasp'), 'opacity', '0')
      .cut(10, '1')
      .cut(800, '0')
      .cut(4300, '1')
      .cut(14700, '0'),
    new Track(green('antenna'), 'transform', turn(0))
      .wobble(60, -24)
      .wobble(500, 14)
      .wobble(5620, 16)
      .wobble(8880, -18)
      .wobble(10700, 16, 70)
      .wobble(14620, 12),
    new Track(green('bang'), 'opacity', '0').cut(30, '1').cut(720, '0'),
    new Track(green('bang'), 'transform', stretch(0))
      .to(30, 170, stretch(1.25), BACK)
      .to(170, 260, stretch(1)),
    new Track(green('sweat'), 'opacity', '0')
      .cut(4380, '1')
      .to(4780, 4900, '0'),
    new Track(green('sweat'), 'transform', look(0)).to(
      4380,
      4900,
      look(1, 14),
      IN,
    ),

    // Purple comes down the beam, growing as it nears the ground.
    new Track(purpleRoot, 'opacity', '0').cut(2320, '1').cut(12520, '0'),
    new Track(purpleRoot, 'transform', at(landing, sky, 0.3))
      .to(2320, 3120, at(landing), 'cubic-bezier(.4, 0, .7, 1)')
      .to(3120, 3240, at(landing, -0.07), RISE)
      .to(3240, 3340, at(landing), FALL)
      .to(5020, 5260, at(0.14), IN)
      .to(5260, 5450, at(0.55, -0.22), RISE)
      .to(5450, 5620, at(0.8), FALL)
      .to(6520, 7350, at(exit + 0.7), IN)
      .to(9200, 9900, at(search), OUT)
      .to(11900, 12520, at(search, sky, 0.3)),
    new Track(purple('body'), 'transform', pose())
      .to(2320, 2720, pose(8))
      .to(2720, 3100, pose(-6))
      .to(3100, 3120, pose(0, 1.24, 0.72))
      .to(3120, 3260, pose(0, 0.94, 1.08), OUT)
      .to(3260, 3420, pose())
      .to(4700, 5000, pose(12, 1.1, 0.86))
      .to(5020, 5120, pose(-26, 1.08, 0.9), OUT)
      // Flat against the question mark.
      .to(5250, 5290, pose(-6, 0.62, 1.18), OUT)
      .to(5290, 5450, pose(10))
      .to(5450, 5520, pose(0, 1.15, 0.82))
      .to(5520, 5640, pose())
      .to(5640, 5800, pose(6))
      .to(5800, 5960, pose(-6))
      .to(5960, 6120, pose(4))
      .to(6120, 6240, pose())
      .to(6300, 6500, pose(-14, 1.05, 0.93))
      .to(6520, 6620, pose(20, 0.92, 1.08), OUT)
      .cut(9190, pose(-22))
      .to(9780, 9900, pose(16, 1.05, 0.95), OUT)
      .to(9900, 10040, pose())
      .to(11850, 11900, pose(0, 0.9, 1.1))
      .to(11900, 12200, pose(10))
      .to(12200, 12520, pose(-10)),
    new Track(purple('arm--a'), 'transform', turn(0))
      .to(4700, 5000, turn(150))
      .to(5250, 5300, turn(20), OUT)
      .to(6300, 6500, turn(150))
      .to(9900, 10040, turn(0))
      .to(11800, 11900, turn(120)),
    new Track(purple('arm--b'), 'transform', turn(0))
      .to(4700, 5000, turn(-150))
      .to(5250, 5300, turn(-20), OUT)
      .to(6300, 6500, turn(-150))
      .to(9900, 10040, turn(0))
      // Scratches its head.
      .to(10500, 10640, turn(-125))
      .to(10900, 11000, turn(0))
      .to(11800, 11900, turn(-120)),
    new Track(purple('eyes'), 'transform', look(0))
      .to(3500, 3800, look(-4))
      .to(5260, 5300, look(0))
      .to(6200, 6300, look(4))
      .cut(9190, look(-4))
      .to(10040, 10200, look(-4))
      .to(10300, 10460, look(4))
      .to(10980, 11060, look(-4, 2))
      .to(11200, 11300, look(2, -4)),
    new Track(purple('head'), 'transform', turn(0))
      .to(5640, 5800, turn(8))
      .to(5800, 5960, turn(-8))
      .to(5960, 6120, turn(6))
      .to(6120, 6240, turn(0))
      .to(10040, 10200, turn(-6))
      .to(10300, 10460, turn(6))
      .to(10640, 10760, turn(4))
      .to(10980, 11060, turn(-7))
      .to(11200, 11300, turn(0)),
    new Track(purple('blink'), 'transform', stretch(1))
      .blink(3400)
      .to(3800, 3900, stretch(1.2))
      .to(4400, 4500, stretch(1))
      .to(5260, 5300, stretch(1.2, 0.5))
      .to(6120, 6200, stretch(1))
      .blink(10600)
      .to(11200, 11300, stretch(1.2))
      .to(12500, 12520, stretch(1)),
    new Track(purple('mouth'), 'opacity', '1')
      .cut(4680, '0')
      .cut(9900, '1')
      .cut(11200, '0'),
    new Track(purple('gasp'), 'opacity', '0')
      .cut(4680, '1')
      .cut(9900, '0')
      .cut(11200, '1'),
    new Track(purple('antenna'), 'transform', turn(0))
      .wobble(3120, 14)
      .wobble(5250, -22)
      .wobble(9900, 18)
      .wobble(11900, 12),
    new Track(purple('bang'), 'opacity', '0').cut(3820, '1').cut(4400, '0'),
    new Track(purple('bang'), 'transform', stretch(0))
      .to(3820, 3960, stretch(1.25), BACK)
      .to(3960, 4050, stretch(1)),
    new Track(purple('dizzy'), 'opacity', '0').cut(5270, '1').cut(6180, '0'),

    // The saucer comes in banking, tips before it leaves, and comes back.
    new Track(part('saucer'), 'transform', away)
      .to(1250, 1750, ship(landing + 0.9, sky - 0.3, -14), RISE)
      .to(1750, 2150, ship(shipFor(landing), sky, 6), OUT)
      .to(2150, 2320, ship(shipFor(landing), sky, 0))
      .to(3480, 3620, ship(shipFor(landing), sky + 0.06, 8))
      .to(3620, 4000, away, IN)
      .to(11100, 11650, ship(shipFor(search), sky, 5), OUT)
      .to(11650, 11800, ship(shipFor(search), sky, 0))
      .to(12640, 12760, ship(shipFor(search), sky + 0.06, 8))
      .to(12760, 13100, away, IN),
    new Track(part('beam'), 'opacity', '0')
      .to(2200, 2330, '1')
      .to(3220, 3380, '0')
      .to(11740, 11880, '1')
      .to(12440, 12580, '0'),
    new Track(part('beam'), 'transform', 'scaleY(0)')
      .to(2200, 2330, 'scaleY(1)', OUT)
      .to(3220, 3380, 'scaleY(0)', IN)
      .to(11740, 11880, 'scaleY(1)', OUT)
      .to(12440, 12580, 'scaleY(0)', IN),
  ]

  const animations = tracks
    .map((track) => track.play())
    .filter((animation) => animation !== null)

  // What repeats is added last, so it goes on top of the moves above and hands
  // back to them when it ends.
  const repeat = (
    element: Element | null,
    from: string,
    until: string,
    start: number,
    end: number,
    swing: number,
    options: KeyframeAnimationOptions = {},
  ) => {
    if (!element) return
    animations.push(
      element.animate(
        { transform: [from, until] },
        {
          delay: start,
          duration: swing,
          iterations: Math.max(1, Math.round((end - start) / swing)),
          direction: 'alternate',
          easing: 'ease-in-out',
          ...options,
        },
      ),
    )
  }

  /** Legs, and arms unless they are held up, and a bounce to every stride. */
  const run = (
    who: (name: string) => Element | null,
    start: number,
    end: number,
    swing: number,
    arms: boolean,
  ) => {
    repeat(who('leg--a'), turn(-42), turn(42), start, end, swing)
    repeat(who('leg--b'), turn(42), turn(-42), start, end, swing)
    if (arms) {
      repeat(who('arm--a'), turn(35), turn(-35), start, end, swing)
      repeat(who('arm--b'), turn(-35), turn(35), start, end, swing)
    }
    repeat(who('spin'), look(0, 0), look(0, -5), start, end, swing / 2, {
      composite: 'add',
    })
  }

  // Green's legs spin in place before they get a grip.
  run(green, 5930, 6150, 45, false)
  run(green, 6150, 6800, 75, true)
  run(green, 8200, 8760, 75, true)
  run(purple, 6520, 7350, 95, false)
  run(purple, 9200, 9780, 95, false)
  // Purple shakes off the blow, scratches, and flails on the way up.
  repeat(purple('arm--b'), turn(-125), turn(-145), 10640, 10900, 70)
  repeat(purple('arm--a'), turn(90), turn(150), 11900, 12520, 90)
  repeat(purple('arm--b'), turn(-90), turn(-150), 11900, 12520, 90)
  repeat(purple('leg--a'), turn(-30), turn(30), 11900, 12520, 110)
  repeat(purple('leg--b'), turn(30), turn(-30), 11900, 12520, 110)
  repeat(purple('dizzy-spin'), turn(0), turn(360), 5270, 6180, 450, {
    direction: 'normal',
    easing: 'linear',
  })
  // The saucer never quite sits still, and its lights chase each other.
  for (const [start, end] of [
    [1250, 4000],
    [11100, 13100],
  ]) {
    repeat(part('saucer-body'), look(0, -2), look(0, 2), start, end, 420)
  }
  stage.querySelectorAll('.scene__light').forEach((light, index) => {
    animations.push(
      light.animate(
        { opacity: [0.25, 1, 0.25] },
        { duration: 600, delay: index * 150, iterations: 25 },
      ),
    )
  })

  // Dust where feet hit the ground, thrown back against the way of travel.
  const puff = (time: number, x: number, drift: number, size = 1) => {
    const dust = document.createElement('span')
    dust.className = 'scene__puff'
    dust.style.left = `${x + 0.33}em`
    origin.append(dust)
    animations.push(
      dust.animate(
        {
          opacity: [0, 0.75, 0],
          transform: [
            `translate(0, 0) scale(${0.4 * size})`,
            `translate(${drift}em, -0.22em) scale(${1.5 * size})`,
          ],
        },
        { delay: time, duration: 520, easing: 'ease-out', fill: 'both' },
      ),
    )
  }
  for (const side of [-0.32, 0.32]) {
    puff(500, 0.08, side)
    puff(3120, landing, side, 1.3)
    puff(5620, beyond, side, 1.15)
    puff(5450, 0.8, side)
    puff(8860, 0.12, side)
    puff(9880, search, side)
    puff(14620, 0, side, 0.8)
  }
  for (let time = 5940; time < 6200; time += 50) {
    puff(time, beyond - 0.12, -0.5 - Math.random() * 0.25, 1.1)
  }
  for (let time = 8700; time < 8880; time += 45) {
    puff(time, 0.2 + (8880 - time) / 300, 0.45, 0.9)
  }
  for (let time = 9700; time < 9880; time += 45) {
    puff(time, search + (9880 - time) / 300, 0.45, 0.9)
  }
  for (let time = 6620; time < 7000; time += 90) {
    puff(time, 0.8 + ((time - 6520) / 830) ** 2 * (exit - 0.1), -0.3)
  }

  return animations
}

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
