import type { Element2D } from 'modern-canvas'
import { computed } from 'vue'
import Scrollbars from '../components/Scrollbars.vue'
import { definePlugin } from '../plugin'

declare global {
  namespace Mce {
    interface UIConfig {
      scrollbar: ScrollbarConfig
    }

    interface ScrollbarConfig {
      visible: boolean
    }

    type ScrollTarget
      = | 'root'
        | 'selection'
        | { x: number }
        | { y: number }
        | { x: number, y: number }
        | Element2D[]

    /** true pans only; fit-if-needed also scales oversized targets down to the available viewport. */
    type IntoViewPolicy = boolean | 'fit-if-needed'

    interface ScrollToOptions {
      intoView?: IntoViewPolicy
      duration?: number
      behavior?: 'smooth' | 'instant'
    }

    interface Commands {
      scrollTo: (target: ScrollTarget, options?: ScrollToOptions) => Promise<void>
      scrollToSelection: (options?: ScrollToOptions) => void
    }
  }
}

export default definePlugin((editor) => {
  const {
    registerConfig,
    exec,
    camera,
    getAabb,
    selectionAabb,
    rootAabb,
    viewportAabb,
    paddedViewportAabb,
    screenCenter,
    screenCenterOffset,
  } = editor

  const config = registerConfig<Mce.ScrollbarConfig>('ui.scrollbar', {
    default: {
      visible: true,
    },
  })

  const scrollTo: Mce.Commands['scrollTo'] = async (target, options = {}) => {
    if (Array.isArray(target) && !target.length)
      return
    const {
      intoView,
      behavior,
      duration = 500,
    } = options

    const _camera = camera.value
    const { position: _position, zoom } = _camera
    const oldPosition = { x: _position.x, y: _position.y }
    const _screenCenter = screenCenter.value
    const offset = { x: 0, y: 0 }
    let targetPosition: { x?: number, y?: number } = {}
    if (typeof target === 'object' && !Array.isArray(target)) {
      if ('x' in target) {
        targetPosition.x = target.x
        offset.x = -screenCenterOffset.value.left
      }
      if ('y' in target) {
        targetPosition.y = target.y
        offset.y = -screenCenterOffset.value.top
      }
    }
    else {
      let aabb
      if (Array.isArray(target)) {
        aabb = getAabb(target)
      }
      else {
        switch (target) {
          case 'selection':
            aabb = selectionAabb.value
            break
          case 'root':
          default:
            aabb = rootAabb.value
            break
        }
      }
      const viewport = intoView === 'fit-if-needed' ? paddedViewportAabb : viewportAabb
      if (intoView && viewport.value.contains(aabb)) {
        return
      }
      if (intoView === 'fit-if-needed') {
        const { width, height } = viewport.value
        if (!width || !height)
          return
        if (aabb.width > width || aabb.height > height)
          return exec('zoomTo', target, { strategy: 'contain', behavior, duration })
      }
      targetPosition = { x: aabb.left + aabb.width / 2, y: aabb.top + aabb.height / 2 }
      offset.x = -_screenCenter.x
      offset.y = -_screenCenter.y
    }

    if (targetPosition.x !== undefined) {
      targetPosition.x *= zoom.x
      targetPosition.x += offset.x
    }

    if (targetPosition.y !== undefined) {
      targetPosition.y *= zoom.y
      targetPosition.y += offset.y
    }

    const position = {
      ...oldPosition,
      ...targetPosition,
    }

    switch (behavior) {
      case 'smooth':
        await new Promise<void>((resolve) => {
          const positionDistance = {
            x: position.x - oldPosition.x,
            y: position.y - oldPosition.y,
          }
          const startTime = performance.now()
          function step(now: number) {
            const elapsed = now - startTime
            const progress = Math.min(elapsed / duration, 1)
            const ease = progress < 0.5
              ? 2 * progress * progress
              : -1 + (4 - 2 * progress) * progress // easeInOutQuad

            _position.set(
              oldPosition.x + positionDistance.x * ease,
              oldPosition.y + positionDistance.y * ease,
            )

            if (elapsed < duration) {
              requestAnimationFrame(step)
            }
            else {
              resolve()
            }
          }
          requestAnimationFrame(step)
        })
        break
      case 'instant':
      default:
        _position.set(position.x, position.y)
        break
    }
  }

  return {
    name: 'mce:scroll',
    commands: [
      { command: 'scrollTo', handle: scrollTo },
      { command: 'scrollToSelection', handle: options => scrollTo('selection', options) },
    ],
    components: [
      {
        type: 'overlay',
        component: Scrollbars,
        order: 'after',
        visible: computed({
          get: () => config.value.visible,
          set: val => config.value.visible = val,
        }),
      },
    ],
    // setup: () => {
    //   const {
    //     viewportAabb,
    //     getGlobalPointer,
    //     state,
    //     camera,
    //   } = editor
    //
    //   setInterval(() => {
    //     if (state.value === 'transforming' || state.value === 'selecting') {
    //       const _camera = camera.value
    //       const { min, max } = viewportAabb.value
    //       const { zoom } = _camera
    //       const dist = 10 / zoom.x
    //       const pointer = getGlobalPointer()
    //       if (pointer.x - dist <= min.x) {
    //         scrollTo({ x: min.x })
    //       }
    //       if (pointer.x + dist >= max.x) {
    //         scrollTo({ x: max.x })
    //       }
    //       if (pointer.y - dist <= min.y) {
    //         scrollTo({ y: min.y })
    //       }
    //       if (pointer.y + dist >= max.y) {
    //         scrollTo({ y: max.y })
    //       }
    //     }
    //   }, 100)
    // },
  }
})
