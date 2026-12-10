import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({
    user: {
      id: 'user-1',
      email: 'lars@example.com',
      user_metadata: { display_name: 'Lars' },
    },
    session: { access_token: 'token' },
    signOut: async () => {},
  }),
}))

vi.mock('@/lib/learn/context', () => ({
  useLearning: () => ({
    stats: {
      level: 3,
      xp: 1200,
      streak: 4,
      dailyCardsReviewed: 5,
      dailyGoal: 20,
      dailyGoalMet: false,
      streakReminderEnabled: true,
    },
    refreshStats: async () => {},
  }),
}))

vi.mock('@/lib/learn/stats', () => ({
  updateStudyPreferences: async () => {},
}))

import SettingsModal from '@/components/SettingsModal'
import ToastProvider from '@/components/ToastProvider'
import { ThemeProvider } from '@/lib/theme-context'

function renderSettings() {
  const html = renderToStaticMarkup(
    <ThemeProvider>
      <ToastProvider>
        <SettingsModal isOpen onClose={() => {}} />
      </ToastProvider>
    </ThemeProvider>
  )

  return { html, doc: new DOMParser().parseFromString(html, 'text/html') }
}

describe('SettingsModal', () => {
  it('exposes one tab per section and shows only the selected panel', () => {
    const { doc } = renderSettings()
    const tabs = Array.from(doc.querySelectorAll<HTMLElement>('[role="tab"]'))
    const panels = Array.from(doc.querySelectorAll<HTMLElement>('[role="tabpanel"]'))

    expect(tabs.map((tab) => tab.textContent?.trim())).toEqual([
      'Account',
      'Appearance',
      'Editor',
      'Learning',
      'Startup',
    ])
    expect(panels).toHaveLength(tabs.length)

    const selected = tabs.filter((tab) => tab.getAttribute('aria-selected') === 'true')
    expect(selected).toHaveLength(1)
    expect(selected[0].textContent?.trim()).toBe('Account')

    const visiblePanels = panels.filter((panel) => !panel.hasAttribute('hidden'))
    expect(visiblePanels).toHaveLength(1)
    expect(visiblePanels[0].id).toBe('settings-panel-account')
  })

  it('links every tab and panel in both directions', () => {
    const { doc } = renderSettings()

    for (const tab of Array.from(doc.querySelectorAll<HTMLElement>('[role="tab"]'))) {
      const panel = doc.getElementById(tab.getAttribute('aria-controls') ?? '')
      expect(panel).not.toBeNull()
      expect(panel?.getAttribute('role')).toBe('tabpanel')
      expect(panel?.getAttribute('aria-labelledby')).toBe(tab.id)
    }
  })

  it('renders switches as real switches with an accessible name', () => {
    const { doc } = renderSettings()
    const grammar = Array.from(doc.querySelectorAll<HTMLElement>('[role="switch"]')).find(
      (element) => element.getAttribute('aria-label') === 'Grammar and spelling check'
    )

    expect(grammar).toBeDefined()
    expect(grammar?.getAttribute('aria-checked')).toBe('true')
  })

  it('groups account controls and keeps deletion behind a disclosure', () => {
    const { html, doc } = renderSettings()

    for (const label of ['Profile', 'Password', 'Session', 'Danger zone', 'Delete account']) {
      expect(html).toContain(label)
    }
    expect(doc.getElementById('settings-delete-confirm')).toBeNull()
  })
})
