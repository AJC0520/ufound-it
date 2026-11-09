/**
 * An alien, drawn so its feet are at (0, 0). Its size follows the font size of
 * the heading it stands in. Every part that can move is its own group, so the
 * scene in SplashScene.tsx can animate it, from the whole body down to a blink.
 */
function SplashAlien({ variant }: { variant: 'green' | 'purple' }) {
  return (
    <svg
      className={`alien alien--${variant}`}
      viewBox="-30 -100 60 100"
      aria-hidden="true"
      focusable="false"
    >
      <g className="alien__body">
        <g className="alien__spin">
          <g className="alien__leg alien__leg--a">
            <path className="alien__limb" d="M-6 -24 L-8 -2" />
          </g>
          <g className="alien__leg alien__leg--b">
            <path className="alien__limb" d="M6 -24 L8 -2" />
          </g>
          <g className="alien__arm alien__arm--a">
            <path className="alien__limb" d="M-12 -42 Q-22 -34 -20 -26" />
            <circle className="alien__skin" cx="-20" cy="-26" r="4.5" />
          </g>
          <g className="alien__arm alien__arm--b">
            <g className="alien__wave">
              <path className="alien__limb" d="M12 -42 Q28 -38 21 -21" />
              <circle className="alien__skin" cx="21" cy="-21" r="4.5" />
            </g>
          </g>
          <ellipse className="alien__skin" cx="0" cy="-35" rx="14" ry="15" />
          <g className="alien__head">
            <g className="alien__antenna">
              {variant === 'green' ? (
                <>
                  <path className="alien__limb" d="M0 -82 L0 -92" />
                  <circle className="alien__skin" cx="0" cy="-94" r="4" />
                </>
              ) : (
                <>
                  <path className="alien__limb" d="M-8 -80 Q-13 -90 -19 -92" />
                  <path className="alien__limb" d="M8 -80 Q13 -90 19 -92" />
                  <circle className="alien__skin" cx="-20" cy="-93" r="3.5" />
                  <circle className="alien__skin" cx="20" cy="-93" r="3.5" />
                </>
              )}
            </g>
            <ellipse className="alien__skin" cx="0" cy="-64" rx="23" ry="20" />
            <g className="alien__blink">
              <g className="alien__eyes">
                <ellipse
                  className="alien__eye"
                  cx="-10"
                  cy="-64"
                  rx="6"
                  ry="9"
                  transform="rotate(18 -10 -64)"
                />
                <ellipse
                  className="alien__eye"
                  cx="10"
                  cy="-64"
                  rx="6"
                  ry="9"
                  transform="rotate(-18 10 -64)"
                />
                <circle className="alien__glint" cx="-12" cy="-68" r="1.8" />
                <circle className="alien__glint" cx="8" cy="-68" r="1.8" />
              </g>
            </g>
            <path className="alien__mouth" d="M-5 -52 Q0 -48 5 -52" />
            <ellipse className="alien__gasp" cx="0" cy="-50" rx="3.2" ry="4" />
            <path
              className="alien__sweat"
              d="M27 -90 Q35 -78 27 -73 Q19 -78 27 -90 Z"
            />
          </g>
          <text className="alien__bang" x="24" y="-88">
            !
          </text>
          {variant === 'purple' && (
            <g
              className="alien__dizzy"
              transform="translate(0 -92) scale(1 .4)"
            >
              <g className="alien__dizzy-spin">
                <path d="M26 0 l2 -6 l2 6 l6 2 l-6 2 l-2 6 l-2 -6 l-6 -2 Z" />
                <path d="M-36 -8 l2 -6 l2 6 l6 2 l-6 2 l-2 6 l-2 -6 l-6 -2 Z" />
                <path d="M-6 26 l2 -6 l2 6 l6 2 l-6 2 l-2 6 l-2 -6 l-6 -2 Z" />
              </g>
            </g>
          )}
        </g>
      </g>
    </svg>
  )
}

export default SplashAlien
