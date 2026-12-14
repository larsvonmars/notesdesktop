/**
 * Pure text-layout, geometry and search helpers for the PDF annotation editor.
 * Kept out of the component so they can be reasoned about (and tested)
 * without canvas/React state.
 */

export interface TextStyleSource {
  fontSize: number
  bold?: boolean
  italic?: boolean
  underline?: boolean
  strikethrough?: boolean
  fontFamily?: string
}

export interface TextBoxSource extends TextStyleSource {
  text: string
  width: number
}

export interface TextBoxGeometry extends TextBoxSource {
  x: number
  y: number
  color?: string
  textAlign?: 'left' | 'center' | 'right'
}

/** Line advance used by the canvas text renderer (baselines are `fontSize * 1.2` apart). */
export const TEXT_LINE_HEIGHT = 1.2
/** Minimum logical width of a text annotation box. */
export const TEXT_MIN_BOX_WIDTH = 40
/** Width of a freshly placed text box. */
export const TEXT_DEFAULT_BOX_WIDTH = 200
export const TEXT_MIN_FONT_SIZE = 8
export const TEXT_MAX_FONT_SIZE = 96
export const TEXT_DEFAULT_FONT_SIZE = 16
/** Wrapping is measured at this reference font size (small sizes get rounded to integers). */
const TEXT_WRAP_REF_SIZE = 100

/** Hit slop (CSS px) added to text annotations so fingers can tap them reliably. */
export const TEXT_HIT_SLOP_TOUCH_PX = 10

/** Font-size presets offered in the text formatting bar. */
export const TEXT_FONT_SIZE_PRESETS = [8, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 40, 48, 64, 96] as const

/** Font-family choices. Values are valid CSS font-family lists for both CSS and canvas. */
export const TEXT_FONT_FAMILY_OPTIONS = [
  { value: 'sans-serif', label: 'Sans' },
  { value: 'serif', label: 'Serif' },
  { value: 'monospace', label: 'Mono' },
  { value: 'Georgia, serif', label: 'Georgia' },
  { value: "'Times New Roman', Times, serif", label: 'Times' },
  { value: 'Arial, Helvetica, sans-serif', label: 'Arial' },
  { value: "'Courier New', Courier, monospace", label: 'Courier' },
  { value: "'Comic Sans MS', 'Comic Sans', cursive", label: 'Comic' },
] as const

/** Resize grips shown on a selected text box (corner + right edge). */
export type TextResizeHandleId = 'e' | 'se'

export interface TextResizeHandlePoint {
  id: TextResizeHandleId
  x: number
  y: number
}

/** Offscreen 2d context used for text measurement (lazily created). */
let textMeasureCtx: CanvasRenderingContext2D | null | undefined
export function getTextMeasureContext(): CanvasRenderingContext2D | null {
  if (textMeasureCtx === undefined) {
    try {
      textMeasureCtx = document.createElement('canvas').getContext('2d')
    } catch {
      textMeasureCtx = null
    }
  }
  return textMeasureCtx
}

/**
 * Case- and diacritics-insensitive normalization used for searching.
 * Length is preserved (one code unit in → one out), so match offsets can be
 * mapped back onto the original text items.
 */
export function normalizeForSearch(text: string): string {
  let out = ''
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    const lower = ch.toLowerCase()
    // Some characters lower-case to multiple code points (e.g. İ) — keep one unit
    const base = lower.length > 1 ? lower[0] : lower
    const nf: string | undefined = typeof (base as any).normalize === 'function'
      ? (base as any).normalize('NFD')
      : undefined
    const stripped = nf ? nf.replace(/[\u0300-\u036f]/g, '') : ''
    out += stripped || base
  }
  return out
}

/** Index of the text item containing the given offset (binary search over itemOffsets). */
export function findItemIndexAtOffset(offsets: number[], offset: number): number {
  let lo = 0
  let hi = offsets.length - 1
  let result = 0
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (offsets[mid] <= offset) {
      result = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  return result
}

// ============================================================================
// Font / style helpers
// ============================================================================

/** Clamp a font size to the editor's supported range. */
export function clampTextFontSize(size: number, fallback = TEXT_DEFAULT_FONT_SIZE): number {
  if (!Number.isFinite(size)) return fallback
  return Math.max(TEXT_MIN_FONT_SIZE, Math.min(TEXT_MAX_FONT_SIZE, size))
}

/** CSS/canvas font shorthand for a text box style at a given pixel size. */
export function textFontAtSize(
  style: Pick<TextStyleSource, 'bold' | 'italic' | 'fontFamily'>,
  sizePx: number,
): string {
  const family = (style.fontFamily ?? '').trim() || 'sans-serif'
  return `${style.italic ? 'italic ' : ''}${style.bold ? 'bold ' : ''}${sizePx}px ${family}`
}

/** Font string for drawing a text annotation at the given scale. */
export function textFontString(ta: TextStyleSource, scale = 1): string {
  return textFontAtSize(ta, ta.fontSize * scale)
}

/** Font-size choices including the current (possibly custom/legacy) value. */
export function getTextFontSizeOptions(current?: number): number[] {
  const sizes = new Set<number>(TEXT_FONT_SIZE_PRESETS)
  if (typeof current === 'number' && Number.isFinite(current) && current > 0) sizes.add(current)
  return [...sizes].sort((a, b) => a - b)
}

/** Font-family choices including the current (possibly legacy/custom) value. */
export function getTextFontFamilyOptions(
  current?: string,
): Array<{ value: string; label: string }> {
  const value = current ?? 'sans-serif'
  if (TEXT_FONT_FAMILY_OPTIONS.some(option => option.value === value)) {
    return TEXT_FONT_FAMILY_OPTIONS.map(option => ({ ...option }))
  }
  const first = value.split(',')[0]?.trim().replace(/^['"]|['"]$/g, '') || 'Custom'
  return [...TEXT_FONT_FAMILY_OPTIONS.map(option => ({ ...option })), { value, label: first }]
}

// ============================================================================
// Word wrapping
// ============================================================================

/** Whitespace CSS may break at (NBSP deliberately excluded). */
const WRAP_BREAKABLE_SPACE = /^[^\S\u00A0]+$/
/** CJK characters provide a break opportunity after every character. */
const WRAP_CJK = /[\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\uFF66-\uFF9F]/
const TRAILING_BREAKABLE_SPACE = /[^\S\u00A0]+$/

interface WrapUnit {
  text: string
  /** True for whitespace runs (they stay at the end of a line when wrapping). */
  space?: boolean
}

function tokenizeForWrapping(paragraph: string): WrapUnit[] {
  const units: WrapUnit[] = []
  const chunks = paragraph.match(/[^\S\u00A0]+|[\S\u00A0]+/g) ?? []
  for (const chunk of chunks) {
    if (WRAP_BREAKABLE_SPACE.test(chunk)) {
      units.push({ text: chunk, space: true })
      continue
    }
    // Break after hyphens and between CJK characters (mirrors CSS break opportunities)
    let rest = chunk
    while (rest) {
      let segEnd = rest.length
      for (let i = 0; i < rest.length; i++) {
        const ch = rest[i]
        if (ch === '-' || WRAP_CJK.test(ch)) {
          segEnd = i + 1
          break
        }
      }
      units.push({ text: rest.slice(0, segEnd) })
      rest = rest.slice(segEnd)
    }
  }
  return units
}

let graphemeSegmenter: { segment: (input: string) => Iterable<{ segment: string }> } | null | undefined

/** Split into user-perceived characters without breaking surrogate pairs or combining marks. */
function splitGraphemes(text: string): string[] {
  if (graphemeSegmenter === undefined) {
    try {
      const Segmenter = (Intl as any)?.Segmenter
      graphemeSegmenter = Segmenter
        ? new Segmenter(undefined, { granularity: 'grapheme' })
        : null
    } catch {
      graphemeSegmenter = null
    }
  }
  if (graphemeSegmenter) {
    const out: string[] = []
    for (const part of graphemeSegmenter.segment(text)) out.push(part.segment)
    return out
  }
  return Array.from(text)
}

/** Split a too-long word into the largest prefix that fits and the remainder. */
function splitUnitToFit(
  text: string,
  maxWidth: number,
  widthOf: (text: string) => number,
): { head: string; rest: string } {
  const graphemes = splitGraphemes(text)
  if (graphemes.length <= 1) return { head: text, rest: '' }
  let lo = 1
  let hi = graphemes.length
  let best = 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const candidate = graphemes.slice(0, mid).join('')
    if (widthOf(candidate) <= maxWidth) {
      best = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  return {
    head: graphemes.slice(0, best).join(''),
    rest: graphemes.slice(best).join(''),
  }
}

/**
 * Greedy word-wrap using an injectable width function.
 *
 * Mirrors the editing textarea (`white-space: pre-wrap` + `overflow-wrap:
 * break-word`): breaks at whitespace, after hyphens, between CJK characters,
 * and inside an over-long word only when it cannot fit on a line of its own.
 * Hanging breakable spaces at soft wrap points are dropped; trailing spaces on
 * a paragraph's final line are preserved.
 */
export function wrapTextParagraphs(
  paragraphs: string[],
  maxWidth: number,
  widthOf: (text: string) => number,
): string[] {
  if (!(maxWidth > 0)) return [...paragraphs]
  const lines: string[] = []

  for (const paragraph of paragraphs) {
    if (paragraph === '') {
      lines.push('')
      continue
    }
    const units = tokenizeForWrapping(paragraph)
    let i = 0
    while (i < units.length) {
      let line = ''
      let j = i
      while (j < units.length) {
        const unit = units[j]
        if (unit.space) {
          // Whitespace stays on the current line (it hangs past the edge at a wrap point)
          line += unit.text
          j++
          continue
        }
        if (line === '' && widthOf(unit.text) > maxWidth) break
        const candidate = line + unit.text
        if (line !== '' && widthOf(candidate) > maxWidth) break
        line = candidate
        j++
      }
      if (j === i) {
        // A single word wider than the box → break it by whole characters
        const unit = units[i]
        const { head, rest } = splitUnitToFit(unit.text, maxWidth, widthOf)
        lines.push(head)
        if (rest) units[i] = { ...unit, text: rest }
        else i++
        continue
      }
      // Hanging breakable spaces at a soft wrap point are invisible in CSS (`pre-wrap`)
      // and must not skew alignment — only keep them on a paragraph's final line
      lines.push(j >= units.length ? line : line.replace(TRAILING_BREAKABLE_SPACE, ''))
      i = j
    }
  }

  return lines
}

/** Cache of wrapped lines — line breaks are zoom-independent, so entries stay valid. */
const textWrapCache = new Map<string, string[]>()

/**
 * Greedy word wrap mirroring the editing textarea (`white-space: pre-wrap` +
 * `overflow-wrap: break-word`), so committed text keeps the line breaks the user
 * arranged while editing. Measured at a reference size → identical at any zoom.
 */
export function wrapTextAnnotationLines(ta: TextBoxSource, maxWidth: number): string[] {
  const paragraphs = ta.text.replace(/\r\n?/g, '\n').split('\n')
  const ctx = getTextMeasureContext()
  if (!ctx || !(maxWidth > 0)) return paragraphs

  const cacheKey = `${ta.width}|${maxWidth}|${ta.fontSize}|${ta.bold ? 'b' : ''}${ta.italic ? 'i' : ''}|${ta.fontFamily ?? 'sans-serif'}|${ta.text}`
  const cached = textWrapCache.get(cacheKey)
  if (cached) return cached

  ctx.font = textFontAtSize(ta, TEXT_WRAP_REF_SIZE)
  const fontSizeScale = ta.fontSize / TEXT_WRAP_REF_SIZE
  const widthOf = (s: string) => ctx.measureText(s).width * fontSizeScale

  const lines = wrapTextParagraphs(paragraphs, maxWidth, widthOf)

  if (textWrapCache.size > 500) textWrapCache.clear()
  textWrapCache.set(cacheKey, lines)
  return lines
}

/**
 * Measures a text annotation's box in logical page units so that the editing textarea
 * and the committed canvas rendering are pixel-identical:
 * - `width` is the wrap width; the box height covers the wrapped lines
 * - `paddingTop` puts the textarea's first baseline exactly where `fillText` draws it
 *   (canvas: `fontSize` below the box top; CSS line box: half-leading + ascent).
 */
export function measureTextAnnotationBox(
  ta: TextBoxSource,
): { width: number; height: number; paddingTop: number } {
  const width = Math.max(ta.width, TEXT_MIN_BOX_WIDTH)
  const lines = wrapTextAnnotationLines(ta, width)
  let paddingTopRatio = 0
  try {
    const ctx = getTextMeasureContext()
    if (ctx) {
      ctx.font = textFontAtSize(ta, TEXT_WRAP_REF_SIZE)
      const { fontBoundingBoxAscent: ascent, fontBoundingBoxDescent: descent } = ctx.measureText('Hg')
      if (Number.isFinite(ascent) && Number.isFinite(descent) && ascent > 0) {
        const a = ascent / TEXT_WRAP_REF_SIZE
        const d = descent / TEXT_WRAP_REF_SIZE
        paddingTopRatio = 1 - ((TEXT_LINE_HEIGHT - (a + d)) / 2 + a)
      }
    }
  } catch {
    /* canvas unavailable — render without the baseline correction */
  }
  const paddingTop = ta.fontSize * Math.max(0, paddingTopRatio)
  return {
    width,
    paddingTop,
    height: paddingTop + Math.max(1, lines.length) * ta.fontSize * TEXT_LINE_HEIGHT,
  }
}

// ============================================================================
// Geometry helpers
// ============================================================================

/**
 * True if a point (unscaled page coords) lies inside a text annotation's box.
 * `slop` (page units) widens the target — fingers cannot hit a 1px edge.
 */
export function textAnnotationContains(ta: TextBoxGeometry, x: number, y: number, slop = 0): boolean {
  // Use the measured (wrapped) box so the hit area always matches what is drawn —
  // including annotations committed before wrapping was introduced
  const box = measureTextAnnotationBox(ta)
  return (
    x >= ta.x - slop && x <= ta.x + box.width + slop &&
    y >= ta.y - slop && y <= ta.y + box.height + slop
  )
}

/** X position for drawing one wrapped line of a text annotation (honors alignment). */
export function textLineDrawX(
  ctx: CanvasRenderingContext2D,
  ta: { x: number; width: number; textAlign?: 'left' | 'center' | 'right' },
  line: string,
  scale: number,
): number {
  const align = ta.textAlign
  const width = Math.max(ta.width, TEXT_MIN_BOX_WIDTH)
  if (!align || align === 'left') return ta.x * scale
  // ctx.font must already be set to the annotation's font when this is called
  const lineWidth = ctx.measureText(line).width
  return align === 'center'
    ? ta.x * scale + (width * scale - lineWidth) / 2
    : ta.x * scale + width * scale - lineWidth
}

/** Clamp a box position so the measured text stays as close to on-page as possible. */
export function clampTextAnnotationPosition<T extends TextBoxGeometry>(
  ta: T,
  x: number,
  y: number,
  pageWidth = 0,
  pageHeight = 0,
): T {
  const box = measureTextAnnotationBox(ta)
  const clampedX = pageWidth > 0
    ? Math.max(0, Math.min(x, Math.max(0, pageWidth - box.width)))
    : x
  const clampedY = pageHeight > 0
    ? Math.max(0, Math.min(y, Math.max(0, pageHeight - box.height)))
    : y
  return { ...ta, x: clampedX, y: clampedY }
}

/**
 * Recompute a text annotation's box geometry after a content/style change and
 * clamp it back into the page (when page dimensions are provided).
 */
export function normalizeTextAnnotation<
  T extends TextBoxGeometry & { height?: number }
>(
  ta: T,
  pageWidth = 0,
  pageHeight = 0,
): T & { height: number } {
  const fontSize = clampTextFontSize(ta.fontSize)
  let width = Number.isFinite(ta.width) ? Math.max(ta.width, TEXT_MIN_BOX_WIDTH) : TEXT_DEFAULT_BOX_WIDTH
  if (pageWidth > 0 && pageWidth >= TEXT_MIN_BOX_WIDTH) {
    width = Math.min(width, pageWidth)
  }
  const measured = measureTextAnnotationBox({ ...ta, width, fontSize })
  const positioned = clampTextAnnotationPosition(
    { ...ta, width: measured.width, fontSize },
    ta.x,
    ta.y,
    pageWidth,
    pageHeight,
  )
  return {
    ...positioned,
    width: measured.width,
    height: measured.height,
    fontSize,
  }
}

/**
 * Resize a text box horizontally. Height is derived from the wrapped content,
 * so it updates in the same step. The width never shrinks below
 * TEXT_MIN_BOX_WIDTH or grows past the page edge when the page width is known.
 */
export function resizeTextAnnotationWidth<
  T extends TextBoxGeometry & { height?: number }
>(
  ta: T,
  proposedWidth: number,
  pageWidth = 0,
): T & { height: number } {
  let width = Number.isFinite(proposedWidth)
    ? Math.max(TEXT_MIN_BOX_WIDTH, proposedWidth)
    : TEXT_MIN_BOX_WIDTH
  if (pageWidth > 0) {
    const available = pageWidth - ta.x
    if (available >= TEXT_MIN_BOX_WIDTH) width = Math.min(width, available)
  }
  const box = measureTextAnnotationBox({ ...ta, width })
  return {
    ...ta,
    width: box.width,
    height: box.height,
  }
}

/** Bounds and drag grips of the currently selected text box. */
export function getTextAnnotationRect(ta: TextBoxGeometry): {
  x: number
  y: number
  width: number
  height: number
} {
  const box = measureTextAnnotationBox(ta)
  return { x: ta.x, y: ta.y, width: box.width, height: box.height }
}

export function getTextResizeHandlePoints(ta: TextBoxGeometry): TextResizeHandlePoint[] {
  const rect = getTextAnnotationRect(ta)
  return [
    { id: 'e', x: rect.x + rect.width, y: rect.y + rect.height / 2 },
    { id: 'se', x: rect.x + rect.width, y: rect.y + rect.height },
  ]
}

/**
 * Copy a text annotation with a small diagonal offset, keeping the copy on the
 * page. If the page edge prevents the positive offset, try the opposite
 * direction before falling back to an exact overlap.
 */
export function duplicateTextAnnotation<
  T extends TextBoxGeometry & { id: string; height?: number }
>(
  ta: T,
  newId: string,
  pageWidth = 0,
  pageHeight = 0,
  offset = 16,
): T & { height: number } {
  const measured = measureTextAnnotationBox(ta)
  const base = { ...ta, id: newId, width: measured.width, height: measured.height }
  const forward = clampTextAnnotationPosition(
    base,
    ta.x + offset,
    ta.y + offset,
    pageWidth,
    pageHeight,
  )
  if (
    pageWidth > 0 &&
    pageHeight > 0 &&
    Math.abs(forward.x - ta.x) < 0.01 &&
    Math.abs(forward.y - ta.y) < 0.01
  ) {
    return clampTextAnnotationPosition(base, ta.x - offset, ta.y - offset, pageWidth, pageHeight)
  }
  return forward
}

/** Deep value-equality for deciding whether a text edit actually changed anything. */
export function textAnnotationsEquivalent(
  a: TextBoxGeometry & { height?: number },
  b: TextBoxGeometry & { height?: number },
): boolean {
  const near = (x: number, y: number) => Math.abs(x - y) < 0.01
  return (
    a.text === b.text &&
    (a.color ?? '') === (b.color ?? '') &&
    near(a.x, b.x) &&
    near(a.y, b.y) &&
    near(a.width, b.width) &&
    near(a.height ?? 0, b.height ?? 0) &&
    a.fontSize === b.fontSize &&
    !!a.bold === !!b.bold &&
    !!a.italic === !!b.italic &&
    !!a.underline === !!b.underline &&
    !!a.strikethrough === !!b.strikethrough &&
    (a.fontFamily ?? 'sans-serif') === (b.fontFamily ?? 'sans-serif') &&
    (a.textAlign ?? 'left') === (b.textAlign ?? 'left')
  )
}

// ============================================================================
// Canvas rendering
// ============================================================================

/**
 * Draw a text annotation on any 2D canvas (editor overlay, thumbnails, PDF
 * export) so every surface shares wrapping, alignment and decoration metrics.
 */
export function drawTextAnnotation(
  ctx: CanvasRenderingContext2D,
  ta: TextBoxGeometry,
  scale: number,
): void {
  const box: TextBoxGeometry = { ...ta, width: Math.max(ta.width, TEXT_MIN_BOX_WIDTH) }
  const lines = wrapTextAnnotationLines(box, box.width)
  const decorationThickness = Math.max(1, box.fontSize * 0.06) * scale
  const lineAdvance = box.fontSize * TEXT_LINE_HEIGHT

  ctx.save()
  ctx.font = textFontString(box, scale)
  ctx.fillStyle = ta.color ?? '#000000'
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (!line) continue
    const x = textLineDrawX(ctx, box, line, scale)
    const baselineY = (box.y + box.fontSize + i * lineAdvance) * scale
    ctx.fillText(line, x, baselineY)
    if ((box.underline || box.strikethrough) && line.trim().length > 0) {
      const lineWidth = ctx.measureText(line).width
      if (box.underline) {
        const y = baselineY + box.fontSize * 0.14 * scale
        ctx.fillRect(x, y - decorationThickness / 2, lineWidth, decorationThickness)
      }
      if (box.strikethrough) {
        const y = baselineY - box.fontSize * 0.3 * scale
        ctx.fillRect(x, y - decorationThickness / 2, lineWidth, decorationThickness)
      }
    }
  }
  ctx.restore()
}
