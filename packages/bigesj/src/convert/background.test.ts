import { describe, expect, it } from 'vitest'
import { convertBackground } from './background'

const style = { width: 100, height: 100 }
const transform = { imageWidth: 100, imageHeight: 200, translateX: 0, translateY: 0 }
const color = '#0075C2FF'
const image = 'cover.png'

describe('convertBackground', () => {
  it('keeps the layout color when its background image is invisible', () => {
    expect(convertBackground({ style, background: { color, image, opacity: 0, transform } }))
      .toEqual({ enabled: true, color })
  })

  it('preserves a gradient beneath a hidden image in the flat legacy format', () => {
    const gradient = 'linear-gradient(90deg, red, blue)'
    expect(convertBackground({ style, backgroundColor: gradient, backgroundImage: image, backgroundImageOpacity: '0', backgroundTransform: transform }))
      .toEqual({ enabled: true, image: gradient })
  })

  it('leaves no fill when the hidden image has no underlying color', () => {
    expect(convertBackground({ style, background: { image, opacity: 0, transform } })).toBeUndefined()
  })

  it('retains the visible image and its crop when opacity is unspecified', () => {
    expect(convertBackground({ style, background: { color, image, transform } }))
      .toMatchObject({ enabled: true, image, cropRect: { bottom: 0.5 } })
  })
})
