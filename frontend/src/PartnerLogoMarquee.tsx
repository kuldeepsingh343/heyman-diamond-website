import { useState } from 'react'
import './PartnerLogoMarquee.css'
import { PARTNER_LOGOS } from './partnerMarqueeData'

export type { PartnerLogoItem } from './partnerMarqueeData'
export { PARTNER_LOGOS } from './partnerMarqueeData'

export default function PartnerLogoMarquee() {
  const [isPaused, setIsPaused] = useState(false)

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
      </div>

      <div
        className="partner-marquee-viewport"
        onMouseEnter={() => setIsPaused(true)}
        onMouseLeave={() => setIsPaused(false)}
      >
        <div
          className={`partner-marquee-track ${isPaused ? 'partner-marquee-track--paused' : ''}`}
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
