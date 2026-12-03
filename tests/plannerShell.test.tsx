import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../lib/supabase', async () => {
  const mod = await import('./__mocks__/supabase.mock')
  return { supabase: mod.supabase }
})

import TasksView from '@/components/TasksView'
import ToastProvider from '@/components/ToastProvider'

describe('Planner shell', () => {
  it('renders the planner header and sections', () => {
    const html = renderToStaticMarkup(
      <ToastProvider>
        <TasksView notes={[]} projects={[]} onSelectNote={() => {}} onOpenProject={() => {}} />
      </ToastProvider>,
    )

    expect(html).toContain('Planner')
    expect(html).toContain('Overview')
    expect(html).toContain('Calendar')
    expect(html).toContain('Timetable')
    expect(html).toContain('Smart plan')
    expect(html).toContain('aria-label="Loading planner"')
  })

  it('keeps planner sections in the page header instead of a second sidebar', () => {
    const html = renderToStaticMarkup(
      <ToastProvider>
        <TasksView notes={[]} projects={[]} onSelectNote={() => {}} onOpenProject={() => {}} />
      </ToastProvider>,
    )

    expect(html).toContain('aria-label="Planner sections"')
    expect(html).toContain('New task')
    expect(html).toContain('New event')
    expect(html).not.toContain('aria-label="Planner navigation"')
    expect(html).not.toContain('Collapse planner sidebar')
  })
})
