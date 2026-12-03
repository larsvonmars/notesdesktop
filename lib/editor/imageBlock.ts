/**
 * Image Custom Block
 * -----------------
 * The image block is a block-level "island" inside the contenteditable note
 * editor. It keeps a canonical JSON payload in `data-block-payload`, which is
 * the source of truth that survives the DOMPurify pass (inline styles are
 * stripped from saved notes).
 *
 * Features:
 *   • resize (aspect preserving)
 *   • crop (non-destructive, composable, with aspect presets)
 *   • rotate 90° steps and horizontal/vertical flip
 *   • alignment (left / center / right / full width)
 *   • caption and alt text
 *   • optional link target
 *   • fullscreen preview (lightbox)
 *   • drag-to-reposition
 *   • lazy loading, loading / error states and a retry action
 *
 * This module only contains the data model + HTML rendering / parsing. All
 * interaction code lives in `imageBlockInteractions.ts`.
 */

import type { CustomBlockDescriptor } from '../../components/RichTextEditor'

export type ImageAlignment = 'left' | 'center' | 'right' | 'full'
export type ImageRotation = 0 | 90 | 180 | 270

export interface CropData {
  /** X position as percentage of the (transformed) source image (0–100). */
  x: number
  /** Y position as percentage of the (transformed) source image (0–100). */
  y: number
  /** Width as percentage of the (transformed) source image (1–100). */
  width: number
  /** Height as percentage of the (transformed) source image (1–100). */
  height: number
  /**
   * Aspect ratio (width / height) of the crop region in screen pixels.
   * Stored so cropped images render correctly even when the natural image
   * dimensions are not known (legacy notes).
   */
  aspect?: number
}

export interface ImagePayload {
  src: string
  alt?: string
  caption?: string
  attachmentId?: string
  storagePath?: string
  mimeType?: string
  sizeBytes?: number
  sourceType?: 'insert' | 'paste' | 'drop' | 'migration' | 'replace'
  uploadedAt?: string
  /** Display width in pixels (not necessarily the natural width). */
  width?: number
  /** Legacy display height (rarely used – height follows the aspect ratio). */
  height?: number
  naturalWidth?: number
  naturalHeight?: number
  alignment?: ImageAlignment
  crop?: CropData
  rotation?: ImageRotation
  flipX?: boolean
  flipY?: boolean
  linkUrl?: string
}

export interface ImageRenderOptions {
  /** Render the editing toolbar / delete button (default true). */
  controls?: boolean
  /** Render without editing affordances. */
  displayMode?: boolean
  /** Wrap the visual in a link to the original image (display mode only). */
  linkToSource?: boolean
  /** Use `loading="lazy"` (disable for print/export rendering). */
  lazy?: boolean
}

export interface ImageGeometry {
  /** A layout frame is required for cropped and/or 90°/270° rotated images. */
  hasFrame: boolean
  /** Aspect ratio (width / height) of the visible frame. */
  frameAspectRatio?: number
  /** Absolutely positioned layer that is scaled/offset to crop the image. */
  layer?: {
    widthPercent: number
    leftPercent: number
    topPercent: number
    aspectRatio?: number
  }
  imageWidthPercent: number
  absoluteImage: boolean
  imageTransform?: string
  rotation: ImageRotation
  /** Natural dimensions were missing – interactions will fix the geometry once loaded. */
  pendingGeometry: boolean
}

// Minimum / maximum *display* width in pixels.
export const MIN_IMAGE_SIZE = 100
export const MAX_IMAGE_SIZE = 4000

const MIN_CROP_PERCENT = 1
const MAX_CROP_PERCENT = 100

const ALLOWED_SRC_SCHEMES = new Set([
  'http',
  'https',
  'blob',
  'file',
  'asset',
  'tauri',
  'capacitor',
  'ionic',
  'data',
])

const SOURCE_TYPES: ReadonlySet<string> = new Set(['insert', 'paste', 'drop', 'migration', 'replace'])

// ─── Small helpers ───────────────────────────────────────────────────────────

/** Escape text content for use in HTML. SSR safe (does not touch the DOM). */
export function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>]/g, (char) => {
    if (char === '&') return '&amp;'
    if (char === '<') return '&lt;'
    return '&gt;'
  })
}

/** Escape a value for use inside a double-quoted attribute. */
export function escapeAttribute(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function toFiniteNumber(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : undefined
  }
  return undefined
}

function round(value: number, decimals = 2): number {
  const factor = 10 ** decimals
  return Math.round(value * factor) / factor
}

/** Validate and clamp a display width. */
export function sanitizeImageWidth(value: unknown): number | undefined {
  const parsed = toFiniteNumber(value)
  if (parsed === undefined) return undefined
  return Math.round(clampNumber(parsed, MIN_IMAGE_SIZE, MAX_IMAGE_SIZE))
}

/** Validate a natural pixel dimension (no minimum clamp). */
function sanitizeNaturalDimension(value: unknown): number | undefined {
  const parsed = toFiniteNumber(value)
  if (parsed === undefined || parsed <= 0) return undefined
  return Math.round(clampNumber(parsed, 1, 100000))
}

/**
 * Only allow image sources that cannot execute script. Relative URLs are
 * allowed (they cannot introduce a scheme), `data:` is restricted to images.
 */
export function sanitizeImageSource(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const src = value.trim()
  if (!src) return null
  // Browsers ignore whitespace inside a URL scheme (`java\nscript:`), so
  // validate the compacted form. Whitespace inside data URLs is harmless in an
  // <img> context and is kept for legacy content.
  const compact = src.replace(/\s+/g, '')
  const schemeMatch = /^([a-z][a-z0-9+.-]*):/i.exec(compact)
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase()
    if (!ALLOWED_SRC_SCHEMES.has(scheme)) return null
    if (scheme === 'data' && !compact.toLowerCase().startsWith('data:image/')) return null
  }

  return src
}

/** Only allow safe link targets for the optional image link. */
export function sanitizeImageLink(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const url = value.trim()
  if (!url) return undefined
  if (/[\u0000-\u001F\u007F]/.test(url)) return undefined
  if (url.startsWith('#')) return url

  // Validate the compacted form – browsers strip whitespace inside schemes.
  const compact = url.replace(/\s+/g, '')
  const schemeMatch = /^([a-z][a-z0-9+.-]*):/i.exec(compact)
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase()
    return scheme === 'http' || scheme === 'https' || scheme === 'mailto' ? url : undefined
  }

  // Relative URLs (e.g. /notes/1 or ./image.png) are fine.
  return url
}

export function sanitizeImageRotation(value: unknown): ImageRotation {
  const parsed = toFiniteNumber(value)
  if (parsed === undefined) return 0
  const normalized = ((Math.round(parsed / 90) * 90) % 360 + 360) % 360
  if (normalized === 90) return 90
  if (normalized === 180) return 180
  if (normalized === 270) return 270
  return 0
}

export function sanitizeImageAlignment(value: unknown): ImageAlignment | undefined {
  return value === 'left' || value === 'center' || value === 'right' || value === 'full'
    ? value
    : undefined
}

/** Normalize crop rectangles so they can never escape the image. */
export function normalizeCropData(value: unknown): CropData | undefined {
  if (!value || typeof value !== 'object') return undefined
  const raw = value as Partial<CropData>

  let x = clampNumber(toFiniteNumber(raw.x) ?? 0, 0, MAX_CROP_PERCENT)
  let y = clampNumber(toFiniteNumber(raw.y) ?? 0, 0, MAX_CROP_PERCENT)
  let width = clampNumber(toFiniteNumber(raw.width) ?? MAX_CROP_PERCENT, MIN_CROP_PERCENT, MAX_CROP_PERCENT)
  let height = clampNumber(toFiniteNumber(raw.height) ?? MAX_CROP_PERCENT, MIN_CROP_PERCENT, MAX_CROP_PERCENT)

  width = Math.min(width, MAX_CROP_PERCENT - x)
  height = Math.min(height, MAX_CROP_PERCENT - y)
  if (width < MIN_CROP_PERCENT || height < MIN_CROP_PERCENT) return undefined

  const aspectValue = toFiniteNumber(raw.aspect)
  const aspect = aspectValue !== undefined && aspectValue > 0
    ? round(clampNumber(aspectValue, 0.01, 100), 5)
    : undefined

  x = round(x)
  y = round(y)
  width = round(width)
  height = round(height)

  if (x === 0 && y === 0 && width >= 100 && height >= 100) return undefined

  return { x, y, width, height, ...(aspect !== undefined ? { aspect } : {}) }
}

/** Rotate a crop rectangle. Keeps the visible content stable when rotating. */
export function rotateCropRect(crop: CropData, clockwise = true): CropData {
  const x = clampNumber(crop.x, 0, 100)
  const y = clampNumber(crop.y, 0, 100)
  const width = clampNumber(crop.width, MIN_CROP_PERCENT, 100)
  const height = clampNumber(crop.height, MIN_CROP_PERCENT, 100)

  // Normalized-coordinate mapping: clockwise turns the top-left origin, so
  // x' = 100 - y - height and y' = x; counter-clockwise is the mirror image.
  const mapped = clockwise
    ? { x: 100 - (y + height), y: x, width: height, height: width }
    : { x: y, y: 100 - (x + width), width: height, height: width }

  return normalizeCropData({
    ...mapped,
    aspect: crop.aspect ? 1 / crop.aspect : undefined,
  }) ?? {
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    ...(crop.aspect ? { aspect: 1 / crop.aspect } : {}),
  }
}

// ─── Payload normalization ───────────────────────────────────────────────────

/**
 * Build a clean payload from arbitrary input. Returns `undefined` when the
 * image source is missing/unsafe.
 */
export function normalizeImagePayload(input: Partial<ImagePayload> | null | undefined): ImagePayload | undefined {
  if (!input || typeof input !== 'object') return undefined

  const src = sanitizeImageSource(input.src)
  if (!src) return undefined

  const payload: ImagePayload = {
    ...input,
    src,
    alt: typeof input.alt === 'string' && input.alt.trim() ? input.alt.trim() : undefined,
    caption: typeof input.caption === 'string' && input.caption.trim() ? input.caption : undefined,
    width: sanitizeImageWidth(input.width),
    height: sanitizeNaturalDimension(input.height),
    naturalWidth: sanitizeNaturalDimension(input.naturalWidth),
    naturalHeight: sanitizeNaturalDimension(input.naturalHeight),
    alignment: sanitizeImageAlignment(input.alignment),
    crop: normalizeCropData(input.crop),
    rotation: sanitizeImageRotation(input.rotation),
    flipX: input.flipX === true,
    flipY: input.flipY === true,
    linkUrl: sanitizeImageLink(input.linkUrl),
    sourceType: typeof input.sourceType === 'string' && SOURCE_TYPES.has(input.sourceType)
      ? (input.sourceType as ImagePayload['sourceType'])
      : undefined,
  }

  // Payloads written before naturalWidth/naturalHeight existed stored the
  // natural dimensions in width/height. Migrate them once so later resizes
  // cannot be mistaken for a new natural aspect ratio.
  if (!payload.naturalWidth && !payload.naturalHeight && payload.width && payload.height) {
    payload.naturalWidth = payload.width
    payload.naturalHeight = payload.height
  }

  if (typeof input.attachmentId === 'string' && input.attachmentId.trim()) {
    payload.attachmentId = input.attachmentId.trim()
  }
  if (typeof input.storagePath === 'string' && input.storagePath.trim()) {
    payload.storagePath = input.storagePath.trim()
  }
  if (typeof input.mimeType === 'string' && input.mimeType.trim()) {
    payload.mimeType = input.mimeType.trim()
  }
  if (typeof input.uploadedAt === 'string' && input.uploadedAt.trim()) {
    payload.uploadedAt = input.uploadedAt.trim()
  }
  const size = toFiniteNumber(input.sizeBytes)
  payload.sizeBytes = size !== undefined && size >= 0 ? Math.round(size) : undefined

  // Strip undefined keys so the attributed payload stays compact.
  for (const key of Object.keys(payload) as Array<keyof ImagePayload>) {
    if (payload[key] === undefined) delete payload[key]
  }

  return payload
}

export function encodeImagePayload(payload: ImagePayload): string {
  try {
    return encodeURIComponent(JSON.stringify(payload))
  } catch {
    return ''
  }
}

export function decodeImagePayload(value: string | null | undefined): ImagePayload | undefined {
  if (!value) return undefined
  try {
    const parsed = JSON.parse(decodeURIComponent(value)) as Partial<ImagePayload>
    return normalizeImagePayload(parsed)
  } catch {
    return undefined
  }
}

/** Natural width / height from the payload (falling back to legacy fields). */
export function getNaturalDimensions(payload: ImagePayload): { width?: number; height?: number } {
  const width = sanitizeNaturalDimension(payload.naturalWidth)
  const height = sanitizeNaturalDimension(payload.naturalHeight)
  if (width && height) return { width, height }

  // Older payloads stored the natural dimensions in width/height.
  if (!width && !height && payload.width && payload.height) {
    return {
      width: sanitizeNaturalDimension(payload.width),
      height: sanitizeNaturalDimension(payload.height),
    }
  }

  return { width, height }
}

// ─── Geometry ────────────────────────────────────────────────────────────────

/**
 * Compute the CSS geometry for an image block.
 *
 * The render pipeline is: rotate the source image → crop the rotated image in
 * screen space. That means crop percentages are always relative to what the
 * user currently sees, which keeps cropping intuitive after rotations.
 */
export function computeImageGeometry(payload: ImagePayload): ImageGeometry {
  const rotation = sanitizeImageRotation(payload.rotation)
  const rotated = rotation === 90 || rotation === 270
  const crop = normalizeCropData(payload.crop)
  const natural = getNaturalDimensions(payload)
  const naturalAspect = natural.width && natural.height ? natural.width / natural.height : undefined

  let displayAspect = naturalAspect !== undefined
    ? (rotated ? 1 / naturalAspect : naturalAspect)
    : undefined

  // A stored crop aspect lets us recover the display aspect even when natural
  // dimensions were not persisted (very old notes).
  if (displayAspect === undefined && crop?.aspect) {
    displayAspect = (crop.aspect * crop.height) / crop.width
  }

  const hasFrame = Boolean(crop || rotated)
  let frameAspectRatio: number | undefined
  let pendingGeometry = false

  if (hasFrame) {
    frameAspectRatio = crop
      ? (crop.aspect ?? (displayAspect !== undefined ? (displayAspect * crop.width) / crop.height : undefined))
      : displayAspect

    if (frameAspectRatio === undefined || !Number.isFinite(frameAspectRatio) || frameAspectRatio <= 0) {
      frameAspectRatio = 1
      pendingGeometry = true
    }
  }

  const layer = hasFrame
    ? {
        widthPercent: crop ? 10000 / crop.width : 100,
        leftPercent: crop ? -((crop.x / crop.width) * 100) : 0,
        topPercent: crop ? -((crop.y / crop.height) * 100) : 0,
        aspectRatio: rotated ? displayAspect : undefined,
      }
    : undefined

  if (layer && layer.aspectRatio !== undefined && (!Number.isFinite(layer.aspectRatio) || layer.aspectRatio <= 0)) {
    pendingGeometry = true
    layer.aspectRatio = undefined
  }

  let imageWidthPercent = 100
  let absoluteImage = false
  let imageTransform: string | undefined

  if (rotated) {
    absoluteImage = true
    imageWidthPercent = naturalAspect ? naturalAspect * 100 : 100
    imageTransform = `translate(-50%, -50%) rotate(${rotation}deg)`
    if (!naturalAspect) pendingGeometry = true
  } else if (rotation === 180) {
    imageTransform = 'rotate(180deg)'
  }

  return {
    hasFrame,
    frameAspectRatio,
    layer,
    imageWidthPercent,
    absoluteImage,
    imageTransform,
    rotation,
    pendingGeometry,
  }
}

// ─── HTML rendering ──────────────────────────────────────────────────────────

const ICONS = {
  alignLeft:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="17" y1="10" x2="3" y2="10"/><line x1="21" y1="6" x2="3" y2="6"/><line x1="21" y1="14" x2="3" y2="14"/><line x1="17" y1="18" x2="3" y2="18"/></svg>',
  alignCenter:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="10" x2="6" y2="10"/><line x1="21" y1="6" x2="3" y2="6"/><line x1="21" y1="14" x2="3" y2="14"/><line x1="18" y1="18" x2="6" y2="18"/></svg>',
  alignRight:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="21" y1="10" x2="7" y2="10"/><line x1="21" y1="6" x2="3" y2="6"/><line x1="21" y1="14" x2="3" y2="14"/><line x1="21" y1="18" x2="7" y2="18"/></svg>',
  alignFull:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>',
  crop:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.13 1L6 16a2 2 0 0 0 2 2h15"/><path d="M1 6.13L16 6a2 2 0 0 1 2 2v15"/></svg>',
  rotate:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 2v6h-6"/><path d="M21 8a9 9 0 1 0 2.2 9"/></svg>',
  flipH:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="12" y1="3" x2="12" y2="21"/><polyline points="8 7 4 12 8 17"/><polyline points="16 7 20 12 16 17"/></svg>',
  details:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
  expand:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8Z"/><circle cx="12" cy="12" r="3"/></svg>',
  trash:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14c0 1.1-.9 2-2 2H7c-1.1 0-2-.9-2-2V6"/><path d="M8 6V4c0-1.1.9-2 2-2h4c1.1 0 2 .9 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>',
} as const

function renderToolbarHtml(alignment: ImageAlignment): string {
  const alignBtn = (value: ImageAlignment, label: string, icon: string) => {
    const active = alignment === value
    return `<button type="button" class="image-tool-btn image-align-btn${active ? ' is-active' : ''}" data-align="${value}" aria-label="${escapeAttribute(label)}" aria-pressed="${active ? 'true' : 'false'}" title="${escapeAttribute(label)}" contenteditable="false">${icon}</button>`
  }

  return `<div class="image-toolbar" role="toolbar" aria-label="Image actions" contenteditable="false">
      <div class="image-toolbar-group">
        ${alignBtn('left', 'Align left', ICONS.alignLeft)}
        ${alignBtn('center', 'Align center', ICONS.alignCenter)}
        ${alignBtn('right', 'Align right', ICONS.alignRight)}
        ${alignBtn('full', 'Full width', ICONS.alignFull)}
      </div>
      <span class="image-toolbar-sep" aria-hidden="true"></span>
      <div class="image-toolbar-group">
        <button type="button" class="image-tool-btn image-crop-btn" aria-label="Crop image" title="Crop image" contenteditable="false">${ICONS.crop}</button>
        <button type="button" class="image-tool-btn image-rotate-btn" aria-label="Rotate image 90 degrees" title="Rotate 90° (Shift-click for left)" contenteditable="false">${ICONS.rotate}</button>
        <button type="button" class="image-tool-btn image-flip-btn" aria-label="Flip image horizontally" title="Flip horizontally (Shift-click for vertical)" contenteditable="false">${ICONS.flipH}</button>
      </div>
      <span class="image-toolbar-sep" aria-hidden="true"></span>
      <div class="image-toolbar-group">
        <button type="button" class="image-tool-btn image-details-btn" aria-label="Image details" title="Alt text, caption, link and more" contenteditable="false">${ICONS.details}</button>
        <button type="button" class="image-tool-btn image-expand-btn" aria-label="View image full size" title="View full size (double-click)" contenteditable="false">${ICONS.expand}</button>
      </div>
    </div>`
}

function renderVisualHtml(
  payload: ImagePayload,
  geometry: ImageGeometry,
  alt: string,
  options: { controls: boolean; linkToSource: boolean; lazy: boolean },
): string {
  const natural = getNaturalDimensions(payload)
  const orientationTransforms: string[] = []
  if (payload.flipX) orientationTransforms.push('scaleX(-1)')
  if (payload.flipY) orientationTransforms.push('scaleY(-1)')

  const dimAttrs = [
    natural.width ? `width="${natural.width}"` : '',
    natural.height ? `height="${natural.height}"` : '',
  ].filter(Boolean).join(' ')

  const loadingAttr = options.lazy ? ' loading="lazy"' : ''

  const imgStyle = [
    'display: block',
    `width: ${geometry.imageWidthPercent}%`,
    'height: auto',
    'max-width: none',
    geometry.absoluteImage ? 'position: absolute' : '',
    geometry.absoluteImage ? 'left: 50%' : '',
    geometry.absoluteImage ? 'top: 50%' : '',
    geometry.imageTransform ? `transform: ${geometry.imageTransform}` : '',
  ].filter(Boolean).join('; ')

  const imgHtml = `<img src="${escapeAttribute(payload.src)}" alt="${escapeAttribute(alt)}" class="image-block-img" style="${escapeAttribute(imgStyle)}" ${dimAttrs}${loadingAttr} decoding="async" draggable="false" contenteditable="false" />`

  let visual = imgHtml

  if (geometry.hasFrame) {
    const frameAspect = geometry.frameAspectRatio ?? 1
    const frameStyle = [
      'position: relative',
      'width: 100%',
      'overflow: hidden',
      `padding-bottom: ${round(100 / frameAspect, 4)}%`,
      'border-radius: 0.5rem',
    ].join('; ')

    const layer = geometry.layer
    const layerStyle = layer
      ? [
          'position: absolute',
          `left: ${round(layer.leftPercent, 4)}%`,
          `top: ${round(layer.topPercent, 4)}%`,
          `width: ${round(layer.widthPercent, 4)}%`,
          layer.aspectRatio ? `aspect-ratio: ${round(layer.aspectRatio, 5)}` : '',
          layer.aspectRatio ? '' : 'height: auto',
        ].filter(Boolean).join('; ')
      : ''

    visual = `<div class="image-render-frame" style="${escapeAttribute(frameStyle)}"><div class="image-render-layer" style="${escapeAttribute(layerStyle)}">${imgHtml}</div></div>`
  }

  if (orientationTransforms.length > 0) {
    visual = `<div class="image-orientation-frame" style="transform: ${orientationTransforms.join(' ')}">${visual}</div>`
  }

  // Cropping/rotating without natural dimensions: interactions fix this after
  // the image reports its natural size.
  if (geometry.pendingGeometry) {
    visual = `<div class="image-geometry-pending" data-geometry-pending="true">${visual}</div>`
  }

  if (options.controls) return visual
  if (!options.linkToSource) return visual

  // Only offer a click-through for navigable sources (`data:` / `blob:` /
  // `file:` URLs are not safe top-level navigation targets).
  const navigableSource = /^[a-z][a-z0-9+.-]*:/i.test(payload.src)
    ? /^https?:/i.test(payload.src)
    : true
  const href = sanitizeImageLink(payload.linkUrl) || (navigableSource ? payload.src : undefined)
  if (!href) return visual

  return `<a class="image-block-display-link" href="${escapeAttribute(href)}" target="_blank" rel="noopener noreferrer" aria-label="${escapeAttribute(`Open image: ${alt}`)}">${visual}</a>`
}

/**
 * Render a complete image block.
 */
export function renderImageBlock(
  payload?: Partial<ImagePayload> | null,
  options: ImageRenderOptions = {},
): string {
  const normalized = normalizeImagePayload(payload)

  if (!normalized) {
    return '<div class="image-block-invalid" data-block="true" data-block-type="image" contenteditable="false" role="img" aria-label="Invalid image">🖼️ Invalid Image</div>'
  }

  const controls = options.controls !== false
  const displayMode = options.displayMode === true || !controls
  const linkToSource = options.linkToSource !== false
  const lazy = options.lazy !== false

  const alignment = normalized.alignment ?? 'center'
  const geometry = computeImageGeometry(normalized)
  const alt = normalized.alt || 'Image'
  const caption = normalized.caption?.trim() || ''

  const containerClasses = ['image-block-container', 'my-4', 'relative', 'group']
  if (alignment === 'left') containerClasses.push('mr-auto')
  else if (alignment === 'right') containerClasses.push('ml-auto')
  else if (alignment === 'center') containerClasses.push('mx-auto')
  else containerClasses.push('w-full')

  const wrapperWidth = normalized.width
    ? ` data-width="${normalized.width}" style="width: ${normalized.width}px; max-width: 100%"`
    : geometry.hasFrame
      ? ' data-width="100%" style="width: 100%; max-width: 100%"'
      : ''

  const attachmentAttributes = [
    normalized.attachmentId ? `data-attachment-id="${escapeAttribute(normalized.attachmentId)}"` : '',
    normalized.storagePath ? `data-storage-path="${escapeAttribute(normalized.storagePath)}"` : '',
    normalized.mimeType ? `data-mime-type="${escapeAttribute(normalized.mimeType)}"` : '',
    normalized.sourceType ? `data-source-type="${escapeAttribute(normalized.sourceType)}"` : '',
    normalized.uploadedAt ? `data-uploaded-at="${escapeAttribute(normalized.uploadedAt)}"` : '',
    normalized.sizeBytes !== undefined ? `data-size-bytes="${normalized.sizeBytes}"` : '',
    normalized.linkUrl ? `data-link-url="${escapeAttribute(normalized.linkUrl)}"` : '',
    normalized.naturalWidth ? `data-natural-width="${normalized.naturalWidth}"` : '',
    normalized.naturalHeight ? `data-natural-height="${normalized.naturalHeight}"` : '',
    normalized.crop ? `data-crop="${escapeAttribute(JSON.stringify(normalized.crop))}"` : '',
    `data-rotation="${geometry.rotation}"`,
    normalized.flipX ? 'data-flip-x="true"' : '',
    normalized.flipY ? 'data-flip-y="true"' : '',
    displayMode ? 'data-image-display="true"' : '',
    geometry.pendingGeometry ? 'data-image-geometry-pending="true"' : '',
  ].filter(Boolean).join(' ')

  const encodedPayload = encodeImagePayload(normalized)

  const toolbar = controls ? renderToolbarHtml(alignment) : ''
  const deleteButton = controls
    ? `<button type="button" class="image-delete-btn" aria-label="Delete image" title="Delete image" contenteditable="false">${ICONS.trash}</button>`
    : ''
  const status = controls
    ? `<div class="image-block-status" contenteditable="false" role="status" aria-live="polite">
        <span class="image-block-spinner" aria-hidden="true"></span>
        <span class="image-block-status-text">Loading image…</span>
        <button type="button" class="image-retry-btn" contenteditable="false">Retry</button>
      </div>`
    : ''

  const containerTextAlign = alignment === 'center' ? 'center' : alignment === 'right' ? 'right' : 'left'
  return `<div class="${containerClasses.join(' ')}" style="text-align: ${containerTextAlign}" data-block="true" data-block-type="image" data-alignment="${alignment}" data-block-payload="${escapeAttribute(encodedPayload)}" ${attachmentAttributes} role="group" aria-label="${escapeAttribute(alt)}">
      <div class="image-block-wrapper relative inline-flex flex-col justify-center items-center max-w-full"${wrapperWidth}>
        <div class="image-block-visual">
          ${renderVisualHtml(normalized, geometry, alt, { controls, linkToSource, lazy })}
          ${toolbar}
          ${deleteButton}
          ${status}
        </div>
        ${caption ? `<div class="image-caption" style="text-align: center" contenteditable="${controls ? 'true' : 'false'}" data-placeholder="Add a caption">${escapeHtml(caption)}</div>` : ''}
      </div>
    </div>`
}

/** Render an image block for read-only contexts (shared notes, exports). */
export function renderImageBlockForDisplay(
  payload?: Partial<ImagePayload> | null,
  options: { linkToSource?: boolean; lazy?: boolean } = {},
): string {
  return renderImageBlock(payload, {
    controls: false,
    displayMode: true,
    linkToSource: options.linkToSource !== false,
    lazy: options.lazy !== false,
  })
}

// ─── Parsing ─────────────────────────────────────────────────────────────────

/** Parse an image block element back into a payload (DOM fallback). */
export function parseImageBlock(el: HTMLElement): ImagePayload | undefined {
  if (!el || typeof el.querySelector !== 'function') return undefined

  const img = (el.querySelector('.image-block-img') || el.querySelector('img')) as HTMLImageElement | null
  if (!img) return undefined

  const src = img.getAttribute('src')
  if (!src) return undefined

  const wrapper = el.querySelector('.image-block-wrapper') as HTMLElement | null
  let width: number | undefined
  let widthIsPercent = false

  if (wrapper) {
    const dataWidth = wrapper.getAttribute('data-width')
    if (dataWidth) {
      if (dataWidth.trim().endsWith('%')) {
        widthIsPercent = true
      } else {
        const parsed = parseInt(dataWidth, 10)
        if (!Number.isNaN(parsed)) width = parsed
      }
    }
    if (width === undefined && !widthIsPercent && wrapper.style.width && !wrapper.style.width.trim().endsWith('%')) {
      const parsed = parseInt(wrapper.style.width, 10)
      if (!Number.isNaN(parsed)) width = parsed
    }
  }

  const alignment = sanitizeImageAlignment(el.getAttribute('data-alignment'))
  const rotation = sanitizeImageRotation(el.getAttribute('data-rotation'))
  const flipX = el.getAttribute('data-flip-x') === 'true'
  const flipY = el.getAttribute('data-flip-y') === 'true'

  const captionEl = el.querySelector('.image-caption') as HTMLElement | null
  const caption = captionEl?.textContent?.trim() || undefined

  let crop: CropData | undefined
  const cropAttr = el.getAttribute('data-crop')
  if (cropAttr) {
    try {
      crop = normalizeCropData(JSON.parse(cropAttr))
    } catch {
      crop = undefined
    }
  }

  // Legacy crop (object-fit / object-position / padding-bottom) support.
  if (!crop) {
    const imgStyle = img.getAttribute('style') || ''
    if (imgStyle.includes('object-position')) {
      const posMatch = imgStyle.match(/object-position:\s*([0-9.]+)%\s+([0-9.]+)%/)
      const paddingMatch = imgStyle.match(/padding-bottom:\s*([0-9.]+)%/)
      if (posMatch && paddingMatch) {
        crop = normalizeCropData({
          x: parseFloat(posMatch[1]),
          y: parseFloat(posMatch[2]),
          width: 100,
          height: parseFloat(paddingMatch[1]),
        })
      }
    }
  }

  const naturalWidth =
    sanitizeNaturalDimension(el.getAttribute('data-natural-width')) ??
    sanitizeNaturalDimension(img.getAttribute('width')) ??
    sanitizeNaturalDimension(img.naturalWidth)
  const naturalHeight =
    sanitizeNaturalDimension(el.getAttribute('data-natural-height')) ??
    sanitizeNaturalDimension(img.getAttribute('height')) ??
    sanitizeNaturalDimension(img.naturalHeight)

  const linkEl = el.closest('a') as HTMLAnchorElement | null
  const linkUrl = sanitizeImageLink(el.getAttribute('data-link-url')) ??
    (linkEl && /^https?:/i.test(linkEl.getAttribute('href') || '') ? linkEl.getAttribute('href') || undefined : undefined)

  const sizeBytesAttr = el.getAttribute('data-size-bytes')
  const parsedSizeBytes = sizeBytesAttr ? parseInt(sizeBytesAttr, 10) : undefined

  return normalizeImagePayload({
    src,
    alt: img.getAttribute('alt') || undefined,
    attachmentId: el.getAttribute('data-attachment-id') || undefined,
    storagePath: el.getAttribute('data-storage-path') || undefined,
    mimeType: el.getAttribute('data-mime-type') || undefined,
    sourceType: (el.getAttribute('data-source-type') as ImagePayload['sourceType']) || undefined,
    uploadedAt: el.getAttribute('data-uploaded-at') || undefined,
    sizeBytes: Number.isFinite(parsedSizeBytes) ? parsedSizeBytes : undefined,
    width,
    naturalWidth,
    naturalHeight,
    alignment,
    caption,
    crop,
    rotation,
    flipX,
    flipY,
    linkUrl: linkUrl || undefined,
  })
}

/**
 * Read the canonical payload of an image block. Prefers the JSON attribute and
 * falls back to parsing the DOM.
 */
export function readImagePayload(el: HTMLElement): ImagePayload | undefined {
  const encoded = decodeImagePayload(el.getAttribute('data-block-payload'))
  const dom = parseImageBlock(el)

  if (!encoded) return dom
  if (!dom) return encoded

  // Older releases never rewrote the payload when the user resized/aligned/
  // cropped an image; the DOM attributes were the only up-to-date state. Prefer
  // explicitly present DOM attributes so those notes keep their layout.
  const wrapper = el.querySelector('.image-block-wrapper') as HTMLElement | null
  const captionEl = el.querySelector('.image-caption')
  const hasDataWidth = Boolean(wrapper?.getAttribute('data-width'))

  return normalizeImagePayload({
    ...encoded,
    ...dom,
    width: hasDataWidth ? dom.width : encoded.width,
    alignment: el.hasAttribute('data-alignment') ? dom.alignment : encoded.alignment,
    crop: el.hasAttribute('data-crop') ? dom.crop : encoded.crop,
    rotation: el.hasAttribute('data-rotation') ? dom.rotation : encoded.rotation,
    flipX: dom.flipX || encoded.flipX,
    flipY: dom.flipY || encoded.flipY,
    caption: captionEl ? dom.caption : encoded.caption,
    naturalWidth: dom.naturalWidth ?? encoded.naturalWidth,
    naturalHeight: dom.naturalHeight ?? encoded.naturalHeight,
    linkUrl: el.hasAttribute('data-link-url') ? dom.linkUrl : encoded.linkUrl,
    alt: encoded.alt ?? dom.alt,
    src: encoded.src ?? dom.src,
  })
}

// ─── Runtime helpers ─────────────────────────────────────────────────────────

/**
 * Restore wrapper widths from `data-width` (the DOMPurify pass removes inline
 * styles). Numeric values are treated as pixels, `%` values as percentages.
 */
export function rehydrateImageWidths(root: HTMLElement) {
  if (!root || typeof root.querySelectorAll !== 'function') return
  root.querySelectorAll<HTMLElement>('.image-block-wrapper[data-width]').forEach((wrapper) => {
    const value = (wrapper.getAttribute('data-width') || '').trim()
    if (!value) return
    if (value.endsWith('%')) {
      const percent = parseFloat(value)
      if (Number.isFinite(percent)) wrapper.style.width = `${percent}%`
      return
    }
    const parsed = parseInt(value, 10)
    if (!Number.isNaN(parsed)) wrapper.style.width = `${parsed}px`
  })
}

/**
 * Re-render image blocks in a detached document (shared notes, exports) so
 * cropped / rotated images and captions are correct even though inline styles
 * are not part of the stored note HTML.
 */
export function rehydrateImageBlocksForDisplay(
  root: ParentNode,
  options: { linkToSource?: boolean; lazy?: boolean } = {},
): void {
  if (!root || typeof (root as ParentNode).querySelectorAll !== 'function') return

  const blocks = Array.from(root.querySelectorAll<HTMLElement>('[data-block-type="image"]'))
  const ownerDocument = root.ownerDocument ?? (typeof document !== 'undefined' ? document : undefined)

  for (const block of blocks) {
    const payload = readImagePayload(block)
    if (payload && ownerDocument) {
      const temp = ownerDocument.createElement('div')
      temp.innerHTML = renderImageBlockForDisplay(payload, options)
      const fresh = temp.firstElementChild as HTMLElement | null
      if (fresh) {
        block.replaceWith(fresh)
        continue
      }
    }

    // Even without a payload, make sure read-only surfaces never expose editing
    // controls that belong to the editor.
    block.querySelectorAll('.image-toolbar, .image-delete-btn, .image-block-status').forEach((node) => node.remove())
    block.setAttribute('data-image-display', 'true')
  }
}

export const imageBlock: CustomBlockDescriptor = {
  type: 'image',
  render: (payload?: ImagePayload) => renderImageBlock(payload),
  parse: (el: HTMLElement) => parseImageBlock(el),
}

/**
 * Helper used by the slash command / insertion flows.
 */
export function createImageHTML(src: string, alt?: string, width?: number, height?: number): string {
  return renderImageBlock({ src, alt, width, height })
}
