import { useState } from 'react'
import './PartnerLogoMarquee.css'
import { PARTNER_LOGOS } from './partnerMarqueeData'

export type { PartnerLogoItem } from './partnerMarqueeData'
export { PARTNER_LOGOS } from './partnerMarqueeData'

export default function PartnerLogoMarquee() {
  const [isPaused, setIsPaused] = useState(false)
  const [isHovered, setIsHovered] = useState(false)

  const trackPaused = isPaused || isHovered

  return (
    <section
      className="partner-marquee-section"
      aria-label="Certifications and industry affiliations"
    >
      <div className="partner-marquee-header">
        <div className="partner-marquee-eyebrow">
          <span className="partner-marquee-line" aria-hidden="true" />
          <span>CERTIFIED &amp; AFFILIATED WITH</span>
          <span className="partner-marquee-line" aria-hidden="true" />
        </div>

        <button
          type="button"
          className="partner-marquee-toggle"
          onClick={() => setIsPaused((prev) => !prev)}
          aria-label={isPaused ? 'Play affiliations marquee' : 'Pause affiliations marquee'}
        >
          {isPaused ? (
            <>
              <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" aria-hidden="true">
                <polygon points="6 4 20 12 6 20 6 4" />
              </svg>
              <span>Play</span>
            </>
          ) : (
            <>
              <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" aria-hidden="true">
                <rect x="6" y="4" width="4" height="16" rx="1" />
                <rect x="14" y="4" width="4" height="16" rx="1" />
              </svg>
              <span>Pause</span>
            </>
          )}
        </button>
      </div>

      <div
        className="partner-marquee-viewport"
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
      >
        <div
          className={`partner-marquee-track ${trackPaused ? 'partner-marquee-track--paused' : ''}`}
        >
          <div className="partner-marquee-group">
            <ul
              className="partner-marquee-list"
              role="list"
              aria-label="Industry certifications and affiliations"
            >
              {PARTNER_LOGOS.map((logo) => (
                <li className="partner-marquee-item" key={logo.id}>
                  <img
                    src={logo.image}
                    alt={logo.alt}
                    className={`partner-marquee-logo partner-marquee-logo--${logo.id}`}
                    loading="lazy"
                    decoding="async"
                  />
                </li>
              ))}
            </ul>

            <ul
              className="partner-marquee-list partner-marquee-repeat"
              aria-hidden="true"
            >
              {PARTNER_LOGOS.map((logo) => (
                <li className="partner-marquee-item" key={`repeat-${logo.id}`}>
                  <img
                    src={logo.image}
                    alt=""
                    className={`partner-marquee-logo partner-marquee-logo--${logo.id}`}
                    loading="lazy"
                    decoding="async"
                  />
                </li>
              ))}
            </ul>
          </div>

          <div
            className="partner-marquee-group partner-marquee-group--dup"
            aria-hidden="true"
          >
            <ul className="partner-marquee-list">
              {PARTNER_LOGOS.map((logo) => (
                <li className="partner-marquee-item" key={`dup1-${logo.id}`}>
                  <img
                    src={logo.image}
                    alt=""
                    className={`partner-marquee-logo partner-marquee-logo--${logo.id}`}
                    loading="lazy"
                    decoding="async"
                  />
                </li>
              ))}
            </ul>

            <ul className="partner-marquee-list partner-marquee-repeat">
              {PARTNER_LOGOS.map((logo) => (
                <li className="partner-marquee-item" key={`dup2-${logo.id}`}>
                  <img
                    src={logo.image}
                    alt=""
                    className={`partner-marquee-logo partner-marquee-logo--${logo.id}`}
                    loading="lazy"
                    decoding="async"
                  />
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  )
}
