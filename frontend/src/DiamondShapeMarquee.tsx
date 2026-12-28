import { useState } from 'react'
import './DiamondShapeMarquee.css'
import { MARQUEE_DIAMOND_SHAPES } from './diamondMarqueeData'

export type { MarqueeDiamondItem } from './diamondMarqueeData'
export { MARQUEE_DIAMOND_SHAPES } from './diamondMarqueeData'

export default function DiamondShapeMarquee() {
  const [isPaused, setIsPaused] = useState(false)

  return (
    <div className="diamond-marquee-section">
      <div
        className="diamond-marquee-viewport"
        onMouseEnter={() => setIsPaused(true)}
        onMouseLeave={() => setIsPaused(false)}
      >
        <div className={`diamond-marquee-track ${isPaused ? 'diamond-marquee-track--paused' : ''}`}>
          <ul
            className="diamond-marquee-group"
            role="list"
            aria-label="Specialty and custom diamond cuts"
          >
            {MARQUEE_DIAMOND_SHAPES.map((shape) => (
              <li className="diamond-marquee-item" key={shape.id}>
                <span className="diamond-marquee-thumb">
                  <img
                    src={shape.image}
                    alt={`${shape.name} diamond cut`}
                    className="diamond-marquee-img"
                    loading="eager"
                    decoding="async"
                  />
                </span>
                <span className="diamond-marquee-label">{shape.name}</span>
              </li>
            ))}
          </ul>

          <ul className="diamond-marquee-group" aria-hidden="true">
            {MARQUEE_DIAMOND_SHAPES.map((shape) => (
              <li className="diamond-marquee-item" key={`dup-${shape.id}`}>
                <span className="diamond-marquee-thumb">
                  <img
                    src={shape.image}
                    alt=""
                    className="diamond-marquee-img"
                    loading="eager"
                    decoding="async"
                  />
                </span>
                <span className="diamond-marquee-label">{shape.name}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  )
}
