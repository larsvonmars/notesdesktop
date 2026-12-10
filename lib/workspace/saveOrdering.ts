/**
 * Per-record tickets for asynchronous saves.
 *
 * Saves are awaited independently: a slow autosave can settle *after* a newer
 * save for the same note (manual save, flush before navigation, another
 * autosave). Without a ticket the older response would be applied last and
 * revert the workspace's copy of the note — and therefore the editor — to the
 * older body. The sequencer lets the caller drop every response that is not the
 * most recently issued save for that note.
 */
export interface SaveSequencer {
  /** Claim the next ticket for a record; later tickets supersede earlier ones. */
  begin(recordKey: string): number
  /** True while `ticket` is still the most recently claimed one. */
  isLatest(recordKey: string, ticket: number): boolean
  /** Drop all bookkeeping for a record. */
  forget(recordKey: string): void
}

export function createSaveSequencer(): SaveSequencer {
  const latest = new Map<string, number>()
  let counter = 0

  return {
    begin(recordKey) {
      const ticket = ++counter
      latest.set(recordKey, ticket)
      return ticket
    },
    isLatest(recordKey, ticket) {
      return latest.get(recordKey) === ticket
    },
    forget(recordKey) {
      latest.delete(recordKey)
    },
  }
}
