import { describe, it, expect } from 'vitest'
import {
  TEXT_DEFAULT_FONT_SIZE,
  TEXT_LINE_HEIGHT,
  TEXT_MIN_BOX_WIDTH,
  clampTextFontSize,
  clampTextAnnotationPosition,
  duplicateTextAnnotation,
  drawTextAnnotation,
  getTextFontFamilyOptions,
  getTextFontSizeOptions,
  getTextResizeHandlePoints,
  measureTextAnnotationBox,
  normalizeTextAnnotation,
  resizeTextAnnotationWidth,
  textAnnotationContains,
  textAnnotationsEquivalent,
  textFontAtSize,
  textFontString,
  textLineDrawX,
  wrapTextParagraphs,
} from '@/lib/editor/pdf-text-layout'

/** Fixed-width fake measurer: every (code point) character is 10 units wide. */
const charWidth = (text: string) => Array.from(text).length * 10

interface TestText {
  id: string
  x: number
  y: number
  width: number
  height: number
  text: string
  fontSize: number
  color: string
  bold?: boolean
  italic?: boolean
  underline?: boolean
  strikethrough?: boolean
  fontFamily?: string
  textAlign?: 'left' | 'center' | 'right'
}

const makeText = (overrides: Partial<TestText> = {}): TestText => ({
  id: 't1',
  x: 20,
  y: 30,
  width: 200,
  height: 20,
  text: 'Hello',
  fontSize: 16,
  color: '#000000',
  ...overrides,
})

describe('pdf-text-layout / fonts and options', () => {
  it('clamps font sizes to the supported range', () => {
    expect(clampTextFontSize(2)).toBe(8)
    expect(clampTextFontSize(200)).toBe(96)
    expect(clampTextFontSize(18)).toBe(18)
    expect(clampTextFontSize(Number.NaN, 14)).toBe(14)
  })

  it('builds canvas font strings with style, size and family', () => {
    expect(textFontAtSize({ bold: true, italic: true, fontFamily: 'Georgia, serif' }, 24))
      .toBe('italic bold 24px Georgia, serif')
    expect(textFontString({ fontSize: 16 }, 2)).toBe('32px sans-serif')
  })

  it('offers presets plus the current custom font size, sorted', () => {
    const options = getTextFontSizeOptions(13)
    expect(options).toContain(13)
    expect(options).toContain(16)
    expect(options).toEqual([...options].sort((a, b) => a - b))
    expect(new Set(options).size).toBe(options.length)
  })

  it('offers built-in font families and preserves legacy/custom families', () => {
    const builtIn = getTextFontFamilyOptions('sans-serif')
    expect(builtIn.map(option => option.value)).toContain('Georgia, serif')
    const custom = getTextFontFamilyOptions("'Lobster', cursive")
    expect(custom.some(option => option.value === "'Lobster', cursive")).toBe(true)
    expect(getTextFontFamilyOptions(undefined)[0].value).toBe('sans-serif')
  })
})

describe('pdf-text-layout / wrapTextParagraphs', () => {
  it('wraps at word boundaries and drops hanging spaces at soft wraps', () => {
    expect(wrapTextParagraphs(['hello world again'], 120, charWidth)).toEqual([
      'hello world',
      'again',
    ])
  })

  it('keeps trailing spaces on a paragraph final line but trims them at wrap points', () => {
    expect(wrapTextParagraphs(['hello world '], 120, charWidth)).toEqual(['hello world '])
    expect(wrapTextParagraphs(['hello world next'], 120, charWidth)).toEqual([
      'hello world',
      'next',
    ])
  })

  it('breaks an over-long word by characters only when it cannot fit alone', () => {
    expect(wrapTextParagraphs(['abcdef'], 30, charWidth)).toEqual(['abc', 'def'])
    expect(wrapTextParagraphs(['hi abcdef'], 40, charWidth)).toEqual(['hi', 'abcd', 'ef'])
  })

  it('keeps surrogate pairs and grapheme clusters intact', () => {
    const lines = wrapTextParagraphs(['😀😀😀'], 10, charWidth)
    expect(lines).toEqual(['😀', '😀', '😀'])
    for (const line of lines) {
      expect(line).not.toMatch(/[\uD800-\uDBFF]$/)
      expect(line).not.toMatch(/^[\uDC00-\uDFFF]/)
    }
  })

  it('breaks between CJK characters and after hyphens', () => {
    expect(wrapTextParagraphs(['你好世界'], 20, charWidth)).toEqual(['你好', '世界'])
    expect(wrapTextParagraphs(['well-known'], 60, charWidth)).toEqual(['well-', 'known'])
  })

  it('preserves NBSP inside a word and respects empty paragraphs', () => {
    expect(wrapTextParagraphs(['a\u00A0b'], 30, charWidth)).toEqual(['a\u00A0b'])
    expect(wrapTextParagraphs(['one', '', 'two'], 1000, charWidth)).toEqual(['one', '', 'two'])
  })

  it('returns paragraphs unchanged for non-positive widths', () => {
    expect(wrapTextParagraphs(['hello world'], 0, charWidth)).toEqual(['hello world'])
    expect(wrapTextParagraphs(['hello world'], -5, charWidth)).toEqual(['hello world'])
  })

  it('always makes progress when a single grapheme is wider than the box', () => {
    expect(wrapTextParagraphs(['W'], 5, charWidth)).toEqual(['W'])
  })
})

describe('pdf-text-layout / measurement and geometry', () => {
  it('measures a box with the minimum width and one line per line break', () => {
    const box = measureTextAnnotationBox({ text: 'one\ntwo', width: 10, fontSize: 20 })
    expect(box.width).toBe(TEXT_MIN_BOX_WIDTH)
    expect(box.height).toBeGreaterThanOrEqual(20 * TEXT_LINE_HEIGHT * 2)
    expect(box.paddingTop).toBeGreaterThanOrEqual(0)
  })

  it('normalizes font size, width and position into the page', () => {
    const ta = makeText({ x: 500, y: 700, width: 200, fontSize: 500 })
    const normalized = normalizeTextAnnotation(ta, 595, 842)
    expect(normalized.fontSize).toBe(96)
    expect(normalized.width).toBeLessThanOrEqual(595)
    expect(normalized.x + normalized.width).toBeLessThanOrEqual(595)
    expect(normalized.y + normalized.height).toBeLessThanOrEqual(842)
    expect(normalized.x).toBeGreaterThanOrEqual(0)
    expect(normalized.y).toBeGreaterThanOrEqual(0)
  })

  it('clamps width to the page when a legacy box is too wide', () => {
    const normalized = normalizeTextAnnotation(makeText({ width: 2000 }), 595, 842)
    expect(normalized.width).toBe(595)
    expect(normalized.x).toBe(0)
  })

  it('clamps a dragged position using the measured box size', () => {
    const ta = makeText()
    const clamped = clampTextAnnotationPosition(ta, -50, 900, 595, 842)
    expect(clamped.x).toBe(0)
    const box = measureTextAnnotationBox(clamped)
    expect(clamped.y + box.height).toBeCloseTo(842, 5)
  })

  it('resizes width with min/max bounds and recomputes height', () => {
    const ta = makeText({ text: 'Wrap me please' })
    const narrow = resizeTextAnnotationWidth(ta, 10, 595)
    expect(narrow.width).toBe(TEXT_MIN_BOX_WIDTH)
    expect(narrow.height).toBeGreaterThan(0)
    const atEdge = resizeTextAnnotationWidth(makeText({ x: 500 }), 500, 595)
    expect(atEdge.width).toBe(95)
  })

  it('exposes two resize handles at the right edge and bottom-right corner', () => {
    const ta = makeText({ x: 10, y: 20, width: 100, text: 'Hi' })
    const box = measureTextAnnotationBox(ta)
    const handles = getTextResizeHandlePoints(ta)
    expect(handles).toEqual([
      { id: 'e', x: 110, y: 20 + box.height / 2 },
      { id: 'se', x: 110, y: 20 + box.height },
    ])
  })

  it('hit-tests with the measured box and optional touch slop', () => {
    const ta = makeText({ x: 10, y: 20, width: 100, text: 'Hi' })
    const box = measureTextAnnotationBox(ta)
    expect(textAnnotationContains(ta, 10, 20)).toBe(true)
    expect(textAnnotationContains(ta, 10 + box.width + 2, 20)).toBe(false)
    expect(textAnnotationContains(ta, 10 + box.width + 2, 20, 5)).toBe(true)
    expect(textAnnotationContains(ta, 10 + box.width + 2, 20 + box.height + 20)).toBe(false)
  })

  it('aligns lines using the minimum measured box width', () => {
    const ctx = {
      measureText: (text: string) => ({ width: charWidth(text) }),
    } as unknown as CanvasRenderingContext2D
    const ta = { x: 10, width: 100, textAlign: 'center' as const }
    expect(textLineDrawX(ctx, ta, 'abc', 1)).toBe(10 + (100 - 30) / 2)
    const right = textLineDrawX(ctx, { ...ta, textAlign: 'right' }, 'abc', 1)
    expect(right).toBe(10 + 100 - 30)
    const tiny = textLineDrawX(ctx, { x: 0, width: 10, textAlign: 'right' as const }, 'abc', 1)
    expect(tiny).toBe(TEXT_MIN_BOX_WIDTH - 30)
    expect(textLineDrawX(ctx, { x: 5, width: 100 }, 'abc', 2)).toBe(10)
  })
})

describe('pdf-text-layout / duplicate and equality', () => {
  it('duplicates with an offset and preserves content/style', () => {
    const ta = makeText({
      x: 100,
      y: 100,
      underline: true,
      bold: true,
      italic: true,
      color: '#ef4444',
    })
    const copy = duplicateTextAnnotation(ta, 't2', 595, 842)
    expect(copy.id).toBe('t2')
    expect(copy.text).toBe(ta.text)
    expect(copy.fontSize).toBe(ta.fontSize)
    expect(copy.color).toBe(ta.color)
    expect(copy.bold).toBe(true)
    expect(copy.underline).toBe(true)
    expect(copy.x).toBeGreaterThan(ta.x)
    expect(copy.y).toBeGreaterThan(ta.y)
  })

  it('offsets in the opposite direction near the page edge and never leaves the page', () => {
    const ta = makeText({ x: 0, y: 0, width: 100, text: 'Hi' })
    const box = measureTextAnnotationBox(ta)
    const edge = { ...ta, x: 595 - box.width, y: 842 - box.height }
    const copy = duplicateTextAnnotation(edge, 't2', 595, 842)
    expect(copy.x).toBeLessThan(edge.x)
    expect(copy.y).toBeLessThan(edge.y)
    expect(copy.x).toBeGreaterThanOrEqual(0)
    expect(copy.y).toBeGreaterThanOrEqual(0)
  })

  it('treats alignment, decoration and geometry changes as real edits', () => {
    const base = makeText()
    expect(textAnnotationsEquivalent(base, makeText())).toBe(true)
    expect(textAnnotationsEquivalent(base, makeText({ textAlign: 'center' }))).toBe(false)
    expect(textAnnotationsEquivalent(base, makeText({ underline: true }))).toBe(false)
    expect(textAnnotationsEquivalent(base, makeText({ strikethrough: true }))).toBe(false)
    expect(textAnnotationsEquivalent(base, makeText({ color: '#ef4444' }))).toBe(false)
    expect(textAnnotationsEquivalent(base, makeText({ x: 25 }))).toBe(false)
    expect(textAnnotationsEquivalent(base, makeText({ height: 40 }))).toBe(false)
  })
})

describe('pdf-text-layout / drawTextAnnotation', () => {
  const createMockCtx = () => {
    const calls: string[] = []
    const fillRects: Array<[number, number, number, number]> = []
    const ctx = {
      font: '',
      fillStyle: '',
      textBaseline: '',
      textAlign: '',
      calls,
      fillRects,
      save: () => calls.push('save'),
      restore: () => calls.push('restore'),
      fillText: (text: string, x: number, y: number) => {
        calls.push(`text:${text}@${x.toFixed(1)},${y.toFixed(1)}`)
      },
      measureText: (text: string) => {
        const match = /(\d+(?:\.\d+)?)px/.exec(ctx.font)
        const fontSize = match ? Number(match[1]) : 10
        return { width: Array.from(text).length * fontSize }
      },
      fillRect: (x: number, y: number, w: number, h: number) => {
        fillRects.push([x, y, w, h])
        calls.push('rect')
      },
    }
    return ctx
  }

  it('draws each line with the annotation font and alignment', () => {
    const ctx = createMockCtx()
    drawTextAnnotation(
      ctx as unknown as CanvasRenderingContext2D,
      {
        ...makeText({ x: 10, y: 20, width: 100, text: 'one\ntwo', fontSize: 10, textAlign: 'center' }),
      },
      2,
    )
    expect(ctx.font).toBe('20px sans-serif')
    expect(ctx.calls.filter(call => call.startsWith('text:'))).toEqual([
      'text:one@90.0,60.0',
      'text:two@90.0,84.0',
    ])
    expect(ctx.fillRects).toEqual([])
  })

  it('renders underline and strikethrough rectangles for non-empty lines', () => {
    const ctx = createMockCtx()
    drawTextAnnotation(
      ctx as unknown as CanvasRenderingContext2D,
      {
        ...makeText({ x: 0, y: 0, width: 100, text: 'Hi\nthere', fontSize: 10, underline: true, strikethrough: true }),
      },
      1,
    )
    // 2 lines × (underline + strike)
    expect(ctx.fillRects).toHaveLength(4)
    expect(ctx.fillRects[0][2]).toBe(20) // "Hi" width
    expect(ctx.fillRects[1][2]).toBe(20)
    expect(ctx.fillRects[2][2]).toBe(50) // "there" width
  })

  it('skips decorations on blank lines', () => {
    const ctx = createMockCtx()
    drawTextAnnotation(
      ctx as unknown as CanvasRenderingContext2D,
      {
        ...makeText({ x: 0, y: 0, width: 100, text: '\n', fontSize: 10, underline: true }),
      },
      1,
    )
    expect(ctx.fillRects).toEqual([])
    expect(ctx.calls.filter(call => call.startsWith('text:'))).toEqual([])
  })
})
