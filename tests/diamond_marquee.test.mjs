import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import { MARQUEE_DIAMOND_SHAPES } from '../frontend/src/diamondMarqueeData.ts'

test('DiamondShapeMarquee — includes all 26 specialty diamond cuts including Star of David with existing PNG files', () => {
  const expectedNames = [
    'Hexagon Step',
    'Bullet',
    'Bull',
    'Buddha',
    'Gun',
    'Hexagon Bri',
    'Trump',
    'Kite',
    'Cadillac',
    'Angel',
    'Bat',
    'Bone',
    'Briolette',
    'Calfs Head',
    'Dog',
    'Duck',
    'Dutch Marquise',
    'European Cut',
    'Fire',
    'Flower',
    'Horse',
    'Like',
    'Lily',
    'Lips',
    'Lozenge',
    'Star of David',
  ]

  assert.equal(MARQUEE_DIAMOND_SHAPES.length, expectedNames.length)
  assert.deepEqual(MARQUEE_DIAMOND_SHAPES.map(item => item.name), expectedNames)

  const seenIds = new Set()
  for (const item of MARQUEE_DIAMOND_SHAPES) {
    assert.ok(!seenIds.has(item.id), `Duplicate shape id: ${item.id}`)
    seenIds.add(item.id)
    const assetPath = path.resolve(process.cwd(), 'frontend', 'public', item.image.replace(/^\//, ''))
    assert.ok(fs.existsSync(assetPath), `Missing marquee diamond image: ${assetPath}`)
    assert.ok(fs.statSync(assetPath).size > 200, `Image unexpectedly empty: ${assetPath}`)
  }
})

test('DiamondShapeMarquee — CSS defines right-to-left infinite marquee and hover pause', () => {
  const css = fs.readFileSync(path.resolve(process.cwd(), 'frontend/src/DiamondShapeMarquee.css'), 'utf8')
  assert.match(css, /@keyframes\s+diamond-marquee-rtl/)
  assert.match(css, /translate3d\(-50%,\s*0,\s*0\)/)
  assert.match(css, /:hover\s+\.diamond-marquee-track/)
  assert.match(css, /animation-play-state:\s*paused/)
})
