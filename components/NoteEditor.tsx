'use client'

import {
  forwardRef,
  useImperativeHandle,
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
  useDeferredValue,
} from 'react'
import dynamic from 'next/dynamic'
import DOMPurify from 'dompurify'
import {
  Save,
  Trash2,
  ListTree,
  PenTool,
  Target,
  Edit2,
  Network,
  Plus,
  PanelRight,
  MoreHorizontal,
  ChevronLeft,
  Share2,
  Download,
  FileText,
  BookOpen,
  Table2,
  FilePenLine,
  Loader2,
  type LucideIcon,
} from 'lucide-react'
import RichTextEditor, {
  type RichTextCommand,
  type RichTextEditorHandle
} from './RichTextEditor'
import DrawingEditor, {
  type DrawingEditorHandle,
  type DrawingData
} from './DrawingEditor'
import MindmapEditor, {
  type MindmapEditorHandle,
  type MindmapData
} from './MindmapEditor'
import { getMindmapTemplate } from '../lib/mindmap-templates'
import { extractNoteLinkIdsFromContent } from '../lib/note-link-extraction'
import BulletJournalEditor, {
  type BulletJournalEditorHandle,
  type BulletJournalData
} from './BulletJournalEditor'
import DataSheetEditor, {
  type DataSheetEditorHandle,
  type DataSheetData
} from './DataSheetEditor'
import PdfAnnotationEditor, {
  type PdfAnnotationEditorHandle,
  type PdfAnnotationData
} from './PdfAnnotationEditor'
import { useToast } from './ToastProvider'
import { Note as LibNote, createNote, createNoteAttachment, deleteNoteAttachment, getAllNoteSummaries, getNote, getNoteAttachments, getNoteLinkIndex, getNotesWithContentByType, type NoteLinkIndexEntry, type NoteSummary as LibNoteSummary } from '../lib/notes'
import { getProjects, Project } from '../lib/projects'
import { type NoteShareMetadata } from '../lib/note-shares'
import { useNoteShare } from '@/lib/editor/useNoteShare'
import {
  containsLegacyImageSources,
  extractReferencedImageAttachments,
  sanitizeImageAltText,
} from '@/lib/editor/noteImageHtml'
import { ErrorBoundary } from './ErrorBoundary'
import MobileNoteActions from '@/components/editor/MobileNoteActions'
import { useIsMobile, useIsCompact } from '@/lib/useIsMobile'
import { useFloatingToolbar } from '@/lib/editor/useFloatingToolbar'
import SelectionToolbar from './SelectionToolbar'
import type { SelectionAIActionId } from '@/lib/chat/selection-actions'
import { noteLinkBlock } from '../lib/editor/noteLinkBlock'
import { imageBlock } from '../lib/editor/imageBlock'
import { dataSheetTableBlock, type DataSheetTablePayload } from '../lib/editor/dataSheetTableBlock'
import { buildDataSheetTablePayload } from '../lib/editor/dataSheetSnapshot'
import type { SlashInlineOption, SlashInlinePickers } from '../lib/editor/slashCommands'
import { getFolders } from '../lib/folders'
import { getTasks, type Task } from '../lib/tasks'
import { pdfAnnotationEmbedBlock, type PdfAnnotationEmbedPayload } from '../lib/editor/pdfAnnotationEmbedBlock'
import {
  fileBlock,
  type FileBlockPayload,
  initializeFileBlockInteractions,
  FILE_BLOCK_ANNOTATE_PDF_EVENT,
  FILE_BLOCK_PREVIEW_DOCX_EVENT,
  type FileBlockPreviewDocxEventDetail,
  type FileBlockAnnotatePdfEventDetail,
} from '../lib/editor/fileBlock'
import NoteDetailsSidebar from './NoteDetailsSidebar'
import { Settings } from 'lucide-react'
import { htmlToMarkdown } from '@/lib/editor/markdownHelpers'
import type { NoteType } from '@/lib/notes'
import { getNoteTypePresentation, type NoteTypeIconKey } from '@/lib/note-types'
import { deleteFile, getFileSignedUrl, uploadImageFile } from '@/lib/file-storage'

export type { Note } from '../lib/notes'

// Maximum image file size in bytes (10MB)
const MAX_IMAGE_SIZE_BYTES = 10 * 1024 * 1024

/** Icons for the note-type chip in the editor header (mirrors lib/note-types). */
const NOTE_TYPE_CHIP_ICONS: Record<NoteTypeIconKey, LucideIcon> = {
  'file-text': FileText,
  'pen-tool': PenTool,
  network: Network,
  'book-open': BookOpen,
  'table-2': Table2,
  'file-pen-line': FilePenLine,
}

// Modal-only UI (file browser, knowledge graph, DOCX preview…)
// is split out of the note-editor chunk: these components pull in large
// dependencies and none of them render until the user opens them.
const modalLoading = () => null

const ProjectsWorkspaceModal = dynamic(() => import('./ProjectsWorkspaceModal'), {
  ssr: false,
  loading: modalLoading,
})
const NoteLinkDialog = dynamic(() => import('./NoteLinkDialog'), {
  ssr: false,
  loading: modalLoading,
})
const DataSheetPickerDialog = dynamic(() => import('./DataSheetPickerDialog'), {
  ssr: false,
  loading: modalLoading,
})
const KnowledgeGraphModal = dynamic(() => import('./KnowledgeGraphModal'), {
  ssr: false,
  loading: modalLoading,
})
const FileExplorerModal = dynamic(() => import('./FileExplorerModal'), {
  ssr: false,
  loading: modalLoading,
})
const DocxPreviewModal = dynamic(() => import('./DocxPreviewModal'), {
  ssr: false,
  loading: modalLoading,
})
const SettingsModal = dynamic(() => import('./SettingsModal'), {
  ssr: false,
  loading: modalLoading,
})
interface NoteEditorProps {
  note?: LibNote | null
  // `isAuto` will be passed when the editor triggers an autosave so parents can handle it differently
  onSave: (
    note: { title: string; content: string; note_type?: NoteType },
    isAuto?: boolean
  ) => Promise<void>
  onCancel?: () => void
  /** Phones: leave the editor and return to the note list. */
  onBack?: () => void
  onDelete?: (id: string) => Promise<void>
  initialNoteType?: NoteType
  /** When set, the new mindmap uses this template's data instead of the single-root default */
  mindmapTemplateId?: string
  /** Hand the current selection to the AI chat with a prepared action prompt. */
  onAskAI?: (actionId: SelectionAIActionId, selectionText: string) => void
  /** Reports unsaved edits so the workspace can avoid overwriting them. */
  onDirtyChange?: (dirty: boolean) => void
  /**
   * Receives the imperative editor API. Used instead of a ref because this
   * component is loaded through `next/dynamic`, whose wrapper does not forward
   * refs in React 18.
   */
  registerHandle?: (handle: NoteEditorHandle | null) => void
  /**
   * Bump to make the editor adopt the current `note` prop again. The editor is
   * keyed on the note id, so plain prop updates are ignored by design.
   */
  contentRevision?: number
}

const stripHtml = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').trim()

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')

const fileNameExtensionForMimeType = (mimeType: string | undefined): string => {
  const normalized = (mimeType || '').toLowerCase()
  if (normalized.includes('jpeg') || normalized.includes('jpg')) return 'jpg'
  if (normalized.includes('png')) return 'png'
  if (normalized.includes('gif')) return 'gif'
  if (normalized.includes('webp')) return 'webp'
  if (normalized.includes('svg')) return 'svg'
  if (normalized.includes('bmp')) return 'bmp'
  return 'png'
}

const buildLegacyMigrationFileName = (src: string, preferredAlt?: string): string => {
  const trimmedAlt = sanitizeImageAltText(preferredAlt, 'image')
    .replace(/\s+/g, '-')
    .toLowerCase()
  const safeBase = trimmedAlt || 'image'

  if (src.startsWith('data:')) {
    const mimeType = src.slice(5, src.indexOf(';') > -1 ? src.indexOf(';') : src.length)
    const ext = fileNameExtensionForMimeType(mimeType)
    return `${safeBase}.${ext}`
  }

  if (src.startsWith('file://')) {
    const rawPath = src.replace('file://', '')
    const pathParts = rawPath.split(/[\\/]/)
    const fileName = pathParts[pathParts.length - 1] || ''
    if (fileName && /\.[a-z0-9]+$/i.test(fileName)) {
      return sanitizePathSegment(fileName, `${safeBase}.png`)
    }
  }

  return `${safeBase}.png`
}

const dataUrlToFile = async (dataUrl: string, fileName: string): Promise<File> => {
  const response = await fetch(dataUrl)
  const blob = await response.blob()
  return new File([blob], fileName, {
    type: blob.type || 'application/octet-stream',
    lastModified: Date.now(),
  })
}

const getImageDimensions = (file: File): Promise<{ width: number; height: number } | null> => {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file)
    const image = new Image()

    image.onload = () => {
      const width = image.naturalWidth
      const height = image.naturalHeight
      URL.revokeObjectURL(objectUrl)
      resolve(width > 0 && height > 0 ? { width, height } : null)
    }

    image.onerror = () => {
      URL.revokeObjectURL(objectUrl)
      resolve(null)
    }

    image.src = objectUrl
  })
}

const readImageFileAsDataUrl = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = (event) => {
      const result = event.target?.result
      if (typeof result === 'string' && result.startsWith('data:')) {
        resolve(result)
      } else {
        reject(new Error('Could not read file as data URL'))
      }
    }
    reader.onerror = () => reject(reader.error || new Error('Failed to read file'))
    reader.readAsDataURL(file)
  })
}


const sanitizePathSegment = (value: string, fallback: string): string => {
  const transliterated = value
    .replace(/ß/g, 'ss')
    .replace(/Ä/g, 'Ae')
    .replace(/Ö/g, 'Oe')
    .replace(/Ü/g, 'Ue')
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')

  const normalized = transliterated
    .trim()
    .replace(/[\\/]+/g, '-')
    .replace(/[^a-zA-Z0-9._ -]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/\.+$/, '')
    .replace(/^[-._]+|[-._]+$/g, '')
    .trim()

  return normalized || fallback
}

const safeParsePdfAnnotationData = (value: string): PdfAnnotationData | null => {
  try {
    return JSON.parse(value) as PdfAnnotationData
  } catch {
    return null
  }
}

interface NoteEditorWithPanelProps extends NoteEditorProps {
  folders?: any[]
  selectedFolderId?: string | null
  onSelectFolder?: (folderId: string | null) => void
  onCreateFolder?: (parentId: string | null, projectId?: string | null) => void
  onRenameFolder?: (folderId: string, newName: string) => void
  onDeleteFolder?: (folderId: string) => void
  onMoveFolder?: (folderId: string, newParentId: string | null) => void
  notes?: LibNoteSummary[]
  allNotes?: LibNoteSummary[]  // Note metadata for links and dashboards; bodies are lazy-loaded
  onSelectNote?: (note: LibNote) => void
  onNewNote?: (noteType?: NoteType, folderId?: string | null, projectId?: string | null) => void
  onDuplicateNote?: (note: LibNoteSummary) => void
  onMoveNote?: (noteId: string, newFolderId: string | null) => Promise<void>
  isLoadingNotes?: boolean
  currentFolderName?: string
  userEmail?: string
  onSignOut?: () => void
  onOpenFileExplorer?: () => void
  onOpenProjectsView?: () => void
  /** Open a task linked to this note in the planner. */
  onOpenTask?: (taskId: string) => void
  /** Reports whether the right-hand details inspector is visible. */
  onDetailsOpenChange?: (open: boolean) => void
}

export interface NoteEditorHandle {
  /** Persist any debounced edits immediately (used before switching notes). */
  flushPendingSave: () => Promise<void>
  /** Toggle the right-hand details inspector (desktop) or its sheet (compact). */
  toggleDetails: () => void
}

const NoteEditor = forwardRef<NoteEditorHandle, NoteEditorWithPanelProps>(function NoteEditor({
  note,
  onSave, 
  onCancel, 
  onBack,
  onDelete,
  initialNoteType = 'rich-text',
  mindmapTemplateId,
  folders = [],
  selectedFolderId = null,
  onSelectFolder = () => {},
  onCreateFolder = () => {},
  onRenameFolder = () => {},
  onDeleteFolder = () => {},
  onMoveFolder,
  notes = [],
  allNotes,
  onSelectNote = () => {},
  onNewNote = () => {},
  onDuplicateNote,
  onMoveNote,
  isLoadingNotes = false,
  currentFolderName,
  userEmail,
  onSignOut,
  onOpenFileExplorer,
  onOpenProjectsView,
  onOpenTask,
  onAskAI,
  onDirtyChange,
  onDetailsOpenChange,
  registerHandle,
  contentRevision = 0,
}, ref) {
  const toast = useToast()
  const isMobile = useIsMobile()
  const [title, setTitle] = useState('')
  const titleRef = useRef(title)
  titleRef.current = title
  const [content, setContent] = useState('')
  const [drawingData, setDrawingData] = useState<DrawingData | null>(null)
  const [mindmapData, setMindmapData] = useState<MindmapData | null>(null)
  const [bulletJournalData, setBulletJournalData] = useState<BulletJournalData | null>(null)
  const [dataSheetData, setDataSheetData] = useState<DataSheetData | null>(null)
  const [pdfAnnotationData, setPdfAnnotationData] = useState<PdfAnnotationData | null>(null)
  const [dataSheetKey, setDataSheetKey] = useState(0)
  /**
   * Bumped whenever the payload for the current note is hydrated. Non-rich
   * editors adopt their `initialData` on this signal, so a note switch can never
   * leave the previous note's sheet/journal/PDF state (or its undo stack) in
   * place for the first edit.
   */
  const [editorSeedRevision, setEditorSeedRevision] = useState(0)
  /** Note id whose payload is currently in the data states above. */
  const [hydratedNoteId, setHydratedNoteId] = useState<string | null>(note?.id ?? null)
  /** Planner tasks explicitly linked to the open note (shown in the details panel). */
  const [linkedTasks, setLinkedTasks] = useState<Task[]>([])
  const [noteType, setNoteType] = useState<NoteType>('rich-text')
  const [isSaving, setIsSaving] = useState(false)
  const [isAutosaving, setIsAutosaving] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [hasChanges, setHasChanges] = useState(false)
  const [showTOC, setShowTOC] = useState(false)
  const [headings, setHeadings] = useState<Array<{ id: string; level: number; text: string }>>([])
  const [activeFormats, setActiveFormats] = useState<Set<string>>(new Set())
  const editorRef = useRef<RichTextEditorHandle | null>(null)
  const contentRef = useRef('')
  const drawingEditorRef = useRef<DrawingEditorHandle | null>(null)
  const mindmapEditorRef = useRef<MindmapEditorHandle | null>(null)
  const bulletJournalRef = useRef<BulletJournalEditorHandle | null>(null)
  const dataSheetRef = useRef<DataSheetEditorHandle | null>(null)
  const pdfAnnotationRef = useRef<PdfAnnotationEditorHandle | null>(null)
  const headingUpdateTimeoutRef = useRef<number | null>(null)
  const autosaveTimeoutRef = useRef<number | null>(null)
  const isAutosavingRef = useRef(false)
  const autosaveRetryCountRef = useRef(0)
  /** Set when an edit arrives while an autosave is in flight. */
  const autosaveQueuedRef = useRef(false)
  /**
   * Replaces the pending autosave timer. Clearing the previous one first is
   * what keeps a timer from leaking: a callback that cleared the shared ref
   * *after* its save settled would silently drop a newer timer scheduled while
   * it was running, and that orphaned timer would later fire with the previous
   * note's buffer.
   */
  const scheduleAutosaveTimer = useCallback((run: () => void, delay: number) => {
    if (autosaveTimeoutRef.current !== null) {
      window.clearTimeout(autosaveTimeoutRef.current)
      autosaveTimeoutRef.current = null
    }
    autosaveTimeoutRef.current = window.setTimeout(() => {
      // This timer is no longer pending; a later schedule owns the ref now.
      autosaveTimeoutRef.current = null
      run()
    }, delay)
  }, [])
  const MAX_AUTOSAVE_RETRIES = 3
  const migratingLegacyImagesRef = useRef(false)
  const migratedNotesRef = useRef<Set<string>>(new Set())
  const activeFormatsFrameRef = useRef<number | null>(null)
  const noteLoadingRef = useRef(false) // Suppress hasChanges flicker during note load
  /** Cancel/delete discard the buffer on purpose — never flush on unmount then. */
  const skipUnmountFlushRef = useRef(false)
  const onDirtyChangeRef = useRef(onDirtyChange)
  onDirtyChangeRef.current = onDirtyChange

  /** Hydrate a metadata-only note row before handing it to the workspace. */
  const resolveFullNote = useCallback(async (candidate: LibNoteSummary): Promise<LibNote | null> => {
    if ('content' in candidate && typeof (candidate as LibNote).content === 'string') {
      return candidate as LibNote
    }
    try {
      return await getNote(candidate.id)
    } catch (error) {
      console.error('Failed to load note body:', error)
      return null
    }
  }, [])

  const getEditorElement = useCallback(() => editorRef.current?.getRootElement() ?? null, [])
  const {
    state: floatingToolbarState,
    toolbarRef: floatingToolbarRef,
    refresh: updateFloatingToolbar,
    hide: hideFloatingToolbar,
    reset: resetFloatingToolbar,
    ensureEditorSelection,
  } = useFloatingToolbar({
    getEditorElement,
    enabled: !isSaving && !isDeleting,
    docked: isMobile,
  })
  const deferredContent = useDeferredValue(content)
  const plainContent = useMemo(() => stripHtml(deferredContent), [deferredContent])

  // Keep the ref in sync with state (covers direct setContent calls, e.g. the
  // non-rich note-loading branches, where we don't set the ref explicitly).
  useEffect(() => {
    contentRef.current = content
  }, [content])
  const [lastSaveTime, setLastSaveTime] = useState<Date | null>(null)
  const [wordGoal, setWordGoal] = useState<number | null>(null)
  const [showWordGoalInput, setShowWordGoalInput] = useState(false)
  const wordGoalInputRef = useRef<HTMLInputElement>(null)
  const [showNoteLinkDialog, setShowNoteLinkDialog] = useState(false)
  const [showDataSheetPicker, setShowDataSheetPicker] = useState(false)
  const savedNoteLinkSelection = useRef<Range | null>(null)
  const [showKnowledgeGraph, setShowKnowledgeGraph] = useState(false)
  const [showProjectsModal, setShowProjectsModal] = useState(false)
  const [showFilePicker, setShowFilePicker] = useState(false)
  
  // DOCX Preview Modal State
  const [docxPreview, setDocxPreview] = useState<{isOpen: boolean, filePath: string | null, fileName: string | null}>({
    isOpen: false,
    filePath: null,
    fileName: null
  })

  const [showSettings, setShowSettings] = useState(false)
  // The details inspector is opt-in: notes get the full width by default, and
  // the panel opens from the document header when someone wants metadata.
  const [rightSidebarCollapsed, setRightSidebarCollapsed] = useState(true)
  const isCompact = useIsCompact()
  // Below 1024px the details panel would squeeze the editor, so it becomes an
  // overlay drawer opened from the document header.
  const compactDetails = isCompact && !isMobile
  const [compactDetailsOpen, setCompactDetailsOpen] = useState(false)
  const [showMobileActions, setShowMobileActions] = useState(false)
  const detailsVisible = compactDetails ? compactDetailsOpen : !rightSidebarCollapsed
  const toggleDetailsHandle = useCallback(() => {
    if (compactDetails) setCompactDetailsOpen((previous) => !previous)
    else setRightSidebarCollapsed((previous) => !previous)
  }, [compactDetails])

  useEffect(() => {
    onDetailsOpenChange?.(detailsVisible)
  }, [detailsVisible, onDetailsOpenChange])
  const [projects, setProjects] = useState<Project[]>([])
  const rightSidebarOffset = compactDetails
    ? '0px'
    : rightSidebarCollapsed
      ? '48px'
      : '280px'
  const currentProjectName = useMemo(() => {
    if (!note?.project_id) return 'inbox'
    const project = projects.find((item) => item.id === note.project_id)
    return project?.name || 'inbox'
  }, [note?.project_id, projects])

  const currentNoteStorageName = useMemo(() => {
    return sanitizePathSegment(title || note?.title || '', 'untitled-note')
  }, [title, note?.title])

  const noteFileUploadPath = useMemo(() => {
    const projectSegment = sanitizePathSegment(currentProjectName, 'inbox')
    return `${projectSegment}/${currentNoteStorageName}/file`
  }, [currentProjectName, currentNoteStorageName])

  const noteImageUploadPath = useMemo(() => {
    const projectSegment = sanitizePathSegment(currentProjectName, 'inbox')
    return `${projectSegment}/${currentNoteStorageName}/image`
  }, [currentProjectName, currentNoteStorageName])
  // Load projects for display
  useEffect(() => {
    const loadProjects = async () => {
      try {
        const fetchedProjects = await getProjects()
        setProjects(fetchedProjects)
      } catch (error) {
        console.error('Failed to load projects:', error)
      }
    }
    loadProjects()
  }, [])

  // Set CSS variable for right sidebar offset
  useEffect(() => {
    if (typeof document === 'undefined' || isMobile) return
    document.documentElement.style.setProperty('--workspace-right-sidebar-offset', rightSidebarOffset)
    return () => { document.documentElement.style.removeProperty('--workspace-right-sidebar-offset') }
  }, [rightSidebarOffset, isMobile])
  
  const scheduleHeadingsUpdate = useCallback(() => {
    if (headingUpdateTimeoutRef.current !== null) {
      window.clearTimeout(headingUpdateTimeoutRef.current)
    }

    headingUpdateTimeoutRef.current = window.setTimeout(() => {
      const newHeadings = editorRef.current?.getHeadings() ?? []
      setHeadings((previous) => {
        if (
          previous.length === newHeadings.length &&
          previous.every((item, index) => {
            const next = newHeadings[index]
            return (
              next && item.id === next.id && item.level === next.level && item.text === next.text
            )
          })
        ) {
          return previous
        }
        return newHeadings
      })
    }, 150)
  }, [])

  // Track the previous note id so we can detect actual note switches
  // (as opposed to same-note reference updates from saves)
  const prevNoteIdRef = useRef<string | undefined>(note?.id)
  /**
   * The editor data object as last loaded/saved. Dirty tracking compares by
   * reference instead of serializing the whole note (which can be multi-MB for
   * PDF annotations and runs on every page switch/zoom/stroke).
   */
  const savedEditorDataRef = useRef<unknown>(null)
  /**
   * Mindmap and bullet-journal editors emit one normalized data object right
   * after mounting. That first emission is the loaded baseline, not a user
   * edit, so it must not mark the note dirty.
   */
  const mindmapBaselinePendingRef = useRef(true)
  const bulletJournalBaselinePendingRef = useRef(true)
  const renderedNoteIdRef = useRef<string | undefined>(undefined)
  if (renderedNoteIdRef.current !== note?.id) {
    renderedNoteIdRef.current = note?.id
    mindmapBaselinePendingRef.current = true
    bulletJournalBaselinePendingRef.current = true
  }

  useEffect(() => {
    const previousNoteId = prevNoteIdRef.current
    const isNoteSwitched = previousNoteId !== note?.id
    /**
     * `undefined → id`: the draft the user was editing was just created from
     * this editor's own buffer. It is not a document switch — re-seeding from
     * the created row would drop keystrokes typed while the create was in
     * flight (the row holds the snapshot that was sent, not the live buffer).
     */
    const promotedFromDraft = previousNoteId === undefined && !!note?.id
    prevNoteIdRef.current = note?.id

    // Cancel any pending autosave from the PREVIOUS note immediately.
    // Without this, a stale autosave callback could fire between renders
    // and save old note content to the newly selected note's ID.
    if (isNoteSwitched && autosaveTimeoutRef.current !== null) {
      window.clearTimeout(autosaveTimeoutRef.current)
      autosaveTimeoutRef.current = null
    }
    // A queued follow-up autosave belongs to the previous note.
    if (isNoteSwitched) autosaveQueuedRef.current = false

    // Mark that we're loading a note to suppress hasChanges flicker
    noteLoadingRef.current = true
    if (note) {
      setTitle((previous) => {
        if (!promotedFromDraft) return note.title
        // Keep a title that was typed while the create was in flight; only the
        // persisted fallback for an empty/whitespace draft title wins, so the
        // buffer can never ping-pong with "Untitled".
        const liveTitle = previous.trim()
        return liveTitle && liveTitle !== note.title ? previous : note.title
      })
      setNoteType(note.note_type || 'rich-text')
      
      if (note.note_type === 'drawing') {
        // Parse drawing data from content
        try {
          const data = JSON.parse(note.content || '{}')
          // Migrate old format to new multi-page format
          if (data.strokes && !data.pages) {
            const migratedData = {
              pages: [{ strokes: data.strokes, background: data.background || 'none' }],
              width: data.width || 800,
              height: data.height || 600,
              currentPage: 0
            }
            savedEditorDataRef.current = migratedData
            setDrawingData(migratedData)
          } else {
            savedEditorDataRef.current = data
            setDrawingData(data)
          }
          setContent('')
          setMindmapData(null)
        } catch {
          const fallback: DrawingData = {
            pages: [{ strokes: [], background: 'none' }],
            width: 800,
            height: 600,
            currentPage: 0,
          }
          savedEditorDataRef.current = fallback
          setDrawingData(fallback)
          setContent('')
          setMindmapData(null)
        }
      } else if (note.note_type === 'mindmap') {
        // Parse mindmap data from content
        try {
          const data = JSON.parse(note.content || '{}')
          savedEditorDataRef.current = data
          setMindmapData(data)
          setContent('')
          setDrawingData(null)
        } catch {
          // Create default mindmap if parsing fails
          const rootId = 'root'
          const fallback = {
            rootId,
            nodes: {
              [rootId]: {
                id: rootId,
                text: 'Central Idea',
                x: 400,
                y: 300,
                parentId: null,
                children: [],
                collapsed: false,
                color: '#3B82F6',
                description: '',
                attachments: [],
              },
            },
          }
          savedEditorDataRef.current = fallback
          setMindmapData(fallback)
          setContent('')
          setDrawingData(null)
        }
      } else if (note.note_type === 'bullet-journal') {
        // Parse bullet journal data from content
        try {
          const data = JSON.parse(note.content || '{}')
          savedEditorDataRef.current = data
          setBulletJournalData(data)
        } catch {
          savedEditorDataRef.current = null
          setBulletJournalData(null)
        }
        setContent('')
        setDrawingData(null)
        setMindmapData(null)
        setDataSheetData(null)
      } else if (note.note_type === 'data-sheet') {
        // Parse data sheet data from content
        try {
          const data = JSON.parse(note.content || '{}')
          savedEditorDataRef.current = data
          setDataSheetData(data)
        } catch {
          savedEditorDataRef.current = null
          setDataSheetData(null)
        }
        setContent('')
        setDrawingData(null)
        setMindmapData(null)
        setBulletJournalData(null)
        setPdfAnnotationData(null)
      } else if (note.note_type === 'pdf-annotation') {
        try {
          const data = JSON.parse(note.content || '{}')
          savedEditorDataRef.current = data
          setPdfAnnotationData(data)
        } catch {
          savedEditorDataRef.current = null
          setPdfAnnotationData(null)
        }
        setContent('')
        setDrawingData(null)
        setMindmapData(null)
        setBulletJournalData(null)
        setDataSheetData(null)
      } else {
        savedEditorDataRef.current = null
        // A promoted draft keeps the live buffer it was created from; only a
        // real note switch (or an adopted external body) re-seeds the editor.
        if (!promotedFromDraft) {
          contentRef.current = note.content || ''
          setContent(note.content || '')
        }
        setDrawingData(null)
        setMindmapData(null)
        setBulletJournalData(null)
        setDataSheetData(null)
        setPdfAnnotationData(null)
      }
      
      // A promoted draft is still dirty when the user typed while the create
      // was in flight — that trailing text has not been persisted yet.
      const promotedContentIsDirty =
        promotedFromDraft &&
        (note.note_type ?? 'rich-text') === 'rich-text' &&
        contentRef.current !== (note.content || '')
      const liveTitle = titleRef.current.trim()
      const promotedTitleIsDirty =
        promotedFromDraft && !!liveTitle && liveTitle !== note.title
      setHasChanges(promotedContentIsDirty || promotedTitleIsDirty)
      scheduleHeadingsUpdate()
      
      // Initialize lastSaveTime from note's updated_at so status shows correctly
      if (note.updated_at) {
        setLastSaveTime(new Date(note.updated_at))
      }
      
      // Load word goal from localStorage for this note
      if (note.id) {
        const savedGoal = localStorage.getItem(`wordGoal_${note.id}`)
        setWordGoal(savedGoal ? parseInt(savedGoal, 10) : null)
      }
    } else {
      setTitle('')
      savedEditorDataRef.current = null
      contentRef.current = ''
      setContent('')
      setDrawingData(initialNoteType === 'drawing' ? { pages: [{ strokes: [], background: 'none' }], width: 800, height: 600, currentPage: 0 } : null)
      setMindmapData(initialNoteType === 'mindmap'
        ? getMindmapTemplate(mindmapTemplateId ?? 'blank').createData()
        : null)
      setBulletJournalData(initialNoteType === 'bullet-journal' ? { entries: [], activeDate: new Date().toISOString().slice(0, 10), view: 'daily' as const } : null)
      setDataSheetData(null) // null triggers the size picker in DataSheetEditor
      setPdfAnnotationData(initialNoteType === 'pdf-annotation' ? null : null)
      setDataSheetKey(k => k + 1) // force remount of DataSheetEditor
      setNoteType(initialNoteType)
      setHasChanges(false)
      setHeadings([])
      setWordGoal(null)
      setLastSaveTime(null)
    }
    setActiveFormats(new Set())
    // Signal non-rich editors that the payload for this note is ready.
    setHydratedNoteId(note?.id ?? null)
    setEditorSeedRevision((previous) => previous + 1)
    // Allow the hasChanges effect to run normally after state has settled.
    // The frame also ends the "first emission is the baseline" window: editors
    // that adopt without emitting (external note switch) must not swallow the
    // user's first real edit as a baseline.
    requestAnimationFrame(() => {
      noteLoadingRef.current = false
      mindmapBaselinePendingRef.current = false
      bulletJournalBaselinePendingRef.current = false
    })
    // key on note?.id (not the full object) so same-note saves don't cause
    // a full editor reset. The note-loading effect should only run when the
    // actual note changes or when creating a new note.
    // contentRevision is bumped by the workspace when it adopts an external
    // change to the same note (e.g. Chat wrote to it while the editor was away).
  }, [note?.id, contentRevision, initialNoteType, mindmapTemplateId, scheduleHeadingsUpdate])

  useEffect(() => {
    if (!note?.id) {
      setLinkedTasks([])
      return
    }
    let cancelled = false
    void getTasks({ noteId: note.id, includeCompleted: true, includeArchived: false })
      .then((tasks) => {
        if (!cancelled) setLinkedTasks(tasks)
      })
      .catch(() => {
        if (!cancelled) setLinkedTasks([])
      })
    return () => {
      cancelled = true
    }
  }, [note?.id])

  useEffect(() => {
    // Skip hasChanges computation while a note is being loaded (prevents brief flicker)
    if (noteLoadingRef.current) return
    if (note) {
      if (noteType === 'drawing') {
        // Reference comparison: editors emit a new data object per edit, so no
        // need to serialize the (potentially large) payload on every change.
        setHasChanges(title !== note.title || drawingData !== savedEditorDataRef.current)
      } else if (noteType === 'mindmap') {
        setHasChanges(title !== note.title || mindmapData !== savedEditorDataRef.current)
      } else if (noteType === 'bullet-journal') {
        setHasChanges(title !== note.title || bulletJournalData !== savedEditorDataRef.current)
      } else if (noteType === 'data-sheet') {
        setHasChanges(title !== note.title || dataSheetData !== savedEditorDataRef.current)
      } else if (noteType === 'pdf-annotation') {
        setHasChanges(title !== note.title || pdfAnnotationData !== savedEditorDataRef.current)
      } else {
        setHasChanges(title !== note.title || content !== (note.content || ''))
      }
    } else {
      if (noteType === 'drawing') {
        const totalStrokes = drawingData?.pages.reduce((sum, page) => sum + page.strokes.length, 0) || 0
        setHasChanges(title.trim() !== '' || totalStrokes > 0)
      } else if (noteType === 'mindmap') {
        const nodeCount = mindmapData ? Object.keys(mindmapData.nodes).length : 0
        setHasChanges(title.trim() !== '' || nodeCount > 1)
      } else if (noteType === 'bullet-journal') {
        const entryCount = bulletJournalData?.entries.filter(e => e.content.trim() !== '').length ?? 0
        setHasChanges(title.trim() !== '' || entryCount > 0)
      } else if (noteType === 'data-sheet') {
        const cellCount = dataSheetData?.rows.reduce((sum, r) => sum + r.filter(c => c.trim() !== '').length, 0) ?? 0
        setHasChanges(title.trim() !== '' || cellCount > 0)
      } else if (noteType === 'pdf-annotation') {
        setHasChanges(title.trim() !== '' || !!pdfAnnotationData?.pdfStoragePath)
      } else {
        setHasChanges(title.trim() !== '' || plainContent !== '')
      }
    }
  }, [title, content, drawingData, mindmapData, bulletJournalData, dataSheetData, pdfAnnotationData, note, plainContent, noteType])

  useEffect(() => {
    return () => {
      if (headingUpdateTimeoutRef.current !== null) {
        window.clearTimeout(headingUpdateTimeoutRef.current)
      }
      if (activeFormatsFrameRef.current !== null) {
        window.cancelAnimationFrame(activeFormatsFrameRef.current)
      }
      if (autosaveTimeoutRef.current !== null) {
        window.clearTimeout(autosaveTimeoutRef.current)
        autosaveTimeoutRef.current = null
      }
    }
  }, [])

  /**
   * Editor change handlers that distinguish the editors' initial normalized
   * emission from real user edits (see baseline refs above).
   */
  const handleMindmapDataChange = useCallback((data: MindmapData) => {
    if (mindmapBaselinePendingRef.current) {
      mindmapBaselinePendingRef.current = false
      savedEditorDataRef.current = data
    }
    setMindmapData(data)
  }, [])

  const handleBulletJournalDataChange = useCallback((data: BulletJournalData) => {
    if (bulletJournalBaselinePendingRef.current) {
      bulletJournalBaselinePendingRef.current = false
      savedEditorDataRef.current = data
    }
    setBulletJournalData(data)
  }, [])

  // Flush pending saves on window close or app hide to prevent data loss
  const handleSaveRef = useRef<((opts?: { isAuto?: boolean }) => Promise<void>) | null>(null)
  const hasChangesRef = useRef(hasChanges)
  hasChangesRef.current = hasChanges
  // Debounced callbacks outlive the render that scheduled them; they must read
  // the live flags instead of that render's values.
  const isSavingRef = useRef(isSaving)
  isSavingRef.current = isSaving
  const isDeletingRef = useRef(isDeleting)
  isDeletingRef.current = isDeleting

  // Tell the workspace whether it may adopt an external change to this note.
  useEffect(() => {
    onDirtyChangeRef.current?.(hasChanges)
  }, [hasChanges])

  useEffect(() => {
    const flushSave = () => {
      if (hasChangesRef.current && !isAutosavingRef.current && handleSaveRef.current) {
        void handleSaveRef.current({ isAuto: true })
      }
    }

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasChangesRef.current) {
        flushSave()
        e.preventDefault()
        e.returnValue = '' // Required for Chrome
      }
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushSave()
      }
    }

    window.addEventListener('beforeunload', handleBeforeUnload)
    document.addEventListener('visibilitychange', handleVisibilityChange)

    // Tauri close-requested integration (if available)
    let tauriUnlisten: (() => void) | null = null
    ;(async () => {
      try {
        const { listen } = await import('@tauri-apps/api/event')
        tauriUnlisten = await listen('tauri://close-requested', () => {
          flushSave()
        })
      } catch {
        // Not in a Tauri environment — ignore
      }
    })()

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      tauriUnlisten?.()
    }
  }, [])

  const updateActiveFormats = useCallback(() => {
    if (!editorRef.current) return
    // Single-pass: getActiveFormats resolves the selection element once and
    // checks every format in one DOM walk — more reliable and efficient than
    // calling queryCommandState N times.
    const next = editorRef.current.getActiveFormats()
    // Bail out with the same reference when nothing changed, so the memoized
    // SelectionToolbar doesn't re-render on every keystroke.
    setActiveFormats((previous) => {
      if (
        previous.size === next.size &&
        Array.from(previous).every((format) => next.has(format))
      ) {
        return previous
      }
      return next
    })
  }, [])

  const scheduleActiveFormatsUpdate = useCallback(() => {
    if (activeFormatsFrameRef.current !== null) {
      window.cancelAnimationFrame(activeFormatsFrameRef.current)
    }

    activeFormatsFrameRef.current = window.requestAnimationFrame(() => {
      updateActiveFormats()
      activeFormatsFrameRef.current = null
    })
  }, [updateActiveFormats])

  // The floating toolbar (visibility, placement, selection preservation) is
  // owned by `useFloatingToolbar` — see lib/editor/useFloatingToolbar.ts.

  const handleContentChange = useCallback(
    (html: string) => {
      contentRef.current = html
      setContent(html)
      scheduleHeadingsUpdate()
      scheduleActiveFormatsUpdate()
      updateFloatingToolbar()
    },
    [scheduleHeadingsUpdate, scheduleActiveFormatsUpdate, updateFloatingToolbar]
  )

  // Initialize file-block click interactions (download / preview / delete)
  useEffect(() => {
    const editorElement = editorRef.current?.getRootElement()
    if (!editorElement) return

    const cleanup = initializeFileBlockInteractions(editorElement, () => {
      // Trigger content change so the editor saves the updated HTML
      if (editorRef.current) {
        const html = editorElement.innerHTML
        handleContentChange(html)
      }
    })

    return cleanup
  }, [handleContentChange])

  const copySelectionToClipboard = useCallback(async () => {
    const text = window.getSelection()?.toString() ?? ''
    if (!text) return

    let ok = false
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text)
        ok = true
      }
    } catch {
      ok = false
    }

    if (!ok) {
      // Fallback for webviews that block the async clipboard API
      try {
        const textarea = document.createElement('textarea')
        textarea.value = text
        textarea.setAttribute('readonly', '')
        textarea.style.position = 'fixed'
        textarea.style.top = '-1000px'
        textarea.style.opacity = '0'
        document.body.appendChild(textarea)
        textarea.select()
        ok = document.execCommand('copy')
        textarea.remove()
      } catch {
        ok = false
      }
    }

    if (ok) {
      toast.push({
        title: 'Copied',
        description: `${text.length} character${text.length === 1 ? '' : 's'} copied to clipboard.`,
      })
    } else {
      toast.push({ title: 'Copy failed', description: 'The clipboard could not be accessed.' })
    }
  }, [toast])

  const handleCommand = useCallback(
    (command: RichTextCommand) => {
      // A toolbar press can move focus away from the editor (touch, WebView
      // quirks) and collapse the selection. Restore it first so the command
      // always applies to the text the user had selected — and skip the
      // command entirely when no usable selection can be established
      // (running e.g. "bold" on a collapsed caret would insert placeholder
      // text instead of formatting anything).
      const hasSelection = ensureEditorSelection()
      if (!hasSelection) return

      if (command === 'copy') {
        void copySelectionToClipboard()
        return
      }

      editorRef.current?.exec(command)
      window.requestAnimationFrame(() => {
        scheduleActiveFormatsUpdate()
        updateFloatingToolbar()
      })
      // Block-format commands (headings, blockquote) restore the cursor
      // asynchronously (80-150 ms). Schedule a second format update after
      // the cursor has settled so the toolbar reflects the true state.
      if (
        command.startsWith('heading') ||
        command === 'blockquote' ||
        command === 'unordered-list' ||
        command === 'ordered-list' ||
        command === 'checklist'
      ) {
        setTimeout(() => {
          updateActiveFormats()
          updateFloatingToolbar()
        }, 200)
      }
    },
    [
      copySelectionToClipboard,
      ensureEditorSelection,
      scheduleActiveFormatsUpdate,
      updateActiveFormats,
      updateFloatingToolbar,
    ]
  )

  // Save current selection before opening note link dialog
  const saveNoteLinkSelection = useCallback(() => {
    const selection = window.getSelection()
    if (selection && selection.rangeCount > 0) {
      savedNoteLinkSelection.current = selection.getRangeAt(0).cloneRange()
    }
  }, [])

  // Restore selection and insert note link
  const handleNoteLinkSelect = useCallback(
    (noteId: string, noteTitle: string, folderId?: string | null) => {
      // Restore the saved selection first
      if (savedNoteLinkSelection.current) {
        const selection = window.getSelection()
        if (selection) {
          selection.removeAllRanges()
          selection.addRange(savedNoteLinkSelection.current)
        }
      }

      // Focus the editor
      editorRef.current?.focus()

      // Small delay to ensure focus is set before inserting
      setTimeout(() => {
        if (editorRef.current && editorRef.current.insertCustomBlock) {
          editorRef.current.insertCustomBlock('note-link', {
            noteId,
            noteTitle,
            folderId
          })
          setHasChanges(true)
        }
        // Clear the saved selection
        savedNoteLinkSelection.current = null
      }, 10)
    },
    []
  )
  
  const handleDataSheetTableSelect = useCallback(
    (payload: DataSheetTablePayload) => {
      // Restore the saved selection first
      if (savedNoteLinkSelection.current) {
        const selection = window.getSelection()
        if (selection) {
          selection.removeAllRanges()
          selection.addRange(savedNoteLinkSelection.current)
        }
      }

      editorRef.current?.focus()

      setTimeout(() => {
        if (editorRef.current && editorRef.current.insertCustomBlock) {
          editorRef.current.insertCustomBlock('data-sheet-table', payload)
          setHasChanges(true)
        }
        savedNoteLinkSelection.current = null
      }, 10)
    },
    []
  )

  // ── Block inserter sub-steps ────────────────────────────────────────────
  // The palette can pick a note or a data sheet inline instead of throwing a
  // modal in front of the note. `load` fills the rows (and caches what `apply`
  // needs), `apply` inserts the block at the caret the palette left behind.
  const noteLinkIndex = useRef(new Map<string, { title: string; folderId: string | null }>())
  const dataSheetIndex = useRef(new Map<string, { title: string; content: string }>())

  const loadNoteOptions = useCallback(async (): Promise<SlashInlineOption[]> => {
    const [notesData, foldersData] = await Promise.all([getAllNoteSummaries(), getFolders()])
    const folderNames = new Map(foldersData.map((folder) => [folder.id, folder.name]))

    noteLinkIndex.current = new Map()

    return notesData
      .filter((item) => item.id !== note?.id)
      .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime())
      .map((item) => {
        const title = item.title || 'Untitled'
        noteLinkIndex.current.set(item.id, { title, folderId: item.folder_id ?? null })
        return {
          id: item.id,
          label: title,
          description: (item.folder_id && folderNames.get(item.folder_id)) || undefined,
        }
      })
  }, [note?.id])

  const loadDataSheetOptions = useCallback(async (): Promise<SlashInlineOption[]> => {
    const notesData = await getNotesWithContentByType('data-sheet')

    dataSheetIndex.current = new Map()

    return notesData
      .filter((item) => item.note_type === 'data-sheet')
      .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime())
      .map((item) => {
        const title = item.title || 'Data Sheet'
        dataSheetIndex.current.set(item.id, { title, content: item.content || '{}' })

        let description: string | undefined
        try {
          const parsed = JSON.parse(item.content || '{}')
          if (Array.isArray(parsed?.rows) && Array.isArray(parsed?.columns)) {
            description = `${parsed.columns.length} × ${parsed.rows.length}`
          }
        } catch {
          description = undefined
        }

        return { id: item.id, label: title, description }
      })
  }, [])

  const slashPickers = useMemo<SlashInlinePickers>(
    () => ({
      'note-link': {
        title: 'Pick a note',
        load: loadNoteOptions,
        apply: (optionId) => {
          const meta = noteLinkIndex.current.get(optionId)
          if (!meta || !editorRef.current?.insertCustomBlock) return

          // No modal was involved, so a previously saved range must not win.
          savedNoteLinkSelection.current = null
          editorRef.current.focus()
          editorRef.current.insertCustomBlock('note-link', {
            noteId: optionId,
            noteTitle: meta.title,
            folderId: meta.folderId,
          })
          setHasChanges(true)
        },
      },
      'data-sheet-table': {
        title: 'Pick a data sheet',
        load: loadDataSheetOptions,
        apply: (optionId) => {
          const sheet = dataSheetIndex.current.get(optionId)
          if (!sheet || !editorRef.current?.insertCustomBlock) return

          const payload = buildDataSheetTablePayload({
            id: optionId,
            title: sheet.title,
            content: sheet.content,
          })
          if (!payload) {
            toast.push({
              title: 'Data sheet is empty',
              description: 'That data sheet has no rows to insert yet.',
            })
            return
          }

          savedNoteLinkSelection.current = null
          editorRef.current.focus()
          editorRef.current.insertCustomBlock('data-sheet-table', payload)
          setHasChanges(true)
        },
      },
    }),
    [loadDataSheetOptions, loadNoteOptions, toast]
  )

  const uploadAndBuildImagePayload = useCallback(async (
    file: File,
    sourceType: 'insert' | 'paste' | 'drop' | 'migration',
    options?: {
      preferredAlt?: string
      silent?: boolean
      legacySource?: string
      originalDataUrl?: string
    }
  ) => {
    const mimeType = (file.type || '').toLowerCase()
    if (!mimeType.startsWith('image/')) {
      if (!options?.silent) {
        toast.push({ title: 'Unsupported file type', description: 'Please select a valid image file.' })
      }
      return null
    }

    if (file.size > MAX_IMAGE_SIZE_BYTES) {
      if (!options?.silent) {
        toast.push({ title: 'Image too large', description: 'Image file is too large. Maximum size is 10MB.' })
      }
      return null
    }

    const uploaded = await uploadImageFile(file, noteImageUploadPath)
    const dimensions = await getImageDimensions(file)
    const alt = sanitizeImageAltText(
      options?.preferredAlt || file.name,
      sourceType === 'paste' ? 'Pasted image' : 'Image'
    )

    let attachmentId: string | undefined
    try {
      const attachment = await createNoteAttachment({
        note_id: note?.id ?? null,
        kind: 'image',
        storage_path: uploaded.path,
        url: uploaded.url,
        mime_type: uploaded.file.type || null,
        size_bytes: uploaded.file.size,
        width: dimensions?.width ?? null,
        height: dimensions?.height ?? null,
        alt_text: alt,
        source_type: sourceType,
        metadata: {
          original_name: file.name,
          uploaded_name: uploaded.file.name,
          ...(options?.legacySource ? { legacy_source: options.legacySource } : {}),
        },
      })
      attachmentId = attachment.id
    } catch (attachmentError) {
      console.warn('Image uploaded but attachment record failed:', attachmentError)
    }

    return {
      src: uploaded.url,
      alt,
      attachmentId,
      storagePath: uploaded.path,
      mimeType: uploaded.file.type,
      sizeBytes: uploaded.file.size,
      sourceType,
      uploadedAt: new Date().toISOString(),
      width: dimensions?.width,
      naturalWidth: dimensions?.width,
      naturalHeight: dimensions?.height,
    }
  }, [note?.id, noteImageUploadPath, toast])

  const migrateLegacyImagesInHtml = useCallback(async (html: string) => {
    if (!containsLegacyImageSources(html)) {
      return { html, migratedCount: 0, failedCount: 0 }
    }

    const parser = new DOMParser()
    const doc = parser.parseFromString(html, 'text/html')
    const imageNodes = Array.from(doc.querySelectorAll('img'))

    let migratedCount = 0
    let failedCount = 0

    for (const img of imageNodes) {
      const src = img.getAttribute('src') || ''
      if (!(src.startsWith('data:') || src.startsWith('file://'))) {
        continue
      }

      try {
        let migrationDataUrl = src

        if (src.startsWith('file://')) {
          const { convertFileUrlToDataUrl } = await import('@/lib/tauri/imageStorage')
          const converted = await convertFileUrlToDataUrl(src)
          if (!converted || !converted.startsWith('data:')) {
            throw new Error('Could not read file:// image for migration')
          }
          migrationDataUrl = converted
        }

        if (!migrationDataUrl.startsWith('data:')) {
          throw new Error('Legacy image source is not a data URL')
        }

        const fileName = buildLegacyMigrationFileName(src, img.getAttribute('alt') || undefined)
        const file = await dataUrlToFile(migrationDataUrl, fileName)

        const payload = await uploadAndBuildImagePayload(file, 'migration', {
          preferredAlt: img.getAttribute('alt') || undefined,
          legacySource: src,
          originalDataUrl: migrationDataUrl,
          silent: true,
        })

        if (!payload) {
          failedCount++
          continue
        }

        img.setAttribute('src', payload.src)
        img.setAttribute('alt', payload.alt || 'Image')

        const container = img.closest('[data-block][data-block-type="image"]') as HTMLElement | null
        if (container) {
          if (payload.attachmentId) container.setAttribute('data-attachment-id', payload.attachmentId)
          if (payload.storagePath) container.setAttribute('data-storage-path', payload.storagePath)
          if (payload.mimeType) container.setAttribute('data-mime-type', payload.mimeType)
          if (payload.sizeBytes) container.setAttribute('data-size-bytes', String(payload.sizeBytes))
          if (payload.naturalWidth) container.setAttribute('data-natural-width', String(payload.naturalWidth))
          if (payload.naturalHeight) container.setAttribute('data-natural-height', String(payload.naturalHeight))
          container.setAttribute('data-source-type', 'migration')
          if (payload.uploadedAt) container.setAttribute('data-uploaded-at', payload.uploadedAt)

          try {
            const encodedPayload = container.getAttribute('data-block-payload')
            const parsedPayload = encodedPayload
              ? JSON.parse(decodeURIComponent(encodedPayload))
              : {}
            const mergedPayload = {
              ...parsedPayload,
              src: payload.src,
              alt: payload.alt,
              attachmentId: payload.attachmentId,
              storagePath: payload.storagePath,
              mimeType: payload.mimeType,
              sizeBytes: payload.sizeBytes,
              naturalWidth: payload.naturalWidth,
              naturalHeight: payload.naturalHeight,
              sourceType: 'migration',
              uploadedAt: payload.uploadedAt,
            }
            container.setAttribute('data-block-payload', encodeURIComponent(JSON.stringify(mergedPayload)))
          } catch {
            // ignore malformed legacy payloads
          }
        }

        migratedCount++
      } catch (error) {
        console.warn('Legacy image migration failed for one image:', error)
        failedCount++
      }
    }

    return {
      html: doc.body.innerHTML,
      migratedCount,
      failedCount,
    }
  }, [uploadAndBuildImagePayload])

  useEffect(() => {
    if (!note?.id || noteType !== 'rich-text') return
    if (migratedNotesRef.current.has(note.id)) return
    if (!containsLegacyImageSources(content)) {
      migratedNotesRef.current.add(note.id)
      return
    }
    if (migratingLegacyImagesRef.current) return

    migratedNotesRef.current.add(note.id)
    migratingLegacyImagesRef.current = true
    let cancelled = false

    ;(async () => {
      try {
        const migration = await migrateLegacyImagesInHtml(content)
        if (cancelled) return

        if (migration.migratedCount > 0 && migration.html !== content) {
          setContent(migration.html)
          setHasChanges(true)
          toast.push({
            title: 'Images migrated',
            description: `Migrated ${migration.migratedCount} legacy image${migration.migratedCount === 1 ? '' : 's'} to cloud storage.`,
          })
        }

        if (migration.failedCount > 0) {
          toast.push({
            title: 'Some images could not be migrated',
            description: `${migration.failedCount} legacy image${migration.failedCount === 1 ? '' : 's'} could not be migrated automatically.`,
          })
        }
      } catch (error) {
        if (!cancelled) {
          console.error('Legacy image migration failed:', error)
          toast.push({
            title: 'Image migration failed',
            description: 'Could not migrate one or more legacy images automatically.',
          })
        }
      } finally {
        migratingLegacyImagesRef.current = false
      }
    })()

    return () => {
      cancelled = true
    }
  }, [content, migrateLegacyImagesInHtml, note?.id, noteType, toast])

  const reconcileOrphanedImageAttachments = useCallback(async (noteId: string, html: string) => {
    const referenced = extractReferencedImageAttachments(html)
    const attachments = await getNoteAttachments(noteId)
    const imageAttachments = attachments.filter((attachment) => attachment.kind === 'image')

    const orphaned = imageAttachments.filter((attachment) => {
      if (referenced.attachmentIds.has(attachment.id)) return false
      if (attachment.storage_path && referenced.storagePaths.has(attachment.storage_path)) return false
      return true
    })

    let deletedCount = 0
    let failedCount = 0

    for (const attachment of orphaned) {
      try {
        if (attachment.storage_path) {
          try {
            await deleteFile(attachment.storage_path)
          } catch (storageError) {
            console.warn('Failed to delete orphaned image storage object:', storageError)
          }
        }

        await deleteNoteAttachment(attachment.id)
        deletedCount++
      } catch (error) {
        console.warn('Failed to delete orphaned note attachment record:', error)
        failedCount++
      }
    }

    return {
      deletedCount,
      failedCount,
    }
  }, [])

  /**
   * Open the platform image picker (Tauri native dialog or a web file input)
   * and return the selected file. Shared by insert and replace.
   */
  const pickImageFile = useCallback(async (): Promise<File | null> => {
    const { isTauriEnvironment, selectImageFile, readImageAsDataUrl } = await import('@/lib/tauri/imageStorage')

    if (isTauriEnvironment()) {
      const selected = await selectImageFile()
      if (!selected) return null

      const dataUrl = await readImageAsDataUrl(selected.path)
      if (!dataUrl) return null
      return dataUrlToFile(dataUrl, selected.name)
    }

    return new Promise<File | null>((resolve) => {
      const input = document.createElement('input')
      input.type = 'file'
      input.accept = 'image/*'

      let settled = false
      const finish = (file: File | null) => {
        if (settled) return
        settled = true
        resolve(file)
      }

      input.addEventListener('change', () => finish(input.files?.[0] ?? null))
      input.addEventListener('cancel', () => finish(null))

      // Some webviews never fire `cancel`. If the window actually lost focus
      // (the native dialog opened) and regains it without a selection, treat
      // the dialog as cancelled.
      let dialogOpened = false
      window.addEventListener('blur', () => { dialogOpened = true }, { once: true })
      window.addEventListener('focus', () => {
        if (!dialogOpened) return
        window.setTimeout(() => {
          if (!settled) finish(input.files?.[0] ?? null)
        }, 600)
      }, { once: true })

      input.click()
    })
  }, [])

  /**
   * Insert an image — reached from the block inserter (`/` → Image).
   * The selection is saved first because the native/HTML file dialog moves
   * focus away from the note.
   */
  const handleInsertImage = useCallback(async () => {
    saveNoteLinkSelection()

    const placeImage = (payload: Awaited<ReturnType<typeof uploadAndBuildImagePayload>>) => {
      if (!payload || !editorRef.current?.insertCustomBlock) return

      if (savedNoteLinkSelection.current) {
        const selection = window.getSelection()
        if (selection) {
          selection.removeAllRanges()
          selection.addRange(savedNoteLinkSelection.current)
        }
      }
      editorRef.current.focus()
      editorRef.current.insertCustomBlock('image', { ...payload })
      savedNoteLinkSelection.current = null
      setHasChanges(true)
    }

    try {
      const file = await pickImageFile()
      if (!file) return
      placeImage(await uploadAndBuildImagePayload(file, 'insert'))
    } catch (error) {
      console.error('Failed to insert image:', error)
      toast.push({ title: 'Error', description: 'Failed to insert image. Please try again.' })
    }
  }, [pickImageFile, saveNoteLinkSelection, uploadAndBuildImagePayload, toast])

  /**
   * Replace an existing image in place. Invoked by the image details popover
   * inside the rich text editor.
   */
  const handleReplaceImage = useCallback(async () => {
    try {
      const file = await pickImageFile()
      if (!file) return null
      return await uploadAndBuildImagePayload(file, 'insert')
    } catch (error) {
      console.error('Failed to replace image:', error)
      toast.push({ title: 'Replace failed', description: 'Could not replace the image. Please try again.' })
      return null
    }
  }, [pickImageFile, uploadAndBuildImagePayload, toast])

  const handleInsertFile = useCallback(() => {
    saveNoteLinkSelection()
    setShowFilePicker(true)
  }, [saveNoteLinkSelection])

  const handleFilePickerSelect = useCallback((files: Array<{ name: string; path: string; size: number; type: string }>) => {
    setShowFilePicker(false)
    if (!editorRef.current) return

    // Restore the selection that was saved before the file picker modal opened
    if (savedNoteLinkSelection.current) {
      const selection = window.getSelection()
      if (selection) {
        selection.removeAllRanges()
        selection.addRange(savedNoteLinkSelection.current)
      }
    }

    editorRef.current.focus()

    // Small delay to ensure focus + selection are settled before inserting
    setTimeout(() => {
      if (!editorRef.current) return
      for (const file of files) {
        const payload: FileBlockPayload = {
          name: file.name,
          path: file.path,
          size: file.size,
          type: file.type,
          attached_at: new Date().toISOString(),
        }
        editorRef.current.insertCustomBlock?.('file', payload)
      }
      setHasChanges(true)
    }, 10)
  }, [])

  // Handle clicking on note links
  useEffect(() => {
    const handleNoteLinkClick = async (event: Event) => {
      const customEvent = event as CustomEvent<{ noteId: string }>
      const noteId = customEvent.detail?.noteId
      
      if (noteId && onSelectNote) {
        // Rows in the sidebar are metadata only; hydrate the body on open.
        const summary = notes?.find(n => n.id === noteId)
        let targetNote: LibNote | null = null
        try {
          targetNote = summary ? await resolveFullNote(summary) : await getNote(noteId)
        } catch {
          targetNote = null
        }

        if (targetNote) {
          onSelectNote(targetNote)
        } else {
          toast.push({ title: 'Note not found', description: 'The linked note could not be found.' })
        }
      }
    }

    window.addEventListener('note-link-click', handleNoteLinkClick)
    return () => window.removeEventListener('note-link-click', handleNoteLinkClick)
  }, [notes, onSelectNote, resolveFullNote, toast])

  // Handle "Annotate PDF" action from file attachment blocks inside the rich text editor.
  useEffect(() => {
    const openPdfAnnotationNote = async (noteId: string): Promise<boolean> => {
      const existing = (allNotes ?? notes).find((item) => item.id === noteId)
      try {
        const fetched = existing ? await resolveFullNote(existing) : await getNote(noteId)
        if (fetched) {
          onSelectNote(fetched)
          return true
        }
      } catch (error) {
        console.error('Failed to open embedded PDF annotation note:', error)
      }

      return false
    }

    const findExistingPdfAnnotationEmbed = (
      sourcePath: string,
      occurrenceIndex: number
    ): { noteId: string; element: HTMLElement } | null => {
      const editorElement = editorRef.current?.getRootElement()
      if (!editorElement) return null

      const embedNodes = Array.from(
        editorElement.querySelectorAll('[data-block-type="pdf-annotation-embed"]')
      ) as HTMLElement[]

      const exact = embedNodes.find((node) => {
        const nodePath = node.getAttribute('data-pdf-source-path') || ''
        const nodeOccurrence = Number(node.getAttribute('data-pdf-source-occurrence') || '0')
        return nodePath === sourcePath && nodeOccurrence === occurrenceIndex
      })

      if (exact) {
        const noteId = exact.getAttribute('data-pdf-note-id') || ''
        if (noteId) {
          return { noteId, element: exact }
        }
      }

      const byPath = embedNodes.find((node) => {
        const nodePath = node.getAttribute('data-pdf-source-path') || ''
        return nodePath === sourcePath
      })

      if (byPath) {
        const noteId = byPath.getAttribute('data-pdf-note-id') || ''
        if (noteId) {
          return { noteId, element: byPath }
        }
      }

      return null
    }

    const handleAnnotatePdfFromFileBlock = async (event: Event) => {
      const customEvent = event as CustomEvent<FileBlockAnnotatePdfEventDetail>
      const detail = customEvent.detail
      if (!detail?.filePath) return

      const mime = (detail.fileType || '').toLowerCase()
      const isPdf = mime === 'application/pdf' || detail.filePath.toLowerCase().endsWith('.pdf')
      if (!isPdf) {
        toast.push({ title: 'Unsupported file', description: 'Only PDF files can be opened in PDF annotation notes.' })
        return
      }

      const baseName = (detail.fileName || 'PDF').replace(/\.[pP][dD][fF]$/, '').trim() || 'PDF'
      const annotationTitle = `${baseName} Annotation`
      const nowIso = new Date().toISOString()
      const occurrenceIndex = typeof detail.occurrenceIndex === 'number' ? detail.occurrenceIndex : 0

      if (noteType === 'rich-text') {
        const existingEmbed = findExistingPdfAnnotationEmbed(detail.filePath, occurrenceIndex)
        if (existingEmbed) {
          const opened = await openPdfAnnotationNote(existingEmbed.noteId)
          if (opened) {
            existingEmbed.element.classList.add('ring-2', 'ring-lime-300')
            window.setTimeout(() => {
              existingEmbed.element.classList.remove('ring-2', 'ring-lime-300')
            }, 1200)

            toast.push({
              title: 'Existing annotation reused',
              description: 'Opened the embedded PDF annotation note for this attachment.',
            })
            return
          }
        }
      }

      const initialPdfData: PdfAnnotationData = {
        pdfStoragePath: detail.filePath,
        pages: [],
        currentPage: 0,
        totalPages: 0,
        zoom: 1,
      }

      try {
        const created = await createNote({
          title: annotationTitle,
          content: JSON.stringify(initialPdfData),
          folder_id: note?.folder_id ?? selectedFolderId ?? null,
          project_id: note?.project_id ?? null,
          note_type: 'pdf-annotation',
        })

        if (noteType === 'rich-text' && editorRef.current?.insertCustomBlock) {
          const embedPayload: PdfAnnotationEmbedPayload = {
            noteId: created.id,
            noteTitle: created.title || annotationTitle,
            sourcePath: detail.filePath,
            sourceName: detail.fileName || 'PDF',
            occurrenceIndex,
            createdAt: nowIso,
          }

          editorRef.current.insertCustomBlock('pdf-annotation-embed', embedPayload)
          const html = editorRef.current.getHTML()
          handleContentChange(html)
          setHasChanges(true)
        }

        toast.push({
          title: 'PDF annotation note created',
          description: 'Embedded annotation block added. Use Open to jump into the annotation note.',
        })
      } catch (error) {
        console.error('Failed to create PDF annotation note from file block:', error)
        toast.push({ title: 'Creation failed', description: 'Could not create PDF annotation note.' })
      }
    }

    const handlePreviewDocxFromFileBlock = (event: Event) => {
      const customEvent = event as CustomEvent<FileBlockPreviewDocxEventDetail>
      const detail = customEvent.detail
      if (!detail?.filePath) return
      
      setDocxPreview({
        isOpen: true,
        filePath: detail.filePath,
        fileName: detail.fileName
      })
    }

    const handleOpenEmbeddedPdfNote = async (event: Event) => {
      const target = event.target as HTMLElement | null
      if (!target) return
      const button = target.closest('[data-open-pdf-note-id]') as HTMLElement | null
      if (!button) return

      const editorElement = editorRef.current?.getRootElement()
      if (!editorElement || !editorElement.contains(button)) return

      event.preventDefault()
      const noteId = button.getAttribute('data-open-pdf-note-id')
      if (!noteId) return

      void openPdfAnnotationNote(noteId)
    }

    window.addEventListener(FILE_BLOCK_ANNOTATE_PDF_EVENT, handleAnnotatePdfFromFileBlock as EventListener)
    window.addEventListener(FILE_BLOCK_PREVIEW_DOCX_EVENT, handlePreviewDocxFromFileBlock as EventListener)
    window.addEventListener('click', handleOpenEmbeddedPdfNote)

    return () => {
      window.removeEventListener(FILE_BLOCK_ANNOTATE_PDF_EVENT, handleAnnotatePdfFromFileBlock as EventListener)
      window.removeEventListener(FILE_BLOCK_PREVIEW_DOCX_EVENT, handlePreviewDocxFromFileBlock as EventListener)
      window.removeEventListener('click', handleOpenEmbeddedPdfNote)
    }
  }, [
    allNotes,
    handleContentChange,
    note?.folder_id,
    note?.project_id,
    noteType,
    notes,
    onSelectNote,
    resolveFullNote,
    selectedFolderId,
    toast,
  ])

  const handleSave = useCallback(async (opts?: { isAuto?: boolean }) => {
    const isAuto = !!opts?.isAuto

    // If this is a manual save, cancel pending autosave
    if (!isAuto && autosaveTimeoutRef.current !== null) {
      window.clearTimeout(autosaveTimeoutRef.current)
      autosaveTimeoutRef.current = null
    }

    // For manual save, require title. For autosave, use fallback.
    const effectiveTitle = title.trim() || (isAuto ? 'Untitled' : '')
    if (!effectiveTitle) {
      if (!isAuto) {
        toast.push({
          title: 'Title required',
          description: 'Add a title before saving this note.',
          variant: 'warning',
        })
      }
      return
    }

    if (isAuto) {
      // mark autosave in-flight to avoid concurrent autosaves; use ref to avoid rerenders
      isAutosavingRef.current = true
      setIsAutosaving(true)
    } else {
      setIsSaving(true)
    }

    try {
      let savedRichTextContent: string | null = null

      if (noteType === 'drawing') {
        const drawingContent = JSON.stringify(drawingData)
        await onSave({
          title: effectiveTitle,
          content: drawingContent,
          note_type: 'drawing',
        }, isAuto)
      } else if (noteType === 'mindmap') {
        const mindmapContent = JSON.stringify(mindmapData)
        await onSave({
          title: effectiveTitle,
          content: mindmapContent,
          note_type: 'mindmap',
        }, isAuto)
      } else if (noteType === 'bullet-journal') {
        // Also persist entries to Supabase
        try { await bulletJournalRef.current?.saveToDb() } catch (e) { console.error('BJ saveToDb error', e) }
        const bjContent = JSON.stringify(bulletJournalData)
        await onSave({
          title: effectiveTitle,
          content: bjContent,
          note_type: 'bullet-journal',
        }, isAuto)
      } else if (noteType === 'data-sheet') {
        const dsContent = JSON.stringify(dataSheetData)
        await onSave({
          title: effectiveTitle,
          content: dsContent,
          note_type: 'data-sheet',
        }, isAuto)
      } else if (noteType === 'pdf-annotation') {
        const paContent = JSON.stringify(pdfAnnotationData)
        await onSave({
          title: effectiveTitle,
          content: paContent,
          note_type: 'pdf-annotation',
        }, isAuto)
      } else {
        let contentToSave = contentRef.current
        if (containsLegacyImageSources(contentToSave)) {
          const migration = await migrateLegacyImagesInHtml(contentToSave)
          if (migration.migratedCount > 0) {
            contentToSave = migration.html
            contentRef.current = contentToSave
            setContent(contentToSave)
            editorRef.current?.setHTML(contentToSave)
          }
        }

        await onSave({
          title: effectiveTitle,
          content: contentToSave,
          note_type: 'rich-text',
        }, isAuto)

        savedRichTextContent = contentToSave
      }

      if (noteType === 'rich-text' && note?.id && savedRichTextContent !== null) {
        try {
          const cleanupResult = await reconcileOrphanedImageAttachments(note.id, savedRichTextContent)
          if (cleanupResult.failedCount > 0) {
            toast.push({
              title: 'Some image cleanup failed',
              description: `${cleanupResult.failedCount} removed image attachment${cleanupResult.failedCount === 1 ? '' : 's'} could not be fully cleaned up.`,
            })
          }
        } catch (cleanupError) {
          console.error('Failed to reconcile note image attachments:', cleanupError)
        }
      }

      // Record exactly what we persisted. Dirty tracking compares data objects
      // by reference: if an edit landed while the save was in flight the
      // current object still differs, so the note stays dirty.
      savedEditorDataRef.current =
        noteType === 'drawing'
          ? drawingData
          : noteType === 'mindmap'
            ? mindmapData
            : noteType === 'bullet-journal'
              ? bulletJournalData
              : noteType === 'data-sheet'
                ? dataSheetData
                : noteType === 'pdf-annotation'
                  ? pdfAnnotationData
                  : null

      setHasChanges(false)
      setLastSaveTime(new Date())
      // Reset retry counter on success
      if (isAuto) autosaveRetryCountRef.current = 0
    } catch (error: any) {
      if (!isAuto) {
        toast.push({
          title: 'Save failed',
          description: error?.message || 'Could not save this note.',
          variant: 'error',
        })
      } else {
        console.error('Autosave failed:', error)

        // Conflicts and permanent sync errors will not succeed on retry; the
        // local copy is already safe and the sync indicator offers resolution.
        if (error?.name === 'NoteConflictError' || error?.name === 'NoteSyncError') {
          autosaveRetryCountRef.current = 0
          toast.push({
            title: error.name === 'NoteConflictError' ? 'Sync conflict' : 'Autosave needs attention',
            description: error.message,
            duration: 10000,
          })
          return
        }

        autosaveRetryCountRef.current++

        if (autosaveRetryCountRef.current <= MAX_AUTOSAVE_RETRIES) {
          // Retry with exponential backoff
          const retryDelay = Math.min(2000 * Math.pow(2, autosaveRetryCountRef.current - 1), 16000)
          // The note may have changed by the time the retry fires; saving then
          // would write this note's buffer into the one that is open now.
          const retryNoteId = note?.id
          // A newer edit may already have a save queued — that attempt is
          // sooner than the backoff and must not be pushed back by it.
          if (autosaveTimeoutRef.current === null) {
            scheduleAutosaveTimer(() => {
              if (renderedNoteIdRef.current !== retryNoteId) return
              if (!hasChangesRef.current || isSavingRef.current || isDeletingRef.current) return
              void handleSaveRef.current?.({ isAuto: true })
            }, retryDelay)
          }
        } else {
          // Max retries exceeded — notify user
          toast.push({
            title: 'Autosave failed',
            description: 'Changes could not be saved automatically. Please save manually.',
            duration: 8000,
          })
          autosaveRetryCountRef.current = 0
        }
      }
    } finally {
      if (isAuto) {
        isAutosavingRef.current = false
        setIsAutosaving(false)

        // An edit landed while this autosave was in flight (e.g. fast PDF page
        // switching). Save it now instead of waiting for another edit.
        if (autosaveQueuedRef.current) {
          autosaveQueuedRef.current = false
          const queuedNoteId = note?.id
          if (
            hasChangesRef.current &&
            queuedNoteId &&
            prevNoteIdRef.current === queuedNoteId
          ) {
            scheduleAutosaveTimer(() => {
              if (
                !isAutosavingRef.current &&
                handleSaveRef.current &&
                prevNoteIdRef.current === queuedNoteId
              ) {
                void handleSaveRef.current({ isAuto: true })
              }
            }, 0)
          }
        }
      } else {
        setIsSaving(false)
      }
    }
  }, [drawingData, mindmapData, bulletJournalData, dataSheetData, pdfAnnotationData, onSave, title, noteType, toast, migrateLegacyImagesInHtml, note?.id, reconcileOrphanedImageAttachments, scheduleAutosaveTimer])

  // Autosave: debounce saves after a short period of inactivity.
  useEffect(() => {
    const AUTOSAVE_DELAY = 2000 // ms

    // clear any existing autosave
    if (autosaveTimeoutRef.current !== null) {
      window.clearTimeout(autosaveTimeoutRef.current)
      autosaveTimeoutRef.current = null
    }

    // Only schedule autosave when there are unsaved changes, not currently saving/deleting.
    // Title is no longer required — autosave uses "Untitled" as fallback.
    if (!hasChanges || isSaving || isDeleting) {
      return
    }

    // The timer is debounced, so it outlives the render that scheduled it and
    // can fire after a note switch. Read the live refs — a stale closure here
    // would save the previous note's title/body (or drawing/mindmap payload)
    // into the note that is open by then.
    const timerNoteId = note?.id
    scheduleAutosaveTimer(() => {
      if (renderedNoteIdRef.current !== timerNoteId) return
      if (!hasChangesRef.current || isSavingRef.current || isDeletingRef.current) return
      // Avoid stacking a save on top of one that is still in flight; its
      // `finally` re-runs the queued save when it settles.
      if (isAutosavingRef.current) {
        autosaveQueuedRef.current = true
        return
      }
      void handleSaveRef.current?.({ isAuto: true })
    }, AUTOSAVE_DELAY)

    return () => {
      if (autosaveTimeoutRef.current !== null) {
        window.clearTimeout(autosaveTimeoutRef.current)
        autosaveTimeoutRef.current = null
      }
    }
  }, [title, content, drawingData, mindmapData, bulletJournalData, dataSheetData, pdfAnnotationData, noteType, hasChanges, isSaving, isDeleting, handleSave, note?.id, scheduleAutosaveTimer])

  // Keep ref in sync now that handleSave is declared
  handleSaveRef.current = handleSave

  /**
   * Lets the workspace persist debounced edits *before* it points the editor at
   * another note. Waiting matters because `onSave` resolves the target note from
   * the workspace selection: flushing after the switch would write the old
   * buffer into the newly selected note (or recreate a deleted one).
   */
  const flushPendingSave = useCallback(async () => {
    if (autosaveTimeoutRef.current !== null) {
      window.clearTimeout(autosaveTimeoutRef.current)
      autosaveTimeoutRef.current = null
    }

    // Let an in-flight autosave settle first; its queued follow-up would
    // otherwise be discarded by the note-id guard once the switch happens.
    if (isAutosavingRef.current) {
      const startedAt = Date.now()
      await new Promise<void>((resolve) => {
        const timer = window.setInterval(() => {
          if (!isAutosavingRef.current || Date.now() - startedAt > 3000) {
            window.clearInterval(timer)
            resolve()
          }
        }, 15)
      })
      if (autosaveTimeoutRef.current !== null) {
        window.clearTimeout(autosaveTimeoutRef.current)
        autosaveTimeoutRef.current = null
      }
      autosaveQueuedRef.current = false
    }

    if (!hasChangesRef.current) return
    await handleSaveRef.current?.({ isAuto: true })
  }, [])

  useImperativeHandle(
    ref,
    () => ({ flushPendingSave, toggleDetails: toggleDetailsHandle }),
    [flushPendingSave, toggleDetailsHandle],
  )

  // `next/dynamic` drops refs, so expose the same API through a stable callback.
  useEffect(() => {
    registerHandle?.({ flushPendingSave, toggleDetails: toggleDetailsHandle })
    return () => registerHandle?.(null)
  }, [flushPendingSave, registerHandle, toggleDetailsHandle])

  // Switching views unmounts the editor while edits may still sit inside the
  // autosave debounce window. Flush them so the AI handover (or any view
  // change) cannot silently drop the user's last keystrokes.
  useEffect(() => {
    return () => {
      if (!skipUnmountFlushRef.current && hasChangesRef.current && !isAutosavingRef.current) {
        void handleSaveRef.current?.({ isAuto: true })
      }
      onDirtyChangeRef.current?.(false)
    }
  }, [])

  const handleDelete = useCallback(async () => {
    if (!note || !onDelete) return

    // Deletion is undoable through the "Note deleted" toast, so no blocking
    // confirmation dialog is needed here.
    // A flush after deletion would recreate the note from the editor buffer.
    skipUnmountFlushRef.current = true
    setIsDeleting(true)
    try {
      await onDelete(note.id)
    } catch (error: any) {
      toast.push({
        title: 'Delete failed',
        description: error?.message || 'Could not delete this note.',
        variant: 'error',
      })
    } finally {
      setIsDeleting(false)
    }
  }, [note, onDelete, toast])

  const handleCancel = () => {
    if (hasChanges) {
      if (!confirm('You have unsaved changes. Are you sure you want to cancel?')) {
        return
      }
    }
    skipUnmountFlushRef.current = true
    onCancel?.()
  }

  const handleSetWordGoal = useCallback((goal: number | null) => {
    setWordGoal(goal)
    if (note?.id) {
      if (goal === null) {
        localStorage.removeItem(`wordGoal_${note.id}`)
      } else {
        localStorage.setItem(`wordGoal_${note.id}`, goal.toString())
      }
    }
    setShowWordGoalInput(false)
  }, [note?.id])

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      // "+" opens the block inserter at the caret — the same palette as `/`.
      // It must never swallow a literal "+" typed into the title, the find bar,
      // the link dialog or any other field, so it only fires while the caret is
      // inside the note body.
      const target = event.target as HTMLElement | null
      const editorElement = editorRef.current?.getRootElement() ?? null
      const typingInEditor =
        !!target && target.isContentEditable === true && !!editorElement?.contains(target)

      if (
        typingInEditor &&
        event.key === '+' &&
        noteType === 'rich-text' &&
        !isSaving &&
        !isDeleting
      ) {
        event.preventDefault()
        editorRef.current?.openSlashMenu()
        return
      }

      if (!(event.metaKey || event.ctrlKey)) return
      const key = event.key.toLowerCase()

      if (key === 's') {
        event.preventDefault()
        if (hasChanges && !isSaving) {
          handleSave()
        }
        return
      }

      if (key === 'enter') {
        event.preventDefault()
        if (!isSaving) {
          handleSave()
        }
      }
    }

    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [handleSave, hasChanges, isSaving, noteType, isDeleting])

  // Listen for selection changes to update active format states
  useEffect(() => {
    document.addEventListener('selectionchange', scheduleActiveFormatsUpdate)
    return () => {
      document.removeEventListener('selectionchange', scheduleActiveFormatsUpdate)
    }
  }, [scheduleActiveFormatsUpdate])

  useEffect(() => {
    resetFloatingToolbar()
  }, [resetFloatingToolbar, note])

  useEffect(() => {
    if (showTOC) {
      scheduleHeadingsUpdate()
    }
  }, [showTOC, scheduleHeadingsUpdate])

  useEffect(() => {
    scheduleActiveFormatsUpdate()
  }, [note, scheduleActiveFormatsUpdate])

  // Update last save display every 10 seconds
  useEffect(() => {
    if (!lastSaveTime) return
    
    const interval = setInterval(() => {
      // Force re-render by updating a dummy state (the memo will recalculate)
      setLastSaveTime(new Date(lastSaveTime))
    }, 10000)
    
    return () => clearInterval(interval)
  }, [lastSaveTime])

  const stats = useMemo(() => {
    const words = plainContent ? plainContent.split(/\s+/).filter(Boolean).length : 0
    return { characters: plainContent.length, words }
  }, [plainContent])

  const wordGoalProgress = useMemo(() => {
    if (!wordGoal) return null
    const percentage = Math.min((stats.words / wordGoal) * 100, 100)
    const isComplete = stats.words >= wordGoal
    return { percentage, isComplete }
  }, [wordGoal, stats.words])

  const notesForConnections = useMemo(() => {
    if (allNotes && allNotes.length > 0) return allNotes
    return notes || []
  }, [allNotes, notes])

  // Backlink detection needs note bodies, but loading every body at startup is
  // exactly what we are avoiding. Fetch a projected content index lazily when
  // the editor opens, and keep it out of the main workspace payload.
  const [backlinkIndex, setBacklinkIndex] = useState<NoteLinkIndexEntry[] | null>(null)
  useEffect(() => {
    if (!note?.id || (noteType !== 'rich-text' && noteType !== 'mindmap')) {
      setBacklinkIndex([])
      return
    }

    let cancelled = false
    void getNoteLinkIndex()
      .then((rows) => {
        if (!cancelled) setBacklinkIndex(rows)
      })
      .catch((error) => {
        console.error('Failed to load note link index:', error)
        if (!cancelled) setBacklinkIndex([])
      })

    return () => {
      cancelled = true
    }
  }, [note?.id, noteType])

  const folderPathMap = useMemo(() => {
    const map = new Map<string, string>()

    const walk = (nodes: any[], path: string[] = []) => {
      for (const node of nodes) {
        const nextPath = [...path, node.name]
        map.set(node.id, nextPath.join(' / '))
        if (Array.isArray(node.children) && node.children.length > 0) {
          walk(node.children, nextPath)
        }
      }
    }

    walk(folders || [])
    return map
  }, [folders])

  // Backlinks depend only on the note identity and the set of other notes —
  // NOT on the current note's content. Previously this was recomputed (and
  // every other note's HTML re-parsed) on each keystroke.
  const backlinks = useMemo(() => {
    if (!note?.id) return []

    return (backlinkIndex ?? [])
      .filter((candidate) => candidate.id !== note.id)
      .map((candidate) => {
        const relationCount = candidate.linkIds.filter((id) => id === note.id).length
        if (relationCount <= 0) return null

        return {
          id: candidate.id,
          title: candidate.title || 'Untitled note',
          folderPath: candidate.folder_id ? folderPathMap.get(candidate.folder_id) : 'All Notes',
          relationCount,
        }
      })
      .filter((item): item is { id: string; title: string; folderPath: string | undefined; relationCount: number } => !!item)
      .sort((a, b) => b.relationCount - a.relationCount || a.title.localeCompare(b.title))
  }, [note?.id, backlinkIndex, folderPathMap])

  // Outgoing link IDs from the current note — derived from the *deferred*
  // content so it doesn't re-parse on every keystroke (only when idle).
  const outgoingLinkIds = useMemo(() => {
    if (!note?.id) return new Set<string>()

    const source = noteType === 'mindmap' ? JSON.stringify(mindmapData ?? {}) : deferredContent
    return new Set(extractNoteLinkIdsFromContent(noteType, source).filter((id) => id !== note.id))
  }, [note?.id, noteType, note?.content, deferredContent, mindmapData])

  const outgoingLinks = useMemo(() => {
    return notesForConnections
      .filter((candidate) => outgoingLinkIds.has(candidate.id))
      .map((candidate) => ({
        id: candidate.id,
        title: candidate.title || 'Untitled note',
        folderPath: candidate.folder_id ? folderPathMap.get(candidate.folder_id) : 'All Notes',
      }))
  }, [notesForConnections, outgoingLinkIds, folderPathMap])

  const connectionData = useMemo(() => {
    if (!note?.id) {
      return {
        backlinks: [] as Array<{ id: string; title: string; folderPath?: string; relationCount: number }>,
        connectionsCount: 0,
        outgoingLinks: [] as Array<{ id: string; title: string; folderPath?: string }>,
      }
    }

    const allConnectionIds = new Set<string>(outgoingLinkIds)
    backlinks.forEach((item) => allConnectionIds.add(item.id))

    return {
      backlinks,
      connectionsCount: allConnectionIds.size,
      outgoingLinks,
    }
  }, [note?.id, backlinks, outgoingLinkIds, outgoingLinks])

  // Get folder path for display
  const folderPath = useMemo(() => {
    if (!note?.folder_id) return 'All Notes'
    
    const findFolderPath = (folderId: string, nodes: any[], path: string[] = []): string[] | null => {
      for (const node of nodes) {
        if (node.id === folderId) {
          return [...path, node.name]
        }
        if (node.children && node.children.length > 0) {
          const result = findFolderPath(folderId, node.children, [...path, node.name])
          if (result) return result
        }
      }
      return null
    }
    
    const path = findFolderPath(note.folder_id, folders)
    return path ? path.join(' / ') : 'All Notes'
  }, [note?.folder_id, folders])

  // Get project name for display
  const projectInfo = useMemo(() => {
    if (!note?.project_id) return null
    const project = projects.find(p => p.id === note.project_id)
    return project ? { name: project.name, color: project.color } : null
  }, [note?.project_id, projects])

  // Format last save time
  const lastSaveDisplay = useMemo(() => {
    if (!lastSaveTime) return null
    
    const now = new Date()
    const diffMs = now.getTime() - lastSaveTime.getTime()
    const diffSecs = Math.floor(diffMs / 1000)
    
    if (diffSecs < 10) return 'Just now'
    if (diffSecs < 60) return `${diffSecs}s ago`
    
    const diffMins = Math.floor(diffSecs / 60)
    if (diffMins < 60) return `${diffMins}m ago`
    
    const diffHours = Math.floor(diffMins / 60)
    return `${diffHours}h ago`
  }, [lastSaveTime])

  const downloadBlobFile = useCallback((fileName: string, blob: Blob) => {
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = fileName
    document.body.appendChild(anchor)
    anchor.click()
    document.body.removeChild(anchor)
    URL.revokeObjectURL(url)
  }, [])

  const downloadTextFile = useCallback((fileName: string, body: string, mimeType: string) => {
    const blob = new Blob([body], { type: mimeType })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = fileName
    document.body.appendChild(anchor)
    anchor.click()
    document.body.removeChild(anchor)
    URL.revokeObjectURL(url)
  }, [])

  const getStructuredExportContent = useCallback(() => {
    if (noteType === 'drawing') {
      return JSON.stringify(drawingData || { pages: [], width: 800, height: 600, currentPage: 0 }, null, 2)
    }
    if (noteType === 'mindmap') {
      return JSON.stringify(mindmapData || {}, null, 2)
    }
    if (noteType === 'bullet-journal') {
      return JSON.stringify(bulletJournalData || { entries: [] }, null, 2)
    }
    if (noteType === 'data-sheet') {
      return JSON.stringify(dataSheetData || { rows: [] }, null, 2)
    }
    if (noteType === 'pdf-annotation') {
      return JSON.stringify(pdfAnnotationData || {}, null, 2)
    }
    return contentRef.current
  }, [noteType, drawingData, mindmapData, bulletJournalData, dataSheetData, pdfAnnotationData])

  const serializeCurrentNoteContent = useCallback(() => {
    if (noteType === 'drawing') {
      return JSON.stringify(drawingData)
    }
    if (noteType === 'mindmap') {
      return JSON.stringify(mindmapData)
    }
    if (noteType === 'bullet-journal') {
      return JSON.stringify(bulletJournalData)
    }
    if (noteType === 'data-sheet') {
      return JSON.stringify(dataSheetData)
    }
    if (noteType === 'pdf-annotation') {
      return JSON.stringify(pdfAnnotationData)
    }
    return content
  }, [bulletJournalData, content, dataSheetData, drawingData, mindmapData, noteType, pdfAnnotationData])

  const buildShareMetadata = useCallback(async (serializedContent: string, type: NoteType): Promise<NoteShareMetadata | null> => {
    if (type !== 'pdf-annotation') {
      return null
    }

    const pdfData = safeParsePdfAnnotationData(serializedContent)
    if (!pdfData?.pdfStoragePath) {
      return null
    }

    try {
      const pdfUrl = await getFileSignedUrl(pdfData.pdfStoragePath, 60 * 60 * 24 * 30)
      return {
        pdfUrl,
        pdfStoragePath: pdfData.pdfStoragePath,
      }
    } catch (error) {
      console.error('Failed to create signed PDF URL for share:', error)
      return {
        pdfStoragePath: pdfData.pdfStoragePath,
      }
    }
  }, [])

  const {
    shareRecord,
    isLoadingShare,
    isPublishingShare,
    isUnpublishingShare,
    shareUrl,
    sharePublishedDisplay,
    shareHint,
    copyShareLink: handleCopyShareLink,
    openSharePage: handleOpenSharePage,
    publishShare: handlePublishShare,
    unpublishShare: handleUnpublishShare,
  } = useNoteShare({
    noteId: note?.id,
    hasChanges,
    save: handleSave,
    toast,
    buildMetadata: buildShareMetadata,
  })

  const handleExportMarkdown = useCallback(() => {
    const fileBase = sanitizePathSegment(title || note?.title || '', 'untitled-note')

    if (noteType === 'rich-text') {
      const markdown = editorRef.current?.getMarkdown() || htmlToMarkdown(contentRef.current)
      downloadTextFile(`${fileBase}.md`, markdown, 'text/markdown;charset=utf-8')
      toast.push({ title: 'Markdown exported' })
      return
    }

    const structured = getStructuredExportContent()
    const markdown = `# ${title || note?.title || 'Untitled note'}\n\nType: ${noteType}\n\n\`\`\`json\n${structured}\n\`\`\`\n`
    downloadTextFile(`${fileBase}.md`, markdown, 'text/markdown;charset=utf-8')
    toast.push({ title: 'Markdown exported' })
  }, [title, note?.title, noteType, getStructuredExportContent, downloadTextFile, toast])

  const handleExportDocx = useCallback(async () => {
    const fileBase = sanitizePathSegment(title || note?.title || '', 'untitled-note')
    const docTitle = title || note?.title || 'Untitled note'

    if (noteType !== 'rich-text') {
      toast.push({ title: 'DOCX export only supported for Rich Text notes' })
      return
    }

    try {
      toast.push({ title: 'Generating DOCX…' })

      let bodyHtml = editorRef.current?.getHTML() || contentRef.current

      // Convert checklist checkboxes to visual representation for Word
      bodyHtml = bodyHtml
        .replace(/<input[^>]*type="checkbox"[^>]*checked[^>]*>/gi, '☑ ')
        .replace(/<input[^>]*type="checkbox"[^>]*>/gi, '☐ ')

      // Wrap images in paragraph tags if they're bare
      bodyHtml = bodyHtml.replace(
        /<img([^>]*)>/gi,
        '<p><img$1 style="max-width:100%;height:auto;"></p>'
      )

      const now = new Date()
      const dateStr = now.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })

      const htmlContent = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    @page { margin: 1in; }
    body, p, h1, h2, h3, h4, h5, h6, ul, ol, li, table, th, td, blockquote, div {
      font-family: Calibri, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    }
    body { font-size: 11pt; line-height: 1.6; color: #1a1a1a; }
    h1 { font-size: 26pt; font-weight: bold; margin-top: 0pt; margin-bottom: 6pt; color: #1a1a1a; }
    h2 { font-size: 20pt; font-weight: bold; margin-top: 18pt; margin-bottom: 8pt; color: #2c2c2c; }
    h3 { font-size: 15pt; font-weight: bold; margin-top: 16pt; margin-bottom: 6pt; color: #2c2c2c; }
    h4 { font-size: 13pt; font-weight: bold; margin-top: 14pt; margin-bottom: 6pt; }
    h5 { font-size: 12pt; font-weight: bold; margin-top: 12pt; margin-bottom: 4pt; }
    h6 { font-size: 11pt; font-weight: bold; margin-top: 10pt; margin-bottom: 4pt; color: #555; }
    p { margin-top: 0; margin-bottom: 8pt; }
    table { border-collapse: collapse; width: 100%; margin-top: 8pt; margin-bottom: 12pt; }
    th { border: 1px solid #999; padding: 6pt 8pt; background-color: #f2f2f2; font-weight: bold; text-align: left; }
    td { border: 1px solid #bbb; padding: 6pt 8pt; vertical-align: top; }
    tr:nth-child(even) td { background-color: #fafafa; }
    blockquote {
      margin: 10pt 0;
      padding: 8pt 14pt;
      border-left: 4px solid #94a3b8;
      color: #4b5563;
      font-style: italic;
      background-color: #f8fafc;
    }
    pre {
      font-family: "Courier New", Consolas, monospace;
      background-color: #f4f4f5;
      padding: 10pt 12pt;
      border: 1px solid #d4d4d8;
      border-radius: 4pt;
      font-size: 9.5pt;
      line-height: 1.4;
      white-space: pre-wrap;
      word-break: break-word;
    }
    code {
      font-family: "Courier New", Consolas, monospace;
      background-color: #f4f4f5;
      padding: 1pt 3pt;
      border-radius: 2pt;
      font-size: 9.5pt;
    }
    ul, ol { margin-top: 4pt; margin-bottom: 8pt; padding-left: 24pt; }
    li { margin-bottom: 3pt; }
    hr { border: none; border-top: 1px solid #d1d5db; margin: 16pt 0; }
    a { color: #2563eb; text-decoration: underline; }
    img { max-width: 100%; height: auto; }
    mark { background-color: #fef08a; padding: 1pt 2pt; }
    s, del, strike { text-decoration: line-through; color: #888; }
    .doc-title { font-size: 28pt; font-weight: bold; margin-bottom: 4pt; color: #111; }
    .doc-meta { font-size: 10pt; color: #666; margin-bottom: 24pt; border-bottom: 1px solid #e5e7eb; padding-bottom: 12pt; }
  </style>
</head>
<body>
  <div class="doc-title">${escapeHtml(docTitle)}</div>
  <div class="doc-meta">${escapeHtml(dateStr)}</div>
  ${bodyHtml}
</body>
</html>`
      
      const { asBlob } = await import('html-docx-js-typescript')
      const blob = await asBlob(htmlContent, { 
        margins: { top: 1440, right: 1440, bottom: 1440, left: 1440 } 
      }) as Blob
      
      downloadBlobFile(`${fileBase}.docx`, blob)
      toast.push({ title: 'DOCX exported' })
    } catch (error) {
      console.error('Export docx error:', error)
      toast.push({ title: 'Failed to export DOCX' })
    }
  }, [title, note?.title, noteType, downloadBlobFile, toast])

  const handleExportHtml = useCallback(() => {
    const fileBase = sanitizePathSegment(title || note?.title || '', 'untitled-note')
    const docTitle = escapeHtml(title || note?.title || 'Untitled note')
    const bodyHtml = noteType === 'rich-text'
      ? (editorRef.current?.getHTML() || contentRef.current)
      : `<pre>${escapeHtml(getStructuredExportContent())}</pre>`

    const htmlContent = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${docTitle}</title>
  <style>
    :root { color-scheme: light dark; }
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      max-width: 780px;
      margin: 0 auto;
      padding: 40px 24px;
      line-height: 1.65;
      color: #1a1a1a;
      background: #fff;
    }
    @media (prefers-color-scheme: dark) {
      body { background: #1a2118; color: #e2e8f0; }
      pre, code { background: #2e362c; border-color: #3e483c; }
      td, th { border-color: #3e483c; }
      th { background: #2e362c; }
      blockquote { border-color: #4a5568; color: #94a3b8; background: #2e362c; }
      a { color: #60a5fa; }
      hr { border-color: #3e483c; }
    }
    h1 { font-size: 2em; margin: 0 0 0.2em; font-weight: 700; }
    h2 { font-size: 1.5em; margin-top: 1.5em; }
    h3 { font-size: 1.25em; margin-top: 1.3em; }
    p { margin: 0 0 1em; }
    a { color: #2563eb; }
    img { max-width: 100%; height: auto; border-radius: 6px; }
    table { border-collapse: collapse; width: 100%; margin: 1em 0; }
    th, td { border: 1px solid #e5e7eb; padding: 8px 12px; text-align: left; }
    th { background: #f9fafb; font-weight: 600; }
    pre { background: #f8fafc; border: 1px solid #e5e7eb; border-radius: 6px; padding: 14px; overflow-x: auto; font-size: 0.9em; }
    code { font-family: "SF Mono", Consolas, "Liberation Mono", Menlo, monospace; background: #f1f5f9; padding: 2px 5px; border-radius: 3px; font-size: 0.9em; }
    pre code { background: none; padding: 0; }
    blockquote { margin: 1em 0; padding: 10px 16px; border-left: 4px solid #cbd5e1; color: #4b5563; font-style: italic; background: #f8fafc; border-radius: 0 6px 6px 0; }
    hr { border: none; border-top: 1px solid #e5e7eb; margin: 2em 0; }
    ul, ol { padding-left: 1.5em; }
    li { margin-bottom: 0.3em; }
    mark { background: #fef08a; padding: 2px 4px; border-radius: 2px; }
    .meta { font-size: 0.85em; color: #6b7280; margin-bottom: 2em; padding-bottom: 1em; border-bottom: 1px solid #e5e7eb; }
  </style>
</head>
<body>
  <h1>${docTitle}</h1>
  <div class="meta">Exported on ${new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</div>
  ${bodyHtml}
</body>
</html>`

    downloadTextFile(`${fileBase}.html`, htmlContent, 'text/html;charset=utf-8')
    toast.push({ title: 'HTML exported' })
  }, [title, note?.title, noteType, getStructuredExportContent, downloadTextFile, toast])

  const handleExportPlainText = useCallback(() => {
    const fileBase = sanitizePathSegment(title || note?.title || '', 'untitled-note')
    const docTitle = title || note?.title || 'Untitled note'

    let plainText: string
    if (noteType === 'rich-text') {
      const html = editorRef.current?.getHTML() || contentRef.current
      // Parse HTML and extract text with basic formatting
      const div = document.createElement('div')
      div.innerHTML = html

      const extractText = (node: Node): string => {
        if (node.nodeType === Node.TEXT_NODE) return node.textContent || ''
        if (node.nodeType !== Node.ELEMENT_NODE) return ''

        const el = node as HTMLElement
        const tag = el.tagName.toLowerCase()
        const children = Array.from(el.childNodes).map(extractText).join('')

        switch (tag) {
          case 'h1': return `${children.trim()}\n${'='.repeat(Math.min(children.trim().length, 60))}\n\n`
          case 'h2': return `${children.trim()}\n${'-'.repeat(Math.min(children.trim().length, 60))}\n\n`
          case 'h3': case 'h4': case 'h5': case 'h6':
            return `${children.trim()}\n\n`
          case 'p': return `${children}\n\n`
          case 'br': return '\n'
          case 'li': {
            const checkbox = el.querySelector('input[type="checkbox"]') as HTMLInputElement | null
            if (checkbox) {
              const checked = checkbox.checked || checkbox.getAttribute('data-checked') === 'true'
              return `  ${checked ? '[x]' : '[ ]'} ${children.trim()}\n`
            }
            return `  • ${children.trim()}\n`
          }
          case 'ul': case 'ol': return `${children}\n`
          case 'blockquote': return children.trim().split('\n').map(l => `  | ${l}`).join('\n') + '\n\n'
          case 'pre': return `---\n${children.trim()}\n---\n\n`
          case 'hr': return '\n' + '─'.repeat(40) + '\n\n'
          case 'table': {
            const rows = Array.from(el.querySelectorAll('tr'))
            const data = rows.map(r =>
              Array.from(r.querySelectorAll('th, td')).map(c => (c.textContent || '').trim())
            )
            if (data.length === 0) return ''
            const colWidths = data[0].map((_, ci) =>
              Math.max(...data.map(row => (row[ci] || '').length), 3)
            )
            return data.map((row, ri) => {
              const line = row.map((cell, ci) => cell.padEnd(colWidths[ci])).join('  |  ')
              if (ri === 0) {
                return line + '\n' + colWidths.map(w => '-'.repeat(w)).join('--+--')
              }
              return line
            }).join('\n') + '\n\n'
          }
          default: return children
        }
      }

      plainText = `${docTitle}\n${'='.repeat(docTitle.length)}\n\n${extractText(div).replace(/\n{3,}/g, '\n\n').trim()}\n`
    } else {
      plainText = `${docTitle}\n\n${getStructuredExportContent()}`
    }

    downloadTextFile(`${fileBase}.txt`, plainText, 'text/plain;charset=utf-8')
    toast.push({ title: 'Plain text exported' })
  }, [title, note?.title, noteType, getStructuredExportContent, downloadTextFile, toast])

  const handleImportDocx = useCallback(() => {
    if (noteType !== 'rich-text') {
      toast.push({
        title: 'DOCX import needs a text note',
        description: 'Open or create a rich-text note to import a document.',
        variant: 'warning',
      })
      return
    }
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.docx'
    input.onchange = async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0]
      if (!file) return
      try {
        const arrayBuffer = await file.arrayBuffer()
        const mammoth = (await import('mammoth')).default
        
        // Map common Word styles to HTML tags for better RichTextEditor compatibility
        const options = {
          styleMap: [
            "p[style-name='Title'] => h1:fresh",
            "p[style-name='Subtitle'] => h2:fresh",
            "p[style-name='Quote'] => blockquote:fresh",
            "p[style-name='Intense Quote'] => blockquote:fresh",
            "p[style-name='Code'] => pre:fresh",
            "r[style-name='Strong'] => strong",
            "r[style-name='Emphasis'] => em",
            "r[style-name='Strike'] => s",
            "r[style-name='Code'] => code"
          ]
        }
        
        const result = await mammoth.convertToHtml({ arrayBuffer }, options)
        const DOMPurify = (await import('dompurify')).default
        
        // mammoth usually returns paragraphs, we need to clean them gently
        let plainHtml = result.value.replace(/<p><\/p>/g, '')
        
        const allowedTags = [
          'b', 'i', 'em', 'strong', 'a', 'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 
          'ul', 'ol', 'li', 'br', 'img', 'table', 'tr', 'td', 'th', 'tbody', 'thead', 
          'hr', 'code', 'pre', 's', 'strike', 'blockquote', 'sub', 'sup'
        ]
        const allowedAttributes = ['href', 'target', 'src', 'alt', 'title']
        
        let cleanHtml = ''
        if (typeof window !== 'undefined' && typeof DOMPurify.sanitize === 'function') {
           cleanHtml = DOMPurify.sanitize(plainHtml, {
             ALLOWED_TAGS: allowedTags,
             ALLOWED_ATTR: allowedAttributes
           })
        } else {
           cleanHtml = plainHtml
        }
        
        // Set content through the editor handle so the (now uncontrolled) editor
        // reflects the imported HTML without relying on the `value` prop.
        const current = editorRef.current?.getHTML() ?? contentRef.current
        const nextHtml = current.trim() === '' || current === '<p></p>'
          ? cleanHtml
          : current + '<hr>' + cleanHtml
        if (!editorRef.current) {
          toast.push({
            title: 'DOCX could not be imported',
            description: 'The text editor is not ready yet. Try again in a moment.',
            variant: 'error',
          })
          return
        }
        editorRef.current.setHTML(nextHtml)
        
        if (editorRef.current) {
             editorRef.current.focus()
             // wait for render then scroll
             setTimeout(() => {
                 editorRef.current?.focus()
             }, 100)
        }
        
        toast.push({ title: 'DOCX imported' })
      } catch (error) {
        console.error('Import docx error:', error)
        toast.push({ title: 'Failed to import DOCX' })
      }
    }
    input.click()
  }, [toast])

  const handleExportPdf = useCallback(async () => {
    const fileBase = sanitizePathSegment(title || note?.title || '', 'untitled-note')
    const printableTitle = title || note?.title || 'Untitled note'
    const bodyHtml = noteType === 'rich-text'
      ? (editorRef.current?.getHTML() || contentRef.current)
      : `<pre>${escapeHtml(getStructuredExportContent())}</pre>`

    try {
      toast.push({ title: 'Generating PDF…' })

      // Create an off-screen container for rendering
      const container = document.createElement('div')
      container.style.cssText = 'position:fixed;left:-9999px;top:0;width:794px;padding:40px;background:white;color:#111827;font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;font-size:14px;line-height:1.6;'
      container.innerHTML = `<h1 style="margin:0 0 20px;font-size:24px;font-weight:700;">${escapeHtml(printableTitle)}</h1>${bodyHtml}`

      // Force light theme styles for rendering
      container.querySelectorAll('*').forEach(el => {
        const htmlEl = el as HTMLElement
        htmlEl.style.colorScheme = 'light'
      })

      // Style tables, code blocks, blockquotes for PDF
      container.querySelectorAll('table').forEach(t => {
        const table = t as HTMLElement
        table.style.borderCollapse = 'collapse'
        table.style.width = '100%'
        table.style.marginBottom = '12px'
      })
      container.querySelectorAll('td, th').forEach(c => {
        const cell = c as HTMLElement
        cell.style.border = '1px solid #e5e7eb'
        cell.style.padding = '6px 8px'
        cell.style.verticalAlign = 'top'
      })
      container.querySelectorAll('pre').forEach(p => {
        const pre = p as HTMLElement
        pre.style.background = '#f8fafc'
        pre.style.border = '1px solid #e5e7eb'
        pre.style.borderRadius = '6px'
        pre.style.padding = '12px'
        pre.style.whiteSpace = 'pre-wrap'
        pre.style.wordBreak = 'break-word'
        pre.style.fontFamily = 'monospace'
        pre.style.fontSize = '12px'
      })
      container.querySelectorAll('blockquote').forEach(bq => {
        const el = bq as HTMLElement
        el.style.borderLeft = '4px solid #cbd5e1'
        el.style.paddingLeft = '14px'
        el.style.margin = '12px 0'
        el.style.color = '#4b5563'
        el.style.fontStyle = 'italic'
      })
      container.querySelectorAll('img').forEach(img => {
        const imgEl = img as HTMLImageElement
        imgEl.style.maxWidth = '100%'
        imgEl.style.height = 'auto'
      })
      container.querySelectorAll('code').forEach(c => {
        const el = c as HTMLElement
        if (el.parentElement?.tagName !== 'PRE') {
          el.style.background = '#f1f5f9'
          el.style.padding = '2px 5px'
          el.style.borderRadius = '3px'
          el.style.fontFamily = 'monospace'
          el.style.fontSize = '0.9em'
        }
      })
      container.querySelectorAll('a').forEach(a => {
        const el = a as HTMLElement
        el.style.color = '#2563eb'
        el.style.textDecoration = 'underline'
      })

      document.body.appendChild(container)

      const html2canvas = (await import('html2canvas')).default
      const { jsPDF } = await import('jspdf')

      const canvas = await html2canvas(container, {
        scale: 2,
        useCORS: true,
        allowTaint: true,
        backgroundColor: '#ffffff',
        logging: false,
      })

      document.body.removeChild(container)

      // A4 dimensions in mm
      const pageWidth = 210
      const pageHeight = 297
      const margin = 15
      const contentWidth = pageWidth - margin * 2
      const contentHeight = pageHeight - margin * 2

      const imgWidth = contentWidth
      const imgHeight = (canvas.height * contentWidth) / canvas.width

      const pdf = new jsPDF('p', 'mm', 'a4')

      // Multi-page support
      let remainingHeight = imgHeight
      let srcY = 0
      let pageIndex = 0

      while (remainingHeight > 0) {
        if (pageIndex > 0) pdf.addPage()

        const sliceHeight = Math.min(contentHeight, remainingHeight)
        const srcSliceHeight = (sliceHeight / imgHeight) * canvas.height

        // Create a slice canvas for this page
        const sliceCanvas = document.createElement('canvas')
        sliceCanvas.width = canvas.width
        sliceCanvas.height = srcSliceHeight
        const ctx = sliceCanvas.getContext('2d')
        if (ctx) {
          ctx.fillStyle = '#ffffff'
          ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height)
          ctx.drawImage(canvas, 0, srcY, canvas.width, srcSliceHeight, 0, 0, canvas.width, srcSliceHeight)
        }

        const sliceData = sliceCanvas.toDataURL('image/jpeg', 0.95)
        pdf.addImage(sliceData, 'JPEG', margin, margin, imgWidth, sliceHeight)

        srcY += srcSliceHeight
        remainingHeight -= contentHeight
        pageIndex++
      }

      // Add page numbers
      const totalPages = pdf.getNumberOfPages()
      for (let i = 1; i <= totalPages; i++) {
        pdf.setPage(i)
        pdf.setFontSize(9)
        pdf.setTextColor(150)
        pdf.text(`${i} / ${totalPages}`, pageWidth / 2, pageHeight - 8, { align: 'center' })
      }

      pdf.save(`${fileBase}.pdf`)
      toast.push({ title: 'PDF exported' })
    } catch (error) {
      console.error('Export PDF error:', error)
      // Fallback to print dialog
      const htmlContent = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(printableTitle)}</title>
    <style>
      :root { color-scheme: light; }
      body { font-family: Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; margin: 32px; color: #111827; }
      h1 { margin: 0 0 20px; font-size: 24px; }
      pre { white-space: pre-wrap; word-break: break-word; background: #f8fafc; border: 1px solid #e5e7eb; border-radius: 8px; padding: 12px; }
      img { max-width: 100%; height: auto; }
      table { border-collapse: collapse; width: 100%; }
      td, th { border: 1px solid #e5e7eb; padding: 6px; vertical-align: top; }
    </style>
  </head>
  <body>
    <h1>${escapeHtml(printableTitle)}</h1>
    ${bodyHtml}
  </body>
</html>`

      const blob = new Blob([htmlContent], { type: 'text/html;charset=utf-8' })
      const blobUrl = URL.createObjectURL(blob)
      const printWindow = window.open(blobUrl, '_blank', 'width=980,height=1200')
      if (printWindow) {
        printWindow.onload = () => {
          URL.revokeObjectURL(blobUrl)
          printWindow.focus()
          printWindow.print()
        }
        window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000)
        toast.push({ title: 'Print dialog opened (fallback)', description: 'Choose "Save as PDF" to export.' })
      } else {
        URL.revokeObjectURL(blobUrl)
        toast.push({ title: 'Could not export PDF' })
      }
    }
  }, [title, note?.title, noteType, getStructuredExportContent, toast])

  const handleSelectBacklink = useCallback(async (noteId: string) => {
    const row = notesForConnections.find((item) => item.id === noteId)
    let targetNote: LibNote | null = null
    try {
      targetNote = row ? await resolveFullNote(row) : await getNote(noteId)
    } catch {
      targetNote = null
    }
    if (targetNote) {
      onSelectNote(targetNote)
    } else {
      toast.push({ title: 'Note not found', description: 'The related note could not be found.' })
    }
  }, [notesForConnections, onSelectNote, resolveFullNote, toast])

  const handleSelectOutgoing = useCallback(async (noteId: string) => {
    const row = notesForConnections.find((item) => item.id === noteId)
    let targetNote: LibNote | null = null
    try {
      targetNote = row ? await resolveFullNote(row) : await getNote(noteId)
    } catch {
      targetNote = null
    }
    if (targetNote) {
      onSelectNote(targetNote)
    } else {
      toast.push({ title: 'Note not found', description: 'The linked note could not be found.' })
    }
  }, [notesForConnections, onSelectNote, resolveFullNote, toast])


  const textNotesForMindmap = useMemo(
    () => (allNotes ?? []).filter((item) => item.note_type === 'rich-text'),
    [allNotes]
  )

  const mindmapTextNotes = useMemo(
    () =>
      textNotesForMindmap.map((item) => ({
        id: item.id,
        title: item.title || 'Untitled',
        // Bodies are resolved on demand via resolveTextNote.
        content: '',
      })),
    [textNotesForMindmap]
  )

  const handleCreateTextNoteFromMindmap = useCallback(
    async ({ title: sourceTitle, description }: { title: string; description: string }) => {
      const title = sourceTitle.trim() || 'Untitled Note'
      const descriptionHtml = description.trim()
        ? `<p>${escapeHtml(description).replace(/\n/g, '<br>')}</p>`
        : ''

      const created = await createNote({
        title,
        content: descriptionHtml,
        folder_id: note?.folder_id ?? selectedFolderId ?? null,
        project_id: note?.project_id ?? null,
        note_type: 'rich-text',
      })

      toast.push({ title: 'Text note created', description: `"${created.title || title}" linked to node.` })

      return {
        id: created.id,
        title: created.title || title,
        content: created.content || descriptionHtml,
      }
    },
    [note?.folder_id, note?.project_id, selectedFolderId, toast]
  )

  const handleOpenTextNoteFromMindmap = useCallback(
    async (noteId: string) => {
      const row = (allNotes ?? []).find((item) => item.id === noteId)
      let targetNote: LibNote | null = null
      try {
        targetNote = row ? await resolveFullNote(row) : await getNote(noteId)
      } catch {
        targetNote = null
      }
      if (!targetNote) {
        toast.push({ title: 'Note not found', description: 'The linked note could not be opened.' })
        return
      }
      onSelectNote(targetNote)
    },
    [allNotes, onSelectNote, resolveFullNote, toast]
  )

  // Mindmap note links occasionally need the note body. Load it on demand so
  // the workspace does not fetch every note body up front.
  const resolveMindmapTextNote = useCallback(
    async (noteId: string) => {
      const row = (allNotes ?? []).find((item) => item.id === noteId)
      try {
        const full = row ? await resolveFullNote(row) : await getNote(noteId)
        if (!full) return null
        return { id: full.id, title: full.title || 'Untitled', content: full.content || '' }
      } catch {
        return null
      }
    },
    [allNotes, resolveFullNote]
  )

  // Stabilized props for the memoized RichTextEditor so typing doesn't
  // recreate these references (which would defeat memoization).
  const editorCustomBlocks = useMemo(() => [
    noteLinkBlock,
    imageBlock,
    dataSheetTableBlock,
    fileBlock,
    pdfAnnotationEmbedBlock,
    {
      type: 'table',
      render: (payload?: any) => {
        const rows = (payload && payload.rows) || 3
        const cols = (payload && payload.cols) || 3
        let html = '<div class="overflow-auto my-2"><table class="min-w-full table-fixed border-collapse">'
        for (let r = 0; r < rows; r++) {
          html += '<tr>'
          for (let c = 0; c < cols; c++) {
            html += '<td class="border px-2 py-1 align-top">' + (r === 0 ? '<strong>Header</strong>' : '&nbsp;') + '</td>'
          }
          html += '</tr>'
        }
        html += '</table></div>'
        return html
      },
      parse: (el: HTMLElement) => {
        // naive parse: count rows/cols
        const table = el.querySelector('table')
        if (!table) return { rows: 0, cols: 0 }
        const rows = table.querySelectorAll('tr').length
        const firstRow = table.querySelector('tr')
        const cols = firstRow ? firstRow.querySelectorAll('td,th').length : 0
        return { rows, cols }
      }
    }
  ], [])

  const handleImagePaste = useCallback(async (file: File) => {
    try {
      return await uploadAndBuildImagePayload(file, 'paste')
    } catch (error) {
      console.error('Paste upload failed:', error)
      toast.push({ title: 'Paste failed', description: 'Could not upload pasted image.' })
      return null
    }
  }, [uploadAndBuildImagePayload, toast])

  const handleImageDrop = useCallback(async (file: File) => {
    try {
      return await uploadAndBuildImagePayload(file, 'drop')
    } catch (error) {
      console.error('Drop upload failed:', error)
      toast.push({ title: 'Drop failed', description: 'Could not upload dropped image.' })
      return null
    }
  }, [uploadAndBuildImagePayload, toast])

  const handleEditorCustomCommand = useCallback((commandId: string) => {
    if (commandId === 'note-link') {
      saveNoteLinkSelection()
      setShowNoteLinkDialog(true)
      return
    }

    if (commandId === 'data-sheet-table') {
      saveNoteLinkSelection()
      setShowDataSheetPicker(true)
      return
    }

    if (commandId === 'file') {
      saveNoteLinkSelection()
      setShowFilePicker(true)
      return
    }

    if (commandId === 'image') {
      void handleInsertImage()
    }
  }, [handleInsertImage, saveNoteLinkSelection])

  // Stable callbacks for the memoized NoteDetailsSidebar
  const handleScrollToHeading = useCallback((headingId: string) => {
    editorRef.current?.scrollToHeading(headingId)
  }, [])

  const openSettings = useCallback(() => setShowSettings(true), [])
  const openConnections = useCallback(() => setShowKnowledgeGraph(true), [])
  const toggleRightSidebar = useCallback(() => setRightSidebarCollapsed((prev) => !prev), [])
  const closeCompactDetails = useCallback(() => setCompactDetailsOpen(false), [])
  const handleManualSave = useCallback(() => { void handleSave() }, [handleSave])

  // Editor-chrome presentation only (no behaviour): the note-type chip and the
  // quiet save indicator that live in the document header.
  const typePresentation = getNoteTypePresentation(noteType)
  const TypeChipIcon = NOTE_TYPE_CHIP_ICONS[typePresentation.iconKey]
  const saveState: { label: string; tone: 'accent' | 'warning' | 'success' } | null =
    isSaving || isAutosaving
      ? { label: 'Saving…', tone: 'accent' }
      : hasChanges
        ? { label: 'Unsaved', tone: 'warning' }
        : lastSaveDisplay
          ? { label: `Saved ${lastSaveDisplay}`, tone: 'success' }
          : null

  return (
    <>
      {/* Right Sidebar — Note Details */}
      {!isMobile && (!compactDetails || compactDetailsOpen) && (
        <NoteDetailsSidebar
          noteId={note?.id}
          isNewNote={!note}
          noteType={noteType}
          title={title}
          onSave={handleManualSave}
          onDelete={note && onDelete ? handleDelete : undefined}
          isSaving={isSaving || isAutosaving}
          isDeleting={isDeleting}
          hasChanges={hasChanges}
          lastSaveDisplay={lastSaveDisplay}
          folderPath={folderPath}
          projectInfo={projectInfo}
          stats={stats}
          headings={headings}
          onScrollToHeading={handleScrollToHeading}
          wordGoal={wordGoal}
          wordGoalProgress={wordGoalProgress}
          onSetWordGoal={handleSetWordGoal}
          onOpenSettings={openSettings}
          onExportMarkdown={handleExportMarkdown}
          onExportPdf={handleExportPdf}
          onExportDocx={noteType === 'rich-text' ? handleExportDocx : undefined}
          onExportHtml={handleExportHtml}
          onExportPlainText={handleExportPlainText}
          onImportDocx={noteType === 'rich-text' ? handleImportDocx : undefined}
          onOpenConnections={openConnections}
          backlinks={connectionData.backlinks}
          connectionsCount={connectionData.connectionsCount}
          onSelectBacklink={handleSelectBacklink}
          outgoingLinks={connectionData.outgoingLinks}
          onSelectOutgoing={handleSelectOutgoing}
          shareUrl={shareUrl}
          shareHint={shareHint}
          sharePublishedDisplay={sharePublishedDisplay}
          onPublish={handlePublishShare}
          onUnpublish={shareRecord ? handleUnpublishShare : undefined}
          onCopyShareLink={shareUrl ? handleCopyShareLink : undefined}
          onOpenSharePage={shareUrl ? handleOpenSharePage : undefined}
          isPublishing={isLoadingShare || isPublishingShare}
          isUnpublishing={isUnpublishingShare}
          canPublish={!!note?.id}
          collapsed={compactDetails ? false : rightSidebarCollapsed}
          onToggleCollapsed={compactDetails ? closeCompactDetails : toggleRightSidebar}
          overlay={compactDetails}
        />
      )}

      {/* Clean Editor Area */}
      <div
        className="flex h-full flex-col text-foreground"
        style={!isMobile ? { paddingRight: rightSidebarOffset } : undefined}
      >
        <div className="min-h-0 flex-1">
          <div className="h-full w-full">
            <div className="relative flex h-full flex-col overflow-hidden rounded-3xl shadow-glass">
              {/* Glass underlay — the blurred surface deliberately sits on a child
                  element: a backdrop-filtered ancestor would become the containing
                  block for the editor's fixed popovers (link card, find bar, table
                  toolbar) and throw their viewport math off. */}
              <div
                aria-hidden
                className="glass pointer-events-none rounded-3xl"
                style={{ position: 'absolute', inset: 0 }}
              />
              {/* Document header — inline title (works at every width) */}
              <div className="relative flex shrink-0 items-center gap-1.5 px-2 py-2 sm:gap-3 sm:px-6">
                {isMobile && onBack ? (
                  <button
                    type="button"
                    onClick={onBack}
                    className="focus-ring flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted transition-colors active:bg-surface-hover"
                    aria-label="Back to notes"
                    title="Back to notes"
                  >
                    <ChevronLeft size={22} aria-hidden />
                  </button>
                ) : null}
                <span
                  className="hidden h-6 shrink-0 items-center gap-1.5 rounded-full border border-border bg-surface pl-1 pr-2.5 sm:flex"
                  title={typePresentation.label}
                >
                  <span className="flex h-4 w-4 items-center justify-center rounded-full bg-surface-hover">
                    <TypeChipIcon size={10} className={typePresentation.iconClassName} />
                  </span>
                  <span className="text-[11px] font-medium tracking-[-0.01em] text-foreground">
                    {typePresentation.label}
                  </span>
                </span>

                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur()
                  }}
                  placeholder="Untitled note"
                  aria-label="Note title"
                  disabled={isDeleting}
                  enterKeyHint="done"
                  className="-mx-1 min-h-[44px] min-w-0 flex-1 truncate rounded-md border-0 bg-transparent px-1 py-1 text-base font-semibold tracking-[-0.01em] text-foreground placeholder:text-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-light sm:min-h-0 sm:text-lg"
                />

                {/* Quiet save state — mirrors the details panel, never steals focus */}
                {saveState && (
                  <div
                    className="flex shrink-0 items-center gap-1.5"
                    title={
                      saveState.tone === 'accent'
                        ? 'Saving note'
                        : saveState.tone === 'warning'
                          ? 'Unsaved changes'
                          : `Saved ${lastSaveDisplay ?? ''}`.trim()
                    }
                    aria-live="polite"
                  >
                    {saveState.tone === 'accent' ? (
                      <Loader2 size={12} className="animate-spin text-accent" />
                    ) : (
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          saveState.tone === 'warning' ? 'bg-warning' : 'bg-success'
                        }`}
                        aria-hidden
                      />
                    )}
                    <span
                      className={`text-[10px] font-medium tabular-nums sm:text-[11px] ${
                        saveState.tone === 'accent'
                          ? 'text-accent'
                          : saveState.tone === 'warning'
                            ? 'text-warning'
                            : 'text-muted'
                      }`}
                    >
                      {isMobile && saveState.tone === 'success' ? 'Saved' : saveState.label}
                    </span>
                  </div>
                )}

                <div className="flex shrink-0 items-center gap-0.5">
                  {isMobile && (
                    <button
                      type="button"
                      onClick={() => setShowMobileActions(true)}
                      className="focus-ring flex h-11 w-11 items-center justify-center rounded-full text-muted transition-colors active:bg-surface-hover"
                      aria-label="Open note actions"
                      title="Note actions"
                    >
                      <MoreHorizontal size={20} />
                    </button>
                  )}
                  {compactDetails && (
                    <button
                      type="button"
                      onClick={() => setCompactDetailsOpen(true)}
                      className="focus-ring flex h-10 w-10 items-center justify-center rounded-full text-muted transition-colors active:bg-surface-hover"
                      aria-label="Open note details"
                      title="Note details"
                    >
                      <PanelRight size={17} />
                    </button>
                  )}
                </div>
              </div>
              <div className="relative mx-3 h-px shrink-0 bg-border sm:mx-6" aria-hidden />

              <div className="relative min-h-0 flex-1">
              {noteType === 'drawing' ? (
                <ErrorBoundary label="Drawing Editor" inline>
                  <DrawingEditor
                    ref={drawingEditorRef}
                    value={drawingData}
                    onChange={setDrawingData}
                    seedRevision={editorSeedRevision}
                    disabled={isSaving || isDeleting}
                  />
                </ErrorBoundary>
              ) : noteType === 'mindmap' ? (
                <ErrorBoundary label="Mindmap Editor" inline>
                  <MindmapEditor
                    ref={mindmapEditorRef}
                    initialData={mindmapData || undefined}
                    onChange={handleMindmapDataChange}
                    textNotes={mindmapTextNotes}
                    resolveTextNote={resolveMindmapTextNote}
                    onCreateTextNote={handleCreateTextNoteFromMindmap}
                    onOpenTextNote={handleOpenTextNoteFromMindmap}
                    readOnly={isSaving || isDeleting}
                  />
                </ErrorBoundary>
              ) : noteType === 'bullet-journal' ? (
                <ErrorBoundary label="Journal Editor" inline>
                  <BulletJournalEditor
                    ref={bulletJournalRef}
                    noteId={note?.id ?? null}
                    initialData={bulletJournalData}
                    dataRevision={editorSeedRevision}
                    onChange={handleBulletJournalDataChange}
                    disabled={isSaving || isDeleting}
                  />
                </ErrorBoundary>
              ) : noteType === 'data-sheet' ? (
                <ErrorBoundary label="Data Sheet" inline>
                  <DataSheetEditor
                    key={note?.id ?? `new-${dataSheetKey}`}
                    ref={dataSheetRef}
                    initialData={dataSheetData}
                    dataRevision={editorSeedRevision}
                    onChange={setDataSheetData}
                    disabled={isSaving || isDeleting}
                  />
                </ErrorBoundary>
              ) : noteType === 'pdf-annotation' ? (
                <ErrorBoundary label="PDF Annotation" inline>
                  <PdfAnnotationEditor
                    ref={pdfAnnotationRef}
                    value={hydratedNoteId === (note?.id ?? null) ? pdfAnnotationData : null}
                    onChange={setPdfAnnotationData}
                    disabled={isSaving || isDeleting}
                    noteId={note?.id ?? null}
                    dataRevision={editorSeedRevision}
                  />
                </ErrorBoundary>
              ) : (
                <ErrorBoundary label="Rich Text Editor" inline>
                <div className="mx-auto h-full w-full max-w-[72ch]">
                <RichTextEditor
                    ref={editorRef}
                    documentId={note?.id}
                    // The persisted body, not the live buffer: the editor owns the
                    // DOM while the user types and this prop is used for note loads
                    // and adopted external changes. `contentRevision` marks only the
                    // latter, so the echo of a completed save (older than anything
                    // typed while it was in flight) cannot replace the buffer.
                    // Note switches are covered by `documentId`.
                    value={note?.content ?? ''}
                    valueRevision={contentRevision}
                    onChange={handleContentChange}
                    disabled={isSaving || isDeleting}
                    placeholder="Start writing your note..."
                    onImagePaste={handleImagePaste}
                    onImageDrop={handleImageDrop}
                    onImageReplace={handleReplaceImage}
                    onCustomCommand={handleEditorCustomCommand}
                    customBlocks={editorCustomBlocks}
                    slashPickers={slashPickers}
                  />
                </div>
                </ErrorBoundary>
              )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Floating Toolbar - Only show for rich text notes */}
      <SelectionToolbar
        ref={floatingToolbarRef}
        top={floatingToolbarState.top}
        left={floatingToolbarState.left}
        docked={isMobile}
        visible={noteType === 'rich-text' && floatingToolbarState.visible}
        activeFormats={activeFormats}
        onCommand={handleCommand}
        onAskAI={onAskAI}
        onDismiss={hideFloatingToolbar}
        isDisabled={isSaving || isDeleting}
      />

      {/* Word Goal Input Modal */}
      {showWordGoalInput && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-[rgb(14_12_32_/_0.44)] p-4 backdrop-blur-[3px]">
          <div className="floating-pop-in glass-strong w-full max-w-md rounded-3xl p-6">
            <div className="mb-4 flex items-start gap-3.5">
              <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-2xl bg-accent-light">
                <Target size={20} className="text-accent" />
              </div>
              <div className="flex-1">
                <h3 className="text-lg font-semibold tracking-[-0.01em] text-foreground">Set word goal</h3>
                <p className="mt-0.5 text-[13px] text-muted">Set a target word count for this note</p>
              </div>
            </div>
            
            <div className="mb-4">
              <label htmlFor="note-word-goal" className="mb-2 block text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
                Target word count
              </label>
              <input
                id="note-word-goal"
                ref={wordGoalInputRef}
                type="number"
                min="1"
                defaultValue={wordGoal || ''}
                placeholder="e.g., 1000"
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    const value = parseInt(e.currentTarget.value, 10)
                    if (value > 0) {
                      handleSetWordGoal(value)
                    }
                  } else if (e.key === 'Escape') {
                    setShowWordGoalInput(false)
                  }
                }}
                className="focus-ring w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-muted focus:border-accent"
              />
              <p className="mt-1.5 text-[11px] text-muted">Current: {stats.words} words</p>
            </div>

            <div className="flex items-center justify-between gap-2">
              <button
                onClick={() => handleSetWordGoal(null)}
                className="focus-ring rounded-xl px-3 py-2 text-sm font-medium text-danger transition-colors hover:bg-danger-light"
              >
                Clear goal
              </button>
              <div className="flex gap-2">
                <button
                  onClick={() => setShowWordGoalInput(false)}
                  className="glass-btn h-10 rounded-xl px-4 text-sm font-medium"
                >
                  Cancel
                </button>
                <button
                  onClick={() => {
                    if (wordGoalInputRef.current) {
                      const value = parseInt(wordGoalInputRef.current.value, 10)
                      if (!isNaN(value) && value > 0) {
                        handleSetWordGoal(value)
                      }
                    }
                  }}
                  className="glass-btn-primary h-10 rounded-xl px-4 text-sm font-semibold"
                >
                  Set goal
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Note Link Dialog */}
      {showNoteLinkDialog && (
        <NoteLinkDialog
          isOpen
          onClose={() => setShowNoteLinkDialog(false)}
          onSelect={handleNoteLinkSelect}
          currentNoteId={note?.id}
        />
      )}

      {/* Data Sheet Picker Dialog */}
      {showDataSheetPicker && (
        <DataSheetPickerDialog
          isOpen
          onClose={() => setShowDataSheetPicker(false)}
          onSelect={handleDataSheetTableSelect}
          currentNoteId={note?.id}
        />
      )}

      {/* Knowledge Graph Modal */}
      {showKnowledgeGraph && (
        <KnowledgeGraphModal
          isOpen
          onClose={() => setShowKnowledgeGraph(false)}
          currentNoteId={note?.id}
          onSelectNote={onSelectNote}
          folders={folders}
          selectedFolderId={selectedFolderId}
        />
      )}

      {/* File Picker for inserting file blocks / file references */}
      {showFilePicker && (
        <FileExplorerModal
          isOpen
          onClose={() => setShowFilePicker(false)}
          onSelectFiles={handleFilePickerSelect}
          title="Attach File"
          initialPath={noteFileUploadPath}
          uploadPath={noteFileUploadPath}
        />
      )}

      {/* DOCX Action Previews */}
      {docxPreview.isOpen && (
        <DocxPreviewModal
          isOpen
          onClose={() => setDocxPreview({isOpen: false, filePath: null, fileName: null})}
          filePath={docxPreview.filePath}
          fileName={docxPreview.fileName}
        />
      )}

      {/* Project Manager Modal (fallback when workspace view callback is not provided) */}
      {!onOpenProjectsView && (
        <ProjectsWorkspaceModal
          isOpen={showProjectsModal}
          onClose={() => setShowProjectsModal(false)}
          onSelectNote={onSelectNote}
          onSelectFolder={onSelectFolder}
          onNewNote={onNewNote}
          onDuplicateNote={onDuplicateNote}
        />
      )}

      {/* Floating block inserter - opens the same palette as typing "/" */}
      {noteType === 'rich-text' && (
        <button
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => editorRef.current?.openSlashMenu()}
          className={`focus-ring group fixed z-40 flex items-center justify-center rounded-full bg-accent text-accent-foreground shadow-md transition-colors duration-150 hover:bg-accent-strong ${
            isMobile ? 'note-insert-fab right-4 h-14 w-14' : 'bottom-24 h-14 w-14'
          }`}
          style={!isMobile ? { right: `calc(${rightSidebarOffset} + 24px)` } : undefined}
          title="Insert content block"
          aria-label="Insert content block"
        >
          <Plus size={24} className="transition-transform group-hover:rotate-90" />
        </button>
      )}

      {/* Settings Modal */}
      {showSettings && (
        <SettingsModal isOpen onClose={() => setShowSettings(false)} />
      )}

      {/* Mobile note actions (phones have no details sidebar) */}
      <MobileNoteActions
        isOpen={showMobileActions}
        onClose={() => setShowMobileActions(false)}
        actions={[
          {
            label: 'Save',
            icon: Save,
            onClick: handleManualSave,
            disabled: isSaving || isAutosaving || isDeleting || !title.trim(),
          },
          { label: 'Export .md', icon: Download, onClick: handleExportMarkdown },
          { label: 'Export PDF', icon: Download, onClick: () => { void handleExportPdf() } },
          { label: 'Connections', icon: Network, onClick: openConnections },
          {
            label: shareUrl ? 'Copy link' : 'Share',
            icon: Share2,
            onClick: shareUrl ? handleCopyShareLink : () => { void handlePublishShare() },
            disabled: !note?.id || isLoadingShare || isPublishingShare,
          },
          { label: 'Settings', icon: Settings, onClick: openSettings },
          {
            label: 'Delete',
            icon: Trash2,
            tone: 'danger',
            onClick: () => { void handleDelete() },
            disabled: !note || !onDelete || isDeleting,
          },
        ]}
      />

    </>
  )
})

export default NoteEditor
