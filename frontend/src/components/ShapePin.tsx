import type { ReactNode } from 'react'

// Each glyph is drawn on a 24 x 24 grid with the pin's stroke, and scaled
// into the round head of the pin. They are simple on purpose: at 13 pixels
// across only the outline of a shape can be told apart.
const glyphs: Record<string, ReactNode> = {
  light: (
    <>
      <circle cx="12" cy="12" r="3.5" className="shape-pin__fill" />
      <path d="M12 2v4M12 18v4M2 12h4M18 12h4M5 5l2.5 2.5M16.5 16.5 19 19M19 5l-2.5 2.5M7.5 16.5 5 19" />
    </>
  ),
  flash: (
    <path
      d="M13.5 2 5 13.5h6L9.5 22 19 9.5h-6.5z"
      className="shape-pin__fill"
    />
  ),
  fireball: (
    <>
      <circle cx="15" cy="15" r="5" className="shape-pin__fill" />
      <path d="M11 11 3 3M14 9.5 9 3M9.5 14 3 9" />
    </>
  ),
  circle: <circle cx="12" cy="12" r="8" />,
  sphere: (
    <>
      <circle cx="12" cy="12" r="8" />
      <ellipse cx="12" cy="12" rx="8" ry="3" />
    </>
  ),
  disk: (
    <>
      <ellipse cx="12" cy="14" rx="10" ry="3.5" className="shape-pin__fill" />
      <path d="M7 12.5a5 5 0 0 1 10 0" />
    </>
  ),
  oval: <ellipse cx="12" cy="12" rx="9.5" ry="6" />,
  egg: <path d="M12 3c4 0 7 6 7 10.5a7 7 0 0 1-14 0C5 9 8 3 12 3z" />,
  triangle: <path d="M12 3.5 21 20H3z" className="shape-pin__fill" />,
  chevron: <path d="M3 18 12 7l9 11" />,
  cigar: <rect x="2" y="9" width="20" height="6" rx="3" />,
  cylinder: (
    <>
      <path d="M5 8v8c0 1.4 3 2.5 7 2.5s7-1.1 7-2.5V8" />
      <ellipse cx="12" cy="8" rx="7" ry="2.5" />
    </>
  ),
  rectangle: <rect x="3" y="6.5" width="18" height="11" rx="1" />,
  diamond: <path d="M12 2.5 20 12l-8 9.5L4 12z" />,
  teardrop: <path d="M12 2.5s7 8 7 12.5a7 7 0 0 1-14 0c0-4.5 7-12.5 7-12.5z" />,
  cone: (
    <>
      <path d="M12 3 5 18M12 3l7 15" />
      <ellipse cx="12" cy="18" rx="7" ry="2.5" />
    </>
  ),
  cross: <path d="M12 3v18M3 12h18" />,
  crescent: <path d="M15 3.5a9 9 0 1 0 5.5 13A7 7 0 1 1 15 3.5z" />,
  hexagon: <path d="m12 2.5 8.5 4.75v9.5L12 21.5l-8.5-4.75v-9.5z" />,
  dome: <path d="M3 17h18M4.5 17a7.5 7.5 0 0 1 15 0" />,
  formation: (
    <g className="shape-pin__fill">
      <circle cx="12" cy="5.5" r="2.5" />
      <circle cx="5" cy="17.5" r="2.5" />
      <circle cx="19" cy="17.5" r="2.5" />
    </g>
  ),
  changing: (
    <>
      <path d="M4 12a8 8 0 0 1 13.7-5.6M20 12a8 8 0 0 1-13.7 5.6" />
      <path d="M18 2.5v4.2h-4.2M6 21.5v-4.2h4.2" />
    </>
  ),
  // For "other", "unknown", no shape and anything else a user typed.
  unknown: (
    <path d="M8.5 8.5a3.5 3.5 0 1 1 5 3.2c-1 .5-1.5 1.3-1.5 2.3v1M12 19.5v.5" />
  ),
}

// Rare spellings in the NUFORC data that mean one of the shapes above.
const aliases: Record<string, string> = {
  round: 'circle',
  delta: 'triangle',
  pyramid: 'triangle',
  flare: 'flash',
  changed: 'changing',
}

function glyphFor(shape: string | null) {
  const key = shape?.trim().toLowerCase() ?? ''
  return glyphs[aliases[key] ?? key] ?? glyphs.unknown
}

/**
 * A map pin with a drawing of the reported shape in its head, so a list of
 * results shows at a glance what each witness saw. The tip is at the
 * bottom middle, like Leaflet's own marker. It is decoration: the shape is
 * also written out next to it, so it is hidden from screen readers.
 */
function ShapePin({
  shape,
  className,
}: {
  shape: string | null
  className?: string
}) {
  return (
    <svg
      className={['shape-pin', className].filter(Boolean).join(' ')}
      width="30"
      height="42"
      viewBox="0 0 30 42"
      aria-hidden="true"
      focusable="false"
    >
      <path
        className="shape-pin__body"
        d="M15 1C7.3 1 1 7.2 1 14.8 1 25 15 41 15 41s14-16 14-26.2C29 7.2 22.7 1 15 1z"
      />
      <g
        className="shape-pin__glyph"
        transform="translate(15 14.5) scale(0.7) translate(-12 -12)"
      >
        {glyphFor(shape)}
      </g>
    </svg>
  )
}

export default ShapePin
