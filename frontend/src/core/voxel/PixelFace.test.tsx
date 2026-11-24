import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Look } from '../domain/types'
import { seedOf, styleOf } from '../../figureStyle'
import { facePixels, faceUrl, PixelFace } from './PixelFace'

const look: Look = { skin: '#f1c7a5', hair: '#3b2a20', shirt: '#4a7bd0', pants: '#2c3444', extra: 'cap', style: 7, wardrobe: 2 }

/** The SVG document behind a face's address. */
const svgOf = (url: string) => decodeURIComponent(url.slice(url.indexOf(',') + 1))

describe('faceUrl', () => {
  it('draws every rectangle of the face, in its colours, as one picture', () => {
    const svg = svgOf(faceUrl(look, 'Ada'))
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" viewBox="0 0 10 10" shape-rendering="crispEdges">/)
    expect(svg.match(/<rect /g)).toHaveLength(facePixels(look.extra, styleOf(7, 2)).length)
    expect(svg).toContain(`fill="${look.skin}"`)
    // the cap is the shirt's colour
    expect(svg).toContain(`fill="${look.shirt}"`)
  })

  it('draws the same face for the same look, whatever the name, and follows the look as it changes', () => {
    const url = faceUrl(look, 'Ada')
    expect(faceUrl({ ...look }, 'Bea')).toBe(url)
    expect(faceUrl({ ...look, hair: '#000000' }, 'Ada')).not.toBe(url)
    expect(faceUrl({ ...look, extra: 'none' }, 'Ada')).not.toBe(url)
  })

  it('takes the cut from the name when the look has no style of its own, as the 3D figure does', () => {
    const unseeded = { ...look, style: undefined }
    expect(faceUrl(unseeded, 'Ada')).toBe(faceUrl({ ...look, style: seedOf('Ada') }, 'Bea'))
  })

  it('wears glasses as pale lenses with the eye in the middle of them, unlike sunglasses', () => {
    const inGlasses = facePixels('glasses', styleOf(7, 2))
    const inShades = facePixels('sunglasses', styleOf(7, 2))
    // the lenses are their own pale colour, so the two are not the same picture
    expect(inGlasses.some(([, , , , p]) => p === 'lens')).toBe(true)
    expect(svgOf(faceUrl({ ...look, extra: 'glasses' }, 'Ada'))).not.toBe(svgOf(faceUrl({ ...look, extra: 'sunglasses' }, 'Ada')))
    // every eye sits within a lens, so glasses never hide the face's eyes behind a dark band
    const lenses = inGlasses.filter(([, , , , p]) => p === 'lens')
    for (const [x, y] of inShades.filter(([, , , , p]) => p === 'shades').flatMap(([x, y, w, h]) =>
      Array.from({ length: w * h }, (_, i) => [x + (i % w), y + Math.floor(i / w)]))) {
      expect(lenses.some(([lx, ly, lw, lh]) => x >= lx && x < lx + lw && y >= ly && y < ly + lh)).toBe(true)
    }
    // and the eyes are drawn again over the glass, tinted by it, so they are neither hidden nor plain black:
    // one cell of glass all round, above and below as much as at the sides
    const tinted = inGlasses.filter(([, , , , p]) => p === 'eyeGlass')
    expect(tinted).toHaveLength(2)
    for (const [x, y, w, h] of tinted) {
      for (let j = y - 1; j <= y + h; j++) {
        for (let i = x; i < x + w; i++) expect(lenses.some(([lx, ly, lw, lh]) => i >= lx && i < lx + lw && j >= ly && j < ly + lh)).toBe(true)
      }
    }
    const svg = svgOf(faceUrl({ ...look, extra: 'glasses' }, 'Ada'))
    expect(svg).toContain('fill="#66737f"')
  })
})

describe('PixelFace', () => {
  it('is a picture named after the person, at its size, of a handful of elements', () => {
    const html = renderToStaticMarkup(<PixelFace look={look} name="Ada" size={34} />)
    expect(html).toMatch(/^<svg class="pixel-face" width="34" height="34" viewBox="0 0 10 10" role="img" aria-label="Ada">/)
    expect(html).toContain('<title>Ada</title>')
    expect(html.match(/<image /g)).toHaveLength(1)
    expect(html).not.toContain('<rect')
    expect(html).toContain(`href="${faceUrl(look, 'Ada')}"`)
  })
})
