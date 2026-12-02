import { describe, expect, it, vi } from 'vitest'
import scrollPlugin from './scroll'
import zoomPlugin from './zoom'

vi.mock('../components/Scrollbars.vue', () => ({ default: {} }))

function fixture(visible = false) {
  const position = { x: 10, y: 20, set: vi.fn() }
  const zoom = { x: 0.5, y: 0.5, set: vi.fn() }
  const bounds = { left: 2000, top: 1000, width: 4000, height: 2000 }
  const getAabb = vi.fn(() => bounds)
  const plugin = (scrollPlugin as any)({
    registerConfig: () => ({ value: { visible: true } }),
    camera: { value: { position, zoom } },
    getAabb,
    selectionAabb: { value: bounds },
    rootAabb: { value: bounds },
    viewportAabb: { value: { contains: () => visible } },
    screenCenter: { value: { x: 400, y: 300 } },
    screenCenterOffset: { value: { left: 20, top: 30 } },
  }, {})
  return { position, zoom, getAabb, scroll: plugin.commands.find((c: any) => c.command === 'scrollTo').handle }
}

describe('滚动到新元素保持缩放', () => {
  it('元素数组按包围盒定位，超大元素也不缩放', async () => {
    const f = fixture()
    const nodes = [{ id: 'a' }, { id: 'b' }]
    await f.scroll(nodes, { intoView: true })
    expect(f.getAabb).toHaveBeenCalledWith(nodes)
    expect(f.position.set).toHaveBeenCalledWith(1600, 700)
    expect(f.zoom.set).not.toHaveBeenCalled()
  })
  it('元素已经可见时保持相机不动', async () => {
    const f = fixture(true)
    await f.scroll([{ id: 'a' }], { intoView: true })
    expect(f.position.set).not.toHaveBeenCalled()
    expect(f.zoom.set).not.toHaveBeenCalled()
  })
  it('取消导入产生空数组时不移动视口', async () => {
    const f = fixture()
    await f.scroll([], { intoView: true })
    expect(f.position.set).not.toHaveBeenCalled()
    expect(f.zoom.set).not.toHaveBeenCalled()
  })
  it('坐标定位仍保留屏幕边距和未指定轴', async () => {
    const f = fixture()
    await f.scroll({ x: 1000 })
    expect(f.position.set).toHaveBeenCalledWith(480, 20)
    expect(f.zoom.set).not.toHaveBeenCalled()
  })
})

describe('fit-if-needed insertion policy', () => {
  function setup(width: number, height: number, visible = false) {
    const zoom = { x: 0.5, y: 0.5, set: vi.fn() }
    const position = { x: 0, y: 0, set: vi.fn() }
    const bounds = { left: 1000, top: 2000, width, height, toArray: () => [1000, 2000, width, height] }
    const editor: any = {
      registerConfig: () => ({ value: {} }),
      getAabb: () => bounds,
      camera: { value: { zoom, position, minZoom: { x: 0.01, y: 0.01 }, maxZoom: { x: 10, y: 10 } } },
      drawboardAabb: { value: { width: 840, height: 500 } },
      screenCenterOffset: { value: { left: 90, right: 350, top: 50, bottom: 50 } },
      screenCenter: { value: { x: 290, y: 250 } },
      viewportAabb: { value: { contains: () => true } },
      paddedViewportAabb: { value: { width: 800, height: 800, contains: () => visible } },
    }
    const zoomTo = (zoomPlugin as any)(editor, {}).commands.find((c: any) => c.command === 'zoomTo').handle
    editor.exec = (_command: string, ...args: unknown[]) => zoomTo(...args)
    const scroll = (scrollPlugin as any)(editor, {}).commands.find((c: any) => c.command === 'scrollTo').handle
    return { zoom, position, reveal: () => scroll([{}], { intoView: 'fit-if-needed' }) }
  }

  it.each([[1600, 200], [200, 1600]])('scales a %i × %i target down inside the panel margins', async (width, height) => {
    const f = setup(width, height)
    await f.reveal()
    expect(f.zoom.set).toHaveBeenCalledWith(0.25)
    expect(f.position.set).toHaveBeenCalledWith((1000 + width / 2) * 0.25 - 290, (2000 + height / 2) * 0.25 - 250)
  })

  it('pans a small target clear of a panel at the current zoom', async () => {
    const f = setup(160, 80)
    await f.reveal()
    expect(f.position.set).toHaveBeenCalledWith(250, 770)
    expect(f.zoom.set).not.toHaveBeenCalled()
  })

  it('leaves an already visible target alone', async () => {
    const f = setup(160, 80, true)
    await f.reveal()
    expect(f.position.set).not.toHaveBeenCalled()
    expect(f.zoom.set).not.toHaveBeenCalled()
  })
})
