/**
 * Workspace-level preferences — shared by the workspace shell, the Home
 * view and the settings UI.
 *
 * A plain localStorage flag keeps this independent of the account: it works in
 * static/Tauri builds and survives sign-out. Changes are broadcast on `window`
 * so an already-mounted Home view stays in sync with the settings modal.
 */

export const WELCOME_ON_STARTUP_STORAGE_KEY = 'notesdesktop:welcome-on-startup'

/** Fired on `window` whenever the preference changes. */
export const WELCOME_ON_STARTUP_CHANGE_EVENT = 'notesdesktop:welcome-on-startup-change'

export interface WelcomeOnStartupChangeDetail {
  enabled: boolean
}

/** Enabled unless the user turned it off (`'off'`) — or storage is unavailable. */
export function readWelcomeOnStartupPreference(): boolean {
  if (typeof window === 'undefined') return true
  try {
    return window.localStorage.getItem(WELCOME_ON_STARTUP_STORAGE_KEY) !== 'off'
  } catch {
    return true
  }
}

/** Persist and broadcast. */
export function setWelcomeOnStartupPreference(enabled: boolean): void {
  if (typeof window === 'undefined') return

  try {
    window.localStorage.setItem(WELCOME_ON_STARTUP_STORAGE_KEY, enabled ? 'on' : 'off')
  } catch {
    /* storage unavailable — preference stays session-only */
  }

  try {
    window.dispatchEvent(
      new CustomEvent<WelcomeOnStartupChangeDetail>(WELCOME_ON_STARTUP_CHANGE_EVENT, {
        detail: { enabled },
      })
    )
  } catch {
    /* CustomEvent unavailable — storage is still up to date */
  }
}

/**
 * Run `handler` whenever the preference changes (same tab). Returns the
 * unsubscribe function, ready to use as an effect cleanup.
 */
export function subscribeToWelcomeOnStartupPreference(
  handler: (enabled: boolean) => void
): () => void {
  if (typeof window === 'undefined') return () => {}

  const listener = (event: Event) => {
    const detail = (event as CustomEvent<WelcomeOnStartupChangeDetail>).detail
    handler(detail ? detail.enabled : readWelcomeOnStartupPreference())
  }

  window.addEventListener(WELCOME_ON_STARTUP_CHANGE_EVENT, listener)
  return () => window.removeEventListener(WELCOME_ON_STARTUP_CHANGE_EVENT, listener)
}

/**
 * Note list presentation (sort + density). Persisted device-locally so the
 * library looks the same after a reload or app restart.
 */
export const NOTE_LIST_PREFERENCES_KEY = 'notesdesktop:note-list-preferences'

export interface NoteListPreferences {
  sort: 'updated' | 'created' | 'title'
  density: 'comfortable' | 'compact'
}

export function readNoteListPreferences(): NoteListPreferences {
  const fallback: NoteListPreferences = { sort: 'updated', density: 'comfortable' }
  if (typeof window === 'undefined') return fallback
  try {
    const raw = window.localStorage.getItem(NOTE_LIST_PREFERENCES_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as Partial<NoteListPreferences>
    const sort =
      parsed.sort === 'created' || parsed.sort === 'title' || parsed.sort === 'updated'
        ? parsed.sort
        : fallback.sort
    const density = parsed.density === 'compact' ? 'compact' : fallback.density
    return { sort, density }
  } catch {
    return fallback
  }
}

export function saveNoteListPreferences(preferences: NoteListPreferences): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(NOTE_LIST_PREFERENCES_KEY, JSON.stringify(preferences))
  } catch {
    // ignore
  }
}

/**
 * Library pane visibility (device-local). `null` means "no explicit choice":
 * the shell then derives the default from the viewport width.
 */
export const SIDEBAR_COLLAPSED_STORAGE_KEY = 'notesdesktop:sidebar-collapsed'

export function readSidebarCollapsedPreference(): boolean | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY)
    if (raw === '1') return true
    if (raw === '0') return false
    return null
  } catch {
    return null
  }
}

export function saveSidebarCollapsedPreference(collapsed: boolean): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, collapsed ? '1' : '0')
  } catch {
    // ignore
  }
}
