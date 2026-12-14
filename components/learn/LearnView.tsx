'use client'

import { useEffect, useMemo, useState } from 'react'
import {
  BookOpen,
  LayoutDashboard,
  Plus,
  Settings2,
  TrendingUp,
} from 'lucide-react'
import BaseModal, {
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
} from '@/components/BaseModal'
import { Button } from '@/components/ui/Button'
import SectionTabs from '@/components/shell/SectionTabs'
import { useToast } from '@/components/ToastProvider'
import { deleteDeck, updateDeck } from '@/lib/learn/decks'
import { useLearning } from '@/lib/learn/context'
import type { Deck } from '@/lib/learn/types'
import { describeLearnError } from '@/lib/learn/db'
import { DECK_COLORS, cn, resolveDeckColor } from '@/lib/learn/utils'
import { DecksView } from './DecksView'
import { DeckEditor } from './DeckEditor'
import { LearnDashboard } from './LearnDashboard'
import { LearnProgress } from './LearnProgress'
import { LearnSettings } from './LearnSettings'
import { StudySession } from './StudySession'

const TABS: Array<{
  id: 'dashboard' | 'decks' | 'progress' | 'settings'
  label: string
  icon: typeof LayoutDashboard
}> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'decks', label: 'Decks', icon: BookOpen },
  { id: 'progress', label: 'Progress', icon: TrendingUp },
  { id: 'settings', label: 'Settings', icon: Settings2 },
]

export default function LearnView({
  onOpenAppSettings,
}: {
  onOpenAppSettings: () => void
}) {
  return <LearnShell onOpenAppSettings={onOpenAppSettings} />
}

function LearnShell({
  onOpenAppSettings,
}: {
  onOpenAppSettings: () => void
}) {
  const {
    stats,
    decks,
    refreshDecks,
    isLoadingStats,
    isLoadingDecks,
    screen,
    setScreen,
    requestCreateDeck,
  } = useLearning()
  const toast = useToast()
  const [pendingDeleteDeck, setPendingDeleteDeck] = useState<string | null>(
    null
  )
  const [editingDeck, setEditingDeck] = useState<Deck | null>(null)
  const [deletingDeck, setDeletingDeck] = useState(false)

  // A deck can disappear while it is open (deleted from Chat or another
  // device). Fall back to the deck list instead of showing "Deck not found".
  useEffect(() => {
    if (isLoadingDecks) return
    if (screen.kind !== 'deck' && screen.kind !== 'study') return
    if (decks.some((deck) => deck.id === screen.deckId)) return
    setScreen({ kind: 'decks' })
    toast.push({
      title: 'Deck unavailable',
      description: 'That deck was deleted or is no longer available.',
      variant: 'warning',
    })
  }, [decks, isLoadingDecks, screen, setScreen, toast])

  const activeTab =
    screen.kind === 'deck' || screen.kind === 'study' ? 'decks' : screen.kind

  const pendingDeck = useMemo(
    () =>
      pendingDeleteDeck
        ? decks.find((deck) => deck.id === pendingDeleteDeck)
        : undefined,
    [decks, pendingDeleteDeck]
  )

  async function handleDeleteDeck() {
    if (!pendingDeck || deletingDeck) return
    setDeletingDeck(true)
    try {
      await deleteDeck(pendingDeck.id)
      await refreshDecks()
      toast.push({
        title: 'Deck deleted',
        description: pendingDeck.title,
        variant: 'success',
      })
      setPendingDeleteDeck(null)
      if (
        (screen.kind === 'deck' || screen.kind === 'study') &&
        screen.deckId === pendingDeck.id
      ) {
        setScreen({ kind: 'decks' })
      }
    } catch (error) {
      toast.push({
        title: 'Could not delete deck',
        description: describeLearnError(error),
        variant: 'error',
      })
    } finally {
      setDeletingDeck(false)
    }
  }

  return (
    <>
      <div className="h-full min-h-0 overflow-y-auto scroll-thin">
        <div className="mx-auto w-full max-w-7xl px-4 pb-8 pt-4 sm:px-6 sm:pt-5 lg:px-8 lg:pb-12">
            <header className="mb-4 animate-rise-in">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <h1 className="font-display text-[26px] font-semibold tracking-[-0.02em] text-foreground sm:text-[30px]">
                    Learn
                  </h1>
                  <p className="mt-1.5 text-sm leading-6 text-muted">
                    {stats
                      ? `${stats.dailyCardsReviewed} of ${stats.dailyGoal} cards today · ${stats.streak}-day streak · Level ${stats.level} · ${stats.xp.toLocaleString()} XP`
                      : isLoadingStats || isLoadingDecks
                        ? 'Loading your progress…'
                        : 'Turn notes into flashcards and review them over time.'}
                  </p>
                </div>

                {screen.kind !== 'study' ? (
                  <div className="flex shrink-0 items-center gap-2">
                    <Button
                      type="button"
                      variant="primary"
                      size="md"
                      icon={Plus}
                      onClick={requestCreateDeck}
                    >
                      New deck
                    </Button>
                  </div>
                ) : null}
              </div>
            </header>

            <SectionTabs
              label="Learn sections"
              items={TABS}
              value={activeTab}
              onChange={(tabId) => {
                if (tabId === 'dashboard') setScreen({ kind: 'dashboard' })
                else if (tabId === 'decks') setScreen({ kind: 'decks' })
                else if (tabId === 'progress') setScreen({ kind: 'progress' })
                else setScreen({ kind: 'settings' })
              }}
              className="mb-5"
            />

            {screen.kind === 'dashboard' && (
              <LearnDashboard
                onOpenDecks={() => setScreen({ kind: 'decks' })}
                onOpenDeck={(deckId) => setScreen({ kind: 'deck', deckId })}
                onStartStudy={(deckId) => setScreen({ kind: 'study', deckId })}
                onCreateDeck={requestCreateDeck}
                onDeleteDeck={(deckId) => setPendingDeleteDeck(deckId)}
                onEditDeck={(deck) => setEditingDeck(deck)}
                onOpenProgress={() => setScreen({ kind: 'progress' })}
                onOpenSettings={() => setScreen({ kind: 'settings' })}
              />
            )}

            {screen.kind === 'decks' && (
              <DecksView
                onOpenDeck={(deckId) => setScreen({ kind: 'deck', deckId })}
                onStartStudy={(deckId) => setScreen({ kind: 'study', deckId })}
                onEditDeck={(deck) => setEditingDeck(deck)}
              />
            )}

            {screen.kind === 'deck' && (
              <DeckEditor
                deckId={screen.deckId}
                onBack={() => setScreen({ kind: 'decks' })}
                onStartStudy={() =>
                  setScreen({ kind: 'study', deckId: screen.deckId })
                }
              />
            )}

            {screen.kind === 'study' && (
              <StudySession
                key={`${screen.deckId}:${screen.mode ?? 'picker'}`}
                deckId={screen.deckId}
                initialMode={screen.mode ?? null}
                onBackToDeck={() =>
                  setScreen({ kind: 'deck', deckId: screen.deckId })
                }
              />
            )}

            {screen.kind === 'progress' && <LearnProgress />}

            {screen.kind === 'settings' && (
              <LearnSettings onOpenAppSettings={onOpenAppSettings} />
            )}
          </div>
        </div>

      {editingDeck && (
        <EditDeckModal
          key={editingDeck.id}
          deck={editingDeck}
          onClose={() => setEditingDeck(null)}
          onSaved={async () => {
            await refreshDecks()
            setEditingDeck(null)
          }}
        />
      )}

      <BaseModal
        isOpen={pendingDeleteDeck !== null}
        onClose={() => setPendingDeleteDeck(null)}
        size="sm"
        animation="zoom"
        ariaLabel="Delete deck"
      >
        <ModalHeader
          onClose={() => setPendingDeleteDeck(null)}
          closeAriaLabel="Close delete deck"
        >
          <ModalTitle>Delete deck?</ModalTitle>
        </ModalHeader>
        <ModalBody>
          <p className="text-sm leading-6 text-muted">
            <span className="font-semibold text-foreground">
              {pendingDeck?.title}
            </span>{' '}
            and all of its cards will be permanently deleted. This cannot be
            undone.
          </p>
        </ModalBody>
        <ModalFooter>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setPendingDeleteDeck(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="danger"
              size="sm"
              loading={deletingDeck}
              onClick={() => void handleDeleteDeck()}
            >
              Delete deck
            </Button>
          </div>
        </ModalFooter>
      </BaseModal>
    </>
  )
}

function EditDeckModal({
  deck,
  onClose,
  onSaved,
}: {
  deck: Deck
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const toast = useToast()
  const [title, setTitle] = useState(deck.title)
  const [description, setDescription] = useState(deck.description ?? '')
  const [color, setColor] = useState(resolveDeckColor(deck.color).value)
  const [saving, setSaving] = useState(false)

  async function handleSave(event: React.FormEvent) {
    event.preventDefault()
    if (!title.trim() || saving) return
    setSaving(true)
    try {
      await updateDeck(deck.id, {
        title: title.trim(),
        description: description.trim() || null,
        color,
      })
      toast.push({ title: 'Deck updated', variant: 'success' })
      await onSaved()
    } catch (error) {
      toast.push({
        title: 'Could not update deck',
        description: describeLearnError(error),
        variant: 'error',
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <BaseModal
      isOpen
      onClose={onClose}
      size="md"
      animation="zoom"
      ariaLabel="Edit deck"
    >
      <ModalHeader onClose={onClose} closeAriaLabel="Close edit deck">
        <div>
          <ModalTitle>Edit deck</ModalTitle>
          <p className="mt-1 text-sm text-muted">
            Update the title, description or accent colour.
          </p>
        </div>
      </ModalHeader>
      <form onSubmit={handleSave}>
        <ModalBody className="space-y-4">
          <label className="block">
            <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
              Title
            </span>
            <input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              className="glass-input h-10 w-full px-3.5 text-sm"
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
              Description
            </span>
            <textarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              rows={3}
              className="glass-input w-full resize-y px-3.5 py-2.5 text-sm leading-6"
            />
          </label>
          <div>
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
              Color
            </p>
            <div className="flex flex-wrap gap-2.5">
              {DECK_COLORS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setColor(option.value)}
                  aria-label={option.label}
                  aria-pressed={color === option.value}
                  className={cn(
                    'deck-color-swatch flex h-10 w-10 items-center justify-center rounded-full transition-transform sm:h-8 sm:w-8',
                    option.dot,
                    color === option.value
                      ? 'scale-110 ring-2 ring-accent ring-offset-2 ring-offset-[var(--surface-solid)]'
                      : 'hover:scale-105'
                  )}
                />
              ))}
            </div>
          </div>
        </ModalBody>
        <ModalFooter>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={onClose}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              loading={saving}
              disabled={!title.trim()}
            >
              Save deck
            </Button>
          </div>
        </ModalFooter>
      </form>
    </BaseModal>
  )
}
