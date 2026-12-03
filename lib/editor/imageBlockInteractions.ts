/**
 * Image block interactions
 * -----------------------
 * Everything that makes the rendered image block feel like a real editing
 * surface lives here: the floating toolbar, resize overlay, crop UI, details
 * popover, fullscreen lightbox, drag-to-reposition, caption editing and the
 * loading / error states.
 *
 * The DOM structure is created by `imageBlock.ts`; this module only listens to
 * delegated events on the editor element, so it never needs to be re-bound when
 * an image is inserted or re-rendered.
 */

import {
  MAX_IMAGE_SIZE,
  MIN_IMAGE_SIZE,
  computeImageGeometry,
  encodeImagePayload,
  getNaturalDimensions,
  normalizeCropData,
  normalizeImagePayload,
  readImagePayload,
  renderImageBlock,
  rehydrateImageWidths,
  rotateCropRect,
  sanitizeImageAlignment,
  sanitizeImageLink,
  sanitizeImageRotation,
  sanitizeImageWidth,
  type CropData,
  type ImageAlignment,
  type ImagePayload,
} from './imageBlock'

export interface ImageBlockInteractionsOptions {
  /**
   * Opens the host's image picker and uploads the selected file. Returns the
   * new image payload, or null when the user cancels / the upload fails.
   */
  onReplaceImage?: () => Promise<Partial<ImagePayload> | null>
  /** Optional override for opening image links (Tauri shell, in-app browser…). */
  onOpenLink?: (url: string) => void
}

type HandleDirection = 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'w' | 'e'

const HANDLE_DIRECTIONS: HandleDirection[] = ['nw', 'ne', 'sw', 'se', 'n', 's', 'w', 'e']

const CURSOR_MAP: Record<HandleDirection, string> = {
  nw: 'nw-resize',
  ne: 'ne-resize',
  sw: 'sw-resize',
  se: 'se-resize',
  n: 'n-resize',
  s: 's-resize',
  w: 'w-resize',
  e: 'e-resize',
}

const DRAG_THRESHOLD = 6
const CROP_MIN_PERCENT = 4

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function round(value: number, decimals = 2): number {
  const factor = 10 ** decimals
  return Math.round(value * factor) / factor
}

function formatBytes(bytes: number | undefined): string | undefined {
  if (!bytes || bytes <= 0) return undefined
  const units = ['B', 'KB', 'MB', 'GB']
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return `${value >= 10 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`
}

/** Be forgiving about bare domains in the details link field. */
function normalizeLinkInput(raw: string): string {
  const value = raw.trim()
  if (!value) return ''
  if (/^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith('/') || value.startsWith('#') || value.startsWith('.')) {
    return value
  }
  if (/^[^\s/]+\.[^\s/]+/.test(value)) return `https://${value}`
  return value
}

function setPayloadAttribute(container: HTMLElement, payload: ImagePayload) {
  container.setAttribute('data-block-payload', encodeImagePayload(payload))
}

function getOriginalSrc(img: HTMLImageElement): string {
  return img.getAttribute('data-original-src') || img.getAttribute('src') || ''
}

/**
 * Attach all image interactions to an editor element.
 *
 * @returns cleanup function
 */
export function initializeImageBlockInteractions(
  editorElement: HTMLElement,
  onContentChange: () => void,
  options: ImageBlockInteractionsOptions = {},
): () => void {
  if (!editorElement) return () => {}

  rehydrateImageWidths(editorElement)

  // The editor is temporarily set to contenteditable="false" while saving (and
  // permanently for read-only views). Keep listeners alive across saves, but
  // ignore interactions in that state.
  const isReadOnly = () => editorElement.getAttribute('contenteditable') === 'false'

  // ─── Shared helpers ────────────────────────────────────────────────────────

  const getContainerFromTarget = (target: EventTarget | null): HTMLElement | null => {
    if (!(target instanceof Element)) return null
    const container = target.closest('.image-block-container') as HTMLElement | null
    return container && editorElement.contains(container) ? container : null
  }

  const getVisual = (container: HTMLElement): HTMLElement | null =>
    container.querySelector('.image-block-visual') as HTMLElement | null

  const getWrapper = (container: HTMLElement): HTMLElement | null =>
    container.querySelector('.image-block-wrapper') as HTMLElement | null

  const getImg = (container: HTMLElement): HTMLImageElement | null =>
    container.querySelector('.image-block-img') as HTMLImageElement | null

  const getPayload = (container: HTMLElement): ImagePayload | undefined =>
    readImagePayload(container)

  const applyAlignmentClasses = (container: HTMLElement, alignment: ImageAlignment) => {
    container.setAttribute('data-alignment', alignment)
    container.classList.remove('mr-auto', 'ml-auto', 'mx-auto', 'w-full')
    if (alignment === 'left') container.classList.add('mr-auto')
    else if (alignment === 'right') container.classList.add('ml-auto')
    else if (alignment === 'center') container.classList.add('mx-auto')
    else container.classList.add('w-full')
  }

  const updateAlignmentButtons = (container: HTMLElement, alignment: ImageAlignment) => {
    container.querySelectorAll<HTMLElement>('.image-align-btn').forEach((button) => {
      const active = button.getAttribute('data-align') === alignment
      button.classList.toggle('is-active', active)
      button.setAttribute('aria-pressed', active ? 'true' : 'false')
    })
  }

  const syncPayloadAttributes = (container: HTMLElement, payload: ImagePayload) => {
    const normalized = normalizeImagePayload(payload) ?? payload
    const alignment = normalized.alignment ?? 'center'

    applyAlignmentClasses(container, alignment)
    updateAlignmentButtons(container, alignment)
    container.style.textAlign = alignment === 'center' ? 'center' : alignment === 'right' ? 'right' : 'left'

    container.setAttribute('data-rotation', String(sanitizeImageRotation(normalized.rotation)))
    if (normalized.flipX) container.setAttribute('data-flip-x', 'true')
    else container.removeAttribute('data-flip-x')
    if (normalized.flipY) container.setAttribute('data-flip-y', 'true')
    else container.removeAttribute('data-flip-y')

    if (normalized.naturalWidth) container.setAttribute('data-natural-width', String(normalized.naturalWidth))
    else container.removeAttribute('data-natural-width')
    if (normalized.naturalHeight) container.setAttribute('data-natural-height', String(normalized.naturalHeight))
    else container.removeAttribute('data-natural-height')

    if (normalized.crop) container.setAttribute('data-crop', JSON.stringify(normalized.crop))
    else container.removeAttribute('data-crop')

    if (normalized.linkUrl) container.setAttribute('data-link-url', normalized.linkUrl)
    else container.removeAttribute('data-link-url')

    const alt = normalized.alt || 'Image'
    container.setAttribute('aria-label', alt)
    const img = getImg(container)
    if (img) img.setAttribute('alt', alt)

    const wrapper = getWrapper(container)
    if (wrapper) {
      if (normalized.width) {
        wrapper.setAttribute('data-width', String(normalized.width))
        wrapper.style.width = `${normalized.width}px`
      } else {
        const geometry = computeImageGeometry(normalized)
        if (geometry.hasFrame) {
          wrapper.setAttribute('data-width', '100%')
          wrapper.style.width = '100%'
        } else {
          wrapper.removeAttribute('data-width')
          wrapper.style.width = ''
        }
      }
    }

    container.removeAttribute('data-image-geometry-pending')
    setPayloadAttribute(container, normalized)
    return normalized
  }

  const rerenderContainer = (container: HTMLElement, payload: ImagePayload): HTMLElement => {
    const normalized = normalizeImagePayload(payload) ?? payload
    const holder = document.createElement('div')
    holder.innerHTML = renderImageBlock(normalized)
    const fresh = holder.firstElementChild as HTMLElement | null
    if (!fresh) {
      syncPayloadAttributes(container, normalized)
      return container
    }

    const hadFocus = container.contains(document.activeElement)
    container.replaceWith(fresh)
    rehydrateImageWidths(fresh)
    if (hadFocus) editorElement.focus({ preventScroll: true })
    return fresh
  }

  const commitRerender = (container: HTMLElement, payload: ImagePayload, emit = true): HTMLElement => {
    const next = rerenderContainer(container, payload)
    if (activeContainer === container) {
      activeContainer = next
      requestAnimationFrame(() => refreshOverlay())
    }
    if (emit) onContentChange()
    return next
  }

  const setImageState = (container: HTMLElement, state: 'loading' | 'loaded' | 'error') => {
    const statusText = container.querySelector('.image-block-status-text') as HTMLElement | null
    if (state === 'loading') {
      container.setAttribute('data-image-loading', 'true')
      container.removeAttribute('data-image-error')
      if (statusText) statusText.textContent = 'Loading image…'
    } else if (state === 'error') {
      container.removeAttribute('data-image-loading')
      container.setAttribute('data-image-error', 'true')
      if (statusText) statusText.textContent = "Image couldn't be loaded"
    } else {
      container.removeAttribute('data-image-loading')
      container.removeAttribute('data-image-error')
      container.setAttribute('data-image-loaded', 'true')
    }
  }

  const syncNaturalDimensions = (container: HTMLElement, img: HTMLImageElement) => {
    if (!img.naturalWidth || !img.naturalHeight) return
    const payload = getPayload(container)
    if (!payload) return

    const pendingGeometry =
      container.hasAttribute('data-image-geometry-pending') ||
      container.querySelector('[data-geometry-pending="true"]') !== null

    const dimensionsChanged =
      payload.naturalWidth !== img.naturalWidth ||
      payload.naturalHeight !== img.naturalHeight

    if (!dimensionsChanged && !pendingGeometry) return

    payload.naturalWidth = img.naturalWidth
    payload.naturalHeight = img.naturalHeight

    if (pendingGeometry) {
      // Re-render so the rotated/cropped frame gets its real aspect ratio.
      if (!payload.width) payload.width = sanitizeImageWidth(img.naturalWidth)
      commitRerender(container, payload, false)
    } else {
      setPayloadAttribute(container, payload)
      container.setAttribute('data-natural-width', String(img.naturalWidth))
      container.setAttribute('data-natural-height', String(img.naturalHeight))
    }
  }

  const syncImageState = (container: HTMLElement) => {
    const img = getImg(container)
    if (!img) return
    if (img.complete) {
      if (img.naturalWidth > 0) {
        setImageState(container, 'loaded')
        syncNaturalDimensions(container, img)
      } else {
        setImageState(container, 'error')
      }
    } else {
      setImageState(container, 'loading')
    }
  }

  const syncAllImageStates = () => {
    editorElement.querySelectorAll<HTMLElement>('.image-block-container').forEach((container) => {
      syncImageState(container)
    })
  }

  const openImageLink = (url: string) => {
    const safeUrl = sanitizeImageLink(url)
    if (!safeUrl) return
    if (options.onOpenLink) {
      options.onOpenLink(safeUrl)
      return
    }
    window.open(safeUrl, '_blank', 'noopener,noreferrer')
  }

  // ─── Resize overlay ────────────────────────────────────────────────────────

  const { overlay, handles, border } = createResizeOverlay()
  document.body.appendChild(overlay)

  let activeContainer: HTMLElement | null = null
  let isResizing = false

  const positionOverlayFor = (container: HTMLElement) => {
    const visual = getVisual(container)
    if (!visual) return
    positionOverlay(visual.getBoundingClientRect(), handles, border)
  }

  const showOverlay = (container: HTMLElement) => {
    if (isReadOnly() || cropState) return
    if (!getVisual(container)) return
    activeContainer = container
    overlay.style.display = ''
    positionOverlayFor(container)
  }

  const hideOverlay = () => {
    if (isResizing) return
    overlay.style.display = 'none'
    activeContainer = null
  }

  const refreshOverlay = () => {
    if (!activeContainer) return
    if (!activeContainer.isConnected) {
      hideOverlay()
      return
    }
    positionOverlayFor(activeContainer)
  }

  const handlePointerEnter = (event: Event) => {
    if (isResizing || isDraggingImage || cropState) return
    const container = getContainerFromTarget(event.target)
    if (container) showOverlay(container)
  }

  const handlePointerLeave = (event: Event) => {
    if (isResizing) return
    const container = getContainerFromTarget(event.target)
    if (!container || container === activeContainer) {
      const related = (event as PointerEvent).relatedTarget as Element | null
      if (related && (related.closest?.('.image-block-container') === activeContainer || overlay.contains(related))) {
        return
      }
      hideOverlay()
    }
  }

  const handleOverlayLeave = (event: Event) => {
    if (isResizing) return
    const related = (event as PointerEvent).relatedTarget as Element | null
    if (related && related.closest?.('.image-block-container') === activeContainer) return
    hideOverlay()
  }

  const handleScroll = () => refreshOverlay()
  overlay.addEventListener('pointerleave', handleOverlayLeave)

  // ─── Resize ────────────────────────────────────────────────────────────────

  let resizeHandle: HTMLElement | null = null
  let resizeContainer: HTMLElement | null = null
  let resizeVisual: HTMLElement | null = null
  let resizeWrapper: HTMLElement | null = null
  let resizeStartX = 0
  let resizeStartY = 0
  let resizeStartWidth = 0
  let resizeStartHeight = 0
  let resizeAspectRatio = 1
  let resizeTooltip: HTMLElement | null = null

  const removeResizeTooltip = () => {
    resizeTooltip?.remove()
    resizeTooltip = null
  }

  const updateResizeTooltip = (width: number, height: number) => {
    if (!resizeVisual) return
    if (!resizeTooltip) {
      resizeTooltip = document.createElement('div')
      resizeTooltip.className = 'image-resize-tooltip'
      document.body.appendChild(resizeTooltip)
    }
    const rect = resizeVisual.getBoundingClientRect()
    resizeTooltip.textContent = `${Math.round(width)} × ${Math.round(height)} px`
    resizeTooltip.style.left = `${rect.left + rect.width / 2}px`
    resizeTooltip.style.top = `${rect.top - 28}px`
  }

  const handleResizePointerMove = (event: PointerEvent) => {
    if (!isResizing || !resizeHandle || !resizeVisual || !resizeWrapper) return
    event.preventDefault()

    const direction = resizeHandle.getAttribute('data-direction') as HandleDirection
    const deltaX = event.clientX - resizeStartX
    const deltaY = event.clientY - resizeStartY

    let newWidth = resizeStartWidth
    let newHeight = resizeStartHeight

    if (direction.includes('e')) newWidth = resizeStartWidth + deltaX
    if (direction.includes('w')) newWidth = resizeStartWidth - deltaX
    if (direction.includes('s')) newHeight = resizeStartHeight + deltaY
    if (direction.includes('n')) newHeight = resizeStartHeight - deltaY

    // Always preserve the *displayed* aspect ratio (this also keeps cropped
    // and rotated images proportional while resizing).
    if (direction === 'n' || direction === 's') {
      newHeight = clamp(newHeight, MIN_IMAGE_SIZE, MAX_IMAGE_SIZE)
      newWidth = newHeight * resizeAspectRatio
    } else {
      newWidth = clamp(newWidth, MIN_IMAGE_SIZE, MAX_IMAGE_SIZE)
      newHeight = newWidth / resizeAspectRatio
    }
    newWidth = clamp(newWidth, MIN_IMAGE_SIZE, MAX_IMAGE_SIZE)
    newHeight = clamp(newHeight, MIN_IMAGE_SIZE, MAX_IMAGE_SIZE)

    resizeWrapper.style.width = `${Math.round(newWidth)}px`
    refreshOverlay()
    updateResizeTooltip(newWidth, newHeight)
  }

  const finishResize = () => {
    if (!isResizing) return
    isResizing = false

    if (resizeContainer && resizeWrapper && resizeVisual) {
      resizeContainer.classList.remove('resizing')
      const width = Math.round(clamp(
        parseFloat(resizeWrapper.style.width) || resizeVisual.getBoundingClientRect().width,
        MIN_IMAGE_SIZE,
        MAX_IMAGE_SIZE,
      ))
      resizeWrapper.style.width = `${width}px`
      resizeWrapper.setAttribute('data-width', String(width))

      const payload = getPayload(resizeContainer)
      if (payload) {
        payload.width = width
        setPayloadAttribute(resizeContainer, payload)
      }
      onContentChange()
    }

    document.body.style.cursor = ''
    removeResizeTooltip()

    document.removeEventListener('pointermove', handleResizePointerMove)
    document.removeEventListener('pointerup', finishResize)

    resizeHandle = null
    resizeContainer = null
    resizeVisual = null
    resizeWrapper = null

    if (activeContainer) requestAnimationFrame(() => refreshOverlay())
  }

  const handleResizePointerDown = (event: PointerEvent) => {
    if (isReadOnly()) return
    const target = event.target as HTMLElement | null
    if (!target || !target.classList.contains('image-resize-handle')) return
    if (event.button !== 0 || !activeContainer) return

    const container = activeContainer
    const visual = getVisual(container)
    const wrapper = getWrapper(container)
    if (!visual || !wrapper) return

    event.preventDefault()
    event.stopPropagation()

    const payload = getPayload(container)
    if (payload?.alignment === 'full') {
      // "Full width" locks the wrapper to 100%; switch to a normal alignment
      // before starting a manual resize so the handles immediately work.
      const fullWidth = visual.getBoundingClientRect().width
      payload.alignment = 'center'
      if (fullWidth > 0) payload.width = sanitizeImageWidth(fullWidth)
      syncPayloadAttributes(container, payload)
    }

    resizeHandle = target
    resizeContainer = container
    resizeVisual = visual
    resizeWrapper = wrapper

    const rect = visual.getBoundingClientRect()
    resizeStartWidth = rect.width
    resizeStartHeight = rect.height || 1
    resizeAspectRatio = resizeStartWidth / resizeStartHeight
    resizeStartX = event.clientX
    resizeStartY = event.clientY

    isResizing = true
    container.classList.add('resizing')
    document.body.style.cursor = target.style.cursor || CURSOR_MAP[target.getAttribute('data-direction') as HandleDirection] || ''

    document.addEventListener('pointermove', handleResizePointerMove)
    document.addEventListener('pointerup', finishResize)

    try {
      target.setPointerCapture(event.pointerId)
    } catch {
      // Pointer capture is best effort (not supported in some webviews).
    }
  }

  handles.forEach((handle) => handle.addEventListener('pointerdown', handleResizePointerDown))

  // ─── Caption editing ──────────────────────────────────────────────────────

  const handleCaptionInput = (event: Event) => {
    if (isReadOnly()) return
    const target = event.target as HTMLElement | null
    const captionEl = target?.closest?.('.image-caption') as HTMLElement | null
    if (!captionEl) return
    const container = captionEl.closest('.image-block-container') as HTMLElement | null
    if (!container) return

    const payload = getPayload(container)
    if (!payload) return
    payload.caption = captionEl.textContent?.trim() || undefined
    setPayloadAttribute(container, payload)
  }

  const handleCaptionFocusOut = (event: Event) => {
    if (isReadOnly()) return
    const target = event.target as HTMLElement | null
    const captionEl = target?.closest?.('.image-caption') as HTMLElement | null
    if (!captionEl) return
    const container = captionEl.closest('.image-block-container') as HTMLElement | null
    if (!container) return

    if (!(captionEl.textContent ?? '').trim()) {
      const payload = getPayload(container)
      captionEl.remove()
      if (payload) {
        payload.caption = undefined
        setPayloadAttribute(container, payload)
        onContentChange()
      }
    }
  }

  const handleCaptionKeyDown = (event: KeyboardEvent) => {
    if (event.isComposing || isReadOnly()) return
    const target = event.target as HTMLElement | null
    const captionEl = target?.closest?.('.image-caption') as HTMLElement | null
    if (!captionEl) return

    if (event.key === 'Enter') {
      event.preventDefault()
      event.stopPropagation()
      captionEl.blur()
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      captionEl.blur()
    }
  }

  const insertTextInCaption = (captionEl: HTMLElement, text: string) => {
    if (!text) return
    const selection = window.getSelection()
    if (!selection || selection.rangeCount === 0) return
    const range = selection.getRangeAt(0)
    if (!captionEl.contains(range.commonAncestorContainer)) return
    range.deleteContents()
    const node = document.createTextNode(text)
    range.insertNode(node)
    range.setStartAfter(node)
    range.collapse(true)
    selection.removeAllRanges()
    selection.addRange(range)
    captionEl.dispatchEvent(new Event('input', { bubbles: true }))
  }

  const handleCaptionPaste = (event: ClipboardEvent) => {
    if (isReadOnly()) return
    const target = event.target as HTMLElement | null
    const captionEl = target?.closest?.('.image-caption') as HTMLElement | null
    if (!captionEl) return
    event.preventDefault()
    event.stopPropagation()
    insertTextInCaption(captionEl, event.clipboardData?.getData('text/plain') ?? '')
  }

  const handleCaptionDrop = (event: DragEvent) => {
    if (isReadOnly()) return
    const target = event.target as HTMLElement | null
    const captionEl = target?.closest?.('.image-caption') as HTMLElement | null
    if (!captionEl) return
    event.preventDefault()
    event.stopPropagation()
    insertTextInCaption(captionEl, event.dataTransfer?.getData('text/plain') ?? '')
  }

  // ─── Crop ─────────────────────────────────────────────────────────────────

  interface CropSession {
    container: HTMLElement
    root: HTMLElement
    box: HTMLElement
    rect: DOMRect
    aspect: number | null
    preset: string
    cleanup: () => void
    restoreFocus: Element | null
  }

  let cropState: CropSession | null = null

  const closeCrop = () => {
    if (!cropState) return
    const session = cropState
    cropState = null
    session.container.classList.remove('cropping')
    session.cleanup()
    session.root.remove()
    if (session.restoreFocus instanceof HTMLElement && session.restoreFocus.isConnected) {
      session.restoreFocus.focus({ preventScroll: true })
    }
    requestAnimationFrame(() => {
      if (activeContainer) refreshOverlay()
    })
  }

  const updateCropOverlayPosition = () => {
    if (!cropState) return
    const visual = getVisual(cropState.container)
    if (!visual || !visual.isConnected) {
      closeCrop()
      return
    }
    const rect = visual.getBoundingClientRect()
    cropState.rect = rect
    cropState.root.style.left = `${rect.left}px`
    cropState.root.style.top = `${rect.top}px`
    cropState.root.style.width = `${rect.width}px`
    cropState.root.style.height = `${rect.height}px`
  }

  const setBoxFromPercentages = (box: HTMLElement, left: number, top: number, width: number, height: number) => {
    box.style.left = `${clamp(left, 0, 100 - CROP_MIN_PERCENT)}%`
    box.style.top = `${clamp(top, 0, 100 - CROP_MIN_PERCENT)}%`
    box.style.width = `${clamp(width, CROP_MIN_PERCENT, 100)}%`
    box.style.height = `${clamp(height, CROP_MIN_PERCENT, 100)}%`
  }

  const readBox = (box: HTMLElement) => ({
    left: parseFloat(box.style.left) || 0,
    top: parseFloat(box.style.top) || 0,
    width: parseFloat(box.style.width) || 100,
    height: parseFloat(box.style.height) || 100,
  })

  const openCrop = (container: HTMLElement) => {
    if (isReadOnly()) return
    closeCrop()
    closeDetails()
    closeLightbox()

    const visual = getVisual(container)
    if (!visual) return
    const rect = visual.getBoundingClientRect()
    if (rect.width < 20 || rect.height < 20) return

    hideOverlay()
    container.classList.add('cropping')

    const backdrop = document.createElement('div')
    backdrop.className = 'image-crop-backdrop'
    backdrop.setAttribute('aria-hidden', 'true')
    backdrop.style.cssText = 'position:fixed;inset:0;z-index:10019;background:transparent;'

    const root = document.createElement('div')
    root.className = 'image-crop-overlay'
    root.contentEditable = 'false'
    root.setAttribute('role', 'dialog')
    root.setAttribute('aria-label', 'Crop image')
    root.style.cssText = `position: fixed; left: ${rect.left}px; top: ${rect.top}px; width: ${rect.width}px; height: ${rect.height}px; z-index: 10020;`

    const box = document.createElement('div')
    box.className = 'image-crop-box'
    box.contentEditable = 'false'
    box.style.cssText = 'position: absolute; left: 0%; top: 0%; width: 100%; height: 100%;'
    box.setAttribute('role', 'application')
    box.setAttribute('aria-label', 'Crop area – drag to move, use handles to resize')

    const grid = document.createElement('div')
    grid.className = 'image-crop-grid'
    grid.setAttribute('aria-hidden', 'true')
    box.appendChild(grid)

    for (const direction of HANDLE_DIRECTIONS) {
      const handle = document.createElement('span')
      handle.className = `image-crop-handle image-crop-handle-${direction}`
      handle.setAttribute('data-direction', direction)
      handle.setAttribute('aria-hidden', 'true')
      box.appendChild(handle)
    }

    root.appendChild(box)

    const footer = document.createElement('div')
    footer.className = 'image-crop-footer'
    footer.contentEditable = 'false'
    if (rect.bottom + 96 > window.innerHeight) footer.classList.add('is-above')
    root.appendChild(footer)

    const presetGroup = document.createElement('div')
    presetGroup.className = 'image-crop-presets'
    presetGroup.setAttribute('role', 'group')
    presetGroup.setAttribute('aria-label', 'Crop aspect ratio')
    const presetOptions: Array<{ id: string; label: string; aspect: number | null }> = [
      { id: 'free', label: 'Free', aspect: null },
      { id: 'square', label: '1:1', aspect: 1 },
      { id: 'four-three', label: '4:3', aspect: 4 / 3 },
      { id: 'sixteen-nine', label: '16:9', aspect: 16 / 9 },
      { id: 'original', label: 'Original', aspect: rect.width / rect.height },
    ]

    const restoreFocus = document.activeElement
    const session: CropSession = {
      container,
      root,
      box,
      rect,
      aspect: null,
      preset: 'free',
      cleanup: () => {},
      restoreFocus,
    }

    const updatePresetButtons = () => {
      presetGroup.querySelectorAll<HTMLElement>('button').forEach((button) => {
        const active = button.getAttribute('data-preset') === session.preset
        button.classList.toggle('is-active', active)
        button.setAttribute('aria-pressed', active ? 'true' : 'false')
      })
    }

    const enforceAspect = (anchor: 'center' | 'nw' = 'center') => {
      if (!session.aspect) return
      const current = readBox(box)
      const displayWidth = session.rect.width
      const displayHeight = session.rect.height
      if (!displayWidth || !displayHeight) return

      // box pixel aspect = (widthPct * W) / (heightPct * H)
      const targetHeight = (current.width * displayWidth) / (session.aspect * displayHeight)
      if (anchor === 'nw') {
        box.style.height = `${clamp(targetHeight, CROP_MIN_PERCENT, 100)}%`
      } else {
        box.style.height = `${clamp(targetHeight, CROP_MIN_PERCENT, 100)}%`
        box.style.top = `${clamp(current.top + (current.height - targetHeight) / 2, 0, 100 - CROP_MIN_PERCENT)}%`
      }
      const next = readBox(box)
      if (next.top + next.height > 100) box.style.top = `${100 - next.height}%`
    }

    const applyPreset = (id: string, aspect: number | null) => {
      session.preset = id
      session.aspect = aspect
      updatePresetButtons()
      if (aspect) enforceAspect('center')
    }

    presetOptions.forEach((option) => {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'image-crop-preset-btn'
      button.textContent = option.label
      button.setAttribute('data-preset', option.id)
      button.setAttribute('aria-pressed', 'false')
      button.addEventListener('click', (event) => {
        event.preventDefault()
        event.stopPropagation()
        applyPreset(option.id, option.aspect)
      })
      presetGroup.appendChild(button)
    })

    const resetButton = document.createElement('button')
    resetButton.type = 'button'
    resetButton.className = 'image-crop-action image-crop-reset'
    resetButton.textContent = 'Reset'
    resetButton.title = 'Remove the current crop'

    const cancelButton = document.createElement('button')
    cancelButton.type = 'button'
    cancelButton.className = 'image-crop-action'
    cancelButton.textContent = 'Cancel'

    const applyButton = document.createElement('button')
    applyButton.type = 'button'
    applyButton.className = 'image-crop-action image-crop-apply'
    applyButton.textContent = 'Apply'

    const actions = document.createElement('div')
    actions.className = 'image-crop-actions'
    actions.append(resetButton, cancelButton, applyButton)

    footer.append(presetGroup, actions)
    document.body.appendChild(backdrop)
    document.body.appendChild(root)
    root.tabIndex = -1
    root.focus({ preventScroll: true })

    const applyCrop = () => {
      const payload = getPayload(container)
      if (!payload) {
        closeCrop()
        return
      }

      const selection = readBox(box)
      const base: CropData = payload.crop ?? { x: 0, y: 0, width: 100, height: 100 }

      // Crop coordinates live in the rotated (pre-flip) image space, while the
      // crop UI shows the flipped result. Mirror the selection back so the
      // cropped content matches what the user framed on screen.
      const selectionLeft = payload.flipX ? 100 - (selection.left + selection.width) : selection.left
      const selectionTop = payload.flipY ? 100 - (selection.top + selection.height) : selection.top

      const width = (selection.width / 100) * base.width
      const height = (selection.height / 100) * base.height
      const crop = normalizeCropData({
        x: base.x + (selectionLeft / 100) * base.width,
        y: base.y + (selectionTop / 100) * base.height,
        width,
        height,
        aspect: session.rect.height > 0
          ? (session.rect.width / session.rect.height) * (selection.width / selection.height)
          : undefined,
      })

      payload.crop = crop
      if (!payload.width) {
        const wrapper = getWrapper(container)
        const wrapperWidth = wrapper?.getBoundingClientRect().width
        if (wrapperWidth) payload.width = sanitizeImageWidth(wrapperWidth)
      }

      closeCrop()
      commitRerender(container, payload)
    }

    resetButton.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
      const payload = getPayload(container)
      if (!payload) {
        closeCrop()
        return
      }
      payload.crop = undefined
      closeCrop()
      commitRerender(container, payload)
    })

    cancelButton.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
      closeCrop()
    })

    applyButton.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
      applyCrop()
    })

    updatePresetButtons()

    // Drag / resize inside the crop overlay.
    let mode: 'move' | 'resize' | null = null
    let currentDirection: HandleDirection | null = null
    let startPointerX = 0
    let startPointerY = 0
    let startBox = { left: 0, top: 0, width: 100, height: 100 }

    const onBoxPointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return
      event.preventDefault()
      event.stopPropagation()

      const target = event.target as HTMLElement | null
      const handle = target?.closest?.('.image-crop-handle') as HTMLElement | null
      mode = handle ? 'resize' : 'move'
      currentDirection = handle ? (handle.getAttribute('data-direction') as HandleDirection) : null
      startPointerX = event.clientX
      startPointerY = event.clientY
      startBox = readBox(box)
      document.addEventListener('pointermove', onPointerMove)
      document.addEventListener('pointerup', onPointerUp)
    }

    const onPointerMove = (event: PointerEvent) => {
      if (!mode) return
      event.preventDefault()

      const width = session.rect.width || 1
      const height = session.rect.height || 1
      const dx = ((event.clientX - startPointerX) / width) * 100
      const dy = ((event.clientY - startPointerY) / height) * 100

      if (mode === 'move') {
        const left = clamp(startBox.left + dx, 0, 100 - startBox.width)
        const top = clamp(startBox.top + dy, 0, 100 - startBox.height)
        setBoxFromPercentages(box, left, top, startBox.width, startBox.height)
        return
      }

      const direction = currentDirection || 'se'
      let left = startBox.left
      let top = startBox.top
      let right = startBox.left + startBox.width
      let bottom = startBox.top + startBox.height

      if (direction.includes('e')) right = clamp(startBox.left + startBox.width + dx, startBox.left + CROP_MIN_PERCENT, 100)
      if (direction.includes('w')) left = clamp(startBox.left + dx, 0, right - CROP_MIN_PERCENT)
      if (direction.includes('s')) bottom = clamp(startBox.top + startBox.height + dy, startBox.top + CROP_MIN_PERCENT, 100)
      if (direction.includes('n')) top = clamp(startBox.top + dy, 0, bottom - CROP_MIN_PERCENT)

      let boxWidth = right - left
      let boxHeight = bottom - top

      if (session.aspect) {
        boxHeight = (boxWidth * width) / (session.aspect * height)
        if (direction.includes('n')) top = bottom - boxHeight
        else bottom = top + boxHeight

        if (boxHeight < CROP_MIN_PERCENT) {
          boxHeight = CROP_MIN_PERCENT
          boxWidth = (boxHeight * session.aspect * height) / width
          if (direction.includes('w')) left = right - boxWidth
          else right = left + boxWidth
        }
        if (top < 0) {
          top = 0
          bottom = boxHeight
        }
        if (bottom > 100) {
          bottom = 100
          top = 100 - boxHeight
        }
      }

      if (boxWidth < CROP_MIN_PERCENT || boxHeight < CROP_MIN_PERCENT) return
      setBoxFromPercentages(box, left, top, boxWidth, boxHeight)
    }

    const onPointerUp = () => {
      mode = null
      currentDirection = null
      document.removeEventListener('pointermove', onPointerMove)
      document.removeEventListener('pointerup', onPointerUp)
    }

    box.addEventListener('pointerdown', onBoxPointerDown)

    // Keyboard shortcuts + outside click.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        closeCrop()
      } else if (event.key === 'Enter') {
        // Let Enter activate the focused footer button instead of applying.
        if ((event.target as Element | null)?.closest?.('.image-crop-footer')) return
        event.preventDefault()
        event.stopPropagation()
        applyCrop()
      }
    }

    const onOutsidePointerDown = (event: Event) => {
      if (!root.contains(event.target as Node)) closeCrop()
    }

    document.addEventListener('keydown', onKeyDown, true)
    document.addEventListener('pointerdown', onOutsidePointerDown, true)
    window.addEventListener('scroll', updateCropOverlayPosition, true)
    window.addEventListener('resize', updateCropOverlayPosition)

    session.cleanup = () => {
      backdrop.remove()
      document.removeEventListener('pointermove', onPointerMove)
      document.removeEventListener('pointerup', onPointerUp)
      document.removeEventListener('keydown', onKeyDown, true)
      document.removeEventListener('pointerdown', onOutsidePointerDown, true)
      window.removeEventListener('scroll', updateCropOverlayPosition, true)
      window.removeEventListener('resize', updateCropOverlayPosition)
    }

    cropState = session
    requestAnimationFrame(() => updateCropOverlayPosition())
  }

  // ─── Details popover ──────────────────────────────────────────────────────

  interface DetailsState {
    root: HTMLElement
    container: HTMLElement
    cleanup: () => void
    restoreFocus: Element | null
  }

  let detailsState: DetailsState | null = null

  const closeDetails = () => {
    if (!detailsState) return
    const state = detailsState
    detailsState = null
    state.cleanup()
    state.root.remove()
    if (state.restoreFocus instanceof HTMLElement && state.restoreFocus.isConnected) {
      state.restoreFocus.focus({ preventScroll: true })
    } else {
      editorElement.focus({ preventScroll: true })
    }
  }

  const openDetails = (container: HTMLElement) => {
    if (isReadOnly()) return
    closeDetails()
    closeCrop()
    hideOverlay()

    const payload = getPayload(container)
    if (!payload) return

    const visual = getVisual(container)
    const rect = visual?.getBoundingClientRect()
    const natural = getNaturalDimensions(payload)

    const root = document.createElement('div')
    root.className = 'image-details-popover'
    root.setAttribute('role', 'dialog')
    root.setAttribute('aria-label', 'Image details')

    const header = document.createElement('div')
    header.className = 'image-details-header'
    const title = document.createElement('span')
    title.textContent = 'Image details'
    const closeButton = document.createElement('button')
    closeButton.type = 'button'
    closeButton.className = 'image-details-close'
    closeButton.setAttribute('aria-label', 'Close')
    closeButton.textContent = '×'
    header.append(title, closeButton)

    const makeField = (labelText: string, input: HTMLInputElement, hint?: string) => {
      const label = document.createElement('label')
      label.className = 'image-details-field'
      const span = document.createElement('span')
      span.textContent = labelText
      label.append(span, input)
      if (hint) {
        const hintEl = document.createElement('small')
        hintEl.className = 'image-details-hint'
        hintEl.textContent = hint
        label.appendChild(hintEl)
      }
      return label
    }

    const altInput = document.createElement('input')
    altInput.type = 'text'
    altInput.className = 'image-details-input'
    altInput.value = payload.alt && payload.alt !== 'Image' ? payload.alt : ''
    altInput.placeholder = 'Describe the image (accessibility)'
    altInput.autocomplete = 'off'
    altInput.maxLength = 500

    const captionInput = document.createElement('input')
    captionInput.type = 'text'
    captionInput.className = 'image-details-input'
    captionInput.value = payload.caption || ''
    captionInput.placeholder = 'Optional caption shown under the image'
    captionInput.autocomplete = 'off'
    captionInput.maxLength = 1000

    const linkInput = document.createElement('input')
    linkInput.type = 'url'
    linkInput.className = 'image-details-input'
    linkInput.value = payload.linkUrl || ''
    linkInput.placeholder = 'https://example.com'
    linkInput.autocomplete = 'off'
    linkInput.maxLength = 2048

    const errorEl = document.createElement('p')
    errorEl.className = 'image-details-error'
    errorEl.hidden = true
    errorEl.setAttribute('role', 'alert')

    const meta = document.createElement('p')
    meta.className = 'image-details-meta'
    const metaParts = [
      natural.width && natural.height ? `${natural.width} × ${natural.height}px` : undefined,
      payload.mimeType ? payload.mimeType.replace('image/', '').toUpperCase() : undefined,
      formatBytes(payload.sizeBytes),
    ].filter(Boolean)
    meta.textContent = metaParts.join(' · ')

    const actions = document.createElement('div')
    actions.className = 'image-details-actions'

    const replaceButton = document.createElement('button')
    replaceButton.type = 'button'
    replaceButton.className = 'image-details-button image-details-replace'
    replaceButton.textContent = 'Replace…'
    replaceButton.hidden = typeof options.onReplaceImage !== 'function'

    const resetButton = document.createElement('button')
    resetButton.type = 'button'
    resetButton.className = 'image-details-button image-details-reset'
    resetButton.textContent = 'Reset adjustments'

    const cancelButton = document.createElement('button')
    cancelButton.type = 'button'
    cancelButton.className = 'image-details-button'
    cancelButton.textContent = 'Cancel'

    const saveButton = document.createElement('button')
    saveButton.type = 'button'
    saveButton.className = 'image-details-button image-details-save'
    saveButton.textContent = 'Save'

    const spacer = document.createElement('span')
    spacer.className = 'image-details-spacer'

    actions.append(replaceButton, resetButton, spacer, cancelButton, saveButton)

    root.append(
      header,
      makeField('Alt text', altInput, 'Read aloud by screen readers and shown if the image fails.'),
      makeField('Caption', captionInput),
      makeField('Link', linkInput, 'Ctrl/Cmd-click the image to open the link.'),
      meta,
      errorEl,
      actions,
    )
    document.body.appendChild(root)

    // Position below the image, above it, or beside it – whichever fits.
    const popoverRect = root.getBoundingClientRect()
    const margin = 8
    let left = margin
    let top = margin

    if (rect) {
      const spaceBelow = window.innerHeight - rect.bottom - margin
      const spaceAbove = rect.top - margin
      const spaceRight = window.innerWidth - rect.right - margin
      const spaceLeft = rect.left - margin

      if (popoverRect.height <= spaceBelow) {
        left = clamp(rect.left, margin, Math.max(margin, window.innerWidth - popoverRect.width - margin))
        top = rect.bottom + margin
      } else if (popoverRect.height <= spaceAbove) {
        left = clamp(rect.left, margin, Math.max(margin, window.innerWidth - popoverRect.width - margin))
        top = rect.top - popoverRect.height - margin
      } else if (popoverRect.width <= spaceRight) {
        left = rect.right + margin
        top = clamp(rect.top, margin, Math.max(margin, window.innerHeight - popoverRect.height - margin))
      } else if (popoverRect.width <= spaceLeft) {
        left = rect.left - popoverRect.width - margin
        top = clamp(rect.top, margin, Math.max(margin, window.innerHeight - popoverRect.height - margin))
      } else {
        left = clamp(rect.left, margin, Math.max(margin, window.innerWidth - popoverRect.width - margin))
        top = clamp(rect.bottom + margin, margin, Math.max(margin, window.innerHeight - popoverRect.height - margin))
      }
    }

    root.style.left = `${left}px`
    root.style.top = `${top}px`

    const showError = (message: string) => {
      errorEl.textContent = message
      errorEl.hidden = false
    }

    const save = () => {
      const next = getPayload(container)
      if (!next) return

      const linkValue = normalizeLinkInput(linkInput.value)
      if (linkValue && !sanitizeImageLink(linkValue)) {
        showError('Use an http(s), mailto or relative link.')
        linkInput.focus()
        return
      }

      next.alt = altInput.value.trim() || undefined
      next.caption = captionInput.value.trim() || undefined
      next.linkUrl = sanitizeImageLink(linkValue)
      closeDetails()
      commitRerender(container, next)
    }

    const reset = () => {
      const next = getPayload(container)
      if (!next) return
      const naturalWidth = next.naturalWidth || natural.width
      next.alignment = 'center'
      next.crop = undefined
      next.rotation = 0
      next.flipX = false
      next.flipY = false
      next.width = naturalWidth ? sanitizeImageWidth(naturalWidth) : undefined
      closeDetails()
      commitRerender(container, next)
    }

    const replace = async () => {
      if (!options.onReplaceImage) return
      replaceButton.disabled = true
      saveButton.disabled = true
      const originalLabel = replaceButton.textContent
      replaceButton.textContent = 'Replacing…'
      errorEl.hidden = true
      try {
        const replacement = await options.onReplaceImage()
        if (!replacement) {
          replaceButton.disabled = false
          saveButton.disabled = false
          replaceButton.textContent = originalLabel
          return
        }

        const current = getPayload(container)
        if (!current) return

        const linkValue = normalizeLinkInput(linkInput.value)
        const normalizedLink = linkValue ? sanitizeImageLink(linkValue) : undefined

        const next: ImagePayload = {
          ...current,
          ...replacement,
          src: replacement.src || current.src,
          // Keep any unsaved edits from the details form.
          alt: altInput.value.trim() || undefined,
          caption: captionInput.value.trim() || undefined,
          linkUrl: linkValue ? (normalizedLink ?? current.linkUrl) : undefined,
          alignment: current.alignment,
          width: current.width ?? sanitizeImageWidth(replacement.width),
          naturalWidth: replacement.naturalWidth ?? replacement.width ?? current.naturalWidth,
          naturalHeight: replacement.naturalHeight ?? current.naturalHeight,
          crop: undefined,
          rotation: 0,
          flipX: false,
          flipY: false,
          sourceType: 'replace',
        }

        closeDetails()
        commitRerender(container, next)
      } catch (error) {
        console.error('Failed to replace image:', error)
        replaceButton.disabled = false
        saveButton.disabled = false
        replaceButton.textContent = originalLabel
        showError('Could not replace the image. Please try again.')
      }
    }

    closeButton.addEventListener('click', (event) => {
      event.preventDefault()
      closeDetails()
    })
    cancelButton.addEventListener('click', (event) => {
      event.preventDefault()
      closeDetails()
    })
    saveButton.addEventListener('click', (event) => {
      event.preventDefault()
      save()
    })
    resetButton.addEventListener('click', (event) => {
      event.preventDefault()
      reset()
    })
    replaceButton.addEventListener('click', (event) => {
      event.preventDefault()
      void replace()
    })

    root.addEventListener('keydown', (event) => {
      if (event.isComposing) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        closeDetails()
      } else if (event.key === 'Enter' && !(event.target instanceof HTMLButtonElement)) {
        event.preventDefault()
        save()
      }
    })

    const onOutsidePointerDown = (event: Event) => {
      if (root.contains(event.target as Node)) return
      if ((event.target as Element | null)?.closest?.('.image-details-btn')) return
      closeDetails()
    }
    document.addEventListener('pointerdown', onOutsidePointerDown, true)

    detailsState = {
      root,
      container,
      restoreFocus: document.activeElement,
      cleanup: () => {
        document.removeEventListener('pointerdown', onOutsidePointerDown, true)
      },
    }

    // Don't pop the soft keyboard open on touch-only devices.
    if (typeof window.matchMedia !== 'function' || window.matchMedia('(hover: hover)').matches) {
      altInput.focus({ preventScroll: true })
    }
  }

  // ─── Lightbox ─────────────────────────────────────────────────────────────

  interface LightboxState {
    root: HTMLElement
    container: HTMLElement
    cleanup: () => void
    restoreFocus: Element | null
  }

  let lightboxState: LightboxState | null = null

  const closeLightbox = () => {
    if (!lightboxState) return
    const state = lightboxState
    lightboxState = null
    state.cleanup()
    state.root.remove()
    if (state.restoreFocus instanceof HTMLElement && state.restoreFocus.isConnected) {
      state.restoreFocus.focus({ preventScroll: true })
    }
  }

  const openLightbox = (container: HTMLElement) => {
    closeLightbox()
    closeDetails()
    closeCrop()
    hideOverlay()

    const payload = getPayload(container)
    if (!payload) return
    const natural = getNaturalDimensions(payload)

    const restoreFocus = document.activeElement
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const root = document.createElement('div')
    root.className = 'image-lightbox'
    root.setAttribute('role', 'dialog')
    root.setAttribute('aria-modal', 'true')
    root.setAttribute('aria-label', payload.alt ? `Image preview: ${payload.alt}` : 'Image preview')

    const panel = document.createElement('div')
    panel.className = 'image-lightbox-panel'

    const header = document.createElement('div')
    header.className = 'image-lightbox-header'
    const heading = document.createElement('span')
    heading.className = 'image-lightbox-title'
    heading.textContent = 'Image preview'
    const headerActions = document.createElement('div')
    headerActions.className = 'image-lightbox-header-actions'

    const zoomOut = document.createElement('button')
    zoomOut.type = 'button'
    zoomOut.className = 'image-lightbox-icon-btn'
    zoomOut.setAttribute('aria-label', 'Zoom out')
    zoomOut.textContent = '−'

    const zoomReset = document.createElement('button')
    zoomReset.type = 'button'
    zoomReset.className = 'image-lightbox-icon-btn image-lightbox-zoom-label'
    zoomReset.setAttribute('aria-label', 'Reset zoom')
    zoomReset.textContent = '100%'

    const zoomIn = document.createElement('button')
    zoomIn.type = 'button'
    zoomIn.className = 'image-lightbox-icon-btn'
    zoomIn.setAttribute('aria-label', 'Zoom in')
    zoomIn.textContent = '+'

    const closeButton = document.createElement('button')
    closeButton.type = 'button'
    closeButton.className = 'image-lightbox-icon-btn image-lightbox-close'
    closeButton.setAttribute('aria-label', 'Close preview')
    closeButton.textContent = '×'

    headerActions.append(zoomOut, zoomReset, zoomIn, closeButton)
    header.append(heading, headerActions)

    const stage = document.createElement('div')
    stage.className = 'image-lightbox-stage'

    // Preview the *current* appearance (crop/rotation/flip) rather than the
    // untouched source. The visual is a clone of the live block with all
    // editing controls stripped out.
    const zoomLayer = document.createElement('div')
    zoomLayer.className = 'image-lightbox-zoom'

    const sourceVisual = getVisual(container)
    const previewHolder = document.createElement('div')
    previewHolder.innerHTML = renderImageBlock(payload, { controls: false, linkToSource: false })
    const previewVisual = previewHolder.querySelector('.image-block-visual') as HTMLElement | null

    if (previewVisual) {
      previewVisual.classList.add('image-lightbox-visual')
      const sourceRect = sourceVisual?.getBoundingClientRect()
      const aspect = sourceRect && sourceRect.height > 0
        ? sourceRect.width / sourceRect.height
        : (natural.width && natural.height ? natural.width / natural.height : 1)
      const maxWidth = Math.min(window.innerWidth * 0.9, 1180)
      const maxHeight = Math.min(window.innerHeight * 0.52, 620)
      const fittedWidth = Math.min(maxWidth, maxHeight * aspect)
      // Only enforce a comfortable minimum width when it still fits vertically
      // (extreme crops must not overflow the stage).
      const previewWidth = fittedWidth < 160 && 160 / aspect <= maxHeight ? 160 : fittedWidth
      previewVisual.style.width = `${previewWidth}px`
      previewVisual.style.maxWidth = 'none'
      zoomLayer.appendChild(previewVisual)
    } else {
      const fallbackImage = document.createElement('img')
      fallbackImage.className = 'image-lightbox-img'
      fallbackImage.src = payload.src
      fallbackImage.alt = payload.alt || 'Image'
      fallbackImage.draggable = false
      zoomLayer.appendChild(fallbackImage)
    }

    stage.appendChild(zoomLayer)

    const footer = document.createElement('div')
    footer.className = 'image-lightbox-footer'

    const caption = document.createElement('p')
    caption.className = 'image-lightbox-caption'
    caption.textContent = payload.caption || payload.alt || ''

    const meta = document.createElement('p')
    meta.className = 'image-lightbox-meta'
    const metaParts = [
      natural.width && natural.height ? `${natural.width} × ${natural.height}px` : undefined,
      payload.mimeType ? payload.mimeType.replace('image/', '').toUpperCase() : undefined,
      formatBytes(payload.sizeBytes),
    ].filter(Boolean)
    meta.textContent = metaParts.join(' · ')

    const links = document.createElement('div')
    links.className = 'image-lightbox-links'

    const originalLink = document.createElement('a')
    originalLink.className = 'image-lightbox-link'
    originalLink.href = payload.src
    if (/^(data|blob|file|asset):/i.test(payload.src)) {
      originalLink.setAttribute('download', '')
    } else {
      originalLink.target = '_blank'
      originalLink.rel = 'noopener noreferrer'
    }
    originalLink.textContent = 'Open original'
    links.appendChild(originalLink)

    if (payload.linkUrl) {
      const targetLink = document.createElement('a')
      targetLink.className = 'image-lightbox-link'
      targetLink.href = payload.linkUrl
      targetLink.target = '_blank'
      targetLink.rel = 'noopener noreferrer'
      targetLink.textContent = 'Open link'
      links.appendChild(targetLink)
    }

    const closeFooterButton = document.createElement('button')
    closeFooterButton.type = 'button'
    closeFooterButton.className = 'image-lightbox-close-footer'
    closeFooterButton.textContent = 'Close'

    footer.append(caption, meta, links, closeFooterButton)
    panel.append(header, stage, footer)
    root.appendChild(panel)
    document.body.appendChild(root)

    // Zoom / pan.
    let scale = 1
    let translateX = 0
    let translateY = 0
    let isPanning = false
    let panStartX = 0
    let panStartY = 0
    let panOriginX = 0
    let panOriginY = 0

    const applyTransform = () => {
      zoomLayer.style.transform = `translate(${translateX}px, ${translateY}px) scale(${scale})`
      zoomLayer.classList.toggle('is-zoomed', scale > 1.01)
      zoomReset.textContent = `${Math.round(scale * 100)}%`
    }

    const setScale = (nextScale: number) => {
      scale = clamp(round(nextScale, 2), 0.5, 5)
      if (scale <= 1.01) {
        translateX = 0
        translateY = 0
      }
      applyTransform()
    }

    zoomIn.addEventListener('click', (event) => {
      event.preventDefault()
      setScale(scale + 0.25)
    })
    zoomOut.addEventListener('click', (event) => {
      event.preventDefault()
      setScale(scale - 0.25)
    })
    zoomReset.addEventListener('click', (event) => {
      event.preventDefault()
      scale = 1
      translateX = 0
      translateY = 0
      applyTransform()
    })

    stage.addEventListener('wheel', (event) => {
      event.preventDefault()
      const direction = event.deltaY > 0 ? -1 : 1
      setScale(scale + direction * 0.15)
    }, { passive: false })

    zoomLayer.addEventListener('pointerdown', (event) => {
      if (scale <= 1.01 || event.button !== 0) return
      event.preventDefault()
      isPanning = true
      panStartX = event.clientX
      panStartY = event.clientY
      panOriginX = translateX
      panOriginY = translateY
      zoomLayer.classList.add('is-panning')
      try {
        zoomLayer.setPointerCapture(event.pointerId)
      } catch {
        // ignore
      }
    })

    zoomLayer.addEventListener('pointermove', (event) => {
      if (!isPanning) return
      translateX = panOriginX + (event.clientX - panStartX)
      translateY = panOriginY + (event.clientY - panStartY)
      applyTransform()
    })

    const endPan = () => {
      isPanning = false
      zoomLayer.classList.remove('is-panning')
    }
    zoomLayer.addEventListener('pointerup', endPan)
    zoomLayer.addEventListener('pointercancel', endPan)

    zoomLayer.addEventListener('dblclick', (event) => {
      event.preventDefault()
      setScale(scale > 1.01 ? 1 : 2)
    })

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        closeLightbox()
      } else if (event.key === '+' || event.key === '=') {
        event.preventDefault()
        setScale(scale + 0.25)
      } else if (event.key === '-' || event.key === '_') {
        event.preventDefault()
        setScale(scale - 0.25)
      } else if (event.key === '0') {
        event.preventDefault()
        setScale(1)
      }
    }
    document.addEventListener('keydown', onKeyDown, true)

    const onRootClick = (event: MouseEvent) => {
      if (event.target === root) closeLightbox()
    }
    root.addEventListener('click', onRootClick)

    const close = () => closeLightbox()
    closeButton.addEventListener('click', close)
    closeFooterButton.addEventListener('click', close)

    lightboxState = {
      root,
      container,
      restoreFocus,
      cleanup: () => {
        document.removeEventListener('keydown', onKeyDown, true)
        root.removeEventListener('click', onRootClick)
        document.body.style.overflow = previousOverflow
      },
    }

    applyTransform()
    closeButton.focus({ preventScroll: true })
  }

  // ─── Toolbar / block actions ─────────────────────────────────────────────

  const applyAlignment = (container: HTMLElement, alignment: ImageAlignment) => {
    const payload = getPayload(container)
    if (!payload) return
    payload.alignment = alignment
    syncPayloadAttributes(container, payload)
    requestAnimationFrame(() => refreshOverlay())
    onContentChange()
  }

  const toggleFlip = (container: HTMLElement, axis: 'x' | 'y') => {
    const payload = getPayload(container)
    if (!payload) return
    if (axis === 'x') payload.flipX = !payload.flipX
    else payload.flipY = !payload.flipY
    commitRerender(container, payload)
  }

  const rotateImage = (container: HTMLElement, clockwise: boolean) => {
    const payload = getPayload(container)
    if (!payload) return
    const rotation = sanitizeImageRotation((payload.rotation ?? 0) + (clockwise ? 90 : -90))
    if (payload.crop) payload.crop = rotateCropRect(payload.crop, clockwise)

    // Flips are applied in screen space (outside the rotation). Rotating the
    // visible result by 90° swaps the horizontal and vertical mirrors.
    const previousFlipX = payload.flipX === true
    const previousFlipY = payload.flipY === true
    payload.flipX = previousFlipY
    payload.flipY = previousFlipX

    payload.rotation = rotation
    commitRerender(container, payload)
  }

  const deleteImage = (container: HTMLElement) => {
    closeDetails()
    closeCrop()
    closeLightbox()
    hideOverlay()

    const nextElement = container.nextElementSibling
    container.remove()

    if (!nextElement || nextElement.parentElement !== editorElement) {
      const paragraph = document.createElement('p')
      paragraph.appendChild(document.createElement('br'))
      editorElement.appendChild(paragraph)

      const selection = window.getSelection()
      if (selection) {
        const range = document.createRange()
        range.setStart(paragraph, 0)
        range.collapse(true)
        selection.removeAllRanges()
        selection.addRange(range)
      }
    }

    editorElement.focus({ preventScroll: true })
    onContentChange()
  }

  const handleEditorClick = (event: MouseEvent) => {
    if (isReadOnly()) return
    const container = getContainerFromTarget(event.target)
    if (!container) return
    const target = event.target as Element
    const payload = getPayload(container)

    // Ctrl/Cmd-click on the image follows the optional link target.
    if (
      (event.ctrlKey || event.metaKey) &&
      payload?.linkUrl &&
      target.closest('.image-block-visual') &&
      !target.closest('.image-toolbar, .image-delete-btn, .image-block-status')
    ) {
      event.preventDefault()
      event.stopPropagation()
      openImageLink(payload.linkUrl)
      return
    }

    const alignButton = target.closest('.image-align-btn') as HTMLElement | null
    if (alignButton) {
      event.preventDefault()
      event.stopPropagation()
      const alignment = sanitizeImageAlignment(alignButton.getAttribute('data-align'))
      if (alignment) applyAlignment(container, alignment)
      return
    }

    if (target.closest('.image-delete-btn')) {
      event.preventDefault()
      event.stopPropagation()
      deleteImage(container)
      return
    }

    if (target.closest('.image-crop-btn')) {
      event.preventDefault()
      event.stopPropagation()
      if (cropState?.container === container) closeCrop()
      else openCrop(container)
      return
    }

    if (target.closest('.image-rotate-btn')) {
      event.preventDefault()
      event.stopPropagation()
      rotateImage(container, !event.shiftKey)
      return
    }

    if (target.closest('.image-flip-btn')) {
      event.preventDefault()
      event.stopPropagation()
      toggleFlip(container, event.shiftKey ? 'y' : 'x')
      return
    }

    if (target.closest('.image-details-btn')) {
      event.preventDefault()
      event.stopPropagation()
      openDetails(container)
      return
    }

    if (target.closest('.image-expand-btn')) {
      event.preventDefault()
      event.stopPropagation()
      openLightbox(container)
      return
    }

    if (target.closest('.image-retry-btn')) {
      event.preventDefault()
      event.stopPropagation()
      const img = getImg(container)
      if (!img) return
      const src = getOriginalSrc(img)
      setImageState(container, 'loading')
      img.removeAttribute('src')
      requestAnimationFrame(() => {
        if (src) img.setAttribute('src', src)
      })
    }
  }

  const handleDoubleClick = (event: MouseEvent) => {
    // Full-size viewing is safe (and useful) in read-only mode too.
    const container = getContainerFromTarget(event.target)
    if (!container) return
    const target = event.target as Element
    if (target.closest('.image-toolbar, .image-caption, .image-block-status, .image-delete-btn')) return
    event.preventDefault()
    event.stopPropagation()
    openLightbox(container)
  }

  // ─── Image loading / errors ───────────────────────────────────────────────

  const handleImageLoad = (event: Event) => {
    const img = event.target as HTMLImageElement | null
    if (!img || img.tagName !== 'IMG' || !img.closest('.image-block-container')) return
    const container = img.closest('.image-block-container') as HTMLElement
    setImageState(container, 'loaded')
    syncNaturalDimensions(container, img)
  }

  const handleImageError = (event: Event) => {
    const img = event.target as HTMLImageElement | null
    if (!img || img.tagName !== 'IMG' || !img.closest('.image-block-container')) return
    const container = img.closest('.image-block-container') as HTMLElement
    setImageState(container, 'error')
  }

  // ─── Drag to reposition ──────────────────────────────────────────────────

  const NON_DRAG_SELECTORS = [
    '.image-resize-handle',
    '.image-delete-btn',
    '.image-align-btn',
    '.image-crop-btn',
    '.image-rotate-btn',
    '.image-flip-btn',
    '.image-details-btn',
    '.image-expand-btn',
    '.image-retry-btn',
    '.image-caption',
    '.image-toolbar',
    '.image-block-status',
    '.image-crop-overlay',
  ]

  let isDraggingImage = false
  let dragContainer: HTMLElement | null = null
  let dragGhost: HTMLElement | null = null
  let dragCaret: HTMLElement | null = null
  let dragStartX = 0
  let dragStartY = 0
  let dragPointerMoved = false

  const removeImageDragUI = () => {
    dragGhost?.remove()
    dragGhost = null
    dragCaret?.remove()
    dragCaret = null
    dragContainer?.removeAttribute('data-dragging')
    document.documentElement.style.removeProperty('cursor')
  }

  const caretRangeAt = (x: number, y: number): Range | null => {
    if (typeof (document as any).caretRangeFromPoint === 'function') {
      return (document as any).caretRangeFromPoint(x, y) as Range | null
    }
    if (typeof (document as any).caretPositionFromPoint === 'function') {
      const position = (document as any).caretPositionFromPoint(x, y)
      if (!position) return null
      const range = document.createRange()
      range.setStart(position.offsetNode, position.offset)
      return range
    }
    return null
  }

  const topLevelBlock = (node: Node): HTMLElement | null => {
    let current: Node | null = node
    while (current && current.parentNode !== editorElement) {
      current = current.parentNode
      if (current === editorElement) return null
    }
    return current instanceof HTMLElement ? current : null
  }

  const updateDropCaret = (x: number, y: number) => {
    if (!dragCaret) return
    const range = caretRangeAt(x, y)
    if (!range) return
    const rects = range.getClientRects()
    if (rects.length === 0) return
    const rect = rects[0]
    dragCaret.style.left = `${rect.left + window.scrollX}px`
    dragCaret.style.top = `${rect.top + window.scrollY}px`
    dragCaret.style.height = `${Math.max(rect.height, 16)}px`
  }

  const handleImagePointerMove = (event: PointerEvent) => {
    if (!isDraggingImage || !dragContainer) return

    const dx = event.clientX - dragStartX
    const dy = event.clientY - dragStartY
    if (!dragPointerMoved && Math.sqrt(dx * dx + dy * dy) < DRAG_THRESHOLD) return

    dragPointerMoved = true

    if (!dragGhost) {
      dragGhost = document.createElement('div')
      dragGhost.className = 'image-drag-ghost'
      dragGhost.style.cssText =
        'position:fixed;pointer-events:none;z-index:9999;opacity:0.6;' +
        'box-shadow:0 4px 12px rgba(0,0,0,0.25);border-radius:4px;' +
        'transform:rotate(-1deg) scale(0.95);'

      const img = getImg(dragContainer)
      if (img) {
        const ghostImg = img.cloneNode() as HTMLImageElement
        ghostImg.style.cssText =
          'display:block;max-width:160px;max-height:120px;object-fit:cover;border-radius:4px;'
        dragGhost.appendChild(ghostImg)
      }
      document.body.appendChild(dragGhost)

      dragCaret = document.createElement('div')
      dragCaret.className = 'image-drop-caret'
      document.body.appendChild(dragCaret)

      dragContainer.setAttribute('data-dragging', 'true')
      document.documentElement.style.cursor = 'grabbing'
      hideOverlay()
    }

    dragGhost.style.left = `${event.clientX + 14}px`
    dragGhost.style.top = `${event.clientY - 20}px`
    updateDropCaret(event.clientX, event.clientY)

    // Gentle auto-scroll when dragging close to the viewport edge.
    const edge = 48
    if (event.clientY < edge) {
      window.scrollBy({ top: -12 })
      editorElement.scrollTop -= 12
    } else if (event.clientY > window.innerHeight - edge) {
      window.scrollBy({ top: 12 })
      editorElement.scrollTop += 12
    }
  }

  const handleImagePointerUp = (event: PointerEvent) => {
    if (!isDraggingImage) return

    if (dragPointerMoved && dragContainer) {
      const range = caretRangeAt(event.clientX, event.clientY)
      if (range && !dragContainer.contains(range.startContainer) && editorElement.contains(range.commonAncestorContainer)) {
        const rangeElement = range.startContainer instanceof Element
          ? range.startContainer
          : range.startContainer.parentElement
        const targetContainer = rangeElement?.closest?.('.image-block-container') as HTMLElement | null

        if (targetContainer && targetContainer !== dragContainer) {
          // Dropping onto another image (including its caption) places this
          // image right after it instead of nesting blocks.
          targetContainer.after(dragContainer)
        } else {
          range.insertNode(dragContainer)
        }

        // Never leave a block-level island nested inside a paragraph/heading.
        const enclosing = dragContainer.parentElement === editorElement
          ? dragContainer
          : topLevelBlock(dragContainer)
        if (enclosing && enclosing !== dragContainer && enclosing.parentElement === editorElement) {
          const hasText = (enclosing.textContent ?? '').trim().length > 0
          if (hasText) enclosing.after(dragContainer)
          else {
            enclosing.before(dragContainer)
            enclosing.remove()
          }
        }

        const next = dragContainer.nextSibling
        if (!next || (next.nodeType === Node.TEXT_NODE && (next as Text).data.trim() === '')) {
          const paragraph = document.createElement('p')
          paragraph.appendChild(document.createElement('br'))
          dragContainer.parentNode?.insertBefore(paragraph, dragContainer.nextSibling)
        }

        onContentChange()
      }
    }

    removeImageDragUI()
    isDraggingImage = false
    dragContainer = null
    dragPointerMoved = false

    document.removeEventListener('pointermove', handleImagePointerMove)
    document.removeEventListener('pointerup', handleImagePointerUp)
  }

  const handleImagePointerDown = (event: PointerEvent) => {
    if (isReadOnly() || event.button !== 0) return
    if (isResizing || cropState) return

    const target = event.target as Element | null
    if (!target) return
    const container = getContainerFromTarget(target)
    if (!container) return
    if (!target.closest('.image-block-visual')) return
    if (NON_DRAG_SELECTORS.some((selector) => target.closest(selector) !== null)) return

    isDraggingImage = true
    dragContainer = container
    dragStartX = event.clientX
    dragStartY = event.clientY
    dragPointerMoved = false

    document.addEventListener('pointermove', handleImagePointerMove)
    document.addEventListener('pointerup', handleImagePointerUp)
  }

  // ─── Window blur safety net ───────────────────────────────────────────────
  // Webviews can miss the final pointerup (e.g. a native dialog steals focus),
  // which would otherwise leave the resize/drag state stuck.
  const handleWindowBlur = () => {
    if (isResizing) finishResize()
    if (isDraggingImage) {
      removeImageDragUI()
      isDraggingImage = false
      dragContainer = null
      dragPointerMoved = false
      document.removeEventListener('pointermove', handleImagePointerMove)
      document.removeEventListener('pointerup', handleImagePointerUp)
    }
  }
  window.addEventListener('blur', handleWindowBlur)

  // ─── Attach listeners ─────────────────────────────────────────────────────

  editorElement.addEventListener('click', handleEditorClick, true)
  editorElement.addEventListener('dblclick', handleDoubleClick, true)
  editorElement.addEventListener('pointerenter', handlePointerEnter, true)
  editorElement.addEventListener('pointerleave', handlePointerLeave, true)
  editorElement.addEventListener('pointerdown', handleImagePointerDown, true)
  editorElement.addEventListener('scroll', handleScroll, true)
  editorElement.addEventListener('input', handleCaptionInput, true)
  editorElement.addEventListener('focusout', handleCaptionFocusOut, true)
  editorElement.addEventListener('keydown', handleCaptionKeyDown, true)
  editorElement.addEventListener('paste', handleCaptionPaste, true)
  editorElement.addEventListener('drop', handleCaptionDrop, true)
  editorElement.addEventListener('load', handleImageLoad, true)
  editorElement.addEventListener('error', handleImageError, true)
  window.addEventListener('scroll', handleScroll, true)
  window.addEventListener('resize', handleScroll)

  overlay.style.display = 'none'

  // Close body-level surfaces when their image block is replaced or removed
  // (e.g. switching notes while a crop/details/lightbox surface is open).
  const disconnectObserver = new MutationObserver(() => {
    if (isReadOnly()) hideOverlay()
    if (activeContainer && !activeContainer.isConnected) hideOverlay()
    if (cropState && !cropState.container.isConnected) closeCrop()
    if (detailsState && !detailsState.container.isConnected) closeDetails()
    if (lightboxState && !lightboxState.container.isConnected) closeLightbox()
  })
  disconnectObserver.observe(editorElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['contenteditable'],
  })

  // Initial state for images already present in the editor.
  syncAllImageStates()

  // ─── Cleanup ──────────────────────────────────────────────────────────────

  return () => {
    editorElement.removeEventListener('click', handleEditorClick, true)
    editorElement.removeEventListener('dblclick', handleDoubleClick, true)
    editorElement.removeEventListener('pointerenter', handlePointerEnter, true)
    editorElement.removeEventListener('pointerleave', handlePointerLeave, true)
    editorElement.removeEventListener('pointerdown', handleImagePointerDown, true)
    editorElement.removeEventListener('scroll', handleScroll, true)
    editorElement.removeEventListener('input', handleCaptionInput, true)
    editorElement.removeEventListener('focusout', handleCaptionFocusOut, true)
    editorElement.removeEventListener('keydown', handleCaptionKeyDown, true)
    editorElement.removeEventListener('paste', handleCaptionPaste, true)
    editorElement.removeEventListener('drop', handleCaptionDrop, true)
    editorElement.removeEventListener('load', handleImageLoad, true)
    editorElement.removeEventListener('error', handleImageError, true)
    window.removeEventListener('scroll', handleScroll, true)
    window.removeEventListener('resize', handleScroll)
    window.removeEventListener('blur', handleWindowBlur)
    overlay.removeEventListener('pointerleave', handleOverlayLeave)

    document.removeEventListener('pointermove', handleResizePointerMove)
    document.removeEventListener('pointerup', finishResize)
    document.removeEventListener('pointermove', handleImagePointerMove)
    document.removeEventListener('pointerup', handleImagePointerUp)

    disconnectObserver.disconnect()
    closeCrop()
    closeDetails()
    closeLightbox()

    removeImageDragUI()
    removeResizeTooltip()
    overlay.remove()
  }
}

// ─── Resize overlay helpers (module scope) ───────────────────────────────────

function createResizeOverlay(): {
  overlay: HTMLElement
  handles: Map<HandleDirection, HTMLElement>
  border: HTMLElement
} {
  const overlay = document.createElement('div')
  overlay.className = 'image-resize-overlay'
  overlay.style.cssText =
    'position:fixed;top:0;left:0;width:0;height:0;pointer-events:none;z-index:9999;'

  const border = document.createElement('div')
  border.className = 'image-resize-border'
  border.style.cssText =
    'position:fixed;pointer-events:none;border:2px solid #65a30d;border-radius:8px;z-index:9998;'
  overlay.appendChild(border)

  const handles = new Map<HandleDirection, HTMLElement>()

  for (const direction of HANDLE_DIRECTIONS) {
    const handle = document.createElement('div')
    handle.className = `image-resize-handle image-resize-${direction}`
    handle.setAttribute('data-direction', direction)
    handle.style.cssText =
      `position:fixed;width:12px;height:12px;background:#3b82f6;border:2px solid #fff;` +
      `border-radius:50%;cursor:${CURSOR_MAP[direction]};pointer-events:auto;z-index:10000;` +
      `box-shadow:0 1px 3px rgba(0,0,0,0.25);transition:transform 0.1s;touch-action:none;`
    overlay.appendChild(handle)
    handles.set(direction, handle)
  }

  return { overlay, handles, border }
}

function positionOverlay(
  rect: DOMRect,
  handles: Map<HandleDirection, HTMLElement>,
  border: HTMLElement,
) {
  const halfHandle = 6
  const { left, top, right, bottom, width, height } = rect
  const centerX = left + width / 2
  const centerY = top + height / 2

  const positions: Record<HandleDirection, [number, number]> = {
    nw: [left, top],
    ne: [right, top],
    sw: [left, bottom],
    se: [right, bottom],
    n: [centerX, top],
    s: [centerX, bottom],
    w: [left, centerY],
    e: [right, centerY],
  }

  for (const direction of HANDLE_DIRECTIONS) {
    const handle = handles.get(direction)
    if (!handle) continue
    const [x, y] = positions[direction]
    handle.style.left = `${x - halfHandle}px`
    handle.style.top = `${y - halfHandle}px`
  }

  border.style.left = `${left - 1}px`
  border.style.top = `${top - 1}px`
  border.style.width = `${width + 2}px`
  border.style.height = `${height + 2}px`
}

// Keep this module free of direct HTML string construction; all markup lives
// in `imageBlock.ts`.
