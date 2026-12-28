import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import { PARTNER_LOGOS } from '../frontend/src/partnerMarqueeData.ts'

test('PartnerLogoMarquee — includes all 6 certification & affiliation logos with valid PNG assets', () => {
  const expectedNames = [
    'IGI',
    'Canadian Jewellers Association',
    'JBT',
    'Virtual Diamond Boutique',
    'Polygon',
    'GIA',
  ]

  assert.equal(PARTNER_LOGOS.length, expectedNames.length)
  assert.deepEqual(PARTNER_LOGOS.map(item => item.name), expectedNames)

  const seenIds = new Set()
  for (const item of PARTNER_LOGOS) {
    assert.ok(!seenIds.has(item.id), `Duplicate logo id: ${item.id}`)
    seenIds.add(item.id)
    const assetPath = path.resolve(process.cwd(), 'frontend', 'public', item.image.replace(/^\//, ''))
    assert.ok(fs.existsSync(assetPath), `Missing partner logo image: ${assetPath}`)
    assert.ok(fs.statSync(assetPath).size > 1000, `Partner logo unexpectedly small: ${assetPath}`)
  }
})

test('PartnerLogoMarquee — CSS defines infinite marquee, hover pause, and reduced-motion rules', () => {
  const css = fs.readFileSync(path.resolve(process.cwd(), 'frontend/src/PartnerLogoMarquee.css'), 'utf8')
  assert.match(css, /@keyframes\s+partner-marquee-scroll/)
  assert.match(css, /translate3d\(-50%,\s*0,\s*0\)/)
  assert.match(css, /:hover\s+\.partner-marquee-track/)
  assert.match(css, /animation-play-state:\s*paused/)
  assert.match(css, /prefers-reduced-motion:\s*no-preference/)
  assert.match(css, /prefers-reduced-motion:\s*reduce/)
})

test('App.tsx — mounts PartnerLogoMarquee immediately above ReviewsSection', () => {
  const app = fs.readFileSync(path.resolve(process.cwd(), 'frontend/src/App.tsx'), 'utf8')
  assert.match(app, /import PartnerLogoMarquee from '\.\/PartnerLogoMarquee'/)
  assert.match(app, /<PartnerLogoMarquee\s*\/>\s*<ReviewsSection/)
})
