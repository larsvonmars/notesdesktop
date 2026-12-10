import { describe, expect, it } from 'vitest'
import { resolveValueSync, type ValueSyncInput } from '@/lib/editor/valueSync'

const base: ValueSyncInput = {
  incoming: '<p>typed while saving</p>',
  lastApplied: '<p>old snapshot</p>',
  documentChanged: false,
  externalRevisionChanged: false,
  firstSync: false,
  hasFocus: false,
}

describe('resolveValueSync', () => {
  it('ignores the echo of a save that finished after more typing', () => {
    // Focused or not: the host re-rendered the old body without switching
    // documents, so neither the DOM nor the pending value may change.
    expect(resolveValueSync(base)).toBe('ignore')
    expect(resolveValueSync({ ...base, hasFocus: true })).toBe('ignore')
  })

  it('applies a different document even while the editor is focused', () => {
    expect(
      resolveValueSync({ ...base, documentChanged: true, hasFocus: true }),
    ).toBe('apply')
  })

  it('ignores a draft promotion that merely echoes the saved draft', () => {
    // undefined → note id is not a document change: the host re-rendered the
    // row that was just created from this very buffer.
    expect(resolveValueSync({ ...base, hasFocus: true })).toBe('ignore')
  })

  it('applies the initial value on mount', () => {
    expect(resolveValueSync({ ...base, firstSync: true })).toBe('apply')
    expect(resolveValueSync({ ...base, firstSync: true, hasFocus: true })).toBe('apply')
  })

  it('defers an adopted external change while the caret is in the editor', () => {
    expect(
      resolveValueSync({ ...base, externalRevisionChanged: true, hasFocus: true }),
    ).toBe('defer')
    expect(
      resolveValueSync({ ...base, externalRevisionChanged: true, hasFocus: false }),
    ).toBe('apply')
  })

  it('ignores an authoritative revision that carries the same body', () => {
    expect(
      resolveValueSync({
        ...base,
        incoming: base.lastApplied,
        externalRevisionChanged: true,
        documentChanged: true,
        firstSync: true,
      }),
    ).toBe('ignore')
  })

  it('treats a document switch from a focused external edit as authoritative', () => {
    // Both signals together must still win over the focus guard.
    expect(
      resolveValueSync({
        ...base,
        documentChanged: true,
        externalRevisionChanged: true,
        hasFocus: true,
      }),
    ).toBe('apply')
  })
})
