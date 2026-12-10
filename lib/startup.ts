/**
 * Cold-start splash gate.
 *
 * The startup animation is a once-per-browser-session moment: it plays the
 * first time the app is opened, then never again on reloads or in-app
 * navigation. The decision has to happen *before first paint*, so a tiny boot
 * script (see `STARTUP_SPLASH_BOOT_SCRIPT`) flags the document up front and the
 * stylesheet does the gating from that class. React only handles cleanup.
 */

export const STARTUP_SPLASH_SESSION_KEY = 'notesdesktop:startup-splash'

/** Added to <html> by the boot script when this load should animate. */
export const STARTUP_SPLASH_PENDING_CLASS = 'startup-splash-pending'

/**
 * Added to <html> while the splash dissolves so workspace panes can slide in
 * behind it; removed once the hand-off window closes.
 */
export const STARTUP_REVEAL_CLASS = 'startup-reveal'

const STARTUP_SPLASH_PLAYED_VALUE = 'played'

/**
 * Entry points that count as "loading up the app". Public surfaces (shared
 * notes, the OAuth consent screen) stay untouched.
 */
const APP_ENTRY_PATHS = ['/', '/dashboard', '/login', '/signup']

/**
 * Runs in <head> before the body paints. Kept dependency-free and defensive:
 * if sessionStorage is unavailable it simply does not animate.
 */
export const STARTUP_SPLASH_BOOT_SCRIPT = `(function(){try{var p=location.pathname;var entries=${JSON.stringify(
  APP_ENTRY_PATHS,
)};var isApp=entries.some(function(e){return p===e||p.indexOf(e+'/')===0});if(!isApp)return;if(sessionStorage.getItem(${JSON.stringify(
  STARTUP_SPLASH_SESSION_KEY,
)}))return;document.documentElement.classList.add(${JSON.stringify(
  STARTUP_SPLASH_PENDING_CLASS,
)});}catch(e){}})()`

/** True once this browser session has already played the animation. */
export function hasPlayedStartupSplash(): boolean {
  if (typeof window === 'undefined') return true
  try {
    return (
      window.sessionStorage.getItem(STARTUP_SPLASH_SESSION_KEY) === STARTUP_SPLASH_PLAYED_VALUE
    )
  } catch {
    // No session storage (private mode, embedded webview): rather than replay
    // on every load, stay quiet.
    return true
  }
}

/** Remember that the animation played so later loads in this session skip it. */
export function markStartupSplashPlayed(): void {
  if (typeof window === 'undefined') return
  try {
    window.sessionStorage.setItem(STARTUP_SPLASH_SESSION_KEY, STARTUP_SPLASH_PLAYED_VALUE)
  } catch {
    /* storage unavailable — the splash may replay, which is harmless */
  }
}
