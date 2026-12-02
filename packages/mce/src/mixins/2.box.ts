import type { Element2D, Node } from 'modern-canvas'
import type { ComputedRef } from 'vue'
import { Aabb2D, Obb2D } from 'modern-canvas'
import { Transform2D } from 'modern-path2d'
import { computed, ref, watchEffect } from 'vue'
import { defineMixin } from '../mixin'
import { noop } from '../utils'

declare global {
  namespace Mce {
    interface Editor {
      obbToFit: (element: Element2D) => void
      getObb: (node: Node | Node[] | undefined, inTarget?: 'drawboard' | 'frame' | 'parent') => Obb2D
      obbToDrawboardObb: (aabb: Obb2D) => Obb2D
      getAabb: (node: Node | Node[] | undefined, inTarget?: 'drawboard' | 'frame' | 'parent') => Aabb2D
      aabbToDrawboardAabb: (aabb: Aabb2D) => Aabb2D
      globalToDrawboard: (point: { x: number, y: number }) => { x: number, y: number }
      drawboardToGlobal: (point: { x: number, y: number }) => { x: number, y: number }
      viewportAabb: ComputedRef<Aabb2D>
      /** World-space area available after editor controls and application panels. */
      paddedViewportAabb: ComputedRef<Aabb2D>
      rootAabb: ComputedRef<Aabb2D>
      selectionAabb: ComputedRef<Aabb2D>
      selectionAabbInDrawboard: ComputedRef<Aabb2D>
      selectionObb: ComputedRef<Obb2D>
      selectionObbInDrawboard: ComputedRef<Aabb2D>
      isPointerInSelection: ComputedRef<boolean>
    }
  }
}

export default defineMixin((editor) => {
  const {
    isElement,
    camera,
    root,
    selection,
    getAncestorFrame,
    isFrameNode,
    drawboardAabb,
    screenControlsOffset,
    screenCenterOffset,
    getGlobalPointer,
  } = editor

  // 画板内滚动(contentOffset)的响应式桥。引擎更新子节点 globalTransform 走 raw 写
  // （刻意避开 proxy 的性能开销），Vue 无法感知；而 contentOffset 的两条写入路径
  // （mce 滚轮、引擎滚动条拖拽）都经 reactive proxy。这里订阅所有画板的 contentOffset，
  // 变化后延到下一帧（此时引擎已按新偏移重算 globalAabb/globalTransform）bump 版本号，
  // getObb/getAabb 触达它 → 选框/悬停框/裁剪等所有覆盖层随滚动重算。
  const frameScrollRev = ref(0)
  let scrollRevRaf = 0
  watchEffect(() => {
    const visit = (nodes: readonly Node[] | undefined): void => {
      for (const n of nodes ?? []) {
        if (isFrameNode(n)) {
          const co = (n as Element2D).contentOffset
          noop(co.x, co.y)
          visit((n as Element2D).children)
        }
      }
    }
    visit(root.value?.children)
    if (!scrollRevRaf) {
      scrollRevRaf = requestAnimationFrame(() => {
        scrollRevRaf = 0
        frameScrollRev.value++
      })
    }
  })

  function obbToFit(element: Element2D): void {
    const min = {
      x: Number.MAX_SAFE_INTEGER,
      y: Number.MAX_SAFE_INTEGER,
    }
    const max = {
      x: Number.MIN_SAFE_INTEGER,
      y: Number.MIN_SAFE_INTEGER,
    }
    let flag = false
    element.children.forEach((child) => {
      if (isElement(child)) {
        const { min: _min, max: _max } = child.aabb
        min.x = Math.min(min.x, _min.x)
        min.y = Math.min(min.y, _min.y)
        max.x = Math.max(max.x, _max.x)
        max.y = Math.max(max.y, _max.y)
        flag = true
      }
    })
    if (flag) {
      const box = {
        left: min.x,
        top: min.y,
        width: max.x - min.x,
        height: max.y - min.y,
      }

      const aabbs: Record<number, Aabb2D> = {}
      element.children.forEach((child, index) => {
        if (isElement(child)) {
          aabbs[index] = getAabb(child)
        }
      })

      element.style.left += box.left
      element.style.top += box.top
      element.style.width = box.width
      element.style.height = box.height
      element.updateGlobalTransform()

      element.children.forEach((child, index) => {
        if (isElement(child)) {
          child.updateGlobalTransform()
          const oldAabb = aabbs[index]
          const localCenter = child.toLocal({
            x: oldAabb.left + oldAabb.width / 2,
            y: oldAabb.top + oldAabb.height / 2,
          })
          const pivot = child.pivot
          const style = child.style
          const offset = [
            localCenter.x - pivot.x,
            localCenter.y - pivot.y,
          ]

          const transform = new Transform2D()
            .scale(child.scale.x, child.scale.y)
            .skew(child.skew.x, child.skew.y)
            .rotate(child.rotation)

          const _offset = transform.apply({ x: offset[0], y: offset[1] })
          style.left += _offset.x
          style.top += _offset.y
          child.updateGlobalTransform()
        }
      })
    }
  }

  function getObb(
    node: Node | Node[] | undefined,
    inTarget?: 'drawboard' | 'frame' | 'parent',
  ): Obb2D {
    let obb
    if (Array.isArray(node) && node.length > 0) {
      if (node.length === 1) {
        obb = getObb(node[0])
      }
      else {
        obb = new Obb2D(getAabb(node))
      }
    }
    else if (isElement(node)) {
      // for vue reactive（frameScrollRev：画板滚动下一帧重算，见上）
      const style = node.style
      noop(style.left, style.top, style.width, style.height, style.rotate, frameScrollRev.value)
      obb = node.getGlobalObb()
    }
    else {
      obb = new Obb2D()
    }
    if (inTarget === 'drawboard') {
      obb = obbToDrawboardObb(obb)
    }
    else if (inTarget === 'frame' || inTarget === 'parent') {
      applyInTargetOffset(obb, node, inTarget)
    }
    return obb
  }

  // getObb / getAabb 共用的 frame/parent 偏移逻辑
  function applyInTargetOffset(
    box: { left: number, top: number },
    node: Node | Node[] | undefined,
    inTarget: 'frame' | 'parent',
  ): void {
    const first = Array.isArray(node) ? node[0] : node
    if (!isElement(first)) {
      return
    }
    if (inTarget === 'frame') {
      const frame = getAncestorFrame(first)
      if (frame) {
        box.left -= frame.style.left
        box.top -= frame.style.top
      }
    }
    else {
      const parent = first.findAncestor(el => isElement(el))
      if (parent) {
        const parentBox = getAabb(parent)
        box.left -= parentBox.left
        box.top -= parentBox.top
      }
    }
  }

  function getAabb(
    node: Node | Node[] | undefined,
    inTarget?: 'drawboard' | 'frame' | 'parent',
  ): Aabb2D {
    let aabb: Aabb2D
    if (Array.isArray(node) && node.length > 0) {
      if (node.length === 1) {
        aabb = getAabb(node[0])
      }
      else {
        const min = {
          x: Number.MAX_SAFE_INTEGER,
          y: Number.MAX_SAFE_INTEGER,
        }
        const max = {
          x: Number.MIN_SAFE_INTEGER,
          y: Number.MIN_SAFE_INTEGER,
        }
        node.forEach((child) => {
          if (isElement(child)) {
            // 直接读 globalAabb 聚合，省去每个子节点的 clone；noop 保留响应式订阅
            const style = child.style
            noop(style.left, style.top, style.width, style.height, style.rotate, frameScrollRev.value)
            const box = child.globalAabb
            min.x = Math.min(min.x, box.left)
            min.y = Math.min(min.y, box.top)
            max.x = Math.max(max.x, box.left + box.width)
            max.y = Math.max(max.y, box.top + box.height)
          }
        })
        aabb = new Aabb2D(
          min.x,
          min.y,
          max.x - min.x,
          max.y - min.y,
        )
      }
    }
    else if (isElement(node)) {
      // for vue reactive（frameScrollRev：画板滚动下一帧重算，见上）
      const style = node.style
      noop(style.left, style.top, style.width, style.height, style.rotate, frameScrollRev.value)
      aabb = node.globalAabb.clone()
    }
    else {
      aabb = new Aabb2D()
    }
    if (inTarget === 'drawboard') {
      aabb = aabbToDrawboardAabb(aabb)
    }
    else if (inTarget === 'frame' || inTarget === 'parent') {
      applyInTargetOffset(aabb, node, inTarget)
    }
    return aabb
  }

  // world → drawboard 盒变换：缩放后减相机偏移
  function applyCameraToBox<T extends { left: number, top: number, width: number, height: number }>(box: T): T {
    const zoom = camera.value.zoom
    const position = camera.value.position
    box.left = box.left * zoom.x - position.x
    box.top = box.top * zoom.y - position.y
    box.width *= zoom.x
    box.height *= zoom.y
    return box
  }

  function aabbToDrawboardAabb(aabb: Aabb2D): Aabb2D {
    return applyCameraToBox(new Aabb2D(aabb))
  }

  function obbToDrawboardObb(obb: Obb2D): Obb2D {
    return applyCameraToBox(new Obb2D(obb))
  }

  // 点级 world ↔ drawboard 变换，供跨包（评论锚点、在场光标等）复用
  function globalToDrawboard(point: { x: number, y: number }): { x: number, y: number } {
    const zoom = camera.value.zoom
    const position = camera.value.position
    return {
      x: point.x * zoom.x - position.x,
      y: point.y * zoom.y - position.y,
    }
  }

  function drawboardToGlobal(point: { x: number, y: number }): { x: number, y: number } {
    const zoom = camera.value.zoom
    const position = camera.value.position
    return {
      x: (point.x + position.x) / zoom.x,
      y: (point.y + position.y) / zoom.y,
    }
  }

  const viewportAabb = computed(() => {
    const _camera = camera.value
    const { position, zoom } = _camera
    // for vue reactive
    noop(position.x, position.y, zoom.x, zoom.y)
    const { left, top, right, bottom } = screenControlsOffset.value
    const { width, height } = drawboardAabb.value
    const p1 = _camera.toGlobal({ x: left, y: top })
    const p2 = _camera.toGlobal({ x: width - (right + left), y: height - (bottom + top) })
    return new Aabb2D({
      x: p1.x,
      y: p1.y,
      width: p2.x - p1.x,
      height: p2.y - p1.y,
    })
  })
  const paddedViewportAabb = computed(() => {
    const { left, top, right, bottom } = screenCenterOffset.value
    const { width, height } = drawboardAabb.value
    const { zoom } = camera.value
    return new Aabb2D({
      ...drawboardToGlobal({ x: left, y: top }),
      width: Math.max(0, width - left - right) / zoom.x,
      height: Math.max(0, height - top - bottom) / zoom.y,
    })
  })
  const rootAabb = computed(() => getAabb(root.value.children))
  const selectionAabb = computed(() => getAabb(selection.value))
  const selectionAabbInDrawboard = computed(() => aabbToDrawboardAabb(selectionAabb.value))
  const selectionObb = computed(() => getObb(selection.value))
  const selectionObbInDrawboard = computed(() => obbToDrawboardObb(selectionObb.value))
  const isPointerInSelection = computed(() => selectionAabb.value.contains(getGlobalPointer()))

  Object.assign(editor, {
    obbToFit,
    getObb,
    obbToDrawboardObb,
    getAabb,
    aabbToDrawboardAabb,
    globalToDrawboard,
    drawboardToGlobal,
    viewportAabb,
    paddedViewportAabb,
    rootAabb,
    selectionAabb,
    selectionAabbInDrawboard,
    selectionObb,
    selectionObbInDrawboard,
    isPointerInSelection,
  })
})
