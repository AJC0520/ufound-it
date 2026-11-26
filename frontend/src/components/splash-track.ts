// The clock, easings and poses the splash scene is written with.

// How long the whole scene lasts, in milliseconds.
const LENGTH = 15400

// How things start and stop. Rising slows down and falling speeds up, as with
// gravity. Back overshoots a little, as anything with some weight does.
export const IN = 'cubic-bezier(.6, 0, .85, .3)'
export const OUT = 'cubic-bezier(.2, .8, .3, 1)'
export const IN_OUT = 'cubic-bezier(.45, 0, .55, 1)'
export const RISE = 'cubic-bezier(.15, .6, .4, 1)'
export const FALL = 'cubic-bezier(.6, 0, .85, .4)'
export const BACK = 'cubic-bezier(.34, 1.7, .64, 1)'

/** Where an actor is, in em from where Green stands, and how near it seems. */
export const at = (x: number, y = 0, size = 1) =>
  `translate(${x}em, ${y}em) scale(${size})`
/** How the body leans and is squashed. Sizes multiply to about 1, like jelly. */
export const pose = (lean = 0, wide = 1, tall = 1) =>
  `rotate(${lean}deg) scale(${wide}, ${tall})`
export const turn = (degrees: number) => `rotate(${degrees}deg)`
export const look = (x: number, y = 0) => `translate(${x}px, ${y}px)`
export const stretch = (x: number, y = x) => `scale(${x}, ${y})`
/** A shadow on the ground, which gets smaller as its owner leaves the ground. */
export const shadow = (x: number, size = 1) =>
  `translate(${x}em, 0) scale(${size})`
export const ship = (x: number, y: number, degrees: number) =>
  `translate(${x}em, ${y}em) rotate(${degrees}deg)`

/**
 * One property of one part, written as a series of moves on the shared clock.
 * Each move holds the last value until it starts, so nothing drifts between
 * two cues. A move that starts before the last one ended starts when it ends.
 */
export class Track {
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
