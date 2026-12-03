/**
 * Planner sections, shared by the planner view, the command palette and the
 * shell's navigation metadata. Kept dependency-free so importing a section
 * label never pulls a sidebar component into another bundle.
 */
export type PlannerSection =
  | 'overview'
  | 'tasks'
  | 'starred'
  | 'projects'
  | 'calendar'
  | 'timetable'
  | 'plan'
  | 'settings'

export const PLANNER_SECTION_LABELS: Record<PlannerSection, string> = {
  overview: 'Overview',
  tasks: 'Tasks',
  starred: 'Starred',
  projects: 'Projects',
  calendar: 'Calendar',
  timetable: 'Timetable',
  plan: 'Smart plan',
  settings: 'Settings',
}

export const PLANNER_SECTION_ORDER: readonly PlannerSection[] = [
  'overview',
  'tasks',
  'starred',
  'projects',
  'calendar',
  'timetable',
  'plan',
  'settings',
]
