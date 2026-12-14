'use client'

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { useIsMobile } from '@/lib/useIsMobile'
import { useAuth } from '@/lib/auth-context'
import { supabase } from '@/lib/supabase'
import { useToast } from '@/components/ToastProvider'
import {
  readGrammarEnabledPreference,
  setGrammarEnabledPreference,
} from '@/lib/editor/grammar/preferences'
import {
  readWelcomeOnStartupPreference,
  setWelcomeOnStartupPreference,
} from '@/lib/workspace/preferences'
import {
  Copy,
  Flame,
  GraduationCap,
  LogOut,
  Palette,
  PenLine,
  Rocket,
  Settings2,
  User,
  Zap,
  type LucideProps,
} from 'lucide-react'
import ThemeSelector from './ThemeSelector'
import { useLearning } from '@/lib/learn/context'
import { updateStudyPreferences } from '@/lib/learn/stats'
import { Button } from '@/components/ui/Button'
import BaseModal, { ModalFooter, ModalHeader, ModalTitle } from './BaseModal'

interface SettingsModalProps {
  isOpen: boolean
  onClose: () => void
  /** Close settings and open the Learn view. */
  onOpenLearn?: () => void
  /**
   * Sign out through the workspace's auth cover. Falls back to a plain
   * `signOut()` when the modal is rendered outside the shell (e.g. tests).
   */
  onSignOut?: () => Promise<boolean>
}

const deleteAccountApiRoute = '/api/account/delete'
const configuredDeleteAccountEndpoint = process.env.NEXT_PUBLIC_DELETE_ACCOUNT_ENDPOINT?.trim()
const supabaseEdgeDeleteAccountEndpoint = process.env.NEXT_PUBLIC_SUPABASE_URL
  ? `${process.env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/$/, '')}/functions/v1/delete-account`
  : null

const SETTINGS_SECTIONS: ReadonlyArray<{
  id: 'account' | 'appearance' | 'editor' | 'learning' | 'startup'
  label: string
  icon: ComponentType<LucideProps>
}> = [
  { id: 'account', label: 'Account', icon: User },
  { id: 'appearance', label: 'Appearance', icon: Palette },
  { id: 'editor', label: 'Editor', icon: PenLine },
  { id: 'learning', label: 'Learning', icon: GraduationCap },
  { id: 'startup', label: 'Startup', icon: Rocket },
]

type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number]['id']

const fieldClass =
  'glass-input h-9 w-full rounded-md px-3 text-[13px] text-foreground placeholder:text-muted disabled:cursor-not-allowed disabled:opacity-50'

const panelTabId = (id: SettingsSectionId) => `settings-tab-${id}`
const panelRegionId = (id: SettingsSectionId) => `settings-panel-${id}`

/* ─── Small building blocks ─────────────────────────────────────────── */

function SectionHeading({
  icon: Icon,
  title,
  description,
}: {
  icon: ComponentType<LucideProps>
  title: string
  description: string
}) {
  return (
    <div className="mb-5">
      <div className="flex items-center gap-2.5">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[var(--accent-light)] text-accent">
          <Icon size={15} strokeWidth={1.9} aria-hidden />
        </span>
        <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-foreground">{title}</h3>
      </div>
      <p className="mt-2 text-[13px] leading-5 text-muted">{description}</p>
    </div>
  )
}

/**
 * A labelled card that groups related rows. Dividers between rows replace the
 * old pattern of one outlined card per setting, so a panel reads as a few
 * clear blocks instead of a stack of competing borders.
 */
function SettingsGroup({
  title,
  children,
  tone = 'default',
}: {
  title: string
  children: ReactNode
  tone?: 'default' | 'danger'
}) {
  const isDanger = tone === 'danger'
  return (
    <section aria-labelledby={`settings-group-${title.replace(/\s+/g, '-').toLowerCase()}`}>
      <h4
        id={`settings-group-${title.replace(/\s+/g, '-').toLowerCase()}`}
        className={[
          'mb-2 px-1 text-[11px] font-semibold uppercase tracking-[0.08em]',
          isDanger ? 'text-danger' : 'text-muted',
        ].join(' ')}
      >
        {title}
      </h4>
      <div className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)]">
        <div className="divide-y divide-[var(--border)]">{children}</div>
      </div>
    </section>
  )
}

/** Label/description on the left, control on the right; stacks on phones. */
function SettingsRow({
  title,
  description,
  htmlFor,
  children,
  stacked = false,
}: {
  title: string
  description?: string
  htmlFor?: string
  children: ReactNode
  /** Keep the control on its own line — used when it needs the full width. */
  stacked?: boolean
}) {
  return (
    <div
      className={[
        'flex flex-col gap-3 px-4 py-3.5',
        stacked ? '' : 'lg:flex-row lg:items-center lg:justify-between lg:gap-6',
      ].join(' ')}
    >
      <div className="min-w-0">
        {htmlFor ? (
          <label htmlFor={htmlFor} className="block text-[13px] font-medium text-foreground">
            {title}
          </label>
        ) : (
          <p className="text-[13px] font-medium text-foreground">{title}</p>
        )}
        {description && <p className="mt-0.5 text-xs leading-5 text-muted">{description}</p>}
      </div>
      <div className={stacked ? 'w-full' : 'w-full max-w-[460px] shrink-0 lg:w-auto lg:max-w-none'}>
        {children}
      </div>
    </div>
  )
}

function Toggle({
  label,
  checked,
  onClick,
  disabled = false,
}: {
  label: string
  checked: boolean
  onClick: () => void
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={[
        'focus-ring relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-200',
        // Widen the touch target without changing the visual size of the switch.
        "before:absolute before:-inset-2.5 before:content-['']",
        'disabled:cursor-not-allowed disabled:opacity-50',
        checked
          ? 'border-transparent bg-accent'
          : 'border-[var(--border-strong)] bg-[var(--surface-sunken)]',
      ].join(' ')}
    >
      <span
        aria-hidden
        className={[
          'pointer-events-none inline-block h-3.5 w-3.5 transform rounded-full bg-[var(--accent-contrast)] shadow-sm transition-transform duration-200',
          checked ? 'translate-x-[19px]' : 'translate-x-[3px]',
        ].join(' ')}
      />
    </button>
  )
}

function SettingsPanel({
  id,
  active,
  children,
}: {
  id: SettingsSectionId
  active: boolean
  children: ReactNode
}) {
  return (
    <section
      id={panelRegionId(id)}
      role="tabpanel"
      aria-labelledby={panelTabId(id)}
      hidden={!active}
      className="focus:outline-none"
    >
      {children}
    </section>
  )
}

/* ─── Modal ─────────────────────────────────────────────────────────── */

export default function SettingsModal({
  isOpen,
  onClose,
  onOpenLearn,
  onSignOut,
}: SettingsModalProps) {
  const isMobile = useIsMobile()
  const toast = useToast()
  const { user, session, signOut } = useAuth()
  const { stats: learnStats, refreshStats: refreshLearnStats } = useLearning()

  const [activeSection, setActiveSection] = useState<SettingsSectionId>('account')
  const [displayName, setDisplayName] = useState('')
  const [emailDraft, setEmailDraft] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [isSavingProfile, setIsSavingProfile] = useState(false)
  const [isUpdatingEmail, setIsUpdatingEmail] = useState(false)
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false)
  const [isSendingReset, setIsSendingReset] = useState(false)
  const [isSigningOut, setIsSigningOut] = useState(false)
  const [isDeletingAccount, setIsDeletingAccount] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteConfirmationText, setDeleteConfirmationText] = useState('')
  const [emailError, setEmailError] = useState<string | null>(null)
  const [passwordError, setPasswordError] = useState<string | null>(null)
  const [grammarCheckEnabled, setGrammarCheckEnabled] = useState(() => readGrammarEnabledPreference())
  const [welcomeOnStartup, setWelcomeOnStartup] = useState(() => readWelcomeOnStartupPreference())
  const [learnDailyGoal, setLearnDailyGoal] = useState(20)
  const [learnStreakReminder, setLearnStreakReminder] = useState(true)
  const [isSavingLearnPrefs, setIsSavingLearnPrefs] = useState(false)

  const scrollRef = useRef<HTMLDivElement | null>(null)
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([])
  const deleteConfirmRef = useRef<HTMLDivElement | null>(null)

  const userEmail = user?.email ?? ''
  const displayNameFromProfile = useMemo(
    () =>
      typeof user?.user_metadata?.display_name === 'string' ? user.user_metadata.display_name : '',
    [user?.user_metadata?.display_name]
  )

  useEffect(() => {
    if (!isOpen || !learnStats) return
    setLearnDailyGoal(learnStats.dailyGoal ?? 20)
    setLearnStreakReminder(learnStats.streakReminderEnabled ?? true)
  }, [isOpen, learnStats])

  useEffect(() => {
    if (!isOpen) return
    setActiveSection('account')
    setDisplayName(displayNameFromProfile)
    setEmailDraft(userEmail)
    setNewPassword('')
    setConfirmPassword('')
    setDeleteOpen(false)
    setDeleteConfirmationText('')
    setEmailError(null)
    setPasswordError(null)
    setGrammarCheckEnabled(readGrammarEnabledPreference())
    setWelcomeOnStartup(readWelcomeOnStartupPreference())
  }, [displayNameFromProfile, isOpen, userEmail])

  const selectSection = (id: SettingsSectionId) => {
    setActiveSection(id)
    if (scrollRef.current) scrollRef.current.scrollTop = 0
  }

  const openDeleteConfirm = () => {
    setDeleteOpen(true)
    // The expanded row is taller than the collapsed one; keep it in view.
    requestAnimationFrame(() => {
      deleteConfirmRef.current?.scrollIntoView({ block: 'nearest' })
    })
  }

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const { key } = event
    if (!['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft', 'Home', 'End'].includes(key)) return
    event.preventDefault()

    const lastIndex = SETTINGS_SECTIONS.length - 1
    let nextIndex = index
    if (key === 'ArrowDown' || key === 'ArrowRight') nextIndex = index === lastIndex ? 0 : index + 1
    else if (key === 'ArrowUp' || key === 'ArrowLeft')
      nextIndex = index === 0 ? lastIndex : index - 1
    else if (key === 'Home') nextIndex = 0
    else nextIndex = lastIndex

    selectSection(SETTINGS_SECTIONS[nextIndex].id)
    requestAnimationFrame(() => {
      const tab = tabRefs.current[nextIndex]
      tab?.focus()
      tab?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    })
  }

  const handleToggleGrammarCheck = () => {
    const next = !grammarCheckEnabled
    setGrammarCheckEnabled(next)
    // Persists and notifies the editor, which may be open behind this modal.
    setGrammarEnabledPreference(next)
  }

  const handleToggleWelcomeOnStartup = () => {
    const next = !welcomeOnStartup
    setWelcomeOnStartup(next)
    setWelcomeOnStartupPreference(next)
  }

  const saveLearnPreferences = async (next: { dailyGoal?: number; streakReminder?: boolean }) => {
    if (isSavingLearnPrefs) return
    setIsSavingLearnPrefs(true)
    try {
      await updateStudyPreferences(next)
      await refreshLearnStats()
      toast.push({ title: 'Learning preferences saved', variant: 'success' })
    } catch (error) {
      toast.push({
        title: 'Could not save learning preferences',
        description: error instanceof Error ? error.message : undefined,
        variant: 'error',
      })
    } finally {
      setIsSavingLearnPrefs(false)
    }
  }

  const handleSaveProfile = async () => {
    if (!user) {
      toast.push({ title: 'Sign in to update your profile', variant: 'error' })
      return
    }

    setIsSavingProfile(true)
    try {
      const normalizedDisplayName = displayName.trim()
      const { error } = await supabase.auth.updateUser({
        data: { display_name: normalizedDisplayName || null },
      })

      if (error) {
        toast.push({ title: 'Could not update profile', description: error.message, variant: 'error' })
        return
      }

      toast.push({ title: 'Profile updated', variant: 'success' })
    } finally {
      setIsSavingProfile(false)
    }
  }

  const handleUpdateEmail = async () => {
    setEmailError(null)

    if (!user) {
      toast.push({ title: 'Sign in to update your email', variant: 'error' })
      return
    }

    const normalizedEmail = emailDraft.trim().toLowerCase()
    if (!normalizedEmail) {
      setEmailError('Enter your email address.')
      return
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setEmailError('Enter a valid email address.')
      return
    }
    if (normalizedEmail === userEmail.toLowerCase()) {
      setEmailError('This is already your email address.')
      return
    }

    setIsUpdatingEmail(true)
    try {
      const { error } = await supabase.auth.updateUser({ email: normalizedEmail })
      if (error) {
        toast.push({ title: 'Could not update email', description: error.message, variant: 'error' })
        return
      }

      toast.push({
        title: 'Confirm your new email',
        description: `We sent a confirmation link to ${normalizedEmail}.`,
        variant: 'success',
      })
    } finally {
      setIsUpdatingEmail(false)
    }
  }

  const handleUpdatePassword = async () => {
    setPasswordError(null)

    if (!user) {
      toast.push({ title: 'Sign in to update your password', variant: 'error' })
      return
    }
    if (newPassword.length < 8) {
      setPasswordError('Use at least 8 characters.')
      return
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('The passwords do not match.')
      return
    }

    setIsUpdatingPassword(true)
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword })
      if (error) {
        toast.push({
          title: 'Could not update password',
          description: error.message,
          variant: 'error',
        })
        return
      }

      setNewPassword('')
      setConfirmPassword('')
      toast.push({ title: 'Password updated', variant: 'success' })
    } finally {
      setIsUpdatingPassword(false)
    }
  }

  const handleSendPasswordReset = async () => {
    if (!userEmail) {
      toast.push({ title: 'No email address on this account', variant: 'error' })
      return
    }

    setIsSendingReset(true)
    try {
      const redirectTo =
        typeof window !== 'undefined' ? `${window.location.origin}/login` : undefined
      const { error } = await supabase.auth.resetPasswordForEmail(userEmail, { redirectTo })

      if (error) {
        toast.push({
          title: 'Could not send reset link',
          description: error.message,
          variant: 'error',
        })
        return
      }

      toast.push({
        title: 'Reset link sent',
        description: `Check ${userEmail} for the link.`,
        variant: 'success',
      })
    } finally {
      setIsSendingReset(false)
    }
  }

  const handleSignOut = async () => {
    setIsSigningOut(true)

    if (onSignOut) {
      // The workspace cover handles sign-out and navigation; this only needs
      // to surface a failed session clear (the cover always closes).
      const succeeded = await onSignOut()
      setIsSigningOut(false)
      if (!succeeded) {
        toast.push({ title: 'Sign out failed', description: 'Please try again.', variant: 'error' })
      }
      return
    }

    // Standalone fallback (the workspace shell always provides the cover).
    try {
      await signOut()
      onClose()
    } catch {
      toast.push({ title: 'Sign out failed', description: 'Please try again.', variant: 'error' })
    } finally {
      setIsSigningOut(false)
    }
  }

  const handleCopyAccountId = async () => {
    if (!user?.id) return
    try {
      await navigator.clipboard.writeText(user.id)
      toast.push({ title: 'Account ID copied', variant: 'success' })
    } catch {
      toast.push({ title: 'Could not copy account ID', variant: 'error' })
    }
  }

  const handleDeleteAccount = async () => {
    if (!user) {
      toast.push({ title: 'Sign in to delete your account', variant: 'error' })
      return
    }

    const accessToken = session?.access_token
    if (!accessToken) {
      toast.push({
        title: 'Session expired',
        description: 'Sign in again before deleting your account.',
        variant: 'error',
      })
      return
    }

    if (deleteConfirmationText !== 'DELETE') return

    setIsDeletingAccount(true)
    try {
      const endpointCandidates = [
        configuredDeleteAccountEndpoint,
        deleteAccountApiRoute,
        supabaseEdgeDeleteAccountEndpoint,
      ].filter((value): value is string => !!value)

      const dedupedCandidates = Array.from(new Set(endpointCandidates))
      let lastErrorMessage = 'Unable to delete account right now.'

      for (const endpoint of dedupedCandidates) {
        try {
          const response = await fetch(endpoint, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${accessToken}`,
            },
            body: JSON.stringify({ confirmationText: deleteConfirmationText }),
          })

          const payload = (await response.json().catch(() => ({}))) as { error?: string }

          if (response.ok) {
            toast.push({ title: 'Your account has been deleted', variant: 'success' })
            setDeleteConfirmationText('')
            await signOut()
            onClose()
            return
          }

          const endpointLooksMissing = response.status === 404 || response.status === 405
          if (endpointLooksMissing) continue

          lastErrorMessage = payload.error || lastErrorMessage
          break
        } catch {
          continue
        }
      }

      if (!configuredDeleteAccountEndpoint && !supabaseEdgeDeleteAccountEndpoint) {
        lastErrorMessage =
          'Account deletion endpoint is unavailable. Set NEXT_PUBLIC_DELETE_ACCOUNT_ENDPOINT to a deployed endpoint (for static/Tauri builds).'
      }

      toast.push({
        title: 'Could not delete account',
        description: lastErrorMessage,
        variant: 'error',
      })
    } catch {
      toast.push({
        title: 'Could not delete account',
        description: 'Unable to delete account right now.',
        variant: 'error',
      })
    } finally {
      setIsDeletingAccount(false)
    }
  }

  if (!isOpen) return null

  // A fixed height keeps the window from jumping as sections are switched.
  return (
    <BaseModal
      isOpen={isOpen}
      onClose={onClose}
      size={isMobile ? 'full' : '4xl'}
      maxHeight={isMobile ? '92vh' : '84vh'}
      className={isMobile ? 'h-[92vh]' : 'h-[min(84vh,720px)]'}
      zIndex={70}
    >
      <ModalHeader onClose={onClose} closeAriaLabel="Close settings">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-light)] text-accent">
          <Settings2 size={17} strokeWidth={1.9} aria-hidden />
        </span>
        <div className="min-w-0">
          <ModalTitle>Settings</ModalTitle>
          <p className="mt-0.5 hidden truncate text-xs leading-5 text-muted sm:block">
            Account, appearance, editor, learning and startup
          </p>
        </div>
      </ModalHeader>

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <div
          role="tablist"
          aria-label="Settings sections"
          aria-orientation={isMobile ? 'horizontal' : 'vertical'}
          className={[
            'flex shrink-0 gap-1.5 overflow-x-auto border-b border-[var(--border)] bg-[var(--surface-sunken)] px-2 py-2',
            'overscroll-contain scroll-thin md:flex-col md:gap-0.5 md:overflow-visible md:border-b-0 md:border-r md:px-3 md:py-3',
            'md:w-[192px]',
          ].join(' ')}
        >
          {SETTINGS_SECTIONS.map(({ id, label, icon: Icon }, index) => {
            const isActive = activeSection === id
            return (
              <button
                key={id}
                ref={(element) => {
                  tabRefs.current[index] = element
                }}
                type="button"
                role="tab"
                id={panelTabId(id)}
                aria-selected={isActive}
                aria-controls={panelRegionId(id)}
                tabIndex={isActive ? 0 : -1}
                onClick={() => selectSection(id)}
                onKeyDown={(event) => handleTabKeyDown(event, index)}
                className={[
                  'focus-ring flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-3 py-1.5 text-[13px] font-medium',
                  'min-h-[44px]',
                  'transition-colors duration-150',
                  'md:w-full md:justify-start md:rounded-md md:border-transparent md:px-2.5 md:py-2',
                  isActive
                    ? 'border-[var(--accent)] bg-[var(--accent-light)] text-accent'
                    : 'border-[var(--border)] bg-[var(--surface-solid)] text-muted hover:bg-[var(--surface-hover)] hover:text-foreground md:bg-transparent',
                ].join(' ')}
              >
                <Icon
                  size={15}
                  strokeWidth={1.9}
                  className={isActive ? 'text-accent' : 'text-muted'}
                  aria-hidden
                />
                <span className="truncate">{label}</span>
              </button>
            )
          })}
        </div>

        <div
          ref={scrollRef}
          className="scroll-thin min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-5 sm:px-6 lg:px-7 lg:py-6"
        >
          {/* ─── Account ─── */}
          <SettingsPanel id="account" active={activeSection === 'account'}>
            <SectionHeading
              icon={User}
              title="Account"
              description="Your profile, sign-in details and account controls."
            />

            <div className="space-y-6">
              <SettingsGroup title="Profile">
                <SettingsRow
                  title="Display name"
                  description="Shown on shared notes and in the workspace."
                  htmlFor="settings-display-name"
                >
                  <div className="flex w-full gap-2 lg:w-[340px]">
                    <input
                      id="settings-display-name"
                      type="text"
                      value={displayName}
                      onChange={(event) => setDisplayName(event.target.value)}
                      placeholder="Your name"
                      autoComplete="name"
                      className={`${fieldClass} min-w-0 flex-1`}
                    />
                    <Button
                      variant="primary"
                      size="md"
                      loading={isSavingProfile}
                      disabled={!user || displayName.trim() === displayNameFromProfile.trim()}
                      onClick={handleSaveProfile}
                    >
                      Save
                    </Button>
                  </div>
                </SettingsRow>

                <SettingsRow
                  title="Email address"
                  description="Changing it requires confirmation from your inbox."
                  htmlFor="settings-email"
                >
                  <div className="w-full space-y-1.5 lg:w-[340px]">
                    <div className="flex gap-2">
                      <input
                        id="settings-email"
                        type="email"
                        inputMode="email"
                        value={emailDraft}
                        onChange={(event) => {
                          setEmailDraft(event.target.value)
                          setEmailError(null)
                        }}
                        placeholder="name@example.com"
                        autoComplete="email"
                        aria-invalid={emailError ? true : undefined}
                        className={[
                          fieldClass,
                          'min-w-0 flex-1',
                          emailError ? 'border-danger' : '',
                        ].join(' ')}
                      />
                      <Button
                        variant="primary"
                        size="md"
                        loading={isUpdatingEmail}
                        disabled={!user}
                        onClick={handleUpdateEmail}
                      >
                        Update
                      </Button>
                    </div>
                    {emailError && (
                      <p className="text-xs leading-5 text-danger" role="alert">
                        {emailError}
                      </p>
                    )}
                  </div>
                </SettingsRow>
              </SettingsGroup>

              <SettingsGroup title="Password">
                <SettingsRow
                  title="New password"
                  description="Use at least 8 characters. You will stay signed in."
                >
                  <div className="w-full space-y-2 lg:w-[340px]">
                    <input
                      type="password"
                      value={newPassword}
                      onChange={(event) => {
                        setNewPassword(event.target.value)
                        setPasswordError(null)
                      }}
                      placeholder="New password"
                      autoComplete="new-password"
                      aria-label="New password"
                      aria-invalid={passwordError ? true : undefined}
                      className={fieldClass}
                    />
                    <div className="flex gap-2">
                      <input
                        type="password"
                        value={confirmPassword}
                        onChange={(event) => {
                          setConfirmPassword(event.target.value)
                          setPasswordError(null)
                        }}
                        placeholder="Confirm new password"
                        autoComplete="new-password"
                        aria-label="Confirm new password"
                        aria-invalid={passwordError ? true : undefined}
                        className={`${fieldClass} min-w-0 flex-1`}
                      />
                      <Button
                        variant="primary"
                        size="md"
                        loading={isUpdatingPassword}
                        disabled={!user}
                        onClick={handleUpdatePassword}
                      >
                        Update
                      </Button>
                    </div>
                    {passwordError && (
                      <p className="text-xs leading-5 text-danger" role="alert">
                        {passwordError}
                      </p>
                    )}
                  </div>
                </SettingsRow>

                <SettingsRow
                  title="Forgot your password?"
                  description={
                    userEmail
                      ? `We will email a reset link to ${userEmail}.`
                      : 'Send a reset link by email.'
                  }
                >
                  <Button
                    variant="secondary"
                    size="md"
                    loading={isSendingReset}
                    disabled={!userEmail}
                    onClick={handleSendPasswordReset}
                  >
                    Send reset link
                  </Button>
                </SettingsRow>
              </SettingsGroup>

              <SettingsGroup title="Session">
                <SettingsRow
                  title="Sign out"
                  description="End this session on this device. Your notes stay in your account."
                >
                  <Button
                    variant="secondary"
                    size="md"
                    icon={LogOut}
                    loading={isSigningOut}
                    disabled={!user}
                    onClick={handleSignOut}
                  >
                    Sign out
                  </Button>
                </SettingsRow>
              </SettingsGroup>

              <SettingsGroup title="Account details">
                <SettingsRow title="Account ID" description="Needed when you contact support.">
                  <div className="flex w-full items-center gap-1.5 lg:w-[340px] lg:justify-end">
                    <span
                      className="min-w-0 flex-1 truncate text-right font-mono text-[11px] text-muted"
                      title={user?.id ?? undefined}
                    >
                      {user?.id ?? 'Not available'}
                    </span>
                    <Button
                      variant="ghost"
                      size="sm"
                      icon={Copy}
                      aria-label="Copy account ID"
                      title="Copy account ID"
                      disabled={!user?.id}
                      onClick={handleCopyAccountId}
                    />
                  </div>
                </SettingsRow>
              </SettingsGroup>

              <SettingsGroup title="Danger zone" tone="danger">
                <SettingsRow
                  title="Delete account"
                  description="Permanently removes your account, notes and projects. This cannot be undone."
                  stacked={deleteOpen}
                >
                  {deleteOpen ? (
                    <div ref={deleteConfirmRef} className="w-full space-y-2 lg:max-w-[440px]">
                      <label
                        htmlFor="settings-delete-confirm"
                        className="block text-[11px] font-medium text-muted"
                      >
                        Type <span className="font-semibold text-foreground">DELETE</span> to confirm
                      </label>
                      <div className="flex gap-2">
                        <input
                          id="settings-delete-confirm"
                          type="text"
                          value={deleteConfirmationText}
                          onChange={(event) => setDeleteConfirmationText(event.target.value)}
                          placeholder="DELETE"
                          autoComplete="off"
                          className={`${fieldClass} min-w-0 flex-1`}
                        />
                        <Button
                          variant="danger"
                          size="md"
                          loading={isDeletingAccount}
                          disabled={!user || deleteConfirmationText !== 'DELETE'}
                          onClick={handleDeleteAccount}
                        >
                          Delete
                        </Button>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setDeleteOpen(false)
                          setDeleteConfirmationText('')
                        }}
                        className="focus-ring rounded-md px-1 text-xs font-medium text-muted hover:text-foreground"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <Button
                      variant="secondary"
                      size="md"
                      className="text-danger"
                      disabled={!user}
                      onClick={openDeleteConfirm}
                    >
                      Delete account
                    </Button>
                  )}
                </SettingsRow>
              </SettingsGroup>
            </div>
          </SettingsPanel>

          {/* ─── Appearance ─── */}
          <SettingsPanel id="appearance" active={activeSection === 'appearance'}>
            <SectionHeading
              icon={Palette}
              title="Appearance"
              description="Choose how MindViz Notes looks on this device."
            />
            <SettingsGroup title="Theme">
              <SettingsRow title="Theme" description="Applies to every view on this device.">
                <div className="w-full lg:w-[300px]">
                  <ThemeSelector />
                </div>
              </SettingsRow>
            </SettingsGroup>
          </SettingsPanel>

          {/* ─── Editor ─── */}
          <SettingsPanel id="editor" active={activeSection === 'editor'}>
            <SectionHeading
              icon={PenLine}
              title="Editor"
              description="Writing assistance while you type."
            />
            <SettingsGroup title="Writing">
              <SettingsRow
                title="Grammar & spelling check"
                description="Shows suggestions while you write. Runs entirely on your device (English only)."
              >
                <div className="flex lg:justify-end">
                  <Toggle
                    label="Grammar and spelling check"
                    checked={grammarCheckEnabled}
                    onClick={handleToggleGrammarCheck}
                  />
                </div>
              </SettingsRow>
            </SettingsGroup>
          </SettingsPanel>

          {/* ─── Learning ─── */}
          <SettingsPanel id="learning" active={activeSection === 'learning'}>
            <SectionHeading
              icon={GraduationCap}
              title="Learning"
              description="Flashcards, streaks and daily study goals."
            />

            <div className="mb-6 grid grid-cols-3 gap-2">
              <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-3">
                <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
                  Level
                </p>
                <p className="mt-1 text-lg font-semibold leading-tight tabular-nums text-foreground">
                  {learnStats?.level ?? '—'}
                </p>
                <p className="truncate text-[11px] tabular-nums text-muted">
                  {learnStats ? `${learnStats.xp.toLocaleString()} XP` : 'No sessions yet'}
                </p>
              </div>
              <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-3">
                <p className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
                  <Flame size={11} aria-hidden /> Streak
                </p>
                <p className="mt-1 text-lg font-semibold leading-tight tabular-nums text-foreground">
                  {learnStats?.streak ?? 0}
                </p>
                <p className="truncate text-[11px] text-muted">
                  day{learnStats?.streak === 1 ? '' : 's'} in a row
                </p>
              </div>
              <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-3">
                <p className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
                  <Zap size={11} aria-hidden /> Today
                </p>
                <p className="mt-1 text-lg font-semibold leading-tight tabular-nums text-foreground">
                  {learnStats?.dailyCardsReviewed ?? 0}
                </p>
                <p className="truncate text-[11px] text-muted">
                  of {learnStats?.dailyGoal ?? 20} cards
                  {learnStats?.dailyGoalMet ? ' · met' : ''}
                </p>
              </div>
            </div>

            <div className="space-y-6">
              <SettingsGroup title="Study">
                <SettingsRow
                  title="Daily goal"
                  description="Cards to review each day before the goal bonus applies."
                >
                  <select
                    value={learnDailyGoal}
                    disabled={isSavingLearnPrefs}
                    onChange={(event) => {
                      const next = Number(event.target.value)
                      setLearnDailyGoal(next)
                      void saveLearnPreferences({ dailyGoal: next })
                    }}
                    className="glass-input h-9 w-[132px] px-2.5 text-[13px] font-medium disabled:cursor-not-allowed disabled:opacity-50"
                    aria-label="Daily study goal"
                  >
                    {[10, 20, 30, 50, 100].map((goal) => (
                      <option key={goal} value={goal}>
                        {goal} cards
                      </option>
                    ))}
                  </select>
                </SettingsRow>

                <SettingsRow
                  title="Streak reminder"
                  description="Show a reminder when your daily streak is at risk."
                >
                  <div className="flex lg:justify-end">
                    <Toggle
                      label="Streak reminder"
                      checked={learnStreakReminder}
                      disabled={isSavingLearnPrefs}
                      onClick={() => {
                        const next = !learnStreakReminder
                        setLearnStreakReminder(next)
                        void saveLearnPreferences({ streakReminder: next })
                      }}
                    />
                  </div>
                </SettingsRow>
              </SettingsGroup>

              {onOpenLearn && (
                <SettingsGroup title="Learn">
                  <SettingsRow
                    title="Open Learn"
                    description="Study your decks and track progress."
                  >
                    <Button variant="secondary" size="md" onClick={onOpenLearn}>
                      Open Learn
                    </Button>
                  </SettingsRow>
                </SettingsGroup>
              )}
            </div>
          </SettingsPanel>

          {/* ─── Startup ─── */}
          <SettingsPanel id="startup" active={activeSection === 'startup'}>
            <SectionHeading
              icon={Rocket}
              title="Startup"
              description="What you see when the app launches."
            />
            <SettingsGroup title="Launch">
              <SettingsRow
                title="Open Home on launch"
                description="Shows your daily briefing with recent notes, tasks and quick capture when the app starts. You can always reopen it from Home in the sidebar."
              >
                <div className="flex lg:justify-end">
                  <Toggle
                    label="Open Home on launch"
                    checked={welcomeOnStartup}
                    onClick={handleToggleWelcomeOnStartup}
                  />
                </div>
              </SettingsRow>
            </SettingsGroup>
          </SettingsPanel>
        </div>
      </div>

      <ModalFooter className="flex items-center justify-end">
        <Button variant="primary" size="md" onClick={onClose}>
          Done
        </Button>
      </ModalFooter>
    </BaseModal>
  )
}
