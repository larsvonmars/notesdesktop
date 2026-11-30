'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect } from 'react'
import {
  ArrowRight,
  BookOpen,
  Check,
  FileText,
  FolderTree,
  Loader2,
  MessagesSquare,
  Network,
  PenTool,
  Plus,
  ShieldCheck,
  Table2,
} from 'lucide-react'
import ThemeToggle from '@/components/ThemeToggle'
import { useAuth } from '@/lib/auth-context'

const features = [
  {
    title: 'Every kind of note',
    description:
      'Rich text, mind maps, journals, data sheets, drawings, and annotated PDFs live in one library.',
    icon: PenTool,
  },
  {
    title: 'Think in mind maps',
    description:
      'Grow ideas into draggable branches, then keep the structure as the thinking evolves.',
    icon: Network,
  },
  {
    title: 'Organised by context',
    description:
      'Folders, projects, and linked notes keep related work one click away from where you are.',
    icon: FolderTree,
  },
  {
    title: 'Ask across your workspace',
    description:
      'Draft notes, plan tasks, search your library, and build study decks from one conversation.',
    icon: MessagesSquare,
  },
  {
    title: 'Study what you save',
    description:
      'Turn notes into flashcards and review them with spaced repetition when the material matters.',
    icon: BookOpen,
  },
  {
    title: 'Private by default',
    description:
      'Authentication and storage run through Supabase. Publishing a note is always opt-in.',
    icon: ShieldCheck,
  },
]

const noteRows = [
  { title: 'Launch retrospective', meta: 'Product · 4m', active: true },
  { title: 'Q4 planning', meta: 'Work · 1h', active: false },
  { title: 'Reading notes — Shape Up', meta: 'Personal · Yesterday', active: false },
  { title: 'Onboarding audit', meta: 'Design · Mon', active: false },
]

const checklist = [
  { label: 'Finalise the onboarding checklist', done: true },
  { label: 'Link the release dashboard', done: true },
  { label: 'Draft the launch brief in Chat', done: false },
]

export default function Home() {
  const { user, loading } = useAuth()
  const router = useRouter()

  useEffect(() => {
    if (!loading && user) {
      router.replace('/dashboard')
    }
  }, [loading, user, router])

  // Signed-in visitors go straight to their workspace. The marketing page is
  // intentionally not blocked by the initial session check so it can be opened
  // and shared without authentication.
  if (user) {
    return (
      <main id="main-content" className="flex min-h-screen items-center justify-center px-6">
        <div className="flex items-center gap-3 rounded-md border border-border bg-surface-solid px-4 py-3 text-sm font-medium text-foreground shadow-xs">
          <Loader2 className="h-4 w-4 animate-spin text-accent" aria-hidden />
          Opening your workspace…
        </div>
      </main>
    )
  }

  return (
    <main
      id="main-content"
      aria-busy={loading || undefined}
      className="relative min-h-screen text-foreground"
    >
      <ThemeToggle />

      {/* ── Header ─────────────────────────────────────────── */}
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-5 py-5 pr-16 sm:px-8 sm:pr-20">
        <Link
          href="/"
          aria-label="MindViz Notes home"
          className="focus-ring inline-flex items-center gap-2.5 rounded-md"
        >
          <img
            src="/icon-192.png"
            alt=""
            className="h-8 w-8 rounded-md object-contain ring-1 ring-border"
          />
          <span className="text-[15px] font-semibold tracking-[-0.01em]">MindViz Notes</span>
        </Link>

        <nav aria-label="Main" className="flex items-center gap-1 sm:gap-2">
          <Link
            href="/login"
            className="focus-ring inline-flex rounded-md px-3 py-2 text-[13px] font-medium text-muted transition-colors hover:bg-surface-hover hover:text-foreground"
          >
            Sign in
          </Link>
          <Link
            href="/signup"
            className="focus-ring hidden h-9 items-center rounded-md border border-border-strong bg-surface-solid px-3.5 text-[13px] font-medium text-foreground transition-colors hover:bg-surface-hover sm:inline-flex"
          >
            Create account
          </Link>
        </nav>
      </header>

      {/* ── Hero ───────────────────────────────────────────── */}
      <section className="mx-auto w-full max-w-6xl px-5 pb-16 pt-8 sm:px-8 sm:pb-20 sm:pt-12">
        <div className="grid items-start gap-12 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:gap-14">
          <div className="max-w-xl">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
              Notes, mind maps, and plans
            </p>

            <h1 className="mt-4 text-[2.35rem] font-semibold leading-[1.08] tracking-[-0.03em] text-foreground sm:text-[2.75rem] lg:text-[3.1rem]">
              One calm place for everything you think with.
            </h1>

            <p className="mt-5 max-w-lg text-base leading-7 text-muted sm:text-[17px] sm:leading-8">
              MindViz Notes keeps writing, visual thinking, and planning in a single desktop
              workspace, so the idea and the plan stay together.
            </p>

            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
              <Link
                href="/signup"
                className="focus-ring inline-flex h-11 items-center justify-center gap-2 rounded-md bg-accent px-5 text-sm font-semibold text-accent-foreground transition-colors hover:bg-accent-strong"
              >
                Create your workspace
                <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
              <Link
                href="/login"
                className="focus-ring inline-flex h-11 items-center justify-center rounded-md border border-border-strong bg-surface-solid px-5 text-sm font-medium text-foreground transition-colors hover:bg-surface-hover"
              >
                Sign in
              </Link>
            </div>

            <ul className="mt-7 flex flex-wrap gap-x-6 gap-y-2 text-[13px] text-muted">
              <li className="inline-flex items-center gap-1.5">
                <Check className="h-4 w-4 text-accent" aria-hidden />
                Free to start
              </li>
              <li className="inline-flex items-center gap-1.5">
                <Check className="h-4 w-4 text-accent" aria-hidden />
                No credit card
              </li>
              <li className="inline-flex items-center gap-1.5">
                <Check className="h-4 w-4 text-accent" aria-hidden />
                Private by default
              </li>
            </ul>
          </div>

          {/* Product preview — a static illustration of the workspace. */}
          <figure className="hidden lg:block">
          <div
            role="img"
            aria-label="Product preview: a note library beside a note called Launch retrospective, with a checklist and linked notes."
            className="overflow-hidden rounded-xl border border-border bg-surface-solid shadow-sm"
          >
            <div className="flex items-center gap-2 border-b border-border px-3 py-2.5">
              <FileText className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden />
              <div className="flex min-w-0 items-center gap-1.5 text-[11px] text-muted">
                <span>Notes</span>
                <span aria-hidden>/</span>
                <span>Product</span>
                <span aria-hidden>/</span>
                <span className="truncate font-medium text-foreground">Launch retrospective</span>
              </div>
              <span className="ml-auto inline-flex h-7 shrink-0 items-center gap-1 rounded-sm bg-accent px-2 text-[11px] font-medium text-accent-foreground">
                <Plus className="h-3 w-3" aria-hidden />
                New note
              </span>
            </div>

            <div className="flex">
              <div className="w-[150px] shrink-0 border-r border-border p-2.5">
                <p className="px-1.5 pb-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
                  Today
                </p>
                <div className="space-y-0.5">
                  {noteRows.map((row) => (
                    <div
                      key={row.title}
                      className={`rounded-sm px-1.5 py-1.5 ${
                        row.active ? 'bg-accent-light' : ''
                      }`}
                    >
                      <p
                        className={`truncate text-[11px] font-medium leading-4 ${
                          row.active ? 'text-accent' : 'text-foreground'
                        }`}
                      >
                        {row.title}
                      </p>
                      <p className="truncate text-[10px] leading-4 text-muted">{row.meta}</p>
                    </div>
                  ))}
                </div>
                <div className="mt-3 border-t border-border pt-2">
                  <p className="px-1.5 text-[10px] font-medium text-muted">Library · Unfiled</p>
                </div>
              </div>

              <div className="min-w-0 flex-1 p-4">
                <p className="truncate text-[15px] font-semibold tracking-[-0.01em] text-foreground">
                  Launch retrospective
                </p>
                <p className="mt-1 text-[10px] text-muted">Product · Edited 4 minutes ago</p>

                <p className="mt-3 text-[11px] leading-[1.7] text-muted">
                  The launch landed smoothly. Three decisions came out of the retro, and two of them
                  need owners before Friday.
                </p>

                <div className="mt-3 space-y-1.5">
                  {checklist.map((item) => (
                    <div key={item.label} className="flex items-start gap-2">
                      <span
                        aria-hidden
                        className={`mt-px inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-sm ${
                          item.done
                            ? 'bg-accent text-accent-foreground'
                            : 'border border-border-strong'
                        }`}
                      >
                        {item.done ? <Check className="h-2.5 w-2.5" /> : null}
                      </span>
                      <span
                        className={`text-[11px] leading-4 ${
                          item.done ? 'text-muted line-through' : 'text-foreground'
                        }`}
                      >
                        {item.label}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="mt-4 flex items-center gap-1.5 border-t border-border pt-2.5 text-[10px] text-muted">
                  <Network className="h-3 w-3" aria-hidden />
                  Linked: Onboarding checklist · Release dashboard
                </div>
              </div>
            </div>
          </div>
          <figcaption className="mt-2 text-[11px] text-muted">
            Preview of the notes workspace. Sample content.
          </figcaption>
          </figure>
        </div>
      </section>

      {/* ── Features ───────────────────────────────────────── */}
      <section
        id="features"
        className="mx-auto w-full max-w-6xl scroll-mt-8 border-t border-border px-5 py-14 sm:px-8 sm:py-16"
      >
        <div className="max-w-2xl">
          <h2 className="text-[1.75rem] font-semibold tracking-[-0.02em] text-foreground sm:text-[2rem]">
            One workspace. Every kind of thinking.
          </h2>
          <p className="mt-3 text-sm leading-6 text-muted sm:text-base sm:leading-7">
            Move from a quick capture to a structured plan without changing tools. The format
            changes; the workspace stays the same.
          </p>
        </div>

        <ul className="mt-10 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
          {features.map((feature) => {
            const Icon = feature.icon
            return (
              <li key={feature.title}>
                <Icon className="h-5 w-5 text-accent" strokeWidth={1.75} aria-hidden />
                <h3 className="mt-3 text-base font-semibold text-foreground">{feature.title}</h3>
                <p className="mt-1.5 text-sm leading-6 text-muted">{feature.description}</p>
              </li>
            )
          })}
        </ul>

        <div className="mt-12 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-border pt-6 text-[13px] text-muted">
          <span className="font-medium text-foreground">Works with the way you already work:</span>
          <span className="inline-flex items-center gap-1.5">
            <FileText className="h-3.5 w-3.5" aria-hidden /> Rich text
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Network className="h-3.5 w-3.5" aria-hidden /> Mind maps
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Table2 className="h-3.5 w-3.5" aria-hidden /> Data sheets
          </span>
          <span className="inline-flex items-center gap-1.5">
            <PenTool className="h-3.5 w-3.5" aria-hidden /> Drawings
          </span>
          <span className="inline-flex items-center gap-1.5">
            <BookOpen className="h-3.5 w-3.5" aria-hidden /> Study decks
          </span>
        </div>
      </section>

      {/* ── Closing CTA ────────────────────────────────────── */}
      <section className="mx-auto w-full max-w-6xl px-5 py-14 sm:px-8 sm:py-16">
        <div className="max-w-2xl">
          <h2 className="text-[1.75rem] font-semibold tracking-[-0.02em] text-foreground sm:text-[2rem]">
            Start with one note. Build from there.
          </h2>
          <p className="mt-3 text-sm leading-6 text-muted sm:text-base">
            A calm home for everything between the first idea and the finished plan.
          </p>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
            <Link
              href="/signup"
              className="focus-ring inline-flex h-11 items-center justify-center gap-2 rounded-md bg-accent px-5 text-sm font-semibold text-accent-foreground transition-colors hover:bg-accent-strong"
            >
              Create your workspace
              <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
            <Link
              href="/login"
              className="focus-ring inline-flex h-11 items-center justify-center rounded-md px-4 text-sm font-medium text-muted transition-colors hover:bg-surface-hover hover:text-foreground"
            >
              Sign in
            </Link>
          </div>
          <p className="mt-4 text-xs text-muted">Free to start · No credit card required</p>
        </div>
      </section>

      {/* ── Footer ─────────────────────────────────────────── */}
      <footer className="border-t border-border">
        <div className="mx-auto flex w-full max-w-6xl flex-col items-start justify-between gap-4 px-5 py-8 text-xs text-muted sm:flex-row sm:items-center sm:px-8">
          <div className="flex items-center gap-2">
            <img src="/icon-192.png" alt="" className="h-5 w-5 rounded object-contain ring-1 ring-border" />
            <span>MindViz Notes · Desktop knowledge workspace</span>
          </div>
          <nav aria-label="Footer" className="flex items-center gap-5">
            <Link href="/login" className="focus-ring rounded-sm transition-colors hover:text-foreground">
              Sign in
            </Link>
            <Link href="/signup" className="focus-ring rounded-sm transition-colors hover:text-foreground">
              Create account
            </Link>
            <Link href="#features" className="focus-ring rounded-sm transition-colors hover:text-foreground">
              Features
            </Link>
          </nav>
        </div>
      </footer>
    </main>
  )
}
