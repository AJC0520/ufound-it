import type { Theme } from '../hooks/use-theme'

// The two versions of the logo, one for each background. Decorative, since
// the wordmark next to it already says "UFOund it".
function Logo({ className, theme }: { className: string; theme: Theme }) {
  if (theme === 'dark') {
    return (
      <svg className={className} viewBox="16 30 88 80" aria-hidden="true">
        <polygon
          points="47,57 73,57 88,108 32,108"
          fill="#B6F24A"
          opacity="0.22"
        />
        <path
          d="M60 106 C60 106 49 93 49 86 a11 11 0 0 1 22 0 C71 93 60 106 60 106 Z"
          fill="#B6F24A"
        />
        <circle cx="60" cy="86" r="4" fill="#0E1430" />
        <path d="M43 47 a17 15 0 0 1 34 0 Z" fill="#E9F3FF" />
        <ellipse cx="60" cy="50" rx="42" ry="10" fill="#C9D3E6" />
        <ellipse cx="60" cy="48" rx="42" ry="7" fill="#E9F3FF" />
        <circle cx="34" cy="52" r="2.6" fill="#B6F24A" />
        <circle cx="60" cy="55" r="2.6" fill="#B6F24A" />
        <circle cx="86" cy="52" r="2.6" fill="#B6F24A" />
      </svg>
    )
  }

  return (
    <svg className={className} viewBox="16 30 88 80" aria-hidden="true">
      <polygon
        points="47,57 73,57 88,108 32,108"
        fill="#3F7A12"
        opacity="0.18"
      />
      <path
        d="M60 106 C60 106 49 93 49 86 a11 11 0 0 1 22 0 C71 93 60 106 60 106 Z"
        fill="#3F7A12"
      />
      <circle cx="60" cy="86" r="4" fill="#FFFFFF" />
      <path d="M43 47 a17 15 0 0 1 34 0 Z" fill="#0E1430" />
      <ellipse cx="60" cy="50" rx="42" ry="10" fill="#0E1430" />
      <circle cx="34" cy="51" r="2.6" fill="#B6F24A" />
      <circle cx="60" cy="54" r="2.6" fill="#B6F24A" />
      <circle cx="86" cy="51" r="2.6" fill="#B6F24A" />
    </svg>
  )
}

export default Logo
