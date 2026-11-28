/**
 * The app sits on a quiet, flat canvas. A single background layer keeps the
 * page colour consistent under translucent legacy surfaces while the visual
 * identity is carried by type, spacing and the olive accent.
 */
export default function ShellBackground({ className = '' }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      data-shell-background=""
      className={`pointer-events-none fixed inset-0 -z-10 bg-background ${className}`.trim()}
    />
  )
}
