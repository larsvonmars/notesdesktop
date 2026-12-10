import { describe, expect, it } from 'vitest'
import { createSaveSequencer } from '@/lib/workspace/saveOrdering'

describe('createSaveSequencer', () => {
  it('only accepts the most recently issued save per note', () => {
    const sequencer = createSaveSequencer()
    const autosave = sequencer.begin('note-a')
    expect(sequencer.isLatest('note-a', autosave)).toBe(true)

    // A manual save starts after the autosave; the autosave response is stale.
    const manualSave = sequencer.begin('note-a')
    expect(sequencer.isLatest('note-a', manualSave)).toBe(true)
    expect(sequencer.isLatest('note-a', autosave)).toBe(false)
  })

  it('keeps tickets independent per note', () => {
    const sequencer = createSaveSequencer()
    const noteA = sequencer.begin('note-a')
    const noteB = sequencer.begin('note-b')

    expect(sequencer.isLatest('note-a', noteA)).toBe(true)
    expect(sequencer.isLatest('note-b', noteB)).toBe(true)
    // A save of a different note must never invalidate this note's ticket.
    expect(sequencer.isLatest('note-a', noteB)).toBe(false)
  })

  it('uses globally increasing tickets', () => {
    const sequencer = createSaveSequencer()
    const first = sequencer.begin('note-a')
    const second = sequencer.begin('note-a')
    const third = sequencer.begin('note-b')

    expect(second).toBeGreaterThan(first)
    expect(third).toBeGreaterThan(second)
  })

  it('drops bookkeeping for a forgotten note', () => {
    const sequencer = createSaveSequencer()
    const ticket = sequencer.begin('note-a')
    sequencer.forget('note-a')

    expect(sequencer.isLatest('note-a', ticket)).toBe(false)
  })
})
