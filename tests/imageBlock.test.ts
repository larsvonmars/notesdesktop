import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import DOMPurify from 'dompurify'
import { SANITIZE_CONFIG } from '@/lib/editor/sanitizeConfig'
import {
  imageBlock,
  renderImageBlock,
  renderImageBlockForDisplay,
  rehydrateImageBlocksForDisplay,
  parseImageBlock,
  readImagePayload,
  computeImageGeometry,
  normalizeCropData,
  normalizeImagePayload,
  rotateCropRect,
  sanitizeImageLink,
  sanitizeImageSource,
  rehydrateImageWidths,
  type ImagePayload,
  type CropData,
} from '@/lib/editor/imageBlock'
import { initializeImageBlockInteractions } from '@/lib/editor/imageBlockInteractions'

const IMAGE_SRC = 'https://cdn.example.com/photo.png'

const makePayload = (overrides: Partial<ImagePayload> = {}): ImagePayload => ({
  src: IMAGE_SRC,
  alt: 'Test image',
  ...overrides,
})

const decodePayload = (html: string): ImagePayload => {
  const temp = document.createElement('div')
  temp.innerHTML = html
  const block = temp.firstElementChild as HTMLElement
  return readImagePayload(block) as ImagePayload
}

const rect = (width: number, height: number, left = 10, top = 10): DOMRect => ({
  width,
  height,
  left,
  top,
  right: left + width,
  bottom: top + height,
  x: left,
  y: top,
  toJSON: () => ({}),
} as DOMRect)

describe('Image Block', () => {
  let container: HTMLDivElement
  let editor: HTMLDivElement

  beforeEach(() => {
    container = document.createElement('div')
    editor = document.createElement('div')
    editor.contentEditable = 'true'
    container.appendChild(editor)
    document.body.appendChild(container)
  })

  afterEach(() => {
    container.remove()
    document.querySelectorAll('.image-details-popover, .image-lightbox, .image-crop-overlay, .image-crop-backdrop').forEach((el) => el.remove())
    document.querySelectorAll('.image-resize-overlay').forEach((el) => el.remove())
  })

  describe('render', () => {
    it('renders an image with the expected structure', () => {
      const html = imageBlock.render(makePayload())

      expect(html).toContain('image-block-container')
      expect(html).toContain('image-block-wrapper')
      expect(html).toContain('image-block-visual')
      expect(html).toContain('image-block-img')
      expect(html).toContain(IMAGE_SRC)
      expect(html).toContain('Test image')
    })

    it('does not render resize handles in the serialised HTML', () => {
      const html = imageBlock.render(makePayload())

      expect(html).not.toContain('image-resize-handle')
      expect(html).not.toContain('data-direction=')
    })

    it('renders the editing toolbar and delete button', () => {
      const html = imageBlock.render(makePayload())

      expect(html).toContain('image-toolbar')
      expect(html).toContain('image-crop-btn')
      expect(html).toContain('image-rotate-btn')
      expect(html).toContain('image-flip-btn')
      expect(html).toContain('image-details-btn')
      expect(html).toContain('image-expand-btn')
      expect(html).toContain('image-delete-btn')
      expect(html).toContain('Delete image')
    })

    it('applies width as a data-width attribute and inline style', () => {
      const html = imageBlock.render(makePayload({ width: 500 }))

      expect(html).toContain('data-width="500"')
      expect(html).toContain('width: 500px')
    })

    it('enforces minimum and maximum display widths', () => {
      expect(imageBlock.render(makePayload({ width: 50 }))).toContain('data-width="100"')
      expect(imageBlock.render(makePayload({ width: 5000 }))).toContain('data-width="4000"')
    })

    it('ignores invalid dimensions', () => {
      const html = imageBlock.render(makePayload({ width: NaN }))
      expect(html).not.toContain('width: NaNpx')
      expect(html).not.toContain('data-width')
    })

    it('renders an invalid placeholder for missing payloads', () => {
      expect(imageBlock.render(undefined)).toContain('Invalid Image')
    })

    it('rejects unsafe image sources instead of rendering them', () => {
      const html = imageBlock.render(makePayload({ src: 'javascript:alert("xss")' }))
      expect(html).toContain('Invalid Image')
      expect(html).not.toContain('javascript:')
    })

    it('escapes quotes and angle brackets in alt text', () => {
      const html = imageBlock.render(makePayload({
        alt: '"><img src=x onerror=alert("xss")>',
      }))

      expect(html).not.toContain('<img src=x')
      expect(html).toContain('&quot;')
      expect(html).toContain('&lt;')
    })

    it('escapes HTML in captions', () => {
      const html = imageBlock.render(makePayload({ caption: '<script>alert("xss")</script>' }))

      expect(html).not.toContain('<script>')
      expect(html).toContain('&lt;script&gt;')
    })

    it('does not render a caption element when no caption is provided', () => {
      expect(imageBlock.render(makePayload())).not.toContain('image-caption')
    })

    it('uses lazy loading and async decoding', () => {
      const html = imageBlock.render(makePayload({ naturalWidth: 800, naturalHeight: 600 }))
      expect(html).toContain('loading="lazy"')
      expect(html).toContain('decoding="async"')
      expect(html).toContain('width="800"')
      expect(html).toContain('height="600"')
    })

    it('serialises the canonical payload in data-block-payload', () => {
      const payload = makePayload({
        width: 420,
        naturalWidth: 1200,
        naturalHeight: 800,
        alignment: 'left',
        caption: 'Sunset',
        linkUrl: 'https://example.com',
      })
      const html = imageBlock.render(payload)
      const decoded = decodePayload(html)

      expect(decoded.src).toBe(IMAGE_SRC)
      expect(decoded.width).toBe(420)
      expect(decoded.naturalWidth).toBe(1200)
      expect(decoded.alignment).toBe('left')
      expect(decoded.caption).toBe('Sunset')
      expect(decoded.linkUrl).toBe('https://example.com')
    })

    it('does not persist a javascript: link target', () => {
      const decoded = decodePayload(imageBlock.render(makePayload({ linkUrl: 'javascript:alert(1)' })))
      expect(decoded.linkUrl).toBeUndefined()
      expect(imageBlock.render(makePayload({ linkUrl: 'javascript:alert(1)' }))).not.toContain('data-link-url')
    })
  })

  describe('alignment', () => {
    it('defaults to center and renders the alignment buttons', () => {
      const html = imageBlock.render(makePayload())

      expect(html).toContain('data-alignment="center"')
      expect(html).toContain('mx-auto')
      expect(html).toContain('image-align-btn')
      expect(html).toContain('data-align="left"')
      expect(html).toContain('data-align="center"')
      expect(html).toContain('data-align="right"')
      expect(html).toContain('data-align="full"')
    })

    it('marks the active alignment button with aria-pressed', () => {
      const html = imageBlock.render(makePayload({ alignment: 'right' }))
      expect(html).toContain('data-align="right"')
      expect(html).toMatch(/aria-pressed="true"[^>]*data-align="right"|data-align="right"[^>]*aria-pressed="true"/)
    })

    it('renders left / right / full alignment classes', () => {
      expect(imageBlock.render(makePayload({ alignment: 'left' }))).toContain('mr-auto')
      expect(imageBlock.render(makePayload({ alignment: 'right' }))).toContain('ml-auto')
      expect(imageBlock.render(makePayload({ alignment: 'full' }))).toContain('w-full')
    })
  })

  describe('crop', () => {
    it('renders a crop frame with a stored aspect ratio', () => {
      const crop: CropData = { x: 10, y: 20, width: 80, height: 60, aspect: 2.37 }
      const html = imageBlock.render(makePayload({ crop, width: 400 }))

      expect(html).toContain('image-render-frame')
      expect(html).toContain('image-render-layer')
      expect(html).toContain('padding-bottom: 42.1941%')
      expect(html).toContain('width: 125%')
      expect(html).toContain('left: -12.5%')
      expect(html).toContain('top: -33.3333%')
      expect(html).toContain('image-crop-btn')
    })

    it('computes the crop aspect from natural dimensions when missing', () => {
      const geometry = computeImageGeometry(makePayload({
        naturalWidth: 1600,
        naturalHeight: 900,
        crop: { x: 10, y: 20, width: 80, height: 60 },
      }))

      expect(geometry.hasFrame).toBe(true)
      expect(geometry.frameAspectRatio).toBeCloseTo((1600 / 900) * (80 / 60), 4)
    })

    it('normalizes illegal crop rectangles', () => {
      expect(normalizeCropData({ x: 90, y: 90, width: 50, height: 50 })).toMatchObject({
        x: 90,
        y: 90,
        width: 10,
        height: 10,
      })
      expect(normalizeCropData({ x: 0, y: 0, width: 100, height: 100 })).toBeUndefined()
      expect(normalizeCropData({ x: -10, y: -20, width: 20, height: 20 })).toMatchObject({
        x: 0,
        y: 0,
        width: 20,
        height: 20,
      })
    })

    it('parses crop data from the data-crop attribute', () => {
      const crop: CropData = { x: 5, y: 10, width: 50, height: 40 }
      const html = imageBlock.render(makePayload({ crop }))
      const temp = document.createElement('div')
      temp.innerHTML = html
      const parsed = parseImageBlock(temp.firstElementChild as HTMLElement)

      expect(parsed?.crop).toMatchObject({ x: 5, y: 10, width: 50, height: 40 })
    })
  })

  describe('rotation and flip', () => {
    it('renders a rotated frame with swapped aspect ratio', () => {
      const geometry = computeImageGeometry(makePayload({
        naturalWidth: 1600,
        naturalHeight: 900,
        rotation: 90,
      }))

      expect(geometry.hasFrame).toBe(true)
      expect(geometry.frameAspectRatio).toBeCloseTo(900 / 1600, 4)
      expect(geometry.layer?.aspectRatio).toBeCloseTo(900 / 1600, 4)
      expect(geometry.imageWidthPercent).toBeCloseTo((1600 / 900) * 100, 4)
      expect(geometry.imageTransform).toContain('rotate(90deg)')

      const html = imageBlock.render(makePayload({
        naturalWidth: 1600,
        naturalHeight: 900,
        rotation: 90,
        width: 400,
      }))
      expect(html).toContain('data-rotation="90"')
      expect(html).toContain('padding-bottom: 177.7778%')
    })

    it('does not create a frame for 180° rotations', () => {
      const geometry = computeImageGeometry(makePayload({ naturalWidth: 1600, naturalHeight: 900, rotation: 180 }))
      expect(geometry.hasFrame).toBe(false)
      expect(geometry.imageTransform).toContain('rotate(180deg)')
    })

    it('renders flips through an orientation wrapper', () => {
      const html = imageBlock.render(makePayload({ flipX: true, flipY: true }))
      expect(html).toContain('image-orientation-frame')
      expect(html).toContain('scaleX(-1)')
      expect(html).toContain('scaleY(-1)')
      expect(html).toContain('data-flip-x="true"')
      expect(html).toContain('data-flip-y="true"')
    })

    it('rotates crop coordinates so the visible content stays in place', () => {
      const rotated = rotateCropRect({ x: 0, y: 0, width: 50, height: 100 }, true)
      expect(rotated).toMatchObject({ x: 0, y: 0, width: 100, height: 50 })

      const back = rotateCropRect(rotated, false)
      expect(back.x).toBeCloseTo(0)
      expect(back.y).toBeCloseTo(0)
      expect(back.width).toBeCloseTo(50)
      expect(back.height).toBeCloseTo(100)
    })

    it('returns to the original crop after four clockwise rotations', () => {
      const original: CropData = { x: 10, y: 20, width: 60, height: 40, aspect: 1.5 }
      let crop = original
      for (let i = 0; i < 4; i++) crop = rotateCropRect(crop, true)

      expect(crop.x).toBeCloseTo(original.x)
      expect(crop.y).toBeCloseTo(original.y)
      expect(crop.width).toBeCloseTo(original.width)
      expect(crop.height).toBeCloseTo(original.height)
      expect(crop.aspect).toBeCloseTo(original.aspect as number)
    })
  })

  describe('parse', () => {
    it('round-trips all supported fields', () => {
      const payload = makePayload({
        width: 400,
        naturalWidth: 1600,
        naturalHeight: 900,
        alignment: 'right',
        caption: 'A caption',
        crop: { x: 10, y: 10, width: 50, height: 50, aspect: 1.5 },
        rotation: 90,
        flipX: true,
        linkUrl: 'https://example.com/link',
      })

      const temp = document.createElement('div')
      temp.innerHTML = imageBlock.render(payload)
      const parsed = parseImageBlock(temp.firstElementChild as HTMLElement)

      expect(parsed).toBeDefined()
      expect(parsed?.src).toBe(IMAGE_SRC)
      expect(parsed?.alt).toBe('Test image')
      expect(parsed?.width).toBe(400)
      expect(parsed?.alignment).toBe('right')
      expect(parsed?.caption).toBe('A caption')
      expect(parsed?.rotation).toBe(90)
      expect(parsed?.flipX).toBe(true)
      expect(parsed?.linkUrl).toBe('https://example.com/link')
      expect(parsed?.crop?.width).toBe(50)
    })

    it('returns undefined for non-image elements', () => {
      const div = document.createElement('div')
      div.innerHTML = '<div>Not an image block</div>'
      expect(parseImageBlock(div)).toBeUndefined()
    })

    it('handles missing alt text', () => {
      const temp = document.createElement('div')
      temp.innerHTML = `<div class="image-block-container" data-block="true" data-block-type="image">
        <div class="image-block-wrapper"><div class="image-block-visual">
          <img src="${IMAGE_SRC}" class="image-block-img" />
        </div></div>
      </div>`
      const parsed = parseImageBlock(temp.firstElementChild as HTMLElement)
      expect(parsed?.src).toBe(IMAGE_SRC)
      expect(parsed?.alt).toBeUndefined()
    })

    it('merges stale payload attributes with fresher DOM layout state', () => {
      const block = document.createElement('div')
      block.setAttribute('data-block-type', 'image')
      block.setAttribute('data-alignment', 'right')
      block.setAttribute('data-block-payload', encodeURIComponent(JSON.stringify({
        src: IMAGE_SRC,
        alt: 'Legacy alt',
        width: 800,
        alignment: 'center',
      })))
      block.innerHTML = `<div class="image-block-wrapper" data-width="420"><div class="image-block-visual"><img src="${IMAGE_SRC}" class="image-block-img" alt="Legacy alt" /></div></div>`

      const payload = readImagePayload(block)
      expect(payload?.width).toBe(420)
      expect(payload?.alignment).toBe('right')
    })

    it('reads the canonical payload before parsing the DOM', () => {
      const block = document.createElement('div')
      block.setAttribute('data-block-type', 'image')
      block.setAttribute('data-block-payload', encodeURIComponent(JSON.stringify({
        src: IMAGE_SRC,
        alt: 'Payload alt',
        width: 333,
      })))
      block.innerHTML = `<div class="image-block-wrapper"><div class="image-block-visual"><img src="${IMAGE_SRC}" class="image-block-img" alt="DOM alt" /></div></div>`

      const payload = readImagePayload(block)
      expect(payload?.alt).toBe('Payload alt')
      expect(payload?.width).toBe(333)
    })
  })

  describe('display rendering (shared notes / exports)', () => {
    it('omits editing controls and wraps the image in a link', () => {
      const html = renderImageBlockForDisplay(makePayload({ caption: 'Hello' }))

      expect(html).not.toContain('image-toolbar')
      expect(html).not.toContain('image-delete-btn')
      expect(html).not.toContain('image-block-status')
      expect(html).toContain('image-block-display-link')
      expect(html).toContain('Hello')
      expect(html).toContain('data-image-display="true"')
    })

    it('rehydrates cropped images from the payload', () => {
      const html = imageBlock.render(makePayload({
        width: 400,
        crop: { x: 10, y: 10, width: 50, height: 50, aspect: 1.5 },
      }))
      const holder = document.createElement('div')
      holder.innerHTML = html

      rehydrateImageBlocksForDisplay(holder)

      expect(holder.querySelector('.image-toolbar')).toBeNull()
      expect(holder.querySelector('.image-block-display-link')).toBeTruthy()
      expect(holder.innerHTML).toContain('image-render-frame')
      expect(holder.innerHTML).toContain('padding-bottom: 66.6667%')
    })

    it('can omit lazy loading for exports', () => {
      const html = renderImageBlockForDisplay(makePayload(), { lazy: false, linkToSource: false })
      expect(html).not.toContain('loading="lazy"')
      expect(html).not.toContain('image-block-display-link')
    })

    it('does not turn data: images into navigable links', () => {
      const html = renderImageBlockForDisplay({ src: 'data:image/png;base64,aaa' })
      expect(html).not.toContain('image-block-display-link')
      expect(html).toContain('image-block-container')
    })
  })

  describe('helpers', () => {
    it('sanitizes image sources', () => {
      expect(sanitizeImageSource('https://example.com/a.png')).toBe('https://example.com/a.png')
      expect(sanitizeImageSource('data:image/png;base64,aaa')).toBe('data:image/png;base64,aaa')
      expect(sanitizeImageSource('javascript:alert(1)')).toBeNull()
      expect(sanitizeImageSource('java\nscript:alert(1)')).toBeNull()
      expect(sanitizeImageSource('data:text/html,<script>alert(1)</script>')).toBeNull()
      expect(sanitizeImageSource('data:text/html,<script>alert(1)</script>')).toBeNull()
      expect(sanitizeImageSource('/local/image.png')).toBe('/local/image.png')
      expect(sanitizeImageSource('')).toBeNull()
    })

    it('sanitizes link targets', () => {
      expect(sanitizeImageLink('https://example.com')).toBe('https://example.com')
      expect(sanitizeImageLink('mailto:hi@example.com')).toBe('mailto:hi@example.com')
      expect(sanitizeImageLink('/notes/1')).toBe('/notes/1')
      expect(sanitizeImageLink('javascript:alert(1)')).toBeUndefined()
      expect(sanitizeImageLink('java\nscript:alert(1)')).toBeUndefined()
      expect(sanitizeImageLink('  ')).toBeUndefined()
    })

    it('migrates legacy width/height payloads to natural dimensions', () => {
      const payload = normalizeImagePayload({ src: IMAGE_SRC, width: 1200, height: 800 })
      expect(payload?.naturalWidth).toBe(1200)
      expect(payload?.naturalHeight).toBe(800)
    })

    it('rehydrateImageWidths restores numeric and percentage widths', () => {
      const wrapper = document.createElement('div')
      wrapper.className = 'image-block-wrapper'
      wrapper.setAttribute('data-width', '480')
      editor.appendChild(wrapper)

      const percentWrapper = document.createElement('div')
      percentWrapper.className = 'image-block-wrapper'
      percentWrapper.setAttribute('data-width', '100%')
      editor.appendChild(percentWrapper)

      rehydrateImageWidths(editor)

      expect(wrapper.style.width).toBe('480px')
      expect(percentWrapper.style.width).toBe('100%')
    })

    it('survives the sanitizer and can be re-rendered from its payload', () => {
      const payload = makePayload({
        width: 400,
        naturalWidth: 1600,
        naturalHeight: 900,
        crop: { x: 10, y: 20, width: 50, height: 50, aspect: 1.1 },
        rotation: 90,
        caption: 'Sanitized caption',
      })

      const sanitized = DOMPurify.sanitize(imageBlock.render(payload), SANITIZE_CONFIG)
      const holder = document.createElement('div')
      holder.innerHTML = sanitized

      const block = holder.querySelector('.image-block-container') as HTMLElement
      expect(block).toBeTruthy()
      // Inline styles are stripped by the sanitizer…
      expect(block.querySelector('.image-render-frame')?.getAttribute('style')).toBeNull()

      const restored = readImagePayload(block)
      expect(restored?.crop).toMatchObject({ x: 10, y: 20, width: 50, height: 50 })
      expect(restored?.rotation).toBe(90)
      expect(restored?.caption).toBe('Sanitized caption')

      // …but re-rendering from the payload restores the crop geometry.
      const rerendered = renderImageBlock(restored)
      expect(rerendered).toContain('image-render-frame')
      expect(rerendered).toContain('padding-bottom:')
    })
  })

  describe('initializeImageBlockInteractions', () => {
    it('initializes without errors and returns a cleanup function', () => {
      const cleanup = initializeImageBlockInteractions(editor, vi.fn())
      expect(cleanup).toBeInstanceOf(Function)
      expect(() => cleanup()).not.toThrow()
    })

    it('creates the fixed resize overlay with 8 handles', () => {
      const cleanup = initializeImageBlockInteractions(editor, vi.fn())
      const overlay = document.body.querySelector('.image-resize-overlay')
      expect(overlay).toBeTruthy()
      expect(overlay!.querySelectorAll('.image-resize-handle').length).toBe(8)

      for (const direction of ['nw', 'ne', 'sw', 'se', 'n', 's', 'w', 'e']) {
        expect(overlay!.querySelector(`[data-direction="${direction}"]`)).toBeTruthy()
      }

      cleanup()
      expect(document.body.querySelector('.image-resize-overlay')).toBeNull()
    })

    it('rehydrates wrapper widths on init', () => {
      const payload = makePayload({ width: 320 })
      editor.innerHTML = imageBlock.render(payload)
      const wrapper = editor.querySelector('.image-block-wrapper') as HTMLElement
      wrapper.style.width = ''

      const cleanup = initializeImageBlockInteractions(editor, vi.fn())
      expect(wrapper.style.width).toBe('320px')
      cleanup()
    })

    it('deletes the image and restores an editable paragraph', () => {
      const onContentChange = vi.fn()
      editor.innerHTML = imageBlock.render(makePayload())
      const cleanup = initializeImageBlockInteractions(editor, onContentChange)

      const deleteBtn = editor.querySelector('.image-delete-btn') as HTMLButtonElement
      deleteBtn.click()

      expect(editor.querySelector('.image-block-container')).toBeNull()
      expect(editor.querySelector('p br')).toBeTruthy()
      expect(onContentChange).toHaveBeenCalled()
      cleanup()
    })

    it('changes alignment and persists it in the payload', () => {
      const onContentChange = vi.fn()
      editor.innerHTML = imageBlock.render(makePayload())
      const cleanup = initializeImageBlockInteractions(editor, onContentChange)

      const rightButton = editor.querySelector('[data-align="right"]') as HTMLButtonElement
      rightButton.click()

      const containerEl = editor.querySelector('.image-block-container') as HTMLElement
      expect(containerEl.getAttribute('data-alignment')).toBe('right')
      expect(containerEl.style.textAlign).toBe('right')
      expect(readImagePayload(containerEl)?.alignment).toBe('right')
      expect(onContentChange).toHaveBeenCalled()
      cleanup()
    })

    it('resizes from an overlay handle and persists the new width', () => {
      const onContentChange = vi.fn()
      editor.innerHTML = imageBlock.render(makePayload({ width: 400, naturalWidth: 1200, naturalHeight: 900 }))
      const containerEl = editor.querySelector('.image-block-container') as HTMLElement
      const visual = containerEl.querySelector('.image-block-visual') as HTMLElement
      Object.defineProperty(visual, 'getBoundingClientRect', { value: () => rect(400, 300) })

      const cleanup = initializeImageBlockInteractions(editor, onContentChange)

      // Hovering is what activates the resize overlay.
      visual.dispatchEvent(new PointerEvent('pointerenter', { bubbles: false }))
      const handle = document.body.querySelector('.image-resize-se') as HTMLElement
      expect(handle).toBeTruthy()
      Object.defineProperty(handle, 'getBoundingClientRect', { value: () => rect(12, 12, 500, 500) })

      const PointerCtor = (window as unknown as { PointerEvent?: typeof PointerEvent }).PointerEvent || MouseEvent
      const down = new PointerCtor('pointerdown', { bubbles: true, cancelable: true, button: 0, clientX: 506, clientY: 506 } as PointerEventInit)
      handle.dispatchEvent(down)
      document.dispatchEvent(new PointerCtor('pointermove', { bubbles: true, clientX: 556, clientY: 556 } as PointerEventInit))
      document.dispatchEvent(new PointerCtor('pointerup', { bubbles: true, clientX: 556, clientY: 556 } as PointerEventInit))

      const wrapper = containerEl.querySelector('.image-block-wrapper') as HTMLElement
      expect(wrapper.style.width).toBe('450px')
      expect(readImagePayload(containerEl)?.width).toBe(450)
      expect(onContentChange).toHaveBeenCalled()
      cleanup()
    })

    it('rotates the image and persists the rotation', () => {
      editor.innerHTML = imageBlock.render(makePayload({ naturalWidth: 1600, naturalHeight: 900, width: 400 }))
      const cleanup = initializeImageBlockInteractions(editor, vi.fn())

      const rotateButton = editor.querySelector('.image-rotate-btn') as HTMLButtonElement
      rotateButton.click()

      const containerEl = editor.querySelector('.image-block-container') as HTMLElement
      expect(containerEl.getAttribute('data-rotation')).toBe('90')
      expect(readImagePayload(containerEl)?.rotation).toBe(90)
      expect(containerEl.innerHTML).toContain('image-render-frame')
      cleanup()
    })

    it('rotates the crop rectangle together with the image', () => {
      editor.innerHTML = imageBlock.render(makePayload({
        naturalWidth: 1600,
        naturalHeight: 900,
        width: 400,
        crop: { x: 0, y: 0, width: 50, height: 100, aspect: 0.5 },
      }))
      const cleanup = initializeImageBlockInteractions(editor, vi.fn())

      ;(editor.querySelector('.image-rotate-btn') as HTMLButtonElement).click()

      const containerEl = editor.querySelector('.image-block-container') as HTMLElement
      const payload = readImagePayload(containerEl)
      expect(payload?.rotation).toBe(90)
      expect(payload?.crop).toMatchObject({ x: 0, y: 0, width: 100, height: 50 })
      cleanup()
    })

    it('swaps the flip axes when rotating a flipped image', () => {
      editor.innerHTML = imageBlock.render(makePayload({ flipX: true, naturalWidth: 1200, naturalHeight: 800, width: 500 }))
      const cleanup = initializeImageBlockInteractions(editor, vi.fn())

      ;(editor.querySelector('.image-rotate-btn') as HTMLButtonElement).click()

      const containerEl = editor.querySelector('.image-block-container') as HTMLElement
      const payload = readImagePayload(containerEl)
      expect(payload?.rotation).toBe(90)
      expect(payload?.flipX).toBe(false)
      expect(payload?.flipY).toBe(true)
      cleanup()
    })

    it('flips the image horizontally', () => {
      editor.innerHTML = imageBlock.render(makePayload())
      const cleanup = initializeImageBlockInteractions(editor, vi.fn())

      ;(editor.querySelector('.image-flip-btn') as HTMLButtonElement).click()

      const containerEl = editor.querySelector('.image-block-container') as HTMLElement
      expect(containerEl.getAttribute('data-flip-x')).toBe('true')
      expect(containerEl.innerHTML).toContain('scaleX(-1)')
      cleanup()
    })

    it('opens the details popover and saves alt/caption', () => {
      const onContentChange = vi.fn()
      editor.innerHTML = imageBlock.render(makePayload())
      const cleanup = initializeImageBlockInteractions(editor, onContentChange)

      ;(editor.querySelector('.image-details-btn') as HTMLButtonElement).click()
      const popover = document.body.querySelector('.image-details-popover') as HTMLElement
      expect(popover).toBeTruthy()

      const inputs = popover.querySelectorAll('input')
      ;(inputs[0] as HTMLInputElement).value = 'A better alt text'
      ;(inputs[1] as HTMLInputElement).value = 'A caption'
      ;(popover.querySelector('.image-details-save') as HTMLButtonElement).click()

      const containerEl = editor.querySelector('.image-block-container') as HTMLElement
      const payload = readImagePayload(containerEl)
      expect(payload?.alt).toBe('A better alt text')
      expect(payload?.caption).toBe('A caption')
      expect(containerEl.querySelector('.image-caption')?.textContent).toBe('A caption')
      expect(onContentChange).toHaveBeenCalled()
      expect(document.body.querySelector('.image-details-popover')).toBeNull()
      cleanup()
    })

    it('rejects an unsafe link in the details popover', () => {
      editor.innerHTML = imageBlock.render(makePayload())
      const cleanup = initializeImageBlockInteractions(editor, vi.fn())

      ;(editor.querySelector('.image-details-btn') as HTMLButtonElement).click()
      const popover = document.body.querySelector('.image-details-popover') as HTMLElement
      const inputs = popover.querySelectorAll('input')
      ;(inputs[2] as HTMLInputElement).value = 'javascript:alert(1)'
      ;(popover.querySelector('.image-details-save') as HTMLButtonElement).click()

      expect(popover.querySelector('.image-details-error')?.hasAttribute('hidden')).toBe(false)
      const containerEl = editor.querySelector('.image-block-container') as HTMLElement
      expect(readImagePayload(containerEl)?.linkUrl).toBeUndefined()
      cleanup()
    })

    it('replaces an image through the host callback', async () => {
      const onContentChange = vi.fn()
      const onReplaceImage = vi.fn().mockResolvedValue({
        src: 'https://cdn.example.com/replacement.png',
        alt: 'Replacement',
        naturalWidth: 800,
        naturalHeight: 600,
        width: 800,
      })

      editor.innerHTML = imageBlock.render(makePayload({ width: 560 }))
      const cleanup = initializeImageBlockInteractions(editor, onContentChange, { onReplaceImage })

      ;(editor.querySelector('.image-details-btn') as HTMLButtonElement).click()
      const popover = document.body.querySelector('.image-details-popover') as HTMLElement
      ;(popover.querySelector('.image-details-replace') as HTMLButtonElement).click()
      await new Promise((resolve) => setTimeout(resolve, 0))

      const containerEl = editor.querySelector('.image-block-container') as HTMLElement
      const payload = readImagePayload(containerEl)
      expect(onReplaceImage).toHaveBeenCalledTimes(1)
      expect(payload?.src).toBe('https://cdn.example.com/replacement.png')
      expect(payload?.sourceType).toBe('replace')
      expect(onContentChange).toHaveBeenCalled()
      cleanup()
    })

    it('opens a lightbox and closes it again', () => {
      editor.innerHTML = imageBlock.render(makePayload({ caption: 'Caption' }))
      const cleanup = initializeImageBlockInteractions(editor, vi.fn())

      ;(editor.querySelector('.image-expand-btn') as HTMLButtonElement).click()
      const lightbox = document.body.querySelector('.image-lightbox') as HTMLElement
      expect(lightbox).toBeTruthy()
      expect(lightbox.querySelector('.image-block-img')?.getAttribute('src')).toBe(IMAGE_SRC)
      expect(lightbox.querySelector('.image-toolbar')).toBeNull()
      expect(lightbox.textContent).toContain('Caption')

      ;(lightbox.querySelector('.image-lightbox-close') as HTMLButtonElement).click()
      expect(document.body.querySelector('.image-lightbox')).toBeNull()
      expect(document.body.style.overflow).toBe('')
      cleanup()
    })

    it('opens the crop overlay and applies a crop', () => {
      const onContentChange = vi.fn()
      editor.innerHTML = imageBlock.render(makePayload({ width: 400 }))
      const visual = editor.querySelector('.image-block-visual') as HTMLElement
      Object.defineProperty(visual, 'getBoundingClientRect', { value: () => rect(400, 300) })
      const cleanup = initializeImageBlockInteractions(editor, onContentChange)

      ;(editor.querySelector('.image-crop-btn') as HTMLButtonElement).click()
      const overlay = document.body.querySelector('.image-crop-overlay') as HTMLElement
      expect(overlay).toBeTruthy()

      const box = overlay.querySelector('.image-crop-box') as HTMLElement
      box.style.width = '50%'
      box.style.height = '50%'
      ;(overlay.querySelector('.image-crop-apply') as HTMLButtonElement).click()

      expect(document.body.querySelector('.image-crop-overlay')).toBeNull()
      const containerEl = editor.querySelector('.image-block-container') as HTMLElement
      const payload = readImagePayload(containerEl)
      expect(payload?.crop).toMatchObject({ x: 0, y: 0, width: 50, height: 50 })
      expect(payload?.crop?.aspect).toBeCloseTo(4 / 3, 4)
      expect(onContentChange).toHaveBeenCalled()
      cleanup()
    })

    it('mirrors the crop selection when the image is flipped', () => {
      const onContentChange = vi.fn()
      editor.innerHTML = imageBlock.render(makePayload({ width: 400, flipX: true }))
      const visual = editor.querySelector('.image-block-visual') as HTMLElement
      Object.defineProperty(visual, 'getBoundingClientRect', { value: () => rect(400, 300) })
      const cleanup = initializeImageBlockInteractions(editor, onContentChange)

      ;(editor.querySelector('.image-crop-btn') as HTMLButtonElement).click()
      const overlay = document.body.querySelector('.image-crop-overlay') as HTMLElement
      const box = overlay.querySelector('.image-crop-box') as HTMLElement
      box.style.left = '0%'
      box.style.top = '0%'
      box.style.width = '50%'
      box.style.height = '100%'
      ;(overlay.querySelector('.image-crop-apply') as HTMLButtonElement).click()

      const containerEl = editor.querySelector('.image-block-container') as HTMLElement
      const payload = readImagePayload(containerEl)
      // Framing the left half of the mirrored image crops the right half of
      // the underlying bitmap.
      expect(payload?.crop).toMatchObject({ x: 50, y: 0, width: 50, height: 100 })
      cleanup()
    })

    it('cancels the crop overlay without changing the image', () => {
      editor.innerHTML = imageBlock.render(makePayload({ width: 400 }))
      const visual = editor.querySelector('.image-block-visual') as HTMLElement
      Object.defineProperty(visual, 'getBoundingClientRect', { value: () => rect(400, 300) })
      const cleanup = initializeImageBlockInteractions(editor, vi.fn())

      ;(editor.querySelector('.image-crop-btn') as HTMLButtonElement).click()
      const overlay = document.body.querySelector('.image-crop-overlay') as HTMLElement
      ;(overlay.querySelector('.image-crop-reset') as HTMLButtonElement).click()

      const containerEl = editor.querySelector('.image-block-container') as HTMLElement
      expect(readImagePayload(containerEl)?.crop).toBeUndefined()
      expect(document.body.querySelector('.image-crop-overlay')).toBeNull()
      cleanup()
    })

    it('updates the caption payload while typing and removes empty captions', () => {
      editor.innerHTML = imageBlock.render(makePayload({ caption: 'Initial' }))
      const cleanup = initializeImageBlockInteractions(editor, vi.fn())

      const caption = editor.querySelector('.image-caption') as HTMLElement
      caption.textContent = 'Updated'
      caption.dispatchEvent(new Event('input', { bubbles: true }))

      let containerEl = editor.querySelector('.image-block-container') as HTMLElement
      expect(readImagePayload(containerEl)?.caption).toBe('Updated')

      caption.textContent = ''
      caption.dispatchEvent(new Event('focusout', { bubbles: true }))

      containerEl = editor.querySelector('.image-block-container') as HTMLElement
      expect(containerEl.querySelector('.image-caption')).toBeNull()
      expect(readImagePayload(containerEl)?.caption).toBeUndefined()
      cleanup()
    })

    it('shows an error state and retries image loading', () => {
      editor.innerHTML = imageBlock.render(makePayload())
      const cleanup = initializeImageBlockInteractions(editor, vi.fn())
      const containerEl = editor.querySelector('.image-block-container') as HTMLElement
      const img = editor.querySelector('.image-block-img') as HTMLImageElement

      img.dispatchEvent(new Event('error'))
      expect(containerEl.getAttribute('data-image-error')).toBe('true')
      expect(containerEl.querySelector('.image-block-status-text')?.textContent).toContain("couldn't be loaded")

      ;(containerEl.querySelector('.image-retry-btn') as HTMLButtonElement).click()
      expect(containerEl.getAttribute('data-image-error')).toBeNull()
      cleanup()
    })

    it('handles a missing editor element gracefully', () => {
      expect(() => initializeImageBlockInteractions(null as unknown as HTMLElement, vi.fn())).not.toThrow()
    })
  })
})
