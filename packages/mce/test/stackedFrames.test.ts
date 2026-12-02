import { expect, it } from 'vitest'
import { reactive, shallowRef } from 'vue'
import frameMixin from '../src/mixins/4.2.frame'

it('keeps frame overlays inside the drawboard and clear of neighboring frames at each zoom', () => {
  const anchor = { id: 'first', left: 100, top: 100, width: 100, height: 100 }
  const neighbor = { ...anchor, id: 'next', left: 252 }
  let zoom = 1
  const editor: any = {
    frames: shallowRef([anchor, neighbor]),
    drawboardAabb: shallowRef({ left: 70, top: 80, width: 400, height: 300 }),
    getAabb(frame: typeof anchor, space: string) {
      expect(space).toBe('drawboard')
      return { left: frame.left * zoom, top: frame.top * zoom, right: (frame.left + frame.width) * zoom, bottom: (frame.top + frame.height) * zoom }
    },
  }
  frameMixin(editor, {})
  const overlay = { side: 'right', width: 40, height: 80, gap: 12 }
  expect(editor.canPlaceFrameOverlay(anchor, overlay)).toBe(true) // touching the neighbor's edge
  zoom = 0.5
  expect(editor.canPlaceFrameOverlay(anchor, overlay)).toBe(false)
  zoom = 1
  neighbor.left = 212
  neighbor.top = 180
  expect(editor.canPlaceFrameOverlay(anchor, overlay)).toBe(true)
  neighbor.top--
  expect(editor.canPlaceFrameOverlay(anchor, overlay)).toBe(false)
  for (const side of ['left', 'right', 'top', 'bottom']) {
    expect(editor.canPlaceFrameOverlay(anchor, { ...overlay, side, gap: 400 })).toBe(false)
  }
  anchor.left = -260
  expect(editor.canPlaceFrameOverlay(anchor, overlay)).toBe(false)
})

it('duplicates a sibling, shifts unequal heights, and preserves the gap when moving', () => {
  const makePage = (top: number, height: number) => ({
    style: reactive({ top, height, left: 12 }),
    getIndex: () => 1,
    equal(other: unknown) { return other === this },
    toJSON() { return this.style },
  })
  const first = makePage(0, 200)
  const last = makePage(220, 120)
  const frames = shallowRef([last, first])
  const root = { transact: (fn: () => unknown) => fn(), moveChild: () => {} }
  const editor: any = {
    root: shallowRef(root), frames,
    config: { value: { canvas: { frame: { gap: 32 } } } },
    camera: { value: { zoom: { x: 0.5, y: 2 } } },
    addElement(style: typeof first.style, options: any) {
      expect(options).toMatchObject({ parent: root, regenId: true })
      const copy = makePage(style.top, style.height)
      frames.value = [last, copy, first]
      return copy
    },
  }
  frameMixin(editor, { minFrameScreenGap: 48 })
  expect([editor.getFrameGap('x'), editor.getFrameGap('y')]).toEqual([96, 32])
  const copy = editor.duplicateStackedFrame(first)
  expect([first.style.top, copy.style.top, last.style.top]).toEqual([0, 200, 420])
  editor.moveStackedFrame(last, -1)
  expect([first.style.top, last.style.top, copy.style.top]).toEqual([0, 200, 340])
  editor.moveStackedFrame(last, 1)
  expect([first.style.top, copy.style.top, last.style.top]).toEqual([0, 200, 420])
})
