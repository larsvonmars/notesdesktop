import { describe, expect, it } from 'vitest'

import {
  AGENT_STARTERS,
  CHAT_STARTERS,
  buildFocusMessage,
  buildLatestReminder,
} from '@/lib/chat/prompts'

describe('chat prompt helpers', () => {
  it('builds a DeepSeek latest-reminder with the correct local weekday', () => {
    const reminder = buildLatestReminder({
      now: new Date(2026, 10, 22, 9, 30),
      language: 'en-US',
      platform: 'Web',
    })
    expect(reminder).toBe('2026-11-22,Sunday,,Web,English')
  })

  it('uses the native language name expected by DeepSeek', () => {
    const reminder = buildLatestReminder({
      now: new Date(2026, 10, 22, 9, 30),
      language: 'de-CH',
      platform: 'App',
    })
    expect(reminder).toBe('2026-11-22,Sonntag,,App,Deutsch')
  })

  it('falls back to English for unsupported locales', () => {
    const reminder = buildLatestReminder({
      now: new Date(2026, 0, 1, 12, 0),
      language: 'xx-YY',
      platform: 'Web',
    })
    expect(reminder).toBe('2026-01-01,Thursday,,Web,English')
  })

  it('builds focus context only when a note is known', () => {
    expect(buildFocusMessage(null)).toBeNull()
    const focus = buildFocusMessage({
      noteId: 'note-1',
      noteTitle: 'Weekly plan',
      noteType: 'rich-text',
    })
    expect(focus).toContain('## Current focus')
    expect(focus).toContain('"Weekly plan"')
    expect(focus).toContain('[id: note-1]')
    expect(focus).toContain('append_to_note')
  })

  it('keeps starter prompts distinct for chat and agent modes', () => {
    expect(CHAT_STARTERS.length).toBeGreaterThan(3)
    expect(AGENT_STARTERS.length).toBeGreaterThan(3)
    expect(AGENT_STARTERS[0].text).not.toBe(CHAT_STARTERS[0].text)
  })
})
