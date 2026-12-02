import type { Element2D } from 'modern-canvas'
import type { ComputedRef } from 'vue'
import { computed } from 'vue'
import { defineMixin } from '../mixin'

declare global {
  namespace Mce {
    interface Options {
      /** Minimum visible spacing for relative insertions, in screen pixels. */
      minFrameScreenGap?: number
    }
    interface FrameOverlayOptions {
      side: 'left' | 'right' | 'top' | 'bottom'
      width: number
      height: number
      gap?: number
    }
    interface Editor {
      getFrameGap: (axis: 'x' | 'y') => number
      /** Whether a start-aligned overlay fits beside the frame in drawboard pixels without covering another frame. */
      canPlaceFrameOverlay: (frame: Element2D, options: FrameOverlayOptions) => boolean
      verticallyOrderedFrames: ComputedRef<Element2D[]>
      duplicateStackedFrame: (frame: Element2D) => Element2D | undefined
      moveStackedFrame: (frame: Element2D, direction: -1 | 1) => void
      findFrame: (target: 'next' | 'previous') => Element2D | undefined
    }
  }
}

export default defineMixin((editor, options) => {
  const {
    frames,
    isElement,
    isFrameNode,
    selection,
    getAncestorFrame,
  } = editor

  function findFrame(target: 'next' | 'previous'): Element2D | undefined {
    let current: Element2D | undefined
    const node = selection.value[0]
    if (node) {
      current = isElement(node) && isFrameNode(node, true)
        ? node
        : getAncestorFrame(node, true)
    }
    const last = frames.value.length - 1
    let index = frames.value.findIndex(node => node.equal(current))
    switch (target) {
      case 'next':
        index--
        if (index < 0) {
          index = last
        }
        break
      case 'previous':
        index++
        if (index > last) {
          index = 0
        }
        break
    }
    return frames.value[index]
  }

  const verticallyOrderedFrames = computed(() => [...frames.value].sort((a, b) => a.style.top - b.style.top || a.style.left - b.style.left))

  function getFrameGap(axis: 'x' | 'y') {
    const gap = editor.config.value.canvas.frame.gap
    const minimum = options.minFrameScreenGap
    return minimum ? Math.max(gap, Math.ceil(minimum / (editor.camera.value.zoom[axis] || 1))) : gap
  }

  function canPlaceFrameOverlay(frame: Element2D, { side, width, height, gap = 0 }: Mce.FrameOverlayOptions) {
    const anchor = editor.getAabb(frame, 'drawboard')
    let left = anchor.left
    let top = anchor.top
    switch (side) {
      case 'left':
        left -= width + gap
        break
      case 'right':
        left = anchor.right + gap
        break
      case 'top':
        top -= height + gap
        break
      case 'bottom':
        top = anchor.bottom + gap
        break
    }
    const right = left + width
    const bottom = top + height
    const viewport = editor.drawboardAabb.value
    if (!(width > 0 && height > 0 && left >= 0 && top >= 0 && right <= viewport.width && bottom <= viewport.height))
      return false
    return !frames.value.some((other) => {
      if (other.id === frame.id)
        return false
      const box = editor.getAabb(other, 'drawboard')
      return box.left < right && box.right > left && box.top < bottom && box.bottom > top
    })
  }

  function duplicateStackedFrame(frame: Element2D) {
    const pages = verticallyOrderedFrames.value
    const index = pages.findIndex(page => page.equal(frame))
    if (index < 0)
      return
    const following = pages.slice(index + 1)
    return editor.root.value.transact(() => {
      const copy = editor.addElement(frame.toJSON(), { parent: editor.root.value, index: frame.getIndex(), regenId: true, active: true })
      copy.style.top = frame.style.top + frame.style.height
      copy.style.left = frame.style.left
      for (const page of following)
        page.style.top += copy.style.height
      return copy
    })
  }

  function moveStackedFrame(frame: Element2D, direction: -1 | 1) {
    const pages = verticallyOrderedFrames.value
    const index = pages.findIndex(page => page.equal(frame))
    const other = pages[index + direction]
    if (index < 0 || !other)
      return
    editor.root.value.transact(() => {
      const [upper, lower] = direction < 0 ? [other, frame] : [frame, other]
      const top = upper.style.top
      const gap = lower.style.top - top - upper.style.height
      upper.style.top = top + lower.style.height + gap
      lower.style.top = top
      editor.root.value.moveChild(frame, other.getIndex())
    })
  }

  Object.assign(editor, {
    getFrameGap,
    canPlaceFrameOverlay,
    verticallyOrderedFrames,
    duplicateStackedFrame,
    moveStackedFrame,
    findFrame,
  })
})
