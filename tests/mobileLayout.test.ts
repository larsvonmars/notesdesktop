import { describe, expect, it } from 'vitest'
import { usesMobileLayout } from '@/lib/useIsMobile'

describe('mobile layout predicate', () => {
  it('uses the phone layout for narrow viewports', () => {
    expect(usesMobileLayout(320, 640)).toBe(true)
    expect(usesMobileLayout(390, 844)).toBe(true)
    expect(usesMobileLayout(767, 1024)).toBe(true)
  })

  it('uses the phone layout for a phone in landscape', () => {
    // The width is tablet-sized, but the height leaves no room for a
    // navigator plus a page header.
    expect(usesMobileLayout(844, 390)).toBe(true)
    expect(usesMobileLayout(915, 412)).toBe(true)
  })

  it('keeps the desktop layout on tablets and desktops', () => {
    expect(usesMobileLayout(768, 1024)).toBe(false)
    expect(usesMobileLayout(1024, 768)).toBe(false)
    expect(usesMobileLayout(1440, 900)).toBe(false)
  })

  it('does not treat a short desktop window as a phone', () => {
    expect(usesMobileLayout(1280, 480)).toBe(false)
  })
})
