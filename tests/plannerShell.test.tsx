import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../lib/supabase', async () => {
  const mod = await import('./__mocks__/supabase.mock')
  return { supabase: mod.supabase }
})

import TasksView from '@/components/TasksView'
import ToastProvider from '@/components/ToastProvider'
import PlannerNav from '@/components/planner/PlannerNav'

describe('Planner shell', () => {
  it('renders four primary sections and a More menu trigger', () => {
    const html = renderToStaticMarkup(
      <ToastProvider>
        <TasksView notes={[]} projects={[]} onSelectNote={() => {}} onOpenProject={() => {}} />
      </ToastProvider>,
    )

    expect(html).toContain('Planner')
    expect(html).toContain('Overview')
    expect(html).toContain('Tasks')
    expect(html).toContain('Calendar')
    expect(html).toContain('Projects')
    expect(html).toContain('More planner sections')
    // Secondary destinations live behind More, not in the always-visible strip.
    expect(html).not.toContain('Timetable')
    expect(html).not.toContain('Smart plan')
    expect(html).toContain('aria-label="Loading planner"')
  })

  it('marks the active primary destination', () => {
    const html = renderToStaticMarkup(
      <PlannerNav section="calendar" onChange={() => {}} />
    )

    expect(html).toContain('aria-current="page"')
    expect(html).toContain('Calendar')
    expect(html).toContain('aria-label="More planner sections"')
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
