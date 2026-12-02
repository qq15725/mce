import { expect, it, vi } from 'vitest'
import elementMixin from '../src/mixins/4.3.element'

vi.mock('modern-canvas', () => ({
  Node: { parse: (data: object) => ({ ...data, text: { isValid: () => false }, updateGlobalTransform() {} }) },
}))

interface Item { style: { left: number, top: number, width: number, height: number } }

function bounds(items: Item[]) {
  const left = Math.min(...items.map(i => i.style.left))
  const top = Math.min(...items.map(i => i.style.top))
  const right = Math.max(...items.map(i => i.style.left + i.style.width))
  const bottom = Math.max(...items.map(i => i.style.top + i.style.height))
  return { left, top, width: right - left, height: bottom - top }
}

it.each([true, false])('anchors inserted frames to existing content, explicit root: %s', (explicitRoot) => {
  const children = [{ style: { left: -50, top: 75, width: 300, height: 200 } }]
  const root = {
    id: 'root',
    transact: (run: () => unknown) => run(),
    findAll: () => [],
    proxyNode: (node: Item) => node,
    appendChild: (node: Item) => children.push(node),
  }
  const editor: any = {
    root: { value: root },
    rootAabb: { get value() { return bounds(children) } },
    getAabb: (target: Item[] | typeof root) => Array.isArray(target) ? bounds(target) : { left: 0, top: 0, width: 0, height: 0 },
    parseAnchor: () => ({ side: 'right', align: 'top' }),
    getFrameGap: () => 192, // 96 screen pixels at 50% zoom
    exec: vi.fn(),
  }
  elementMixin(editor, {})
  const options = { parent: explicitRoot ? root : undefined, position: 'right' }
  const add = () => editor.addElement({ style: { left: 900, top: -500, width: 120, height: 80 } }, options)
  const second = add()
  const third = add()
  expect(second.style).toMatchObject({ left: 442, top: 75 })
  expect(third.style).toMatchObject({ left: 754, top: 75 })
})
