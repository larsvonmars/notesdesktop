'use client'

import { useAuth } from '@/lib/auth-context'
import { useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useState, useRef, useCallback, useMemo, Suspense } from 'react'
import dynamic from 'next/dynamic'
import type { Note, NoteEditorHandle } from '@/components/NoteEditor'
// The editor pulls in all six note editors (rich text, drawing, mindmap,
// journal, data sheet, PDF annotations) plus grammar/PDF helpers — keep that
// graph out of the workspace first load and fetch it when a note is opened.
const NoteEditor = dynamic(() => import('@/components/NoteEditor'), {
  ssr: false,
  loading: () => null,
})
import HomeDashboard from '@/components/HomeDashboard'
import TasksView from '@/components/TasksView'
import type { PlannerSection } from '@/lib/planner/sections'
import FileExplorerModal from '@/components/FileExplorerModal'
import ProjectDashboard from '@/components/ProjectDashboard'
// The chat view brings the markdown renderer + tool cards; load it on demand.
const ChatView = dynamic(() => import('@/components/chat/ChatView'), {
  ssr: false,
  loading: () => null,
})
// Learn brings decks and study modes; load it on demand.
const LearnView = dynamic(() => import('@/components/learn/LearnView'), {
  ssr: false,
  loading: () => null,
})
import ArchivedProjectsModal from '@/components/ArchivedProjectsModal'
import NewProjectModal from '@/components/NewProjectModal'
import {
  FileText,
  PenTool,
  Network,
  BookOpen,
  Table2,
  FilePenLine,
  ChevronLeft,
  FileQuestion,
  Target,
  Lightbulb,
  Scale,
  LayoutGrid,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useIsMobile } from '@/lib/useIsMobile'
import type { NoteSummary, NoteType } from '@/lib/notes'
import { getOrderedNoteTypePresentations, type NoteTypeIconKey } from '@/lib/note-types'
import { MINDMAP_TEMPLATES, type MindmapTemplate } from '@/lib/mindmap-templates'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import BaseModal, { ModalHeader, ModalBody, ModalFooter, ModalTitle } from '@/components/BaseModal'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { useWorkspaceData } from '@/lib/workspace/useWorkspaceData'
import { LearningProvider, useLearning } from '@/lib/learn/context'
import { searchCards as searchLearnCards } from '@/lib/learn/cards'
import { useNoteActions } from '@/lib/workspace/useNoteActions'
import { useFolderActions } from '@/lib/workspace/useFolderActions'
import { useProjectActions } from '@/lib/workspace/useProjectActions'
import SidebarTree from '@/components/SidebarTree'
import WorkspaceSkeleton from '@/components/workspace/WorkspaceSkeleton'
import CommandPalette from '@/components/CommandPalette'
import OfflineStatusIndicator from '@/components/OfflineStatusIndicator'
import Navigator from '@/components/shell/Navigator'
import NoteListPane from '@/components/shell/NoteListPane'
import ChatLibraryPane from '@/components/shell/ChatLibraryPane'
import PlannerLibraryPane from '@/components/shell/PlannerLibraryPane'
import MobileTabBar from '@/components/shell/MobileTabBar'
import { useSignOut } from '@/components/auth/useSignOut'
import { readAuthTransition } from '@/lib/auth-transition'
import ShellBackground from '@/components/shell/ShellBackground'
import EmptyEditorPane from '@/components/shell/EmptyEditorPane'
import type {
  ChatSessionsSnapshot,
  NoteListDensity,
  NoteListSort,
  PlannerLibraryScope,
  PlannerLibrarySnapshot,
  PlannerScopeRequest,
} from '@/components/shell/types'
import { useNavHistory, type NavLocation } from '@/lib/navigation/nav-history'
import type { WorkspaceView } from '@/lib/workspace/types'
import { ALL_VIEW_NAVIGATION } from '@/lib/workspace/view-navigation'
import { subscribeToConflicts, subscribeToDataChanges } from '@/lib/offline/events'
import { shouldAdoptExternalNote } from '@/lib/workspace/noteRefresh'
import { installOfflineSync } from '@/lib/offline/sync'
import { useBackHandler } from '@/lib/mobile/useBackHandler'

type NoteCreationContext = {
  folderArg?: string | null
  projectArg?: string | null
}
import { useToast } from '@/components/ToastProvider'
import { getNote, searchNotes } from '@/lib/notes'
import { recordNoteOpened } from '@/lib/note-activity'
import {
  readNoteListPreferences,
  readSidebarCollapsedPreference,
  readWelcomeOnStartupPreference,
  saveNoteListPreferences,
  saveSidebarCollapsedPreference,
} from '@/lib/workspace/preferences'
import {
  buildSelectionDraft,
  buildSelectionPrompt,
  type SelectionAIActionId,
} from '@/lib/chat/selection-actions'
import type { ChatFocusContext } from '@/lib/chat/types'
import type { ChatToolTarget } from '@/components/chat/ChatToolCallCard'

const SettingsModal = dynamic(() => import('@/components/SettingsModal'), {
  ssr: false,
})

const KeyboardShortcutsHelp = dynamic(() => import('@/components/KeyboardShortcutsHelp'), {
  ssr: false,
})

const NOTE_TYPE_ICON_MAP: Record<NoteTypeIconKey, LucideIcon> = {
  'file-text': FileText,
  'pen-tool': PenTool,
  network: Network,
  'book-open': BookOpen,
  'table-2': Table2,
  'file-pen-line': FilePenLine,
}

function WorkspaceContent() {
  const { user, loading } = useAuth()
  const router = useRouter()
  const signOutWithTransition = useSignOut()
  const searchParams = useSearchParams()
  const toast = useToast()
  const {
    stats: learnStats,
    decks: learnDecks,
    screen: learnScreen,
    setScreen: setLearnScreen,
    requestCreateDeck: requestCreateLearnDeck,
    refreshDecks: refreshLearnDecks,
  } = useLearning()
  const isMobile = useIsMobile()
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null)
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null)
  /** Home's "unfiled" shortcut shows notes with neither folder nor project. */
  const [unfiledOnly, setUnfiledOnly] = useState(false)
  const [selectedNote, setSelectedNote] = useState<Note | null>(null)
  const selectedNoteRef = useRef<Note | null>(null)
  const noteEditorRef = useRef<NoteEditorHandle | null>(null)
  const [isCreatingNew, setIsCreatingNew] = useState(false)
  const isCreatingNewSaveRef = useRef(false)
  const [newNoteType, setNewNoteType] = useState<NoteType>('rich-text')
  const [pendingNoteContext, setPendingNoteContext] = useState<NoteCreationContext | null>(null)
  // Mindmap template picker state
  const [pendingMindmapTemplateContext, setPendingMindmapTemplateContext] = useState<NoteCreationContext | null>(null)
  const [selectedMindmapTemplateId, setSelectedMindmapTemplateId] = useState<string | undefined>(undefined)
  const suppressRealtimeRef = useRef(false)
  const isApplyingUrlRef = useRef(false)
  // Unsaved edits in the open editor — blocks adopting external note changes.
  const editorDirtyRef = useRef(false)
  const [editorRevision, setEditorRevision] = useState(0)

  // Retry queued writes when connectivity returns and surface conflicts that
  // need a human decision.
  useEffect(() => installOfflineSync(), [])

  useEffect(() => {
    return subscribeToConflicts((conflict) => {
      const title = (
        conflict.local?.title ??
        conflict.local?.name ??
        conflict.remote?.title ??
        conflict.remote?.name
      ) as string | undefined
      const displayTitle = title ? `"${title}"` : 'An item'
      toast.push({
        title: 'Sync conflict',
        description:
          displayTitle +
          ' was changed on another device. Your local version is kept — review it in the sync status.',
        duration: 10000,
      })
    })
  }, [toast])

  // Chat (and other clients) write straight to the note rows. Adopt those
  // changes into the open note as soon as the editor holds no unsaved edits, so
  // a later keystroke can never save a stale body over them.
  const handleEditorDirtyChange = useCallback((dirty: boolean) => {
    editorDirtyRef.current = dirty
  }, [])

  useEffect(() => {
    return subscribeToDataChanges((detail) => {
      if (detail?.table !== 'notes' || !detail.recordId) return
      if (selectedNoteRef.current?.id !== detail.recordId) return
      if (editorDirtyRef.current) return

      void getNote(detail.recordId)
        .then((fresh) => {
          if (!fresh) {
            // Deleted elsewhere (e.g. Chat) while it was the open note — drop the
            // ghost editor instead of letting the next save resurrect it. A dirty
            // buffer is left alone so its save fails loudly rather than silently
            // recreating the note.
            if (selectedNoteRef.current?.id === detail.recordId && !editorDirtyRef.current) {
              selectedNoteRef.current = null
              setSelectedNote(null)
            }
            return
          }
          if (!shouldAdoptExternalNote(selectedNoteRef.current, fresh, editorDirtyRef.current)) return
          selectedNoteRef.current = fresh
          setSelectedNote(fresh)
          setEditorRevision((previous) => previous + 1)
        })
        .catch((error) => {
          console.error('Could not refresh the open note:', error)
        })
    })
  }, [])

  // Server-derived workspace state (notes, folders, projects) plus realtime sync
  const {
    notes,
    setNotes,
    allNotes,
    setAllNotes,
    folders,
    setFolders,
    folderTree,
    setFolderTree,
    projects,
    setProjects,
    archivedProjects,
    setArchivedProjects,
    archivedProjectIds,
    isLoadingNotes,
    isLoadingFolders,
    isLoadingProjects,
    isLoadingAllNotes,
    filterOutArchivedContent,
    loadProjects,
    loadArchivedProjects,
    loadFolders,
    loadNotesInFolder,
    loadAllNotes,
  } = useWorkspaceData({
    userId: user?.id,
    selectedFolderId,
    suppressRealtimeRef,
  })

  // Projects state
  const [showArchiveModal, setShowArchiveModal] = useState(false)
  // The navigator is the single left surface. Collapsing hides it entirely;
  // nothing else competes for that space.
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    if (typeof window === 'undefined') return true
    const stored = readSidebarCollapsedPreference()
    if (stored !== null) return stored
    // Phones never show the desktop pane; tablets and desktops start with the
    // note list visible, because it now lives in the navigator.
    return window.innerWidth < 768
  })
  // Note list presentation preferences
  const [noteSort, setNoteSort] = useState<NoteListSort>(
    () => readNoteListPreferences().sort,
  )
  const [noteDensity, setNoteDensity] = useState<NoteListDensity>(
    () => readNoteListPreferences().density,
  )

  useEffect(() => {
    saveNoteListPreferences({ sort: noteSort, density: noteDensity })
  }, [noteSort, noteDensity])

  // Persist the user's pane choice. The initial default still depends on the
  // viewport, but a manual toggle is never overwritten by a resize.
  useEffect(() => {
    saveSidebarCollapsedPreference(sidebarCollapsed)
  }, [sidebarCollapsed])

  // Workspace view state
  const [activeView, setActiveView] = useState<WorkspaceView>('notes')
  // Chat handover from the editor: the focused note plus a one-shot prompt/draft.
  const [chatFocus, setChatFocus] = useState<ChatFocusContext | null>(null)
  const [chatInitialPrompt, setChatInitialPrompt] = useState<string | null>(null)
  const [chatInitialDraft, setChatInitialDraft] = useState<string | null>(null)
  /** Conversation history published by ChatView for the navigator's chat library. */
  const [chatSessions, setChatSessions] = useState<ChatSessionsSnapshot | null>(null)
  /** One-shot navigator → chat commands, consumed by ChatView. */
  const [chatOpenConversationId, setChatOpenConversationId] = useState<string | null>(null)
  const [chatDeleteConversationId, setChatDeleteConversationId] = useState<string | null>(null)
  /** Planner counts + active scope published by TasksView for the navigator. */
  const [plannerLibrary, setPlannerLibrary] = useState<PlannerLibrarySnapshot | null>(null)
  const [plannerScopeRequest, setPlannerScopeRequest] = useState<PlannerScopeRequest | null>(null)
  const [plannerRetrySignal, setPlannerRetrySignal] = useState(0)
  const plannerScopeNonceRef = useRef(0)
  const [workspaceNavOpen, setWorkspaceNavOpen] = useState(false)
  /**
   * Desktop navigator content: the note list (default) or the places tree used
   * to browse folders, projects and their management actions.
   */
  const [libraryMode, setLibraryMode] = useState<'notes' | 'places'>('notes')
  const mobileSwipeStartRef = useRef<{ x: number; y: number } | null>(null)
  const mobileSwipeModeRef = useRef<'open' | 'close' | null>(null)
  
  // Home view state
  const hasShownHomeOnStartupRef = useRef(false)
  const [showSettings, setShowSettings] = useState(false)
  /** One-shot signals into feature views, driven by Home and the palette. */
  const [chatNewSignal, setChatNewSignal] = useState(0)
  const [plannerNewTaskSignal, setPlannerNewTaskSignal] = useState(0)
  const [plannerNewEventSignal, setPlannerNewEventSignal] = useState(0)
  const [filesUploadSignal, setFilesUploadSignal] = useState(0)
  const [showShortcuts, setShowShortcuts] = useState(false)
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false)
  /** Chat stays mounted once opened so switching views never aborts a reply. */
  const [hasOpenedChat, setHasOpenedChat] = useState(false)

  // âŒ˜/Ctrl+K opens the palette — except inside the rich text editor, where the
  // same shortcut inserts a link.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const isToggle =
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === 'k'
      if (!isToggle) return

      const target = event.target as HTMLElement | null
      if (!commandPaletteOpen && target?.closest('[contenteditable="true"], [contenteditable=""]')) {
        return
      }

      event.preventDefault()
      event.stopPropagation()
      setCommandPaletteOpen((open) => !open)
    }

    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [commandPaletteOpen])



  const updateNavigationParams = useCallback((folderId: string | null, noteId: string | null) => {
    if (typeof window === 'undefined') return
    const url = new URL(window.location.href)
    if (folderId) {
      url.searchParams.set('folder', folderId)
    } else {
      url.searchParams.delete('folder')
    }
    if (noteId) {
      url.searchParams.set('note', noteId)
    } else {
      url.searchParams.delete('note')
    }
    window.history.replaceState(null, '', url.toString())
  }, [])

  const applyFolderSelection = useCallback(
    (
      folderId: string | null,
      options?: { projectId?: string | null; preserveDraftState?: boolean }
    ) => {
      setSelectedFolderId(folderId)

      if (!options?.preserveDraftState) {
        selectedNoteRef.current = null
        isCreatingNewSaveRef.current = false
        setSelectedNote(null)
        setIsCreatingNew(false)
      }

      if (options && Object.prototype.hasOwnProperty.call(options, 'projectId')) {
        setSelectedProjectId(options.projectId ?? null)
      } else if (folderId) {
        const folderRecord = folders.find((f) => f.id === folderId)
        setSelectedProjectId(folderRecord?.project_id ?? null)
      } else {
        setSelectedProjectId(null)
      }
    },
    [folders]
  )

  const activateExistingNote = useCallback((note: Note) => {
    selectedNoteRef.current = note
    isCreatingNewSaveRef.current = false
    setSelectedNote(note)
    setIsCreatingNew(false)
    if (user?.id) recordNoteOpened(user.id, note.id)
    applyFolderSelection(note.folder_id ?? null, {
      projectId: note.project_id ?? null,
      preserveDraftState: true,
    })
  }, [applyFolderSelection, user?.id])

  /**
   * Persist debounced editor edits before the selection moves. The editor's
   * save path resolves the target from `selectedNoteRef`, so the flush must
   * finish before the reference changes; otherwise the outgoing note's buffer
   * is written into the incoming note (or a deleted one is recreated).
   */
  const registerNoteEditor = useCallback((handle: NoteEditorHandle | null) => {
    noteEditorRef.current = handle
  }, [])

  const flushPendingEditorSave = useCallback(async () => {
    try {
      await noteEditorRef.current?.flushPendingSave()
    } catch (error) {
      console.error('Could not flush the open note before navigating:', error)
    }
  }, [])

  // ---- Navigation history (back / forward) -------------------------------
  // In-memory, browser-like trail over the four serialisable location fields.
  // The URL-sync effects above stay untouched; history only records explicit
  // user navigation so deep links and realtime updates never pollute it.
  const navHistory = useNavHistory(
    {
      view: activeView,
      folderId: selectedFolderId,
      projectId: selectedProjectId,
      noteId: null,
    },
    { maxEntries: 60 }
  )
  const navHistoryRef = useRef(navHistory)
  navHistoryRef.current = navHistory
  const isApplyingHistoryRef = useRef(false)

  const recordNav = useCallback((location: NavLocation) => {
    if (isApplyingHistoryRef.current) return
    navHistoryRef.current.push(location)
  }, [])

  const {
    handleSaveNote,
    handleDeleteNote,
    handleDuplicateNote,
    handleMoveNote,
    handleMoveNoteToProject,
    handleSidebarDeleteNote,
  } = useNoteActions({
    notes,
    selectedNote,
    selectedNoteRef,
    isCreatingNewSaveRef,
    suppressRealtimeRef,
    selectedFolderId,
    selectedProjectId,
    folders,
    projects,
    newNoteType,
    setNotes,
    setAllNotes,
    setSelectedNote,
    setIsCreatingNew,
    setSelectedProjectId,
    activateExistingNote,
    loadNotesInFolder,
    loadFolders,
    toast,
  })

  const {
    showCreateFolderModal,
    createFolderParentId,
    newFolderName,
    setNewFolderName,
    createFolderInputRef,
    handleCreateFolder,
    confirmCreateFolder,
    cancelCreateFolder,
    handleRenameFolder,
    handleDeleteFolder,
    handleMoveFolder,
    handleMoveFolderToProject,
  } = useFolderActions({
    folders,
    allNotes,
    selectedFolderId,
    loadFolders,
    loadNotesInFolder,
    loadAllNotes,
    applyFolderSelection,
    toast,
  })

  const {
    showNewProjectModal,
    setShowNewProjectModal,
    handleCreateProject,
    handleConfirmCreateProject,
    handleRenameProject,
    handleDeleteProject,
    handleUpdateProjectColor,
    handleArchiveProject,
    handleRestoreProject,
    handleDeleteArchivedProject,
  } = useProjectActions({
    projects,
    selectedProjectId,
    selectedNote,
    selectedFolderId,
    folders,
    notes: allNotes,
    activeView,
    setProjects,
    setArchivedProjects,
    setSelectedProjectId,
    applyFolderSelection,
    setActiveView,
    loadFolders,
    loadAllNotes,
    toast,
  })

  // ---- Refs for URL→state sync (break circular dependency) ----
  // These refs let the URL sync effect read the latest state/callbacks
  // without including them in its dependency array, preventing the
  // stale-noteParam flip-flop that occurs when useSearchParams doesn't
  // reflect the replaceState update on the same render cycle.
  const allNotesRef = useRef<NoteSummary[]>(allNotes)
  const notesRef = useRef<NoteSummary[]>(notes)
  const selectedNoteIdRef = useRef<string | undefined>(selectedNote?.id)
  const selectedFolderIdRef = useRef<string | null>(selectedFolderId)
  const selectedProjectIdRef = useRef<string | null>(selectedProjectId)
  const isCreatingNewRef = useRef(isCreatingNew)
  const activateExistingNoteRef = useRef(activateExistingNote)
  const applyFolderSelectionRef = useRef(applyFolderSelection)
  const updateNavigationParamsRef = useRef(updateNavigationParams)
  const urlSyncSucceededRef = useRef(false)

  // Keep refs in sync (updated every render, before effects run)
  allNotesRef.current = allNotes
  notesRef.current = notes
  selectedNoteIdRef.current = selectedNote?.id
  selectedFolderIdRef.current = selectedFolderId
  selectedProjectIdRef.current = selectedProjectId
  isCreatingNewRef.current = isCreatingNew
  activateExistingNoteRef.current = activateExistingNote
  applyFolderSelectionRef.current = applyFolderSelection
  updateNavigationParamsRef.current = updateNavigationParams

  /** Restore a location from the back/forward trail. */
  const applyNavLocation = useCallback(
    async (target: NavLocation) => {
      await flushPendingEditorSave()
      // History does not encode the transient unfiled filter.
      setUnfiledOnly(false)
      isApplyingHistoryRef.current = true
      try {
        setActiveView(target.view)
        setWorkspaceNavOpen(false)
        setSelectedProjectId(target.projectId)

        if (target.view === 'notes' && target.noteId) {
          const cached = allNotesRef.current.find((n) => n.id === target.noteId)
          const fullNote =
            cached && 'content' in cached && typeof (cached as Note).content === 'string'
              ? (cached as Note)
              : await getNote(target.noteId).catch(() => null)

          if (fullNote) {
            activateExistingNote(fullNote)
            return
          }
        }

        selectedNoteRef.current = null
        isCreatingNewSaveRef.current = false
        setSelectedNote(null)
        setIsCreatingNew(false)
        applyFolderSelection(target.folderId, {
          projectId: target.projectId,
          preserveDraftState: false,
        })
      } finally {
        isApplyingHistoryRef.current = false
      }
    },
    [activateExistingNote, applyFolderSelection, flushPendingEditorSave]
  )

  const goBack = useCallback(() => {
    const { state } = navHistoryRef.current
    const target = state.entries[state.index - 1]
    if (!target) return
    navHistoryRef.current.back()
    void applyNavLocation(target)
  }, [applyNavLocation])

  const goForward = useCallback(() => {
    const { state } = navHistoryRef.current
    const target = state.entries[state.index + 1]
    if (!target) return
    navHistoryRef.current.forward()
    void applyNavLocation(target)
  }, [applyNavLocation])

  /** Open a project dashboard (records a navigation entry). */
  const openProjectDashboard = useCallback(
    (projectId: string) => {
      setUnfiledOnly(false)
      setSelectedProjectId(projectId)
      setActiveView('projects')
      setWorkspaceNavOpen(false)
      recordNav({ view: 'projects', folderId: null, projectId, noteId: null })
    },
    [recordNav]
  )

  useEffect(() => {
    // While the sign-out cover is up, the hand-off hook owns the navigation.
    if (!loading && !user && readAuthTransition()?.kind !== 'sign-out') {
      router.push('/login')
    }
  }, [user, loading, router])

  const folderParam = searchParams.get('folder')
  const noteParam = searchParams.get('note')

  // URL → state sync: only re-runs when URL params actually change
  // (initial load, browser back/forward). Internal state changes no
  // longer trigger this effect, preventing the flip-flop loop.
  useEffect(() => {
    if (!user) return

    let cancelled = false
    urlSyncSucceededRef.current = false

    const syncStateFromUrl = async () => {
      isApplyingUrlRef.current = true

      try {
        if (isCreatingNewRef.current && !selectedNoteIdRef.current && noteParam) {
          return
        }

        if (noteParam) {
          const cachedRow =
            allNotesRef.current.find((n) => n.id === noteParam) ??
            notesRef.current.find((n) => n.id === noteParam) ??
            null

          let targetNote: Note | null =
            cachedRow && 'content' in cachedRow && typeof (cachedRow as Note).content === 'string'
              ? (cachedRow as Note)
              : null

          if (!targetNote) {
            try {
              targetNote = await getNote(noteParam)
            } catch {
              targetNote = null
            }
          }

          if (cancelled) return

          if (!targetNote) {
            updateNavigationParamsRef.current(folderParam ?? null, null)
            return
          }

          urlSyncSucceededRef.current = true

          if (
            selectedNoteIdRef.current !== targetNote.id ||
            selectedFolderIdRef.current !== (targetNote.folder_id ?? null) ||
            selectedProjectIdRef.current !== (targetNote.project_id ?? null) ||
            isCreatingNewRef.current
          ) {
            activateExistingNoteRef.current(targetNote)
          }

          return
        }

        urlSyncSucceededRef.current = true
        const targetFolderId = folderParam ?? null
        if (selectedFolderIdRef.current !== targetFolderId) {
          applyFolderSelectionRef.current(targetFolderId)
        }
      } finally {
        isApplyingUrlRef.current = false
      }
    }

    void syncStateFromUrl()

    return () => {
      cancelled = true
    }
  }, [user, folderParam, noteParam])

  // Fallback: if the initial URL sync failed to find the note (e.g.
  // allNotes hadn't loaded yet and getNote also failed), retry once
  // allNotes becomes available.
  useEffect(() => {
    if (!noteParam || urlSyncSucceededRef.current || allNotes.length === 0) return

    const row = allNotes.find((n) => n.id === noteParam)
    if (!row || selectedNoteIdRef.current === row.id) return

    urlSyncSucceededRef.current = true
    isApplyingUrlRef.current = true
    void getNote(row.id)
      .then((targetNote) => {
        if (targetNote) activateExistingNoteRef.current(targetNote)
      })
      .catch(() => {
        urlSyncSucceededRef.current = false
      })
      .finally(() => {
        isApplyingUrlRef.current = false
      })
  }, [allNotes, noteParam])

  useEffect(() => {
    if (isApplyingUrlRef.current) return
    const noteId = isCreatingNew ? null : selectedNote?.id ?? null
    updateNavigationParams(selectedFolderId, noteId)
  }, [selectedFolderId, selectedNote?.id, isCreatingNew, updateNavigationParams])

  // Open Home once when data is loaded (opt-out via settings)
  useEffect(() => {
    if (
      user &&
      !isLoadingFolders &&
      !isLoadingNotes &&
      !isLoadingProjects &&
      !isLoadingAllNotes &&
      !hasShownHomeOnStartupRef.current
    ) {
      hasShownHomeOnStartupRef.current = true
      // An explicit ?note= deep link is a deliberate destination; never bounce
      // it to Home just because "open Home on launch" is enabled.
      const openHome = readWelcomeOnStartupPreference() && !noteParam
      if (openHome) {
        setActiveView('welcome')
      }

      // Seed the back/forward trail with where the user actually landed, so the
      // first Back press doesn't fall back to a hardcoded Notes entry.
      const landingView: WorkspaceView = openHome ? 'welcome' : 'notes'
      navHistoryRef.current.reset({
        view: landingView,
        folderId: landingView === 'notes' ? selectedFolderIdRef.current : null,
        projectId: landingView === 'notes' ? selectedProjectIdRef.current : null,
        noteId: landingView === 'notes' ? selectedNoteIdRef.current ?? null : null,
      })
    }
  }, [user, isLoadingFolders, isLoadingNotes, isLoadingProjects, isLoadingAllNotes, noteParam])

  const closeWelcomeView = useCallback(() => {
    setActiveView('notes')
  }, [])

  const handleOpenUnfiled = useCallback(async () => {
    await flushPendingEditorSave()
    setUnfiledOnly(true)
    setActiveView('notes')
    setSelectedFolderId(null)
    setSelectedProjectId(null)
    selectedNoteRef.current = null
    isCreatingNewSaveRef.current = false
    setSelectedNote(null)
    setIsCreatingNew(false)
    setWorkspaceNavOpen(false)
    recordNav({ view: 'notes', folderId: null, projectId: null, noteId: null })
  }, [flushPendingEditorSave, recordNav])

  const openWelcomeView = useCallback(() => {
    setActiveView('welcome')
    recordNav({ view: 'welcome', folderId: null, projectId: null, noteId: null })
  }, [recordNav])

  // Lets Home's Planner shortcut deep-link straight into the task list while
  // the rail/sidebar keep landing on the planner overview.
  const [plannerStartSection, setPlannerStartSection] = useState<'overview' | 'tasks' | null>(null)
  const [plannerSection, setPlannerSection] = useState<PlannerSection>('overview')
  /** One-shot request to open a specific Planner section. */
  const [plannerSectionRequest, setPlannerSectionRequest] = useState<PlannerSection | null>(null)
  /** One-shot planner focus request coming from a Chat tool result. */
  const [plannerFocusRequest, setPlannerFocusRequest] = useState<{ taskId: string } | null>(null)
  const [plannerFocusEventRequest, setPlannerFocusEventRequest] = useState<{
    eventId: string
  } | null>(null)

  const openTasksView = useCallback(() => {
    // Rail/sidebar/palette entry: no section override, so the planner restores
    // the section the user was last in.
    setPlannerStartSection(null)
    setActiveView('tasks')
    recordNav({ view: 'tasks', folderId: null, projectId: null, noteId: null })
  }, [recordNav])

  const openPlannerSection = useCallback((section: PlannerSection) => {
    setPlannerStartSection(null)
    setPlannerSectionRequest(section)
    setActiveView('tasks')
    recordNav({ view: 'tasks', folderId: null, projectId: null, noteId: null })
  }, [recordNav])

  const openFilesView = useCallback(async () => {
    await flushPendingEditorSave()
    setActiveView('files')
    setWorkspaceNavOpen(false)
    recordNav({ view: 'files', folderId: null, projectId: null, noteId: null })
  }, [flushPendingEditorSave, recordNav])

  const handleNewChat = useCallback(() => {
    setActiveView('chat')
    setChatNewSignal((value) => value + 1)
    recordNav({ view: 'chat', folderId: null, projectId: null, noteId: null })
  }, [recordNav])

  // ── Navigator libraries ─────────────────────────────────────────────
  // Chat and Planner keep their state in their own views; the navigator only
  // renders it and sends one-shot requests back. No second data source.
  const handleSelectChatConversation = useCallback((id: string) => {
    setChatOpenConversationId(id)
    setWorkspaceNavOpen(false)
  }, [])

  const handleDeleteChatConversation = useCallback((id: string) => {
    setChatDeleteConversationId(id)
  }, [])

  const clearChatOpenConversation = useCallback(() => setChatOpenConversationId(null), [])
  const clearChatDeleteConversation = useCallback(() => setChatDeleteConversationId(null), [])
  const clearPlannerScopeRequest = useCallback(() => setPlannerScopeRequest(null), [])

  /** Ground the conversation in a note picked from the chat library. */
  const handleUseChatContext = useCallback((note: NoteSummary) => {
    setChatFocus({
      noteId: note.id,
      noteTitle: note.title?.trim() ? note.title : 'Untitled',
      noteType: note.note_type,
    })
    setWorkspaceNavOpen(false)
  }, [])

  const handleOpenChatLibrary = useCallback(() => {
    if (isMobile) {
      setWorkspaceNavOpen(true)
      return
    }
    setSidebarCollapsed(false)
  }, [isMobile])

  const handleSelectPlannerScope = useCallback((scope: PlannerLibraryScope) => {
    plannerScopeNonceRef.current += 1
    setPlannerScopeRequest({ scope, nonce: plannerScopeNonceRef.current })
    setWorkspaceNavOpen(false)
  }, [])

  const handleRetryPlanner = useCallback(() => {
    setPlannerRetrySignal((value) => value + 1)
  }, [])

  const handleNewPlannerTask = useCallback(() => {
    setPlannerStartSection(null)
    setActiveView('tasks')
    setPlannerNewTaskSignal((value) => value + 1)
    recordNav({ view: 'tasks', folderId: null, projectId: null, noteId: null })
  }, [recordNav])

  const handleNewPlannerEvent = useCallback(() => {
    setPlannerStartSection(null)
    setActiveView('tasks')
    setPlannerNewEventSignal((value) => value + 1)
    recordNav({ view: 'tasks', folderId: null, projectId: null, noteId: null })
  }, [recordNav])

  const handleUploadFile = useCallback(() => {
    setActiveView('files')
    setFilesUploadSignal((value) => value + 1)
    recordNav({ view: 'files', folderId: null, projectId: null, noteId: null })
  }, [recordNav])

  // A deep-link start section is one-shot: leaving the planner must not make
  // the next visit reopen the Tasks section.
  useEffect(() => {
    if (activeView !== 'tasks') setPlannerStartSection(null)
  }, [activeView])

  /** Full-text note search for the command palette (stable identity). */
  const searchNoteContent = useCallback(
    async (query: string) => {
      const results = await searchNotes(query, { limit: 20 })
      // Archived-project content is hidden everywhere else in the workspace.
      return results.filter(
        (note) => !note.project_id || !archivedProjectIds.has(note.project_id),
      )
    },
    [archivedProjectIds]
  )

  const searchLearnCardContent = useCallback((query: string) => searchLearnCards(query), [])

  const switchWorkspaceView = useCallback(
    (view: WorkspaceView) => {
      // Ordinary navigation keeps the planner's last section (persisted by the
      // view); only Home's explicit "Open planner" deep link passes a request.
      if (view !== 'tasks') setPlannerStartSection(null)
      setActiveView(view)
      setWorkspaceNavOpen(false)
      recordNav({
        view,
        folderId: view === 'notes' ? selectedFolderIdRef.current : null,
        projectId: view === 'notes' ? selectedProjectIdRef.current : null,
        noteId: view === 'notes' ? selectedNoteIdRef.current ?? null : null,
      })
    },
    [recordNav]
  )

  /** Selection actions: open chat pre-loaded with the focused note and a prompt. */
  const handleAskAIFromSelection = useCallback(
    (actionId: SelectionAIActionId, selectionText: string) => {
      const selection = selectionText.trim()
      if (!selection) return

      const noteTitle = selectedNote?.title ?? null
      setChatFocus(
        selectedNote
          ? { noteId: selectedNote.id, noteTitle, noteType: selectedNote.note_type }
          : null,
      )

      if (actionId === 'ask') {
        setChatInitialDraft(buildSelectionDraft(selection, noteTitle))
        setChatInitialPrompt(null)
      } else {
        setChatInitialPrompt(buildSelectionPrompt(actionId, selection, noteTitle))
        setChatInitialDraft(null)
      }

      switchWorkspaceView('chat')
    },
    [selectedNote, switchWorkspaceView],
  )

  const clearChatInitialPrompt = useCallback(() => setChatInitialPrompt(null), [])
  const clearChatInitialDraft = useCallback(() => setChatInitialDraft(null), [])
  const clearChatFocus = useCallback(() => setChatFocus(null), [])

  useEffect(() => {
    if (activeView === 'chat') setHasOpenedChat(true)
  }, [activeView])

  // The planner unmounts and reloads on every visit, so a stale snapshot would
  // flash old counts. Drop it when leaving; the next visit starts from a
  // skeleton until TasksView publishes fresh data.
  useEffect(() => {
    if (activeView !== 'tasks') setPlannerLibrary(null)
  }, [activeView])

  // Learn's "streak reminder" setting finally has a visible effect: once a day,
  // late in the day, remind the user when their streak is at risk. The effect
  // re-runs on a timer so leaving the app open still produces the reminder.
  const [reminderTick, setReminderTick] = useState(0)
  useEffect(() => {
    const timer = window.setInterval(() => setReminderTick((tick) => tick + 1), 10 * 60 * 1000)
    return () => window.clearInterval(timer)
  }, [])
  useEffect(() => {
    const stats = learnStats
    if (!stats || !stats.streakReminderEnabled || stats.dailyGoalMet || stats.streak <= 0) return
    const now = new Date()
    if (now.getHours() < 17) return
    const storageKey = 'notesdesktop:learn-streak-reminder-shown'
    const today = now.toDateString()
    try {
      if (window.localStorage.getItem(storageKey) === today) return
      window.localStorage.setItem(storageKey, today)
    } catch {
      return
    }
    toast.push({
      title: 'Keep your streak alive',
      description: `You reviewed ${stats.dailyCardsReviewed} of ${stats.dailyGoal} cards today.`,
      duration: 8000,
      action: {
        label: 'Open Learn',
        onClick: () => {
          setActiveView('learn')
          setLearnScreen({ kind: 'dashboard' })
        },
      },
    })
  }, [learnStats, reminderTick, toast, setLearnScreen])

  const beginOpenSwipe = useCallback((clientX: number, clientY: number) => {
    if (!isMobile || workspaceNavOpen) return
    // Only treat swipes starting from the left edge as an intent to open nav.
    if (clientX > 28) return
    mobileSwipeModeRef.current = 'open'
    mobileSwipeStartRef.current = { x: clientX, y: clientY }
  }, [isMobile, workspaceNavOpen])

  const endOpenSwipe = useCallback((clientX: number, clientY: number) => {
    if (mobileSwipeModeRef.current !== 'open' || !mobileSwipeStartRef.current) {
      mobileSwipeModeRef.current = null
      mobileSwipeStartRef.current = null
      return
    }

    const dx = clientX - mobileSwipeStartRef.current.x
    const dy = Math.abs(clientY - mobileSwipeStartRef.current.y)
    if (dx > 72 && dy < 80) {
      setWorkspaceNavOpen(true)
    }

    mobileSwipeModeRef.current = null
    mobileSwipeStartRef.current = null
  }, [])

  const beginCloseSwipe = useCallback((clientX: number, clientY: number) => {
    if (!isMobile || !workspaceNavOpen) return
    mobileSwipeModeRef.current = 'close'
    mobileSwipeStartRef.current = { x: clientX, y: clientY }
  }, [isMobile, workspaceNavOpen])

  const endCloseSwipe = useCallback((clientX: number, clientY: number) => {
    if (mobileSwipeModeRef.current !== 'close' || !mobileSwipeStartRef.current) {
      mobileSwipeModeRef.current = null
      mobileSwipeStartRef.current = null
      return
    }

    const dx = clientX - mobileSwipeStartRef.current.x
    const dy = Math.abs(clientY - mobileSwipeStartRef.current.y)
    if (dx < -56 && dy < 80) {
      setWorkspaceNavOpen(false)
    }

    mobileSwipeModeRef.current = null
    mobileSwipeStartRef.current = null
  }, [])

  useEffect(() => {
    setWorkspaceNavOpen(false)
  }, [activeView])

  useEffect(() => {
    if (!selectedFolderId) return
    const folderRecord = folders.find((f) => f.id === selectedFolderId)
    const projectRef = folderRecord?.project_id ?? null
    if (projectRef !== selectedProjectId) {
      setSelectedProjectId(projectRef)
    }
  }, [folders, selectedFolderId, selectedProjectId])

  useEffect(() => {
    if (!pendingNoteContext) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setPendingNoteContext(null)
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [pendingNoteContext])

  const startNewNote = async (type: NoteType, context: NoteCreationContext = {}) => {
    // Persist the outgoing note before its draft context is replaced.
    await flushPendingEditorSave()
    setPendingNoteContext(null)
    // Creating a note is navigation: the editor only exists in the Notes view,
    // so opening it from Home/Chat/Files/Planner must land there instead of
    // producing an invisible draft.
    setActiveView('notes')
    const { folderArg, projectArg } = context
    const targetFolderId = folderArg !== undefined ? folderArg : selectedFolderId

    if (folderArg !== undefined) {
      const options = projectArg !== undefined
        ? { projectId: projectArg, preserveDraftState: true }
        : { preserveDraftState: true }
      applyFolderSelection(folderArg, options)
    } else if (projectArg !== undefined) {
      setSelectedProjectId(projectArg)
    }

    selectedNoteRef.current = null
    isCreatingNewSaveRef.current = true
    setSelectedNote(null)
    setIsCreatingNew(true)
    setNewNoteType(type)
    updateNavigationParams(targetFolderId ?? null, null)
    recordNav({
      view: 'notes',
      folderId: targetFolderId ?? null,
      projectId: projectArg !== undefined ? projectArg ?? null : selectedProjectId,
      noteId: null,
    })
  }

  const handleNewNote = (
    noteType?: NoteType,
    folderId?: string | null,
    projectId?: string | null
  ) => {
    const context: NoteCreationContext = {}
    if (folderId !== undefined) {
      context.folderArg = folderId
    }
    if (projectId !== undefined) {
      context.projectArg = projectId
    }

    if (!noteType) {
      setPendingNoteContext(context)
      return
    }

    void startNewNote(noteType, context)
  }

  const handleSelectNoteType = (type: NoteType) => {
    const context = pendingNoteContext ?? {}
    setPendingNoteContext(null)

    // For mindmaps, show the template picker instead of jumping straight to the editor
    if (type === 'mindmap') {
      setPendingMindmapTemplateContext(context)
      return
    }

    void startNewNote(type, context)
  }

  const handleSelectMindmapTemplate = (templateId: string) => {
    const context = pendingMindmapTemplateContext ?? {}
    setPendingMindmapTemplateContext(null)
    setSelectedMindmapTemplateId(templateId)
    void startNewNote('mindmap', context)
  }

  const handleCancelMindmapTemplatePicker = () => {
    // Go back to the note type picker
    const context = pendingMindmapTemplateContext
    setPendingMindmapTemplateContext(null)
    if (context) {
      setPendingNoteContext(context)
    }
  }

  const handleCancelNoteTypePrompt = () => {
    setPendingNoteContext(null)
  }

  const recordNoteNavigation = useCallback((note: Note) => {
    recordNav({
      view: 'notes',
      folderId: note.folder_id ?? null,
      projectId: note.project_id ?? null,
      noteId: note.id,
    })
  }, [recordNav])

  const handleSelectNote = async (note: NoteSummary) => {
    if (selectedNoteRef.current?.id !== note.id) {
      await flushPendingEditorSave()
    }
    if (note.folder_id || note.project_id) setUnfiledOnly(false)

    if ('content' in note && typeof (note as Note).content === 'string') {
      activateExistingNote(note as Note)
      recordNoteNavigation(note as Note)
      return
    }

    try {
      const fullNote = await getNote(note.id)
      if (fullNote) {
        activateExistingNote(fullNote)
        recordNoteNavigation(fullNote)
      } else {
        toast.push({ title: 'Note not found', description: 'This note could not be loaded.' })
      }
    } catch (error) {
      console.error('Failed to open note:', error)
      toast.push({ title: 'Open failed', description: 'Could not load the note. Check your connection.' })
    }
  }

  const handleSelectFolder = async (folderId: string | null) => {
    await flushPendingEditorSave()
    setUnfiledOnly(false)
    if (activeView !== 'notes') setActiveView('notes')
    setWorkspaceNavOpen(false)
    applyFolderSelection(folderId)
    const folderRecord = folders.find((f) => f.id === folderId)
    recordNav({
      view: 'notes',
      folderId,
      projectId: folderId ? folderRecord?.project_id ?? null : null,
      noteId: null,
    })
  }

  /** Select a project as the note-list scope (stay inside Notes). */
  const handleSelectProject = useCallback(
    async (projectId: string) => {
      await flushPendingEditorSave()
      setUnfiledOnly(false)
      setActiveView('notes')
      setWorkspaceNavOpen(false)
      selectedNoteRef.current = null
      isCreatingNewSaveRef.current = false
      setSelectedNote(null)
      setIsCreatingNew(false)
      setSelectedFolderId(null)
      setSelectedProjectId(projectId)
      recordNav({ view: 'notes', folderId: null, projectId, noteId: null })
    },
    [flushPendingEditorSave, recordNav],
  )

  /** Restore the workspace-wide "All notes" scope. */
  const handleSelectAllNotes = useCallback(async () => {
    await flushPendingEditorSave()
    setUnfiledOnly(false)
    setActiveView('notes')
    setWorkspaceNavOpen(false)
    selectedNoteRef.current = null
    isCreatingNewSaveRef.current = false
    setSelectedNote(null)
    setIsCreatingNew(false)
    setSelectedFolderId(null)
    setSelectedProjectId(null)
    recordNav({ view: 'notes', folderId: null, projectId: null, noteId: null })
  }, [flushPendingEditorSave, recordNav])

  /** Discard the open buffer (the editor already confirmed this path). */
  const openPlannerTask = useCallback((taskId: string) => {
    setPlannerStartSection('tasks')
    setPlannerFocusRequest({ taskId })
    setActiveView('tasks')
  }, [])

  const handleOpenChatToolTarget = useCallback(
    (target: ChatToolTarget) => {
      if (target.kind === 'note') {
        setActiveView('notes')
        void handleSelectNote({ id: target.id } as NoteSummary)
        return
      }
      if (target.kind === 'task') {
        openPlannerTask(target.id)
        recordNav({ view: 'tasks', folderId: null, projectId: null, noteId: null })
        return
      }
      if (target.kind === 'event') {
        setPlannerFocusEventRequest({ eventId: target.id })
        setActiveView('tasks')
        recordNav({ view: 'tasks', folderId: null, projectId: null, noteId: null })
        return
      }
      setActiveView('learn')
      setLearnScreen({ kind: 'deck', deckId: target.id })
      recordNav({ view: 'learn', folderId: null, projectId: null, noteId: null })
    },
    [handleSelectNote, openPlannerTask, recordNav]
  )

  const handleCancel = () => {
    isCreatingNewSaveRef.current = false
    selectedNoteRef.current = null
    setIsCreatingNew(false)
    setSelectedNote(null)
  }

  /**
   * Leave the editor for the note list while keeping edits. Used by the compact
   * top bar and the mobile Notes tab, where backing out is navigation rather
   * than an explicit discard.
   */
  const handleCloseEditor = useCallback(async () => {
    await flushPendingEditorSave()
    isCreatingNewSaveRef.current = false
    selectedNoteRef.current = null
    setIsCreatingNew(false)
    setSelectedNote(null)
  }, [flushPendingEditorSave])

  // Android system back: close the open note, then return to Home. Overlays
  // (drawer, sheets, dialogs) register later and therefore win first.
  useBackHandler(
    () => {
      if (activeView === 'notes' && (isCreatingNew || selectedNote !== null)) {
        void handleCloseEditor()
        return true
      }
      if (activeView !== 'welcome') {
        switchWorkspaceView('welcome')
        return true
      }
      return false
    },
  )

  const getCurrentFolderName = (): string | undefined => {
    if (selectedFolderId === null) return undefined
    const folder = folders.find((f) => f.id === selectedFolderId)
    return folder?.name
  }

  const handleSignOut = async () => {
    await signOutWithTransition()
  }

  // Global keyboard shortcuts. Kept in a ref so the listener binds once while
  // always calling the latest handlers.
  const shortcutActionsRef = useRef({
    newPrimary: () => {},
    toggleSidebar: () => {},
    toggleDetails: () => {},
    goBack: () => {},
    goForward: () => {},
    switchView: (_view: WorkspaceView) => {},
    openChat: () => {},
  })
  shortcutActionsRef.current = {
    newPrimary: () => {
      if (activeView === 'learn') {
        // Never open the deck creator over an active study session.
        if (learnScreen.kind === 'study') return
        requestCreateLearnDeck()
        return
      }
      if (activeView === 'tasks') {
        handleNewPlannerTask()
        return
      }
      if (activeView === 'chat') {
        handleNewChat()
        return
      }
      if (activeView === 'files') {
        handleUploadFile()
        return
      }
      handleNewNote()
    },
    toggleSidebar: () => setSidebarCollapsed((prev) => !prev),
    toggleDetails: () => {
      if (activeView === 'notes') noteEditorRef.current?.toggleDetails()
    },
    goBack,
    goForward,
    switchView: switchWorkspaceView,
    openChat: () => switchWorkspaceView('chat'),
  }

  useEffect(() => {
    // Digits/labels are owned by the shared navigation metadata.
    const VIEW_SHORTCUTS: Record<string, WorkspaceView> = Object.fromEntries(
      ALL_VIEW_NAVIGATION.filter((destination) => destination.shortcut).map(
        (destination) => [destination.shortcut as string, destination.view],
      ),
    )

    const handleKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return

      const target = event.target as HTMLElement | null
      const isEditable = Boolean(
        target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable ||
            target.closest('[contenteditable="true"], [contenteditable=""]'))
      )
      const dialogOpen = Boolean(document.querySelector('[role="dialog"], [aria-modal="true"]'))

      if (event.shiftKey) {
        // ⇧⌘D / Ctrl+Shift+D toggles the note details inspector.
        if (!isEditable && !dialogOpen && event.key.toLowerCase() === 'd') {
          event.preventDefault()
          shortcutActionsRef.current.toggleDetails()
        }
        return
      }

      // App-level navigation must never fire while the user is typing (note
      // title/body, search, chat composer) or while a modal owns focus.
      if (isEditable || dialogOpen) return

      const key = event.key.toLowerCase()
      const view = VIEW_SHORTCUTS[key]
      if (view) {
        event.preventDefault()
        shortcutActionsRef.current.switchView(view)
        return
      }

      if (key === 'n') {
        event.preventDefault()
        shortcutActionsRef.current.newPrimary()
      } else if (key === 'j') {
        event.preventDefault()
        shortcutActionsRef.current.openChat()
      } else if (key === '\\') {
        event.preventDefault()
        shortcutActionsRef.current.toggleSidebar()
      } else if (key === '[') {
        event.preventDefault()
        shortcutActionsRef.current.goBack()
      } else if (key === ']') {
        event.preventDefault()
        shortcutActionsRef.current.goForward()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  // Derived list data is memoized so a save/realtime update that only touches
  // one note does not rebuild + re-sort the whole note list on every render.
  const currentFolder = useMemo(
    () => folders.find((folder) => folder.id === selectedFolderId) ?? null,
    [folders, selectedFolderId]
  )
  const currentProject = useMemo(
    () => projects.find((project) => project.id === selectedProjectId) ?? null,
    [projects, selectedProjectId]
  )
  const listNotes = useMemo(
    () =>
      unfiledOnly
        ? filterOutArchivedContent(
            allNotes.filter((note) => !note.folder_id && !note.project_id),
          )
        : selectedFolderId
          ? filterOutArchivedContent(notes)
          : currentProject
            ? filterOutArchivedContent(
                allNotes.filter((note) => note.project_id === currentProject.id),
              )
            : filterOutArchivedContent(allNotes),
    [unfiledOnly, selectedFolderId, currentProject, notes, allNotes, filterOutArchivedContent]
  )
  const recentNotes = useMemo(
    () =>
      [...allNotes]
        .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime())
        .slice(0, 5),
    [allNotes]
  )
  /** Whole workspace, archived-project content removed (chat's note picker). */
  const visibleAllNotes = useMemo(
    () => filterOutArchivedContent(allNotes),
    [allNotes, filterOutArchivedContent]
  )

  if (loading) {
    return (
      <WorkspaceSkeleton />
    )
  }

  if (!user) {
    return null
  }

  const profileName = typeof user.user_metadata?.display_name === 'string'
    ? user.user_metadata.display_name.trim()
    : ''
  const homeUserName = profileName || user.email?.split('@')[0]

  if (isLoadingFolders) {
    return (
      <WorkspaceSkeleton />
    )
  }

  // The editor only takes over when there is an actual document to edit; with
  // nothing open the shell shows a welcoming empty pane instead of a blank
  // draft. Creating a note sets isCreatingNew, so that path is unchanged.
  const showEditor = isCreatingNew || selectedNote !== null

  const learnPendingCards = learnDecks.reduce(
    (sum, deck) => sum + Math.max(0, deck.cardCount - deck.masteredCount),
    0,
  )
  const learnBadge = learnPendingCards > 0 ? (learnPendingCards > 99 ? '99+' : learnPendingCards) : undefined

  const listTitle = unfiledOnly
    ? 'Unfiled'
    : currentFolder?.name ?? currentProject?.name ?? 'All notes'
  const listSubtitle = unfiledOnly
    ? `${listNotes.length} note${listNotes.length === 1 ? '' : 's'} without a folder or project`
    : currentFolder
    ? currentProject
      ? `${currentProject.name} · ${listNotes.length} note${listNotes.length === 1 ? '' : 's'}`
      : `${listNotes.length} note${listNotes.length === 1 ? '' : 's'}`
    : `${folders.length} folder${folders.length === 1 ? '' : 's'} · ${listNotes.length} note${listNotes.length === 1 ? '' : 's'}`

  // Navigation chrome now lives in the Navigator and in each view's own page
  // header; the shell only decides which pane is visible.
  const showListPane = !showEditor

  const scopeEmptyHint = unfiledOnly
    ? 'Notes without a folder or project land here.'
    : currentFolder
      ? 'This folder is empty. Create a note or move one here.'
      : currentProject
        ? 'This project has no notes yet. Create the first one.'
        : 'Create your first note to fill your workspace.'

  /** Reach the notes list from the places browser without leaving the pane. */
  const showNoteLibrary = () => {
    setLibraryMode('notes')
    setWorkspaceNavOpen(false)
  }

  const pendingDestinationLabel = (() => {
    if (pendingNoteContext && pendingNoteContext.folderArg !== undefined) {
      const folder = folders.find((item) => item.id === pendingNoteContext.folderArg)
      return folder ? `folder “${folder.name}”` : 'the current folder'
    }
    if (pendingNoteContext && pendingNoteContext.projectArg !== undefined) {
      const project = projects.find((item) => item.id === pendingNoteContext.projectArg)
      return project ? `project “${project.name}”` : 'the current project'
    }
    if (selectedFolderId) {
      return currentFolder ? `folder “${currentFolder.name}”` : 'the current folder'
    }
    if (selectedProjectId) {
      return currentProject ? `project “${currentProject.name}”` : 'the current project'
    }
    return 'your workspace root (Unfiled)'
  })()

  const noteTypeOptions = getOrderedNoteTypePresentations().map((noteTypePresentation) => ({
    type: noteTypePresentation.id,
    label: noteTypePresentation.pickerLabel,
    description: noteTypePresentation.description,
    icon: NOTE_TYPE_ICON_MAP[noteTypePresentation.iconKey],
    iconBg: noteTypePresentation.iconBgClassName,
  }))

  const renderNotesView = () => {
    if (showEditor) {
      return (
        <NoteEditor
          registerHandle={registerNoteEditor}
          note={isCreatingNew ? null : selectedNote}
          initialNoteType={newNoteType}
          mindmapTemplateId={selectedMindmapTemplateId}
          onSave={handleSaveNote}
          onCancel={handleCancel}
          onBack={isMobile ? () => { void handleCloseEditor() } : undefined}
          onDelete={selectedNote ? handleDeleteNote : undefined}
          onAskAI={handleAskAIFromSelection}
          onDirtyChange={handleEditorDirtyChange}
          contentRevision={editorRevision}
          folders={folderTree}
          selectedFolderId={selectedFolderId}
          onSelectFolder={handleSelectFolder}
          onCreateFolder={handleCreateFolder}
          onRenameFolder={handleRenameFolder}
          onDeleteFolder={handleDeleteFolder}
          onMoveFolder={handleMoveFolder}
          notes={notes}
          allNotes={allNotes}
          onSelectNote={handleSelectNote}
          onNewNote={handleNewNote}
          onDuplicateNote={handleDuplicateNote}
          onMoveNote={handleMoveNote}
          isLoadingNotes={isLoadingNotes}
          currentFolderName={getCurrentFolderName()}
          onSignOut={handleSignOut}
          userEmail={user.email}
          onOpenFileExplorer={() => { void openFilesView() }}
          onOpenProjectsView={() => setActiveView('projects')}
          onOpenTask={openPlannerTask}
        />
      )
    }

    return (
      <EmptyEditorPane
        onCreateNote={(type) => handleNewNote(type)}
        recentNotes={recentNotes}
        onSelectNote={handleSelectNote}
        onOpenSearch={() => setCommandPaletteOpen(true)}
        onOpenChat={() => switchWorkspaceView('chat')}
      />
    )
  }

  // ---- The navigator's library -------------------------------------------
  // Desktop shows one list here: the note list for the current scope, with the
  // places browser one click away. Phones and tablets keep the note list in the
  // content column and use the drawer for places.
  const libraryTree = (
    <SidebarTree
      projects={projects}
      folderTree={folderTree}
      allNotes={allNotes}
      selectedNoteId={selectedNote?.id}
      selectedFolderId={selectedFolderId}
      selectedProjectId={selectedProjectId}
      unfiledOnly={unfiledOnly}
      onSelectNote={(note) => {
        if (activeView !== 'notes') setActiveView('notes')
        setLibraryMode('notes')
        setWorkspaceNavOpen(false)
        void handleSelectNote(note)
      }}
      onSelectFolder={(folderId) => {
        setLibraryMode('notes')
        void handleSelectFolder(folderId)
      }}
      onSelectProject={(projectId) => {
        setLibraryMode('notes')
        void handleSelectProject(projectId)
      }}
      onSelectAllNotes={() => {
        setLibraryMode('notes')
        void handleSelectAllNotes()
      }}
      onSelectUnfiled={() => {
        setLibraryMode('notes')
        void handleOpenUnfiled()
      }}
      onNewNote={(noteType, folderId, projectId) => {
        if (activeView !== 'notes') setActiveView('notes')
        setLibraryMode('notes')
        setWorkspaceNavOpen(false)
        handleNewNote(noteType as NoteType | undefined, folderId, projectId)
      }}
      onCreateFolder={handleCreateFolder}
      onRenameFolder={handleRenameFolder}
      onDeleteFolder={handleDeleteFolder}
      onMoveFolder={handleMoveFolder}
      onMoveFolderToProject={handleMoveFolderToProject}
      onDuplicateNote={handleDuplicateNote}
      onDeleteNote={handleSidebarDeleteNote}
      onMoveNote={handleMoveNote}
      onRenameProject={handleRenameProject}
      onDeleteProject={handleDeleteProject}
      onUpdateProjectColor={handleUpdateProjectColor}
      onCreateProject={handleCreateProject}
      onMoveNoteToProject={handleMoveNoteToProject}
      onOpenProjectDashboard={openProjectDashboard}
      onOpenFileExplorer={() => {
        setWorkspaceNavOpen(false)
        void openFilesView()
      }}
      onOpenArchive={() => {
        setShowArchiveModal(true)
        setWorkspaceNavOpen(false)
      }}
      onOpenSettings={() => {
        setShowSettings(true)
        setWorkspaceNavOpen(false)
      }}
      onOpenWelcome={() => switchWorkspaceView('welcome')}
      onOpenTasks={() => switchWorkspaceView('tasks')}
      onOpenLearn={() => switchWorkspaceView('learn')}
      archivedCount={archivedProjects.length}
      collapsed={false}
      onToggleCollapsed={() => setSidebarCollapsed(false)}
      showHeader={false}
      dense={!isMobile}
    />
  )

  const placesPane = (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-1 px-2.5 pb-1 pt-1.5">
        <button
          type="button"
          onClick={showNoteLibrary}
          className="focus-ring inline-flex h-8 items-center gap-1 rounded-md px-1.5 text-[12px] font-medium text-muted transition-colors hover:bg-surface-hover hover:text-foreground"
          aria-label="Back to the note list"
          title="Back to the note list"
        >
          <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Note list
        </button>
        <span className="ml-auto pr-1 text-[10px] font-semibold uppercase tracking-[0.09em] text-muted">
          Places
        </span>
      </div>
      <div className="min-h-0 flex-1 overflow-hidden">{libraryTree}</div>
    </div>
  )

  const noteLibraryPane = (
    <NoteListPane
      embedded
      notes={listNotes}
      title={listTitle}
      subtitle={listSubtitle}
      isLoading={isLoadingNotes || isLoadingAllNotes}
      selectedNoteId={selectedNote?.id ?? null}
      folders={folders}
      projects={projects}
      sort={noteSort}
      onSortChange={setNoteSort}
      density={noteDensity}
      onDensityChange={setNoteDensity}
      onSelectNote={(note) => {
        if (activeView !== 'notes') setActiveView('notes')
        setWorkspaceNavOpen(false)
        void handleSelectNote(note)
      }}
      onNewNote={() => {
        if (activeView !== 'notes') setActiveView('notes')
        handleNewNote()
      }}
      onBrowsePlaces={() => setLibraryMode('places')}
      emptyHint={scopeEmptyHint}
      className=""
    />
  )

  // Chat and Planner swap the navigator's library for their own instead of
  // showing an unrelated note list. Both receive the same workspace data the
  // notes library uses, so every view shares one source of truth.
  const chatLibraryPane = (
    <ChatLibraryPane
      sessions={chatSessions}
      notes={visibleAllNotes}
      notesLoading={isLoadingAllNotes}
      folders={folders}
      projects={projects}
      context={chatFocus}
      onSelectConversation={handleSelectChatConversation}
      onDeleteConversation={handleDeleteChatConversation}
      onUseNoteContext={handleUseChatContext}
      onOpenNotes={() => switchWorkspaceView('notes')}
    />
  )

  const plannerLibraryPane = (
    <PlannerLibraryPane
      data={plannerLibrary}
      onSelectScope={handleSelectPlannerScope}
      onCreateProject={handleCreateProject}
      onRetry={handleRetryPlanner}
    />
  )

  // The navigator shows the library of the workspace you are in. Notes and the
  // remaining workspaces keep the note library / Places; Chat and Planner own
  // their own panes instead of showing an unrelated note list.
  const navigatorLibrary = (() => {
    if (activeView === 'chat') return chatLibraryPane
    if (activeView === 'tasks') return plannerLibraryPane
    if (isMobile) return libraryTree
    return libraryMode === 'places' ? placesPane : noteLibraryPane
  })()

  return (
    <div
      className="workspace-shell-root relative flex h-[100dvh] min-h-screen w-full overflow-hidden text-foreground"
      onTouchStartCapture={(event) => {
        if (!isMobile || workspaceNavOpen || event.touches.length !== 1) return
        const touch = event.touches[0]
        beginOpenSwipe(touch.clientX, touch.clientY)
      }}
      onTouchEndCapture={(event) => {
        if (!isMobile || workspaceNavOpen) return
        const touch = event.changedTouches[0]
        if (!touch) return
        endOpenSwipe(touch.clientX, touch.clientY)
      }}
    >
      <ShellBackground />

      <Navigator
        isMobile={isMobile}
        activeView={activeView}
        collapsed={sidebarCollapsed}
        mobileOpen={workspaceNavOpen}
        userName={homeUserName}
        userEmail={user.email}
        canGoBack={navHistory.canGoBack}
        canGoForward={navHistory.canGoForward}
        onBack={goBack}
        onForward={goForward}
        onNavigate={switchWorkspaceView}
        onOpenSearch={() => {
          setWorkspaceNavOpen(false)
          setCommandPaletteOpen(true)
        }}
        onToggleCollapsed={() => setSidebarCollapsed((prev) => !prev)}
        onCloseMobileNav={() => setWorkspaceNavOpen(false)}
        onOpenSettings={() => {
          setWorkspaceNavOpen(false)
          setShowSettings(true)
        }}
        onOpenShortcuts={() => {
          setWorkspaceNavOpen(false)
          setShowShortcuts(true)
        }}
        onOpenArchive={() => {
          setWorkspaceNavOpen(false)
          setShowArchiveModal(true)
        }}
        onSignOut={() => { void handleSignOut() }}
        learnBadge={learnBadge}
        onMobileTouchStart={beginCloseSwipe}
        onMobileTouchEnd={endCloseSwipe}
      >
        {navigatorLibrary}
      </Navigator>

      {/* Content column — no global toolbar: each view owns its page header. */}
      <div className="workspace-shell__content relative z-10 flex h-full min-w-0 flex-1 flex-col">

        <main id="main-content" className="relative min-h-0 flex-1 overflow-hidden">
          {activeView === 'welcome' && (
            <div className="view-enter h-full overflow-hidden">
              <HomeDashboard
                userId={user.id}
                userName={homeUserName}
                notes={allNotes}
                folders={folders}
                projects={projects}
                archivedProjectIds={archivedProjectIds}
                isLoading={isLoadingNotes || isLoadingProjects || isLoadingAllNotes}
                onSelectNote={(note) => {
                  void handleSelectNote(note)
                  closeWelcomeView()
                }}
                onCreateNote={(type) => {
                  setActiveView('notes')
                  handleNewNote(type)
                }}
                onNewNote={() => {
                  setActiveView('notes')
                  handleNewNote()
                }}
                onOpenProject={openProjectDashboard}
                onCreateProject={handleCreateProject}
                onOpenSearch={() => setCommandPaletteOpen(true)}
                onOpenChat={() => switchWorkspaceView('chat')}
                onOpenTasks={() => {
                  openTasksView()
                  setPlannerStartSection('tasks')
                }}
                onOpenLearn={() => {
                  switchWorkspaceView('learn')
                  setLearnScreen({ kind: 'dashboard' })
                }}
                onOpenLearnDeck={(deckId) => {
                  switchWorkspaceView('learn')
                  setLearnScreen({ kind: 'deck', deckId })
                }}
                onStartLearnStudy={(deckId) => {
                  switchWorkspaceView('learn')
                  setLearnScreen({ kind: 'study', deckId })
                }}
                onOpenUnfiled={handleOpenUnfiled}
              />
            </div>
          )}

          {activeView === 'tasks' && (
            <div className="view-enter h-full overflow-hidden">
              <TasksView
                notes={allNotes}
                projects={projects}
                archivedProjectIds={archivedProjectIds}
                initialSection={plannerStartSection ?? undefined}
                sectionRequest={plannerSectionRequest}
                onSectionRequestConsumed={() => setPlannerSectionRequest(null)}
                newTaskSignal={plannerNewTaskSignal}
                newEventSignal={plannerNewEventSignal}
                onNewTaskSignalConsumed={() => setPlannerNewTaskSignal(0)}
                onNewEventSignalConsumed={() => setPlannerNewEventSignal(0)}
                focusTaskId={plannerFocusRequest?.taskId ?? null}
                onFocusTaskConsumed={() => setPlannerFocusRequest(null)}
                focusEventId={plannerFocusEventRequest?.eventId ?? null}
                onFocusEventConsumed={() => setPlannerFocusEventRequest(null)}
                onSectionChange={setPlannerSection}
                onLibraryChange={setPlannerLibrary}
                scopeRequest={plannerScopeRequest}
                onScopeRequestConsumed={clearPlannerScopeRequest}
                retrySignal={plannerRetrySignal}
                onSelectNote={(note) => {
                  void handleSelectNote(note)
                  setActiveView('notes')
                }}
                onOpenProject={openProjectDashboard}
              />
            </div>
          )}

          {activeView === 'files' && (
            <div className="view-enter h-full overflow-hidden p-2 sm:p-3">
              <div className="glass-card flex h-full flex-col overflow-hidden">
                <FileExplorerModal
                  isOpen
                  asView
                  uploadSignal={filesUploadSignal}
                  onUploadSignalConsumed={() => setFilesUploadSignal(0)}
                  onClose={goBack}
                />
              </div>
            </div>
          )}

          {hasOpenedChat && (
            <div
              className={activeView === 'chat' ? 'view-enter h-full overflow-hidden' : 'hidden'}
              aria-hidden={activeView !== 'chat'}
            >
              <ChatView
                focus={chatFocus}
                initialPrompt={chatInitialPrompt}
                initialDraft={chatInitialDraft}
                newChatSignal={chatNewSignal}
                onNewChatSignalConsumed={() => setChatNewSignal(0)}
                onInitialPromptConsumed={clearChatInitialPrompt}
                onInitialDraftConsumed={clearChatInitialDraft}
                onClearFocus={clearChatFocus}
                onOpenToolTarget={handleOpenChatToolTarget}
                onSessionsChange={setChatSessions}
                openConversationId={chatOpenConversationId}
                onOpenConversationConsumed={clearChatOpenConversation}
                deleteConversationId={chatDeleteConversationId}
                onDeleteConversationConsumed={clearChatDeleteConversation}
                onOpenLibrary={handleOpenChatLibrary}
              />
            </div>
          )}

          {activeView === 'learn' && (
            <div className="view-enter h-full overflow-hidden">
              <LearnView onOpenAppSettings={() => setShowSettings(true)} />
            </div>
          )}

          {activeView === 'notes' && (
            isMobile ? (
              <div className="view-enter relative flex h-full min-h-0 gap-2 p-2 sm:gap-3 sm:p-3">
                {showListPane && (
                  <div className="min-h-0 w-full">
                    <NoteListPane
                      notes={listNotes}
                      title={listTitle}
                      subtitle={listSubtitle}
                      isLoading={isLoadingNotes || isLoadingAllNotes}
                      selectedNoteId={null}
                      folders={folders}
                      projects={projects}
                      sort={noteSort}
                      onSortChange={setNoteSort}
                      density={noteDensity}
                      onDensityChange={setNoteDensity}
                      onSelectNote={handleSelectNote}
                      onNewNote={() => handleNewNote()}
                      onOpenSearch={() => setCommandPaletteOpen(true)}
                      onOpenProjectOverview={
                        currentProject ? () => openProjectDashboard(currentProject.id) : undefined
                      }
                      emptyHint={scopeEmptyHint}
                      className="h-full"
                    />
                  </div>
                )}

                <div className={`min-h-0 min-w-0 flex-1 ${showListPane ? 'hidden' : ''}`}>
                  {renderNotesView()}
                </div>
              </div>
            ) : (
              <div className="view-enter h-full min-h-0 p-2 sm:p-3">
                <div className="h-full min-h-0 min-w-0">{renderNotesView()}</div>
              </div>
            )
          )}

          {activeView === 'projects' && selectedProjectId && (() => {
            const dashboardProject = projects.find((p) => p.id === selectedProjectId)
            if (!dashboardProject) return null
            return (
              <div className="view-enter h-full overflow-hidden">
                <ProjectDashboard
                  project={dashboardProject}
                  allNotes={allNotes}
                  folders={folders}
                  onSelectNote={(note) => {
                    void handleSelectNote(note)
                    setActiveView('notes')
                  }}
                  onUpdateProject={(id, updates) => {
                    setProjects((prev) => prev.map((p) => (p.id === id ? { ...p, ...updates } : p)))
                  }}
                  onCreateNote={() => {
                    setActiveView('notes')
                    void startNewNote('rich-text', { projectArg: dashboardProject.id })
                  }}
                  onClose={goBack}
                />
              </div>
            )
          })()}
        </main>
      </div>

      <MobileTabBar
        activeView={activeView}
        className="workspace-shell__mobile-bar"
        learnBadge={learnBadge}
        onNavigate={(view) => {
          // On a phone, tapping "Notes" while a note is open returns to the list
          // instead of leaving the user stranded inside the editor.
          if (view === 'notes' && activeView === 'notes' && showEditor) {
            void handleCloseEditor()
            return
          }
          switchWorkspaceView(view)
        }}
        onOpenMenu={() => setWorkspaceNavOpen(true)}
      />

      <OfflineStatusIndicator />

      {showSettings && (
        <SettingsModal
          isOpen
          onClose={() => setShowSettings(false)}
          onSignOut={signOutWithTransition}
          onOpenLearn={() => {
            setShowSettings(false)
            setActiveView('learn')
            setLearnScreen({ kind: 'dashboard' })
          }}
        />
      )}

      {showShortcuts && (
        <KeyboardShortcutsHelp isOpen onClose={() => setShowShortcuts(false)} />
      )}

      {commandPaletteOpen && (
        <CommandPalette
          isOpen
          onClose={() => setCommandPaletteOpen(false)}
          notes={allNotes}
          folders={folderTree}
          projects={projects}
          onSelectNote={(note) => {
            setActiveView('notes')
            void handleSelectNote(note)
          }}
          onSearchNotes={searchNoteContent}
          onSelectFolder={(folderId) => {
            setActiveView('notes')
            handleSelectFolder(folderId)
          }}
          onOpenProject={openProjectDashboard}
          onCreateNote={(type) => handleNewNote(type)}
          onOpenHome={openWelcomeView}
          onOpenNotes={() => { void handleSelectAllNotes() }}
          onOpenTasks={openTasksView}
          onOpenPlannerSection={(section) => openPlannerSection(section as PlannerSection)}
          onOpenArchive={() => setShowArchiveModal(true)}
          onOpenFiles={() => { void openFilesView() }}
          onOpenChat={() => switchWorkspaceView('chat')}
          onOpenLearn={() => switchWorkspaceView('learn')}
          learnDecks={learnDecks}
          onOpenLearnDeck={(deckId) => {
            switchWorkspaceView('learn')
            setLearnScreen({ kind: 'deck', deckId })
          }}
          onStartLearnStudy={(deckId) => {
            switchWorkspaceView('learn')
            setLearnScreen({ kind: 'study', deckId })
          }}
          onCreateLearnDeck={() => {
            switchWorkspaceView('learn')
            requestCreateLearnDeck()
          }}
          onSearchLearnCards={searchLearnCardContent}
          onOpenSettings={() => setShowSettings(true)}
          onOpenShortcuts={() => setShowShortcuts(true)}
        />
      )}

      {pendingNoteContext !== null && (
        <BaseModal
          isOpen
          onClose={handleCancelNoteTypePrompt}
          size="3xl"
          zIndex={60}
          animation="zoom"
        >
          <ModalHeader onClose={handleCancelNoteTypePrompt} closeAriaLabel="Close note type picker">
            <div className="min-w-0">
              <ModalTitle>Choose a note type</ModalTitle>
              <p className="mt-1 text-sm text-muted">
                Pick how you want to start. It will be created in{' '}
                <span className="font-medium text-foreground">{pendingDestinationLabel}</span>.
              </p>
            </div>
          </ModalHeader>
          <ModalBody>
            <div className={`grid gap-3 ${isMobile ? 'grid-cols-2' : 'grid-cols-2 lg:grid-cols-3'}`}>
              {noteTypeOptions.map(({ type, label, description, icon: Icon, iconBg }) => (
                <button
                  key={type}
                  onClick={() => handleSelectNoteType(type)}
                  className="flex h-full flex-col gap-4 rounded-xl border border-border bg-surface p-4 text-left transition hover:border-accent/50 hover:shadow-md active:scale-[0.98] touch-target"
                >
                  <span className={`inline-flex h-10 w-10 items-center justify-center rounded-full ${iconBg}`}>
                    <Icon size={18} />
                  </span>
                  <div>
                    <div className="text-sm font-semibold text-foreground">{label}</div>
                    <p className="mt-1 text-xs text-muted">{description}</p>
                  </div>
                </button>
              ))}
            </div>
          </ModalBody>
          <ModalFooter>
            <div className="flex justify-end">
              <Button variant="secondary" onClick={handleCancelNoteTypePrompt}>
                Cancel
              </Button>
            </div>
          </ModalFooter>
        </BaseModal>
      )}

      {/* Mindmap Template Picker Modal */}
      {pendingMindmapTemplateContext !== null && (
        <BaseModal
          isOpen
          onClose={handleCancelMindmapTemplatePicker}
          size="2xl"
          zIndex={60}
          animation="zoom"
        >
          <ModalHeader onClose={handleCancelMindmapTemplatePicker} closeAriaLabel="Close template picker">
            <div className="min-w-0">
              <ModalTitle>Choose a template</ModalTitle>
              <p className="mt-1 text-sm text-muted">Pick a starting structure for your mind map.</p>
            </div>
          </ModalHeader>
          <ModalBody>
            <div className={`grid gap-3 ${isMobile ? 'grid-cols-1' : 'grid-cols-2'}`}>
              {MINDMAP_TEMPLATES.map((template) => {
                const iconMap: Record<MindmapTemplate['iconKey'], React.ReactNode> = {
                  blank: <FileQuestion size={20} />,
                  project: <Target size={20} />,
                  swot: <LayoutGrid size={20} />,
                  brainstorm: <Lightbulb size={20} />,
                  proscons: <Scale size={20} />,
                }
                return (
                  <button
                    key={template.id}
                    onClick={() => handleSelectMindmapTemplate(template.id)}
                    className="flex h-full flex-col gap-3 rounded-xl border border-border bg-surface p-4 text-left transition hover:border-accent/50 hover:shadow-md active:scale-[0.98] touch-target"
                  >
                    <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-accent-light text-accent">
                      {iconMap[template.iconKey]}
                    </span>
                    <div>
                      <div className="text-sm font-semibold text-foreground">{template.label}</div>
                      <p className="mt-1 text-xs text-muted">{template.description}</p>
                    </div>
                  </button>
                )
              })}
            </div>
          </ModalBody>
          <ModalFooter>
            <div className="flex justify-start">
              <Button variant="secondary" icon={ChevronLeft} onClick={handleCancelMindmapTemplatePicker}>
                Back
              </Button>
            </div>
          </ModalFooter>
        </BaseModal>
      )}

      {/* Create Folder Modal (in-app) */}
      <BaseModal
        isOpen={showCreateFolderModal}
        onClose={cancelCreateFolder}
        size="md"
        zIndex={60}
        animation="zoom"
      >
        <ModalHeader onClose={cancelCreateFolder}>
          <ModalTitle>New Folder</ModalTitle>
        </ModalHeader>
        <ModalBody>
          <p className="mb-3 text-sm text-muted">Enter a name for the new folder.</p>
          <Input
            ref={createFolderInputRef}
            label="Folder name"
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
            placeholder="Folder name"
            autoFocus
            onKeyDown={(e) => {
              if (e.key === 'Enter') confirmCreateFolder()
            }}
          />
        </ModalBody>
        <ModalFooter>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={cancelCreateFolder}>
              Cancel
            </Button>
            <Button variant="primary" onClick={confirmCreateFolder}>
              Create
            </Button>
          </div>
        </ModalFooter>
      </BaseModal>

      {/* New Project Modal (name + color) */}
      <NewProjectModal
        isOpen={showNewProjectModal}
        onClose={() => setShowNewProjectModal(false)}
        onCreate={handleConfirmCreateProject}
      />

      {/* Archive modal */}
            <ArchivedProjectsModal
        isOpen={showArchiveModal}
        onClose={() => setShowArchiveModal(false)}
        projects={archivedProjects}
        onRestore={handleRestoreProject}
        onDelete={handleDeleteArchivedProject}
      />
    </div>
  )
}

export default function WorkspaceShell() {
  return (
    <ErrorBoundary label="Workspace">
      <Suspense fallback={
        <WorkspaceSkeleton />
      }>
        <LearningProvider>
          <WorkspaceContent />
        </LearningProvider>
      </Suspense>
    </ErrorBoundary>
  )
}