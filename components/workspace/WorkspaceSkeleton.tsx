import ShellBackground from '@/components/shell/ShellBackground'

const LIBRARY_ROW_WIDTHS = [62, 78, 48, 86, 56, 72, 44, 68]
const NOTE_ROW_WIDTHS = [74, 88, 58, 80, 66, 92, 52, 76, 60]
const DOC_LINE_WIDTHS = [96, 88, 92, 74, 90, 63]

/**
 * Shell skeleton shown while auth/workspace data loads. Mirrors the merged
 * navigator (the note list lives there) + document geometry so content does
 * not jump when it arrives.
 */
export default function WorkspaceSkeleton() {
  return (
    <div
      className="workspace-skeleton relative flex h-screen w-full overflow-hidden text-foreground"
      role="status"
      aria-busy="true"
    >
      <span className="sr-only">Loading your workspace…</span>
      <ShellBackground />

      {/* Navigator */}
      <div
        aria-hidden="true"
        className="workspace-skeleton__navigator relative z-10 hidden h-full w-[var(--navigator-width,288px)] shrink-0 flex-col border-r border-border bg-surface md:flex"
      >
        <div className="flex items-center gap-2 px-2.5 pb-2 pt-2.5">
          <div className="skeleton-shimmer h-6 w-6 rounded-md" />
          <div className="skeleton-shimmer h-3.5 w-24 rounded-full" />
          <div className="skeleton-shimmer ml-auto h-7 w-7 rounded-md" />
          <div className="skeleton-shimmer h-7 w-7 rounded-full" />
          <div className="skeleton-shimmer h-7 w-7 rounded-md" />
        </div>
        <div className="mx-2.5 h-px bg-border" />
        <div className="mt-2 flex items-center gap-1 px-2.5">
          <div className="skeleton-shimmer h-9 flex-1 rounded-md" />
          <div className="skeleton-shimmer h-9 w-7 rounded-md" />
          <div className="skeleton-shimmer h-9 w-7 rounded-md" />
        </div>

        {/* Note list header */}
        <div className="flex items-center gap-2 px-3 pb-2 pt-3">
          <div className="skeleton-shimmer h-4 w-24 rounded-full" />
          <div className="skeleton-shimmer h-4 w-5 rounded-sm" />
          <div className="skeleton-shimmer ml-auto h-7 w-7 rounded-md" />
          <div className="skeleton-shimmer h-7 w-7 rounded-md" />
        </div>
        <div className="mx-3 h-px bg-border" />

        {/* Notes */}
        <div className="min-h-0 flex-1 overflow-hidden px-2 pt-1">
          <div className="flex items-center justify-between px-1 pb-1.5 pt-2">
            <div className="skeleton-shimmer h-2.5 w-12 rounded-full" />
            <div className="skeleton-shimmer h-2.5 w-3 rounded-full" />
          </div>
          <div className="workspace-skeleton__notes space-y-1">
            {NOTE_ROW_WIDTHS.map((width, index) => (
              <div
                key={index}
                className="flex items-center gap-2 px-1 py-1.5"
                style={{ animationDelay: `${0.08 + index * 0.04}s` }}
              >
                <div className="skeleton-shimmer h-8 w-8 shrink-0 rounded-[9px]" />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div
                    className="skeleton-shimmer h-2.5 rounded-full"
                    style={{ width: `${width}%` }}
                  />
                  <div className="skeleton-shimmer h-2 w-1/3 rounded-full opacity-70" />
                </div>
              </div>
            ))}
          </div>
          <div className="workspace-skeleton__library mt-4 space-y-3 border-t border-border px-1 pt-3">
            {LIBRARY_ROW_WIDTHS.slice(0, 3).map((width, index) => (
              <div
                key={index}
                className="flex items-center gap-2"
                style={{ animationDelay: `${0.2 + index * 0.04}s` }}
              >
                <div className="skeleton-shimmer h-3.5 w-3.5 shrink-0 rounded" />
                <div
                  className="skeleton-shimmer h-3 rounded-full opacity-70"
                  style={{ width: `${width}%` }}
                />
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Document */}
      <main
        id="main-content"
        aria-hidden="true"
        className="workspace-skeleton__document relative z-10 min-w-0 flex-1 overflow-hidden p-2 sm:p-3"
      >
        <div className="glass-card flex h-full flex-col rounded-lg p-5 sm:p-8">
          <div className="flex items-center gap-2">
            <div className="skeleton-shimmer h-6 w-20 rounded-full" />
            <div className="skeleton-shimmer ml-auto h-7 w-7 rounded-lg" />
            <div className="skeleton-shimmer h-7 w-7 rounded-lg" />
          </div>
          <div className="skeleton-shimmer mt-6 h-8 w-3/4 rounded-full sm:h-9" />
          <div className="skeleton-shimmer mt-2.5 h-8 w-1/2 rounded-full opacity-70" />
          <div className="workspace-skeleton__lines mt-8 space-y-3">
            {DOC_LINE_WIDTHS.map((width, index) => (
              <div
                key={index}
                className="skeleton-shimmer h-3 rounded-full opacity-80"
                style={{ width: `${width}%` }}
              />
            ))}
          </div>
        </div>
      </main>

      {/* Mobile tab bar */}
      <div
        aria-hidden="true"
        className="workspace-skeleton__mobile-bar fixed inset-x-0 bottom-0 z-40 flex min-h-[var(--mobile-bar-height,60px)] items-center justify-around border-t border-border bg-surface px-4 pb-[var(--sab)] md:hidden"
      >
        {Array.from({ length: 5 }).map((_, index) => (
          <div key={index} className="flex flex-col items-center gap-1.5">
            <div
              className="skeleton-shimmer h-7 w-12 rounded-md"
              style={{ opacity: index === 0 ? 1 : 0.55 }}
            />
            <div className="skeleton-shimmer h-2 w-8 rounded-full opacity-60" />
          </div>
        ))}
      </div>
    </div>
  )
}
