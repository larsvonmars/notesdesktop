'use client'

import {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState
} from 'react'
import type {
  ClipboardEvent as ReactClipboardEvent,
  DragEvent as ReactDragEvent,
  KeyboardEvent as ReactKeyboardEvent
} from 'react'
import DOMPurify from 'dompurify'
import { SANITIZE_CONFIG } from '@/lib/editor/sanitizeConfig'
import { resolveValueSync } from '@/lib/editor/valueSync'
import { readImagePayload, rehydrateImageBlocksForDisplay } from '@/lib/editor/imageBlock'
import {
  ensureEditorHasContent,
  normalizePastedText,
  shouldPreferPlainTextOverHtml,
  splitLinesToFragment,
  stripGeminiCitationTags,
  stripGeminiCitationTagsFromHtml,
} from '@/lib/editor/pasteNormalization'
import LinkDialog from './editor/LinkDialog'
import LinkPopover from './editor/LinkPopover'
import SearchReplaceBar from './editor/SearchReplaceBar'
import BlockControls, { type BlockActionId } from './editor/BlockControls'
import SlashMenu, { type SlashMenuHandle } from './editor/SlashMenu'
import type { SlashCommandId, SlashInlinePickers } from '@/lib/editor/slashCommands'
import { findTextPosition } from '@/lib/editor/textOffsets'
import TableInsertDialog from './editor/TableInsertDialog'
import TableToolbar from './editor/TableToolbar'
import {
  applyInlineStyle,
  applyBlockFormat,
  applyTextAlignment,
  clearInlineFormatting,
  getTextAlignment,
  generateHeadingId,
  saveSelection as saveSelectionUtil,
  restoreSelection as restoreSelectionUtil
} from '@/lib/editor/commandDispatcher'
import {
  saveCursorPosition,
  restoreCursorPosition,
  positionCursorInElement,
  setCursorAtStart,
  applyCursorOperation,
  keepCaretVisibleInEditor,
  CURSOR_TIMING
} from '@/lib/editor/cursorPosition'
import {
  normalizeEditorContent,
  sanitizeInlineNodes
} from '@/lib/editor/domNormalizer'
import {
  blockKind,
  canIndentBlock,
  canMoveBlocksBefore,
  convertBlockToCode,
  duplicateBlocks,
  ensureBlockPlaceholder,
  getBlockIndent,
  getTopLevelBlock,
  indentBlock,
  MAX_BLOCK_INDENT,
  moveBlock,
  moveBlocks,
  moveBlocksBefore,
  placeCaretInBlock,
  removeBlocks,
} from '@/lib/editor/blockTools'
import { handleParagraphEnter } from '@/lib/editor/enterHandler'
import {
  getSubtree,
  hasChildBlocks,
  isCollapsed,
  isHiddenBlock,
  setCollapsed,
  updateCollapsedVisibility,
} from '@/lib/editor/blockTree'
import {
  toggleListType,
  toggleChecklistState,
  getClosestListItem,
  mergeAdjacentLists,
  indentListItems,
  outdentListItems,
  handleListEnter,
  handleListBackspace,
  normalizeAllLists,
  updateChecklistProgress,
  getClosestList,
  initListDragReorder,
} from '@/lib/editor/listHandler'
import { HistoryManager, createDebouncedCapture, type DebouncedCapture } from '@/lib/editor/historyManager'
import {
  looksLikeMarkdown,
  markdownToHtml,
  htmlToMarkdown,
  cleanPastedHtml
} from '@/lib/editor/markdownHelpers'
import {
  getSelectionContext,
  getClosestFromSelection,
  saveSelectionRange,
  restoreSelectionRange,
} from '@/lib/editor/selectionUtils'
import { useLinkPopover } from '@/lib/editor/useLinkPopover'
import { useTableToolbar } from '@/lib/editor/useTableToolbar'
import { useTableColumnResize } from '@/lib/editor/useTableColumnResize'
import {
  applyAutoformat,
  shouldApplyAutoformat,
  checkListPrefixPattern
} from '@/lib/editor/autoformat'
import {
  useLinkDialogState,
  useSearchDialogState,
  useTableDialogState,
} from '@/lib/editor/useEditorDialogState'
import {
  MAX_SEARCH_MATCHES,
  findMatches,
  matchRange,
  replaceMatches,
  type SearchMatch,
} from '@/lib/editor/searchMatches'
import { applyTextCase } from '@/lib/editor/textCase'
import {
  applySearchHighlights,
  clearSearchHighlights,
  supportsSearchHighlights,
} from '@/lib/editor/searchHighlight'
import {
  FILE_BLOCK_PREVIEW_PDF_EVENT,
  type FileBlockPreviewPdfEventDetail,
} from '@/lib/editor/fileBlock'
import { useGrammarCheck } from '@/lib/editor/grammar/useGrammarCheck'
import {
  readGrammarEnabledPreference,
  setGrammarEnabledPreference,
  subscribeToGrammarEnabledPreference,
} from '@/lib/editor/grammar/preferences'
import GrammarPopover from './editor/GrammarPopover'
import PdfPreviewModal from './PdfPreviewModal'


// Re-export RichTextCommand type for external use
export type RichTextCommand =
  | 'bold'
  | 'italic'
  | 'underline'
  | 'strike'
  | 'code'
  | 'unordered-list'
  | 'ordered-list'
  | 'blockquote'
  | 'checklist'
  | 'heading1'
  | 'heading2'
  | 'heading3'
  | 'heading4'
  | 'heading5'
  | 'heading6'
  | 'undo'
  | 'redo'
  | 'link'
  | 'copy'
  | 'clear-formatting'
  | 'horizontal-rule'
  | 'align-left'
  | 'align-center'
  | 'align-right'
  | `highlight:${string}`
  | `color:${string}`
  | `font-size:${string}`
  | `case:${string}`

export interface RichTextEditorHandle {
  focus: () => void
  exec: (command: RichTextCommand) => void
  insertCustomBlock?: (type: string, payload?: any) => void
  getHTML: () => string
  /** Replace the entire editor content (sanitized) and emit a change. */
  setHTML: (html: string) => void
  getMarkdown: () => string
  getHeadings: () => Array<{ id: string; level: number; text: string }>
  queryCommandState: (command: string) => boolean
  /** Return all active format names in a single DOM pass. */
  getActiveFormats: () => Set<string>
  showLinkDialog: () => void
  showSearchDialog: () => void
  showTableDialog: () => void
  requestNoteLink: () => void
  /** Open the block inserter at the caret (same palette as typing `/`). */
  openSlashMenu: () => void
  getRootElement: () => HTMLDivElement | null
  scrollToHeading: (headingId: string) => void
  /** Enable/disable on-device grammar checking (remembered across sessions). */
  setGrammarCheckEnabled: (enabled: boolean) => void
}

/** Island types that render as their own block (not inline like note links). */
const BLOCK_LEVEL_ISLAND_TYPES = new Set([
  'table',
  'image',
  'file',
  'data-sheet-table',
  'pdf-annotation-embed',
])

interface RichTextEditorProps {
  value: string
  /** Identity of the document being edited (the note id). Changing it forces
   * the incoming value into the DOM even while the editor holds focus. */
  documentId?: string
  /**
   * Bumped by the host whenever `value` is authoritative for a reason other
   * than a document switch — a body adopted from another device / Chat. It must
   * NOT be bumped when a save of this editor's own buffer resolves: that value
   * can be older than what the user typed while the save was in flight, and
   * applying it would revert their keystrokes. See `lib/editor/valueSync.ts`.
   *
   * Omit it only for editors whose `value` is the live buffer (every change
   * then counts as authoritative).
   */
  valueRevision?: number
  onChange: (html: string) => void
  disabled?: boolean
  placeholder?: string
  customBlocks?: CustomBlockDescriptor[]
  onCustomCommand?: (commandId: string) => void
  /** Called when an image is pasted from clipboard. The callback should handle upload and return the image URL. */
  onImagePaste?: (file: File) => Promise<{ src: string; alt: string } | null>
  /** Called when an image file is dropped into the editor. Falls back to onImagePaste when omitted. */
  onImageDrop?: (file: File) => Promise<{ src: string; alt: string } | null>
  /**
   * Replace an existing image. The host opens its own (native) picker, uploads
   * the file and returns the new image payload.
   */
  onImageReplace?: () => Promise<(Record<string, unknown> & { src: string; alt?: string }) | null>
  /**
   * Sub-step pickers for the block inserter. Commands with a picker (note link,
   * data sheet table, …) open a second palette view with the host's rows
   * instead of leaving the editor immediately.
   */
  slashPickers?: SlashInlinePickers
}

// Type describing a custom block renderer/parser that callers can register
export interface CustomBlockDescriptor {
  type: string
  render: (payload?: any) => string
  parse?: (el: HTMLElement) => any
}

const RichTextEditorImpl = forwardRef<RichTextEditorHandle, RichTextEditorProps>(
  (
    {
      value,
      onChange,
      disabled,
      placeholder,
      customBlocks,
      onCustomCommand,
      onImagePaste,
      onImageDrop,
      onImageReplace,
      slashPickers,
      documentId,
      valueRevision,
    },
    ref
  ) => {
    const customBlocksRef = useRef<CustomBlockDescriptor[] | undefined>(undefined)
      const editorRef = useRef<HTMLDivElement | null>(null)
    const historyManagerRef = useRef<HistoryManager | null>(null)
    /** Upload placeholders that belong to in-flight image uploads. */
    const activeImagePlaceholdersRef = useRef<Set<string>>(new Set())
    const debouncedCaptureRef = useRef<DebouncedCapture | null>(null)
    const lastSyncedValueRef = useRef<string>('')
    const pendingExternalValueRef = useRef<string | null>(null)
    const documentIdRef = useRef(documentId)
    /** Last `valueRevision` seen, and whether `value` was applied at least once. */
    const lastValueRevisionRef = useRef(valueRevision)
    const hasAppliedValueRef = useRef(false)
    const mutationObserverRef = useRef<MutationObserver | null>(null)
    const checklistNormalizationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
    const isProcessingCommandRef = useRef<boolean>(false)
    const isComposingRef = useRef<boolean>(false)
    /** Set by Cmd/Ctrl+Shift+V so the next paste event skips HTML/markdown. */
    const plainTextPasteRef = useRef<boolean>(false)
    const plainTextPasteTimerRef = useRef<number | null>(null)
    const {
      showLinkDialog,
      setShowLinkDialog,
      linkUrl,
      setLinkUrl,
      linkText,
      setLinkText,
      linkUrlError,
      setLinkUrlError,
      recentLinks,
      addToRecentLinks,
      resetLinkDialog,
    } = useLinkDialogState()
    const {
      showLinkPopover,
      linkPopoverPos,
      hoveredLinkElement,
      copiedLink,
      hideLinkPopover,
      hideLinkPopoverNow,
      keepPopoverOpen,
      copyLinkUrl,
    } = useLinkPopover({
      editorRef,
      ignoreSelector: '[data-block-type="note-link"]',
    })
    const {
      showSearchDialog,
      setShowSearchDialog,
      searchQuery,
      setSearchQuery,
      replaceQuery,
      setReplaceQuery,
      searchMatches,
      setSearchMatches,
      currentMatchIndex,
      setCurrentMatchIndex,
      caseSensitive,
      setCaseSensitive,
      wholeWord,
      setWholeWord,
      searchFocusSignal,
      focusSearchField,
      resetSearchDialog,
    } = useSearchDialogState()
    const {
      showTableDialog,
      tableRows,
      setTableRows,
      tableCols,
      setTableCols,
      hoverRows,
      setHoverRows,
      hoverCols,
      setHoverCols,
      openTableDialog,
      closeTableDialog,
    } = useTableDialogState()
    const savedSelectionRef = useRef<Range | null>(null)
    const [autoformatEnabled] = useState(true)
    const [pdfPreview, setPdfPreview] = useState<{ isOpen: boolean; filePath: string | null; fileName: string | null }>({
      isOpen: false,
      filePath: null,
      fileName: null,
    })
    const [tableOutlinesVisible, setTableOutlinesVisible] = useState(true)

    useEffect(() => {
      const handlePreviewPdf = (event: Event) => {
        const customEvent = event as CustomEvent<FileBlockPreviewPdfEventDetail>
        const detail = customEvent.detail
        if (!detail?.filePath) return
        setPdfPreview({ isOpen: true, filePath: detail.filePath, fileName: detail.fileName })
      }
      window.addEventListener(FILE_BLOCK_PREVIEW_PDF_EVENT, handlePreviewPdf as EventListener)
      return () => window.removeEventListener(FILE_BLOCK_PREVIEW_PDF_EVENT, handlePreviewPdf as EventListener)
    }, [])

    const queryCommandStateLocal = useCallback((command: string) => {
      try {
        const context = getSelectionContext(editorRef.current)
        const element = context?.element
        if (!element) return false

        switch (command) {
          case 'bold':
            return !!element?.closest('strong, b')
          case 'italic':
            return !!element?.closest('em, i')
          case 'underline':
            return !!element?.closest('u')
          case 'strikeThrough':
            return !!element?.closest('s, strike')
          case 'code':
            return !!element?.closest('code')
          case 'insertUnorderedList':
            return !!element?.closest('ul')
          case 'insertOrderedList':
            return !!element?.closest('ol')
          case 'checklist':
            return !!element?.closest('ul[data-checklist="true"], ol[data-checklist="true"]')
          case 'heading1':
            return !!element?.closest('h1')
          case 'heading2':
            return !!element?.closest('h2')
          case 'heading3':
            return !!element?.closest('h3')
          case 'heading4':
            return !!element?.closest('h4')
          case 'heading5':
            return !!element?.closest('h5')
          case 'heading6':
            return !!element?.closest('h6')
          case 'blockquote':
            return !!element?.closest('blockquote')
          case 'align-left':
            return getTextAlignment(editorRef.current) === 'left'
          case 'align-center':
            return getTextAlignment(editorRef.current) === 'center'
          case 'align-right':
            return getTextAlignment(editorRef.current) === 'right'
          default: {
            // Handle highlight:<color> and color:<color> queries
            if (command.startsWith('highlight:')) {
              const hlColor = command.slice('highlight:'.length)
              const hlEl = element?.closest('[data-highlight]') as HTMLElement | null
              return hlEl?.getAttribute('data-highlight') === hlColor
            }
            if (command.startsWith('color:')) {
              const colorVal = command.slice('color:'.length)
              const colorEl = element?.closest('[data-color]') as HTMLElement | null
              return colorEl?.getAttribute('data-color') === colorVal
            }
            try {
              return document.queryCommandState?.(command) ?? false
            } catch {
              return false
            }
          }
        }
      } catch {
        return false
      }
    }, [])

    const insertFragmentAtSelection = useCallback(
      (fragment: DocumentFragment) => {
        if (!editorRef.current) return false

        try {
          let selection = window.getSelection()
          if (!selection || selection.rangeCount === 0) {
            editorRef.current.focus()
            selection = window.getSelection()
          }

          if (!selection || selection.rangeCount === 0) {
            console.warn('Unable to get selection for fragment insertion')
            return false
          }

          const range = selection.getRangeAt(0)

          if (!editorRef.current.contains(range.commonAncestorContainer)) {
            console.warn('Selection range is outside editor')
            return false
          }

          range.deleteContents()

          const nodes = Array.from(fragment.childNodes)

          if (nodes.length === 0) {
            range.collapse(true)
            selection.removeAllRanges()
            selection.addRange(range)
            return true
          }

          range.insertNode(fragment)

          const lastNode = nodes[nodes.length - 1]
          const newRange = document.createRange()

          if (lastNode.nodeType === Node.TEXT_NODE) {
            newRange.setStart(lastNode, lastNode.textContent?.length ?? 0)
          } else if (lastNode.childNodes.length > 0) {
            newRange.setStart(lastNode, lastNode.childNodes.length)
          } else {
            newRange.setStartAfter(lastNode)
          }

          newRange.collapse(true)
          selection.removeAllRanges()
          selection.addRange(newRange)
          return true
        } catch (error) {
          console.error('Error inserting fragment at selection:', error)
          return false
        }
      },
      []
    )

    const insertCustomBlockAtSelection = useCallback(
      (html: string, blockLevel = false) => {
        const temp = document.createElement('div')
        temp.innerHTML = html
        const firstChild = temp.firstChild as HTMLElement

        const wrapped =
          !!firstChild?.getAttribute && firstChild.getAttribute('data-block') === 'true'
            ? html
            : (() => {
                const wrapper = document.createElement('div')
                wrapper.setAttribute('data-block', 'true')
                wrapper.innerHTML = html
                return wrapper.outerHTML
              })()

        // Block-level islands (table, image, file, …) must not end up *inside*
        // a paragraph — browsers cannot represent that and the serialized HTML
        // would differ from what is on screen. When the caret sits in an empty
        // block (e.g. the block inserter just removed its `/query`), the island
        // takes that block's place instead.
        const editor = editorRef.current
        const selection = window.getSelection()
        const range = selection?.rangeCount ? selection.getRangeAt(0) : null
        const caretBlock =
          blockLevel && range && editor && editor.contains(range.startContainer)
            ? getTopLevelBlock(range.startContainer, editor)
            : null
        const replaceable =
          caretBlock &&
          caretBlock.parentElement === editor &&
          !(caretBlock.textContent ?? '').trim() &&
          !caretBlock.querySelector('[data-block]')
            ? caretBlock
            : null

        if (replaceable && selection && editor) {
          const before = document.createRange()
          before.setStartBefore(replaceable)
          before.collapse(true)
          selection.removeAllRanges()
          selection.addRange(before)
        }

        const inserted = insertFragmentAtSelection(
          document.createRange().createContextualFragment(wrapped)
        )

        if (inserted && replaceable?.isConnected) {
          replaceable.remove()
        }

        return inserted
      },
      [insertFragmentAtSelection]
    )

    const insertHTMLAtSelection = useCallback(
      (html: string) => {
        const fragment = document.createDocumentFragment()

        if (html) {
          const template = document.createElement('template')
          template.innerHTML = html

          while (template.content.firstChild) {
            fragment.appendChild(template.content.firstChild)
          }
        }

        return insertFragmentAtSelection(fragment)
      },
      [insertFragmentAtSelection]
    )

    const insertPlainTextAtSelection = useCallback(
      (text: string) => {
        const fragment = splitLinesToFragment(text)
        return insertFragmentAtSelection(fragment)
      },
      [insertFragmentAtSelection]
    )

    // keep customBlocksRef in sync with prop
    useEffect(() => {
      customBlocksRef.current = customBlocks
    }, [customBlocks])

    const sanitize = useCallback(
      (html: string) => {
        if (typeof window === 'undefined') return html
        return DOMPurify.sanitize(html, SANITIZE_CONFIG) as string
      },
      []
    )

    const forceWebViewFocus = useCallback(() => {
      if (!editorRef.current) return
      editorRef.current.blur()
      setTimeout(() => {
        editorRef.current?.focus()
      }, 50)
    }, [])

    const normalizeChecklistItemsInline = useCallback(() => {
      if (!editorRef.current) return
      normalizeAllLists(editorRef.current)
    }, [])

    const scheduleChecklistNormalization = useCallback(() => {
      if (checklistNormalizationTimerRef.current) {
        clearTimeout(checklistNormalizationTimerRef.current)
      }

      checklistNormalizationTimerRef.current = setTimeout(() => {
        normalizeChecklistItemsInline()
      }, 150)
    }, [normalizeChecklistItemsInline])

    const emitChange = useCallback((skipSanitize = false) => {
      if (!editorRef.current) return

      try {
        if (!editorRef.current.isConnected) {
          console.warn('Editor disconnected, skipping change emission')
          return
        }

        // Typed input only ever produces text nodes (browsers never parse
        // keystrokes as HTML), so running DOMPurify over the entire document on
        // every input event is wasted work and the main source of typing lag on
        // large notes. Sanitization is still applied to untrusted content
        // (initial load, paste, drop, block re-render) at the call sites.
        const nextValue = skipSanitize
          ? editorRef.current.innerHTML
          : sanitize(editorRef.current.innerHTML)

        if (nextValue !== lastSyncedValueRef.current) {
          lastSyncedValueRef.current = nextValue
          onChange(nextValue)
          if (debouncedCaptureRef.current) {
            debouncedCaptureRef.current()
          }
        }
      } catch (error) {
        console.error('Error emitting change:', error)
      }
    }, [onChange, sanitize])

    // On-device grammar checking (Harper, WebAssembly). Runs debounced lint
    // passes over the changed blocks, paints squiggles through the Custom
    // Highlight API (nothing is written into the DOM) and applies fixes via
    // the same history/normalise pipeline as the explicit commands.
    const [grammarEnabled, setGrammarEnabled] = useState(() => readGrammarEnabledPreference())
    const grammarCheck = useGrammarCheck({
      editorRef,
      enabled: grammarEnabled && !disabled,
      onBeforeApply: () => {
        historyManagerRef.current?.push(true)
      },
      onAfterApply: () => {
        const editor = editorRef.current
        if (!editor) return
        normalizeEditorContent(editor)
        mergeAdjacentLists(editor)
        scheduleChecklistNormalization()
        emitChange()
      },
    })

    // The settings modal flips this preference — follow it without a reload.
    useEffect(
      () => subscribeToGrammarEnabledPreference((enabled) => setGrammarEnabled(enabled)),
      []
    )

    // Make the engine's native Enter split into <p> instead of <div> wherever
    // the custom Enter handler defers to the browser (e.g. table cells).
    // No-op on engines that don't support the command.
    useEffect(() => {
      try {
        document.execCommand('defaultParagraphSeparator', false, 'p')
      } catch {
        // Ignore — handleParagraphEnter still guarantees <p> blocks
      }
    }, [])

    // Track IME composition state so we can skip handleKeyDown during composition
    useEffect(() => {
      const editor = editorRef.current
      if (!editor) return

      const onCompositionStart = () => { isComposingRef.current = true }
      const onCompositionEnd = () => {
        isComposingRef.current = false
        // Emit change after composition finishes (e.g. CJK input)
        emitChange()
      }

      editor.addEventListener('compositionstart', onCompositionStart)
      editor.addEventListener('compositionend', onCompositionEnd)
      return () => {
        editor.removeEventListener('compositionstart', onCompositionStart)
        editor.removeEventListener('compositionend', onCompositionEnd)
      }
    }, [emitChange])

    // Public API: insert a custom block by type and optional payload
    const insertCustomBlock = useCallback(
      (type: string, payload?: any) => {
        const descriptors = customBlocksRef.current || []
        const desc = descriptors.find((d) => d.type === type)
        if (!desc) {
          console.warn(`No custom block registered for type: ${type}`)
          return false
        }

        try {
          const html = desc.render(payload)
          const editor = editorRef.current
          // Track existing blocks so only the freshly inserted island receives
          // the type/payload attributes. Previously this loop tagged *every*
          // payload-less block in the note with the new image payload.
          const existingBlocks = new Set<Element>(
            editor ? Array.from(editor.querySelectorAll('[data-block]')) : []
          )
          const ok = insertCustomBlockAtSelection(html, BLOCK_LEVEL_ISLAND_TYPES.has(type))

          if (ok && editor) {
            editor.querySelectorAll('[data-block]').forEach((block) => {
              if (existingBlocks.has(block)) return
              if (!block.getAttribute('data-block-type')) {
                block.setAttribute('data-block-type', type)
              }
              if (payload !== undefined && !block.getAttribute('data-block-payload')) {
                try {
                  block.setAttribute('data-block-payload', encodeURIComponent(JSON.stringify(payload)))
                } catch {
                  // ignore serialization errors
                }
              }
            })
          }

          if (ok) {
            setTimeout(() => {
              if (!editorRef.current) return

              // Ensure there's a paragraph after block-level custom blocks for continued editing
              const selection = window.getSelection()
              if (selection && selection.rangeCount > 0) {
                const range = selection.getRangeAt(0)
                const container = range.commonAncestorContainer

                let blockElement: HTMLElement | null = null
                if (container.nodeType === Node.ELEMENT_NODE) {
                  blockElement = (container as HTMLElement).querySelector('[data-block="true"]')
                  if (!blockElement && (container as HTMLElement).hasAttribute('data-block')) {
                    blockElement = container as HTMLElement
                  }
                } else if (container.parentElement) {
                  blockElement = container.parentElement.closest('[data-block="true"]') as HTMLElement
                }

                if (blockElement && blockElement.getAttribute('data-block-type') === type) {
                  const isBlockLevel = BLOCK_LEVEL_ISLAND_TYPES.has(type)
                  const hasNextSibling = blockElement.nextElementSibling

                  if (isBlockLevel && !hasNextSibling) {
                    const paragraph = document.createElement('p')
                    paragraph.appendChild(document.createElement('br'))
                    blockElement.parentNode?.insertBefore(paragraph, blockElement.nextSibling)

                    const newRange = document.createRange()
                    newRange.setStart(paragraph, 0)
                    newRange.collapse(true)
                    selection.removeAllRanges()
                    selection.addRange(newRange)
                  }
                }
              }
            }, 20)
          }
          emitChange()
          return ok
        } catch (err) {
          console.error('Failed to render custom block', err)
          return false
        }
      },
      [insertCustomBlockAtSelection, emitChange]
    )

    // Rehydrate existing custom blocks in the editor.
    // Parse each block's payload from the DOM, then re-render so SVG icons
    // and interactive buttons survive DOMPurify sanitisation.
    const rehydrateExistingBlocks = useCallback(() => {
      if (!editorRef.current) return

      // Drop upload placeholders left behind by an interrupted image upload
      // (e.g. the note was saved/closed while the upload was in flight), but
      // never remove placeholders whose upload is still in progress.
      editorRef.current.querySelectorAll('[data-block-type="image-placeholder"]').forEach((node) => {
        const id = node.id
        if (id && activeImagePlaceholdersRef.current.has(id)) return
        node.remove()
      })

      const descriptors = customBlocksRef.current || []
      const nodes = Array.from(editorRef.current.querySelectorAll('[data-block][data-block-type]'))
      nodes.forEach((node) => {
        const type = node.getAttribute('data-block-type') || ''
        const desc = descriptors.find((d) => d.type === type)
        if (!desc) return

        // 1. Recover the payload. Images merge stale payload attributes with
        //    the (fresher) DOM attributes used by older releases.
        let payload: any
        if (type === 'image') {
          payload = readImagePayload(node as HTMLElement)
        } else {
          const encodedPayload = node.getAttribute('data-block-payload')
          if (encodedPayload) {
            try { payload = JSON.parse(decodeURIComponent(encodedPayload)) } catch { /* ignore */ }
          }
          if (payload === undefined && typeof desc.parse === 'function') {
            try { payload = desc.parse(node as HTMLElement) } catch { /* ignore */ }
          }
        }

        // 2. Re-render from payload to restore icons / buttons stripped by DOMPurify
        if (payload !== undefined) {
          try {
            const freshHtml = desc.render(payload)
            const temp = document.createElement('div')
            temp.innerHTML = freshHtml
            const freshNode = temp.firstElementChild

            if (freshNode) {
              // Carry over the canonical payload attribute
              freshNode.setAttribute(
                'data-block-payload',
                encodeURIComponent(JSON.stringify(payload))
              )

              // For inline blocks (e.g. note-link spans), maintain position correctly
              node.replaceWith(freshNode)
            } else {
              // Couldn't build a DOM node – just sync the attribute
              node.setAttribute('data-block-payload', encodeURIComponent(JSON.stringify(payload)))
            }
          } catch {
            // Re-render failed – at minimum sync the payload attribute
            try {
              node.setAttribute('data-block-payload', encodeURIComponent(JSON.stringify(payload)))
            } catch { /* ignore */ }
          }
        }
      })
      // Restore image wrapper widths from data-width (inline style is wiped by the DOMPurify sanitizer)
      editorRef.current.querySelectorAll<HTMLElement>('.image-block-wrapper[data-width]').forEach((wrapper) => {
        const dw = wrapper.getAttribute('data-width')
        if (dw) wrapper.style.width = `${dw}px`
      })
    }, [])

    const {
      tableToolbarVisible,
      tableToolbarPos,
      addTableRow,
      deleteTableRow,
      addTableCol,
      deleteTableCol,
      deleteTable,
      toggleHeaderRow,
      getTableDimensionsLabel,
    } = useTableToolbar({ editorRef, onEmitChange: emitChange })

    useTableColumnResize({ editorRef, onEmitChange: emitChange, disabled })

    const toggleTableOutlines = useCallback(() => {
      try {
        const editor = editorRef.current
        if (!editor) return

        const table = getClosestFromSelection('table', editor) as HTMLElement | null
        if (!table) return

        if (table.getAttribute('data-no-outline') === 'true') {
          table.removeAttribute('data-no-outline')
          setTableOutlinesVisible(true)
        } else {
          table.setAttribute('data-no-outline', 'true')
          setTableOutlinesVisible(false)
        }

        emitChange()
      } catch (error) {
        console.error('Error toggling table outlines:', error)
      }
    }, [emitChange])

    // Editor click handler to detect note link clicks
    useEffect(() => {
      const editorElement = editorRef.current
      if (!editorElement) return

      const handleClick = (event: MouseEvent) => {
        const target = event.target as HTMLElement | null
        if (!target || !editorElement.contains(target)) {
          return
        }

        const noteLinkElement = target.closest('[data-block-type="note-link"]') as HTMLElement | null
        if (noteLinkElement) {
          event.preventDefault()
          const noteId = noteLinkElement.getAttribute('data-note-id')
          if (noteId) {
            window.dispatchEvent(new CustomEvent('note-link-click', {
              detail: { noteId }
            }))
          }
          return
        }
      }

      editorElement.addEventListener('click', handleClick)

      return () => {
        editorElement.removeEventListener('click', handleClick)
      }
    }, [])

    // Setup mutation observer for checklist normalization
    useEffect(() => {
      if (!editorRef.current) return

      const observer = new MutationObserver((mutations) => {
        const hasRelevantChanges = mutations.some(mutation => {
          if (mutation.type === 'characterData') {
            return false
          }

          if (mutation.type === 'attributes') {
            return mutation.target instanceof HTMLElement
          }

          // Only structural list changes warrant a normalization pass —
          // plain text edits inside an <li> are handled incrementally
          const isStructuralListNode = (node: Node) => {
            if (!(node instanceof HTMLElement)) return false
            return (
              node.tagName === 'LI' ||
              node.tagName === 'UL' ||
              node.tagName === 'OL' ||
              !!node.querySelector('li') ||
              !!node.querySelector('input[type="checkbox"]')
            )
          }

          for (const node of Array.from(mutation.addedNodes)) {
            if (isStructuralListNode(node)) {
              return true
            }
          }
          for (const node of Array.from(mutation.removedNodes)) {
            if (isStructuralListNode(node)) {
              return true
            }
          }

          return false
        })

        if (hasRelevantChanges) {
          scheduleChecklistNormalization()
        }
      })

      observer.observe(editorRef.current, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['checked', 'data-checked']
      })

      mutationObserverRef.current = observer

      return () => {
        observer.disconnect()
        if (checklistNormalizationTimerRef.current) {
          clearTimeout(checklistNormalizationTimerRef.current)
        }
      }
    }, [scheduleChecklistNormalization])

    const execCommand = useCallback(
      (command: string, valueArg?: string) => {
        if (disabled || !editorRef.current || !editorRef.current.isConnected) return

        if (isProcessingCommandRef.current) {
          console.warn('Command execution already in progress, skipping:', command)
          return
        }

        isProcessingCommandRef.current = true

        try {
          const editor = editorRef.current
          const selection = window.getSelection()

          if (selection && selection.rangeCount > 0) {
            try {
              const range = selection.getRangeAt(0)
              if (range.startContainer.isConnected) {
                sanitizeInlineNodes(range)
              }
            } catch (e) {
              console.warn('Error sanitizing inline nodes:', e)
            }
          }

          switch (command) {
            case 'bold':
              applyInlineStyle('strong')
              break
            case 'italic':
              applyInlineStyle('em')
              break
            case 'underline':
              applyInlineStyle('u')
              break
            case 'strikeThrough':
              applyInlineStyle('s')
              break
            case 'formatBlock':
              if (valueArg) {
                const tag = valueArg.toLowerCase().replace(/[<>]/g, '')
                if (['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote'].includes(tag)) {
                  applyBlockFormat(tag as 'p' | 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6' | 'blockquote', editor)
                }
              }
              break
            case 'insertUnorderedList':
              if (editor.isConnected) {
                toggleListType('ul', editor)
              }
              break
            case 'insertOrderedList':
              if (editor.isConnected) {
                toggleListType('ol', editor)
              }
              break
            default:
              console.warn(`Unsupported rich text command: ${command}`)
          }

          if (editor.isConnected) {
            try {
              normalizeEditorContent(editor)
              mergeAdjacentLists(editor)
            } catch (e) {
              console.warn('Error normalizing content after command:', e)
            }
          }

          emitChange()
        } catch (error) {
          console.error('Error in execCommand:', error)
          try {
            if (editorRef.current && editorRef.current.isConnected) {
              normalizeEditorContent(editorRef.current)
            }
          } catch (e) {
            console.error('Failed to recover from execCommand error:', e)
          }
        } finally {
          isProcessingCommandRef.current = false
        }
      },
      [disabled, emitChange]
    )

    const applyCode = useCallback(() => {
      if (disabled || !editorRef.current || !editorRef.current.isConnected) return

      try {
        applyInlineStyle('code')

        if (editorRef.current && editorRef.current.isConnected) {
          try {
            normalizeEditorContent(editorRef.current)
          } catch (e) {
            console.warn('Error normalizing after code application:', e)
          }
        }

        emitChange()
      } catch (error) {
        console.error('Error in applyCode:', error)
      }
    }, [disabled, emitChange])

    const applyHighlight = useCallback((color: string | null) => {
      if (disabled || !editorRef.current) return

      try {
        const selection = window.getSelection()
        if (!selection || selection.rangeCount === 0) return

        const range = selection.getRangeAt(0)
        if (range.collapsed) return

        if (color === null) {
          // remove highlight: unwrap spans with data-highlight that intersect the selection
          const walker = document.createTreeWalker(range.commonAncestorContainer as Node, NodeFilter.SHOW_ELEMENT, null)
          const toRemove: HTMLElement[] = []
          // Also check the ancestor itself
          const ancestor = range.commonAncestorContainer as HTMLElement
          if (ancestor.nodeType === Node.ELEMENT_NODE && ancestor.hasAttribute?.('data-highlight')) {
            toRemove.push(ancestor)
          }
          let node = walker.nextNode() as HTMLElement | null
          while (node) {
            if (
              node.nodeType === Node.ELEMENT_NODE &&
              node.hasAttribute &&
              node.hasAttribute('data-highlight') &&
              range.intersectsNode(node)
            ) {
              toRemove.push(node)
            }
            node = walker.nextNode() as HTMLElement | null
          }

          toRemove.forEach((el) => {
            const parent = el.parentNode
            while (el.firstChild) parent?.insertBefore(el.firstChild, el)
            parent?.removeChild(el)
          })

          emitChange()
          return
        }

        // Wrap selection in span with data-highlight attribute
        const span = document.createElement('span')
        span.setAttribute('data-highlight', color)

        try {
          const frag = range.extractContents()
          span.appendChild(frag)
          range.insertNode(span)

          // Keep the styled text selected so the toolbar stays visible
          const newRange = document.createRange()
          newRange.selectNodeContents(span)
          selection.removeAllRanges()
          selection.addRange(newRange)
        } catch (e) {
          console.error('Error applying highlight:', e)
        }

        emitChange()
      } catch (error) {
        console.error('Error in applyHighlight:', error)
      }
    }, [disabled, emitChange])

    const applyColor = useCallback((colorKey: string | null) => {
      if (disabled || !editorRef.current) return

      try {
        const selection = window.getSelection()
        if (!selection || selection.rangeCount === 0) return
        const range = selection.getRangeAt(0)
        if (range.collapsed) return

        if (colorKey === 'default' || colorKey === null) {
          // remove color spans that intersect the selection
          const walker = document.createTreeWalker(range.commonAncestorContainer as Node, NodeFilter.SHOW_ELEMENT, null)
          const toRemove: HTMLElement[] = []
          const ancestor = range.commonAncestorContainer as HTMLElement
          if (ancestor.nodeType === Node.ELEMENT_NODE && ancestor.hasAttribute?.('data-color')) {
            toRemove.push(ancestor)
          }
          let node = walker.nextNode() as HTMLElement | null
          while (node) {
            if (
              node.nodeType === Node.ELEMENT_NODE &&
              node.hasAttribute &&
              node.hasAttribute('data-color') &&
              range.intersectsNode(node)
            ) {
              toRemove.push(node)
            }
            node = walker.nextNode() as HTMLElement | null
          }

          toRemove.forEach((el) => {
            const parent = el.parentNode
            while (el.firstChild) parent?.insertBefore(el.firstChild, el)
            parent?.removeChild(el)
          })

          emitChange()
          return
        }

        const span = document.createElement('span')
        span.setAttribute('data-color', colorKey)

        try {
          const frag = range.extractContents()
          span.appendChild(frag)
          range.insertNode(span)

          // Keep the styled text selected so the toolbar stays visible
          const newRange = document.createRange()
          newRange.selectNodeContents(span)
          selection.removeAllRanges()
          selection.addRange(newRange)
        } catch (e) {
          console.error('Error applying color:', e)
        }

        emitChange()
      } catch (error) {
        console.error('Error in applyColor:', error)
      }
    }, [disabled, emitChange])

    const applyFontSize = useCallback((sizeKey: string | null) => {
      if (disabled || !editorRef.current) return

      try {
        const selection = window.getSelection()
        if (!selection || selection.rangeCount === 0) return
        const range = selection.getRangeAt(0)
        if (range.collapsed) return

        if (sizeKey === 'clear' || sizeKey === null) {
          // remove font-size spans that intersect the selection
          const walker = document.createTreeWalker(range.commonAncestorContainer as Node, NodeFilter.SHOW_ELEMENT, null)
          const toRemove: HTMLElement[] = []
          const ancestor = range.commonAncestorContainer as HTMLElement
          if (ancestor.nodeType === Node.ELEMENT_NODE && ancestor.hasAttribute?.('data-font-size')) {
            toRemove.push(ancestor)
          }
          let node = walker.nextNode() as HTMLElement | null
          while (node) {
            if (
              node.nodeType === Node.ELEMENT_NODE &&
              node.hasAttribute &&
              node.hasAttribute('data-font-size') &&
              range.intersectsNode(node)
            ) {
              toRemove.push(node)
            }
            node = walker.nextNode() as HTMLElement | null
          }

          toRemove.forEach((el) => {
            const parent = el.parentNode
            while (el.firstChild) parent?.insertBefore(el.firstChild, el)
            parent?.removeChild(el)
          })

          emitChange()
          return
        }

        const span = document.createElement('span')
        span.setAttribute('data-font-size', sizeKey)

        try {
          const frag = range.extractContents()
          span.appendChild(frag)
          range.insertNode(span)

          // Keep the styled text selected so the toolbar stays visible
          const newRange = document.createRange()
          newRange.selectNodeContents(span)
          selection.removeAllRanges()
          selection.addRange(newRange)
        } catch (e) {
          console.error('Error applying font size:', e)
        }

        emitChange()
      } catch (error) {
        console.error('Error in applyFontSize:', error)
      }
    }, [disabled, emitChange])

    const toggleChecklist = useCallback(() => {
      if (disabled || !editorRef.current || !editorRef.current.isConnected) return

      const editor = editorRef.current

      try {
        toggleChecklistState(editor)

        if (editor.isConnected) {
          try {
            normalizeEditorContent(editor)
            mergeAdjacentLists(editor)
          } catch (e) {
            console.warn('Error normalizing after checklist toggle:', e)
          }
        }

        emitChange()
      } catch (error) {
        console.error('Error in toggleChecklist:', error)
      }
    }, [disabled, emitChange])

    const applyHeading = useCallback(
      (level: 1 | 2 | 3 | 4 | 5 | 6) => {
        if (disabled || !editorRef.current || !editorRef.current.isConnected) return

        const editor = editorRef.current

        try {
          editor.focus()
        } catch (e) {
          console.warn('Error focusing editor:', e)
          return
        }

        try {
          applyBlockFormat(`h${level}` as 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6', editor)

          setTimeout(() => {
            try {
              if (!editor.isConnected) return

              const selection = window.getSelection()
              let targetHeading: HTMLElement | null = null

              if (selection && selection.rangeCount > 0) {
                try {
                  const range = selection.getRangeAt(0)
                  // The caret is re-applied synchronously by applyBlockFormat,
                  // so it should always sit inside the new heading. Still, never
                  // bail out of the cleanup below — normalization and the change
                  // notification must run even if the selection was lost.
                  if (range.startContainer.isConnected) {
                    let node: Node | null = range.startContainer

                    while (node && node !== editor) {
                      if (node.nodeType === Node.ELEMENT_NODE) {
                        const element = node as HTMLElement
                        const tagName = element.tagName?.toLowerCase()
                        if (tagName === `h${level}`) {
                          targetHeading = element
                          break
                        }
                      }
                      node = node.parentElement
                    }
                  }
                } catch (e) {
                  console.warn('Error finding heading element:', e)
                }
              }

              if (targetHeading && targetHeading.isConnected && !targetHeading.id) {
                try {
                  targetHeading.id = generateHeadingId(targetHeading.textContent || '')
                } catch (e) {
                  console.warn('Error generating heading ID:', e)
                }
              }

              if (editor.isConnected) {
                try {
                  normalizeEditorContent(editor)
                } catch (e) {
                  console.warn('Error normalizing after heading:', e)
                }
              }
              emitChange()
            } catch (error) {
              console.error('Error in heading ID assignment:', error)
            }
          }, CURSOR_TIMING.EXTRA_LONG)
        } catch (error) {
          console.error('Error in applyHeading:', error)
          try {
            if (editor.isConnected) {
              normalizeEditorContent(editor)
            }
          } catch (e) {
            console.error('Failed to recover from applyHeading error:', e)
          }
        }
      },
      [disabled, emitChange]
    )

    const applyTextAlignmentCmd = useCallback(
      (alignment: 'left' | 'center' | 'right') => {
        if (disabled || !editorRef.current || !editorRef.current.isConnected) return
        const editor = editorRef.current
        try {
          editor.focus()
          applyTextAlignment(alignment, editor)
          emitChange()
        } catch (error) {
          console.error('Error in applyTextAlignmentCmd:', error)
        }
      },
      [disabled, emitChange]
    )

    const getHeadings = useCallback(() => {
      if (!editorRef.current) return []
      const headings = editorRef.current.querySelectorAll('h1, h2, h3, h4, h5, h6')
      return Array.from(headings).map((heading) => ({
        id: heading.id || '',
        level: parseInt(heading.tagName.substring(1)),
        text: heading.textContent || ''
      }))
    }, [])

    const saveSelection = useCallback(() => {
      savedSelectionRef.current = saveSelectionRange(editorRef.current)
    }, [])

    const restoreSelection = useCallback(() => {
      restoreSelectionRange(savedSelectionRef.current, editorRef.current)
    }, [])

    const validateUrl = useCallback((url: string): { valid: boolean; error: string } => {
      if (!url.trim()) {
        return { valid: false, error: 'URL is required' }
      }

      try {
        const trimmed = url.trim()
        const lowerTrimmed = trimmed.toLowerCase()

        if (lowerTrimmed.startsWith('javascript:') ||
            lowerTrimmed.startsWith('data:') ||
            lowerTrimmed.startsWith('vbscript:')) {
          return { valid: false, error: 'Invalid or dangerous protocol' }
        }

        let testUrl = trimmed
        if (!testUrl.match(/^[a-zA-Z][a-zA-Z\d+\-.]*:/)) {
          testUrl = 'https://' + testUrl
        }

        const urlObj = new URL(testUrl)

        if (!['http:', 'https:', 'mailto:', 'tel:'].includes(urlObj.protocol)) {
          return { valid: false, error: 'Invalid protocol. Use http, https, mailto, or tel' }
        }

        if (['http:', 'https:'].includes(urlObj.protocol)) {
          if (!urlObj.hostname || urlObj.hostname.length < 2) {
            return { valid: false, error: 'Invalid hostname' }
          }
        }

        return { valid: true, error: '' }
      } catch (error) {
        console.error('URL validation error:', error)
        return { valid: false, error: 'Invalid URL format' }
      }
    }, [])

    const normalizeUrl = useCallback((url: string): string => {
      const trimmed = url.trim()
      if (!trimmed) return trimmed

      const lowerTrimmed = trimmed.toLowerCase()

      if (lowerTrimmed.startsWith('javascript:') ||
          lowerTrimmed.startsWith('data:') ||
          lowerTrimmed.startsWith('vbscript:')) {
        return ''
      }

      if (!trimmed.match(/^[a-zA-Z][a-zA-Z\d+\-.]*:/)) {
        return 'https://' + trimmed
      }

      return trimmed
    }, [])

    const insertLink = useCallback(() => {
      if (disabled) return

      const context = getSelectionContext(editorRef.current)
      if (!context) return

      const selectedText = context.range.toString()
      const existingLink = context.element.closest('a')

      if (existingLink) {
        setLinkUrl(existingLink.getAttribute('href') || '')
        setLinkText(existingLink.textContent || '')
      } else {
        setLinkUrl('')
        setLinkText(selectedText)
      }

      setLinkUrlError('')
      saveSelection()
      setShowLinkDialog(true)
    }, [disabled, saveSelection])

    const applyLink = useCallback(() => {
      try {
        const validation = validateUrl(linkUrl)
        if (!validation.valid) {
          setLinkUrlError(validation.error)
          return
        }

        const normalizedUrl = normalizeUrl(linkUrl)

        if (!normalizedUrl) {
          setLinkUrlError('Invalid URL')
          return
        }

        restoreSelection()

        const selection = window.getSelection()
        if (!selection || selection.rangeCount === 0) {
          console.warn('No selection available for link insertion')
          return
        }

        const range = selection.getRangeAt(0)
        const existingLink = getClosestFromSelection('a', editorRef.current)

        const parsedUrl = new URL(normalizedUrl)
        const shouldOpenInNewTab = parsedUrl.protocol === 'http:' || parsedUrl.protocol === 'https:'

        if (existingLink) {
          existingLink.setAttribute('href', normalizedUrl)
          existingLink.textContent = linkText || normalizedUrl
          if (shouldOpenInNewTab) {
            existingLink.setAttribute('target', '_blank')
            existingLink.setAttribute('rel', 'noopener noreferrer')
          } else {
            existingLink.removeAttribute('target')
            existingLink.removeAttribute('rel')
          }
          existingLink.className = 'text-alpine-600 hover:text-alpine-800 underline decoration-alpine-400 decoration-2 underline-offset-2 transition-colors cursor-pointer inline-flex items-center gap-1'
        } else {
          const link = document.createElement('a')
          link.href = normalizedUrl
          if (shouldOpenInNewTab) {
            link.target = '_blank'
            link.rel = 'noopener noreferrer'
          }
          link.className = 'text-alpine-600 hover:text-alpine-800 underline decoration-alpine-400 decoration-2 underline-offset-2 transition-colors cursor-pointer inline-flex items-center gap-1'
          link.textContent = linkText || normalizedUrl

          if (range.collapsed) {
            range.insertNode(link)
          } else {
            range.deleteContents()
            range.insertNode(link)
          }

          applyCursorOperation(() => {
            try {
              const newRange = document.createRange()
              newRange.setStartAfter(link)
              newRange.collapse(true)
              selection.removeAllRanges()
              selection.addRange(newRange)
            } catch (error) {
              console.warn('Error positioning cursor after link:', error)
            }
          }, CURSOR_TIMING.SHORT)
        }

        addToRecentLinks(normalizedUrl, linkText || normalizedUrl)

        resetLinkDialog()
        emitChange()

        applyCursorOperation(() => {
          editorRef.current?.focus()
        }, CURSOR_TIMING.MEDIUM)
      } catch (error) {
        console.error('Error applying link:', error)
        setLinkUrlError('Failed to create link')
      }
    }, [linkUrl, linkText, restoreSelection, emitChange, validateUrl, normalizeUrl, addToRecentLinks, resetLinkDialog])

    const editLink = useCallback((linkElement: HTMLAnchorElement) => {
      setLinkUrl(linkElement.getAttribute('href') || '')
      setLinkText(linkElement.textContent || '')
      setLinkUrlError('')
      hideLinkPopoverNow()

      const range = document.createRange()
      range.selectNodeContents(linkElement)
      const selection = window.getSelection()
      selection?.removeAllRanges()
      selection?.addRange(range)

      saveSelection()
      setShowLinkDialog(true)
    }, [saveSelection, hideLinkPopoverNow])

    const removeLink = useCallback((linkElement: HTMLAnchorElement) => {
      const text = linkElement.textContent || ''
      const textNode = document.createTextNode(text)
      linkElement.parentNode?.replaceChild(textNode, linkElement)
      hideLinkPopoverNow()
      emitChange()
    }, [emitChange, hideLinkPopoverNow])

    const openLink = useCallback((url: string) => {
      window.open(url, '_blank', 'noopener,noreferrer')
    }, [])

    // ── Find & replace ────────────────────────────────────────────────────
    // Matches are per text node (lib/editor/searchMatches.ts) and the current
    // match is painted with the CSS Custom Highlight API when available, so
    // searching never mutates the note or steals the caret.
    const currentMatchIndexRef = useRef(0)

    useEffect(() => {
      currentMatchIndexRef.current = currentMatchIndex
    }, [currentMatchIndex])

    const paintMatches = useCallback((matches: SearchMatch[], index: number) => {
      if (!supportsSearchHighlights()) return
      const ranges = matches.map((match) => matchRange(match))
      applySearchHighlights(ranges, ranges[index] ?? null)
    }, [])

    const revealMatch = useCallback((matches: SearchMatch[], index: number, select: boolean) => {
      const match = matches[index]
      if (!match || !match.node.isConnected) return

      if (select) {
        const selection = window.getSelection()
        if (selection) {
          const range = matchRange(match)
          selection.removeAllRanges()
          selection.addRange(range)
        }
      }

      const parent = match.node.parentElement
      parent?.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
    }, [])

    const performSearch = useCallback((): SearchMatch[] => {
      try {
        if (!editorRef.current || !searchQuery) {
          currentMatchIndexRef.current = 0
          setSearchMatches([])
          setCurrentMatchIndex(0)
          clearSearchHighlights()
          return []
        }

        const matches = findMatches(editorRef.current, searchQuery, {
          caseSensitive,
          wholeWord,
        })

        const nextIndex =
          matches.length === 0 ? 0 : Math.min(currentMatchIndexRef.current, matches.length - 1)

        currentMatchIndexRef.current = nextIndex
        setSearchMatches(matches)
        setCurrentMatchIndex(nextIndex)
        paintMatches(matches, nextIndex)

        // Browsers without the Highlight API show the current match by
        // selecting it (the highlight colours are unavailable there).
        if (matches.length > 0 && !supportsSearchHighlights()) {
          revealMatch(matches, nextIndex, true)
        }

        return matches
      } catch (error) {
        console.error('Error performing search:', error)
        setSearchMatches([])
        return []
      }
    }, [
      searchQuery,
      caseSensitive,
      wholeWord,
      setSearchMatches,
      setCurrentMatchIndex,
      paintMatches,
      revealMatch,
    ])

    const goToMatch = useCallback(
      (index: number) => {
        const matches = searchMatches
        if (matches.length === 0) return

        const nextIndex = ((index % matches.length) + matches.length) % matches.length
        currentMatchIndexRef.current = nextIndex
        setCurrentMatchIndex(nextIndex)
        paintMatches(matches, nextIndex)
        revealMatch(matches, nextIndex, !supportsSearchHighlights())
      },
      [searchMatches, paintMatches, revealMatch, setCurrentMatchIndex]
    )

    const nextMatch = useCallback(() => goToMatch(currentMatchIndexRef.current + 1), [goToMatch])
    const previousMatch = useCallback(
      () => goToMatch(currentMatchIndexRef.current - 1),
      [goToMatch]
    )

    const replaceCurrentMatch = useCallback(() => {
      const editor = editorRef.current
      const match = searchMatches[currentMatchIndexRef.current]
      if (!editor || !match || !match.node.isConnected) return

      try {
        const range = matchRange(match)
        range.deleteContents()
        if (replaceQuery) {
          range.insertNode(document.createTextNode(replaceQuery))
        }

        normalizeEditorContent(editor)
        mergeAdjacentLists(editor)
        scheduleChecklistNormalization()
        emitChange()
        // Keeps the index — it now points at the following match.
        performSearch()
      } catch (error) {
        console.error('Error replacing current match:', error)
      }
    }, [
      searchMatches,
      replaceQuery,
      emitChange,
      performSearch,
      scheduleChecklistNormalization,
    ])

    const replaceAllMatches = useCallback(() => {
      const editor = editorRef.current
      if (!editor || searchMatches.length === 0) return

      try {
        const replaced = replaceMatches(editor, searchMatches, replaceQuery)
        if (replaced === 0) {
          performSearch()
          return
        }

        normalizeEditorContent(editor)
        mergeAdjacentLists(editor)
        scheduleChecklistNormalization()
        emitChange()
        performSearch()
      } catch (error) {
        console.error('Error replacing all matches:', error)
      }
    }, [searchMatches, replaceQuery, emitChange, performSearch, scheduleChecklistNormalization])

    const openSearch = useCallback(() => {
      // Prefill from the current selection — standard find behaviour.
      const editor = editorRef.current
      const selection = window.getSelection()
      let prefill = ''

      if (editor && selection && selection.rangeCount > 0 && !selection.isCollapsed) {
        const range = selection.getRangeAt(0)
        if (editor.contains(range.commonAncestorContainer)) {
          prefill = selection.toString().replace(/\s+/g, ' ').trim().slice(0, 120)
        }
      }

      setShowSearchDialog(true)
      if (prefill) setSearchQuery(prefill)
      focusSearchField()
    }, [focusSearchField, setSearchQuery, setShowSearchDialog])

    const closeSearch = useCallback(() => {
      clearSearchHighlights()
      resetSearchDialog()
      // Return focus to the note without yanking the scroll position back to
      // the caret (the user may have scrolled while searching).
      try {
        editorRef.current?.focus({ preventScroll: true })
      } catch {
        try {
          editorRef.current?.focus()
        } catch {
          /* best effort */
        }
      }
    }, [resetSearchDialog])

    // Live search: debounced while typing, and re-run when the toggles change.
    useEffect(() => {
      if (!showSearchDialog) return

      const handle = window.setTimeout(() => {
        const matches = performSearch()
        const first = matches[0]
        if (!first || !first.node.isConnected) return

        // Only pull the first match into view when it is off-screen, so typing
        // does not yank the document around.
        const rect = matchRange(first).getBoundingClientRect()
        if (rect.bottom < 0 || rect.top > window.innerHeight) {
          revealMatch(matches, 0, false)
        }
      }, 120)

      return () => window.clearTimeout(handle)
    }, [showSearchDialog, searchQuery, caseSensitive, wholeWord, performSearch, revealMatch])

    // Keep counts and highlights accurate while the note is edited behind the bar.
    useEffect(() => {
      if (!showSearchDialog) return
      const editor = editorRef.current
      if (!editor) return

      let handle: number | null = null
      const observer = new MutationObserver(() => {
        if (handle !== null) window.clearTimeout(handle)
        handle = window.setTimeout(() => {
          handle = null
          performSearch()
        }, 250)
      })

      observer.observe(editor, { childList: true, subtree: true, characterData: true })

      return () => {
        observer.disconnect()
        if (handle !== null) window.clearTimeout(handle)
      }
    }, [showSearchDialog, performSearch])

    // Never leave highlights registered after the editor goes away.
    useEffect(() => clearSearchHighlights, [])


    const insertHorizontalRule = useCallback(() => {
      if (disabled || !editorRef.current || !editorRef.current.isConnected) return

      const editor = editorRef.current

      try {
        const selection = window.getSelection()
        if (!selection || selection.rangeCount === 0) return

        const range = selection.getRangeAt(0)
        if (!range.startContainer.isConnected) return

        const hr = document.createElement('hr')

        try {
          range.insertNode(hr)
        } catch (e) {
          console.error('Error inserting horizontal rule node:', e)
          return
        }

        const p = document.createElement('p')
        p.appendChild(document.createElement('br'))

        if (hr.parentNode && hr.isConnected) {
          try {
            hr.parentNode.insertBefore(p, hr.nextSibling)

            if (p.isConnected && editor.isConnected) {
              // Position synchronously first so the caret never lingers on the
              // old position for a frame, then re-assert for WebViews.
              setCursorAtStart(p)
              positionCursorInElement(p, 'start', editor)
            }
          } catch (e) {
            console.error('Error inserting paragraph after hr:', e)
          }
        }

        emitChange()
      } catch (error) {
        console.error('Error inserting horizontal rule:', error)
      }
    }, [disabled, emitChange])

    /**
     * Turn an empty block (or the caret position) into a code block.
     * Used by the ``` autoformat trigger; also reachable for future callers.
     */
    const insertCodeBlockAtTrigger = useCallback((): boolean => {
      const editor = editorRef.current
      if (disabled || !editor || !editor.isConnected) return false

      const selection = window.getSelection()
      if (!selection || selection.rangeCount === 0) return false

      const range = selection.getRangeAt(0)
      if (!range.startContainer.isConnected || !editor.contains(range.startContainer)) {
        return false
      }

      const pre = document.createElement('pre')
      const code = document.createElement('code')
      // Placeholder <br> keeps the empty block clickable and caret-friendly.
      code.appendChild(document.createElement('br'))
      pre.appendChild(code)

      const anchorElement =
        range.startContainer.nodeType === Node.TEXT_NODE
          ? range.startContainer.parentElement
          : (range.startContainer as HTMLElement)
      const block = anchorElement?.closest(
        'p, div, h1, h2, h3, h4, h5, h6, blockquote, li'
      ) as HTMLElement | null

      const isUsableBlock =
        !!block && !!block.parentElement && editor.contains(block) && block.tagName !== 'PRE'

      if (isUsableBlock && (block!.textContent || '').trim() === '') {
        // The trigger block is empty (the ``` was removed) — reuse its place.
        block!.replaceWith(pre)
      } else if (isUsableBlock) {
        block!.after(pre)
      } else {
        try {
          range.insertNode(pre)
        } catch (error) {
          console.error('Error inserting code block:', error)
          return false
        }
      }

      const caretRange = document.createRange()
      caretRange.setStart(code, 0)
      caretRange.collapse(true)
      selection.removeAllRanges()
      selection.addRange(caretRange)

      return true
    }, [disabled])

    /**
     * Block menu actions from the hover handle (`components/editor/BlockControls.tsx`).
     * Turn-into actions reuse the regular commands so all their bookkeeping
     * (heading ids, list normalization, cursor restoration) stays in one place.
     * Actions that make sense on a shift+click selection receive every block.
     */
    const handleBlockAction = useCallback(
      (action: BlockActionId, blocks: HTMLElement[]) => {
        const editor = editorRef.current
        if (disabled || !editor) return

        const live = blocks.filter(
          (block) => editor.contains(block) && block.parentElement === editor
        )
        if (live.length === 0) return

        const single = live.length === 1 ? live[0] : null

        if (single) {
          const kind = blockKind(single)
          const alreadyThatKind =
            (action === 'paragraph' && (kind === 'paragraph' || kind === 'other')) ||
            (action === 'h1' && kind === 'h1') ||
            (action === 'h2' && kind === 'h2') ||
            (action === 'h3' && kind === 'h3') ||
            (action === 'quote' && kind === 'quote') ||
            (action === 'code' && kind === 'code') ||
            (action === 'ul' && kind === 'ul') ||
            (action === 'ol' && kind === 'ol') ||
            (action === 'checklist' && kind === 'checklist')

          // Commands would toggle the block back; the menu means "make it this".
          if (alreadyThatKind) return
        }

        // Structural edits are always undoable on their own. The debounced
        // history capture may still be pending, so force a snapshot first —
        // otherwise a quick Cmd/Ctrl+Z right after the action does nothing.
        historyManagerRef.current?.push(true)

        // Collapse / expand (headings with child blocks). The children stay in
        // the document — `updateCollapsedVisibility` hides them via CSS.
        if (action === 'toggle-collapse') {
          const target = single
          if (!target || !hasChildBlocks(editor, target)) return

          setCollapsed(target, !isCollapsed(target))
          updateCollapsedVisibility(editor)

          // Never leave the caret inside a block that just became invisible.
          const caretBlock = getTopLevelBlock(window.getSelection()?.anchorNode ?? null, editor)
          if (caretBlock && isHiddenBlock(caretBlock)) {
            placeCaretInBlock(target)
          }

          editor.focus({ preventScroll: true })
          keepCaretVisibleInEditor(editor)
          normalizeEditorContent(editor)
          emitChange()
          return
        }

        // Indentation is stored per block, and a block takes its children along
        // (indenting only the parent would orphan them).
        if (action === 'indent' || action === 'outdent') {
          const delta = action === 'indent' ? 1 : -1
          if (live.some((block) => indentBlock(block, delta))) {
            editor.focus({ preventScroll: true })
            keepCaretVisibleInEditor(editor)
            emitChange()
          }
          return
        }

        if (
          action === 'duplicate' ||
          action === 'delete' ||
          action === 'move-up' ||
          action === 'move-down'
        ) {
          // A single block acts as its whole subtree: children follow their
          // parent when duplicating or moving. Deleting keeps the children
          // (they simply stay where they are) — nothing vanishes silently.
          const range = single && action !== 'delete' ? getSubtree(editor, single) : live

          let changed = false
          if (action === 'duplicate') {
            const clones = duplicateBlocks(editor, range)
            if (clones.length > 0) {
              placeCaretInBlock(clones[0])
              changed = true
            }
          } else if (action === 'delete') {
            changed = removeBlocks(editor, live)
          } else {
            changed = moveBlocks(editor, range, action === 'move-up' ? 'up' : 'down')
          }

          if (changed) {
            editor.focus({ preventScroll: true })
            keepCaretVisibleInEditor(editor)
            normalizeEditorContent(editor)
            emitChange()
          }
          return
        }

        // Turn-into: aim the command at that block first (single block only —
        // the menu hides these entries for a multi-block selection).
        const block = single ?? live[0]
        if (!placeCaretInBlock(block)) return

        // The menu button unmounts on click — keep the keyboard on the text.
        editor.focus({ preventScroll: true })

        switch (action) {
          case 'paragraph':
            execCommand('formatBlock', 'p')
            break
          case 'h1':
            applyHeading(1)
            break
          case 'h2':
            applyHeading(2)
            break
          case 'h3':
            applyHeading(3)
            break
          case 'quote':
            execCommand('formatBlock', 'blockquote')
            break
          case 'code':
            if (convertBlockToCode(editor, block)) {
              normalizeEditorContent(editor)
              emitChange()
            }
            break
          case 'ul':
            execCommand('insertUnorderedList')
            break
          case 'ol':
            execCommand('insertOrderedList')
            break
          case 'checklist':
            toggleChecklist()
            break
        }
      },
      [applyHeading, disabled, emitChange, execCommand, toggleChecklist]
    )

    /** Drag reorder finished — the owner performs the structural change. */
    const handleBlockDrop = useCallback(
      (blocks: HTMLElement[], reference: HTMLElement | null) => {
        const editor = editorRef.current
        if (disabled || !editor || !canMoveBlocksBefore(editor, blocks, reference)) return

        // Structural edits are always undoable on their own.
        historyManagerRef.current?.push(true)
        if (!moveBlocksBefore(editor, blocks, reference)) return

        editor.focus({ preventScroll: true })
        keepCaretVisibleInEditor(editor)
        normalizeEditorContent(editor)
        emitChange()
      },
      [disabled, emitChange]
    )

    /**
     * Delete the trigger/filter run of the block inserter and leave the caret
     * where the text was. Used both when a command runs and when a picker row
     * is applied (the host inserts the block itself in that case).
     */
    const clearSlashRange = useCallback(
      (trigger: { block: HTMLElement; start: number; end: number }): HTMLElement | null => {
        const editor = editorRef.current
        if (!editor || !trigger.block.isConnected) return null
        if (trigger.block.parentElement !== editor) return null

        // A manual open (the "+" button) passes an empty range: nothing to delete.
        if (trigger.end <= trigger.start) return trigger.block

        // Offsets are resolved to fresh caret positions: the text nodes a menu
        // was opened on may already have been replaced by the browser.
        const startPos = findTextPosition(trigger.block, trigger.start)
        const endPos = findTextPosition(trigger.block, trigger.end)
        if (!startPos || !endPos) return null

        const range = document.createRange()
        range.setStart(startPos.node, startPos.offset)
        range.setEnd(endPos.node, endPos.offset)

        const selection = window.getSelection()
        if (!selection) return null

        historyManagerRef.current?.push(true)
        range.deleteContents()
        selection.removeAllRanges()
        // deleteContents() collapses the range to the start of what it removed.
        selection.addRange(range)
        editor.focus({ preventScroll: true })

        return trigger.block
      },
      []
    )

    /** Picker row applied — the host inserts the block, we only tidy the block. */
    const handleSlashQueryRemoved = useCallback(
      (trigger: { block: HTMLElement; start: number; end: number }) => {
        const editor = editorRef.current
        if (disabled || !editor) return

        const block = clearSlashRange(trigger)
        if (!block) return

        ensureBlockPlaceholder(block)
        normalizeEditorContent(editor)
        emitChange()
      },
      [clearSlashRange, disabled, emitChange]
    )

    /**
     * Slash menu (`components/editor/SlashMenu.tsx`): the single block
     * inserter. The typed `/query` is removed first, then the regular command
     * runs on the emptied block so all of its bookkeeping (heading ids, list
     * normalization, caret restoration) stays in one place.
     *
     * App-level entries (note link, data sheet table, image, file) are
     * forwarded to the host through `onCustomCommand`, which is the same hook
     * the old toolbar button used. `optionId` carries the choice of an inline
     * sub-step (table size grid, host pickers).
     */
    const handleSlashCommand = useCallback(
      (id: SlashCommandId, trigger: { block: HTMLElement; start: number; end: number }, optionId?: string) => {
        const editor = editorRef.current
        if (disabled || !editor || !trigger.block.isConnected) return
        if (trigger.block.parentElement !== editor) return

        const block = clearSlashRange(trigger)
        if (!block) return

        switch (id) {
          case 'paragraph':
            execCommand('formatBlock', 'p')
            break
          case 'h1':
            applyHeading(1)
            break
          case 'h2':
            applyHeading(2)
            break
          case 'h3':
            applyHeading(3)
            break
          case 'h4':
            applyHeading(4)
            break
          case 'h5':
            applyHeading(5)
            break
          case 'h6':
            applyHeading(6)
            break
          case 'quote':
            execCommand('formatBlock', 'blockquote')
            break
          case 'code':
            if (block) convertBlockToCode(editor, block)
            break
          case 'ul':
            execCommand('insertUnorderedList')
            break
          case 'ol':
            execCommand('insertOrderedList')
            break
          case 'checklist':
            toggleChecklist()
            break
          case 'divider':
            insertHorizontalRule()
            break
          case 'hyperlink':
            insertLink()
            break
          case 'table': {
            // The palette's size grid passes "<rows>x<cols>"; without it fall
            // back to the toolbar dialog.
            const size = /^(\d{1,2})x(\d{1,2})$/.exec(optionId ?? '')
            if (size) {
              saveSelection()
              insertCustomBlock('table', { rows: Number(size[1]), cols: Number(size[2]) })
              forceWebViewFocus()
            } else {
              saveSelection()
              openTableDialog(3, 3)
            }
            break
          }
          case 'note-link':
          case 'data-sheet-table':
          case 'image':
          case 'file':
            saveSelection()
            onCustomCommand?.(id)
            break
        }

        // Commands that only insert something elsewhere (image, note link, …)
        // leave the emptied paragraph behind — keep it clickable.
        ensureBlockPlaceholder(block)

        normalizeEditorContent(editor)
        emitChange()
      },
      [
        applyHeading,
        clearSlashRange,
        disabled,
        emitChange,
        execCommand,
        forceWebViewFocus,
        insertHorizontalRule,
        insertLink,
        onCustomCommand,
        openTableDialog,
        saveSelection,
        toggleChecklist,
      ]
    )

    const applyHistoryAction = useCallback(
      (action: 'undo' | 'redo') => {
        if (!historyManagerRef.current) return

        if (action === 'undo') {
          historyManagerRef.current.undo()
        } else {
          historyManagerRef.current.redo()
        }

        // The restored HTML carries its own `data-collapsed` markers — make the
        // hidden subtrees match them again.
        const editor = editorRef.current
        if (editor) updateCollapsedVisibility(editor)

        emitChange()
      },
      [emitChange]
    )

    const executeRichTextCommand = useCallback((cmd: RichTextCommand) => {
      // Formatting commands are explicit user actions: snapshot first so undo
      // always has a step to go back to (the debounced capture is still pending
      // right after a command).
      historyManagerRef.current?.push(true)

      // Support highlight, color and font-size commands like 'highlight:yellow', 'color:red', 'font-size:16'
      if (typeof cmd === 'string') {
        if (cmd.startsWith('highlight:')) {
          const parts = cmd.split(':')
          const color = parts[1]
          if (color === 'clear') {
            applyHighlight(null)
          } else {
            // Toggle: if already highlighted with this color, remove it
            const context = getSelectionContext(editorRef.current)
            const el = context?.element?.closest('[data-highlight]') as HTMLElement | null
            if (el && el.getAttribute('data-highlight') === color) {
              applyHighlight(null)
            } else {
              applyHighlight(color)
            }
          }
          return
        }

        if (cmd.startsWith('color:')) {
          const parts = cmd.split(':')
          const color = parts[1]
          if (color === 'clear') {
            applyColor('default')
          } else {
            // Toggle: if already colored with this color, remove it
            const context = getSelectionContext(editorRef.current)
            const el = context?.element?.closest('[data-color]') as HTMLElement | null
            if (el && el.getAttribute('data-color') === color) {
              applyColor('default')
            } else {
              applyColor(color)
            }
          }
          return
        }

        if (cmd.startsWith('font-size:')) {
          const parts = cmd.split(':')
          const size = parts[1]
          if (size === 'clear') {
            applyFontSize('clear')
          } else {
            applyFontSize(size)
          }
          return
        }

        if (cmd.startsWith('case:')) {
          const mode = cmd.slice('case:'.length)
          if (mode === 'upper' || mode === 'lower' || mode === 'title') {
            const editor = editorRef.current
            if (editor && applyTextCase(editor, mode)) {
              emitChange()
            }
          }
          return
        }
      }
      switch (cmd) {
        case 'bold':
          execCommand('bold')
          break
        case 'italic':
          execCommand('italic')
          break
        case 'underline':
          execCommand('underline')
          break
        case 'strike':
          execCommand('strikeThrough')
          break
        case 'code':
          applyCode()
          break
        case 'unordered-list':
          execCommand('insertUnorderedList')
          break
        case 'ordered-list':
          execCommand('insertOrderedList')
          break
        case 'blockquote':
          execCommand('formatBlock', 'blockquote')
          break
        case 'checklist':
          toggleChecklist()
          break
        case 'heading1':
          applyHeading(1)
          break
        case 'heading2':
          applyHeading(2)
          break
        case 'heading3':
          applyHeading(3)
          break
        case 'heading4':
          applyHeading(4)
          break
        case 'heading5':
          applyHeading(5)
          break
        case 'heading6':
          applyHeading(6)
          break
        case 'horizontal-rule':
          insertHorizontalRule()
          break
        case 'link':
          insertLink()
          break
        case 'clear-formatting': {
          const editor = editorRef.current
          if (editor && clearInlineFormatting(editor)) {
            normalizeEditorContent(editor)
            emitChange()
          }
          break
        }
        case 'undo':
          applyHistoryAction('undo')
          break
        case 'redo':
          applyHistoryAction('redo')
          break
        case 'align-left':
        case 'align-center':
        case 'align-right': {
          const align = cmd.replace('align-', '') as 'left' | 'center' | 'right'
          applyTextAlignmentCmd(align)
          break
        }
      }
    }, [execCommand, applyCode, toggleChecklist, applyHeading, insertHorizontalRule, insertLink, applyHistoryAction, applyTextAlignmentCmd])

    const scrollToHeading = useCallback((headingId: string) => {
      if (!editorRef.current || !headingId) return

      const escapedId = typeof CSS !== 'undefined' && CSS.escape
        ? CSS.escape(headingId)
        : headingId.replace(/[!"#$%&'()*+,.\/:;<=>?@[\\\]^`{|}~]/g, '\\$&')
      const heading = editorRef.current.querySelector(`#${escapedId}`)
      if (heading && heading instanceof HTMLElement) {
        const editorRect = editorRef.current.getBoundingClientRect()
        const headingRect = heading.getBoundingClientRect()

        const scrollTop = editorRef.current.scrollTop + (headingRect.top - editorRect.top) - 16

        editorRef.current.scrollTo({
          top: scrollTop,
          behavior: 'smooth'
        })
      }
    }, [])

    useImperativeHandle(
      ref,
      () => ({
        focus: () => editorRef.current?.focus(),
        getHTML: () => {
          const sanitized = sanitize(editorRef.current?.innerHTML ?? '')
          if (!sanitized || typeof document === 'undefined') return sanitized
          // Re-render image islands from their payload so exports (PDF/DOCX/HTML)
          // keep crops, rotations and captions even though inline styles are
          // stripped from the stored note HTML.
          const holder = document.createElement('div')
          holder.innerHTML = sanitized
          // Exports (HTML/DOCX/PDF) should not gain click-through wrappers.
          rehydrateImageBlocksForDisplay(holder, { linkToSource: false, lazy: false })
          return holder.innerHTML
        },
        setHTML: (html: string) => {
          const editorEl = editorRef.current
          if (!editorEl || !editorEl.isConnected) return

          try {
            editorEl.innerHTML = sanitize(html)
            ensureEditorHasContent(editorEl)
            rehydrateExistingBlocks()
            updateCollapsedVisibility(editorEl)
            emitChange()
          } catch (error) {
            console.error('Error in setHTML:', error)
          }
        },
        getMarkdown: () => htmlToMarkdown(editorRef.current?.innerHTML ?? ''),
        getHeadings,
        getRootElement: () => editorRef.current,
        scrollToHeading,
        queryCommandState: (command: string) => {
          try {
            const context = getSelectionContext(editorRef.current)
            const element = context?.element
            if (!element) return false

            switch (command) {
              case 'bold':
                return !!element?.closest('strong, b')
              case 'italic':
                return !!element?.closest('em, i')
              case 'underline':
                return !!element?.closest('u')
              case 'strikeThrough':
                return !!element?.closest('s, strike')
              case 'code':
                return !!element?.closest('code')
              case 'insertUnorderedList':
                return !!element?.closest('ul')
              case 'insertOrderedList':
                return !!element?.closest('ol')
              case 'checklist':
                return !!element?.closest('ul[data-checklist="true"], ol[data-checklist="true"]')
              case 'heading1':
                return !!element?.closest('h1')
              case 'heading2':
                return !!element?.closest('h2')
              case 'heading3':
                return !!element?.closest('h3')
              case 'heading4':
                return !!element?.closest('h4')
              case 'heading5':
                return !!element?.closest('h5')
              case 'heading6':
                return !!element?.closest('h6')
              case 'blockquote':
                return !!element?.closest('blockquote')
              default: {
                // Handle highlight:<color> and color:<color> queries
                if (command.startsWith('highlight:')) {
                  const hlColor = command.slice('highlight:'.length)
                  const hlEl = element?.closest('[data-highlight]') as HTMLElement | null
                  return hlEl?.getAttribute('data-highlight') === hlColor
                }
                if (command.startsWith('color:')) {
                  const colorVal = command.slice('color:'.length)
                  const colorEl = element?.closest('[data-color]') as HTMLElement | null
                  return colorEl?.getAttribute('data-color') === colorVal
                }
                try {
                  return document.queryCommandState?.(command) ?? false
                } catch {
                  return false
                }
              }
            }
          } catch {
            return false
          }
        },
        getActiveFormats: () => {
          const formats = new Set<string>()
          try {
            const editor = editorRef.current
            if (!editor) return formats
            const context = getSelectionContext(editor)
            const el = context?.element
            if (!el) return formats

            // Inline formats
            if (el.closest('strong, b')) formats.add('bold')
            if (el.closest('em, i')) formats.add('italic')
            if (el.closest('u')) formats.add('underline')
            if (el.closest('s, strike')) formats.add('strike')
            if (el.closest('code')) formats.add('code')

            // Lists
            if (el.closest('ul[data-checklist="true"], ol[data-checklist="true"]')) {
              formats.add('checklist')
            } else if (el.closest('ul')) {
              formats.add('unordered-list')
            } else if (el.closest('ol')) {
              formats.add('ordered-list')
            }

            // Headings — mutually exclusive, check all 6
            if (el.closest('h1')) formats.add('heading1')
            else if (el.closest('h2')) formats.add('heading2')
            else if (el.closest('h3')) formats.add('heading3')
            else if (el.closest('h4')) formats.add('heading4')
            else if (el.closest('h5')) formats.add('heading5')
            else if (el.closest('h6')) formats.add('heading6')

            // Block-level
            if (el.closest('blockquote')) formats.add('blockquote')

            // Alignment
            const align = getTextAlignment(editor)
            if (align) formats.add(`align-${align}`)

            // Highlight color
            const hlEl = el.closest('[data-highlight]') as HTMLElement | null
            if (hlEl) {
              const hlColor = hlEl.getAttribute('data-highlight')
              if (hlColor) formats.add(`highlight:${hlColor}`)
            }

            // Text color
            const colorEl = el.closest('[data-color]') as HTMLElement | null
            if (colorEl) {
              const colorVal = colorEl.getAttribute('data-color')
              if (colorVal) formats.add(`color:${colorVal}`)
            }
          } catch {
            // Return whatever we have so far
          }
          return formats
        },
        showLinkDialog: () => {
          insertLink()
        },
        showSearchDialog: () => {
          openSearch()
        },
        showTableDialog: () => {
          saveSelection()
          openTableDialog(3, 3)
        },
        requestNoteLink: () => {
          saveSelection()
          onCustomCommand?.('note-link')
        },
        openSlashMenu: () => {
          editorRef.current?.focus({ preventScroll: true })
          slashMenuRef.current?.open()
        },
        insertCustomBlock: (type: string, payload?: any) => {
          return insertCustomBlock(type, payload)
        },
        setGrammarCheckEnabled: (enabled: boolean) => {
          setGrammarEnabledPreference(enabled)
        },
        exec: (command: RichTextCommand) => {
          executeRichTextCommand(command)
        }
      }),
      [sanitize, getHeadings, scrollToHeading, executeRichTextCommand, insertCustomBlock, saveSelection, onCustomCommand, insertLink, openTableDialog, emitChange, rehydrateExistingBlocks]
    )

    // Initialize history manager
    useEffect(() => {
      if (editorRef.current && !historyManagerRef.current) {
        const manager = new HistoryManager(editorRef.current)
        manager.initialize()
        historyManagerRef.current = manager
        debouncedCaptureRef.current = createDebouncedCapture(manager)
      }

      return () => {
        debouncedCaptureRef.current?.cancel()
      }
    }, [])

    useEffect(() => {
      if (!editorRef.current) return

      try {
        const editorEl = editorRef.current

        if (!editorEl.isConnected) {
          console.warn('Editor not connected to DOM during value sync')
          return
        }

        const incomingValue = value || ''
        // Values the editor itself emitted are already sanitized — skip the extra pass
        const isSelfEmission = incomingValue === lastSyncedValueRef.current
        const sanitizedValue = isSelfEmission ? incomingValue : sanitize(incomingValue)
        // A different document must win over the focus guard: following a note
        // link (or using back/forward) keeps this editor focused, and deferring
        // the swap would let the next keystroke save the old note body over the
        // newly opened one. Draft → saved (undefined → id) is the *same*
        // document, so it must not reset the editor or move the caret.
        const promotedFromDraft =
          documentIdRef.current === undefined && documentId !== undefined
        // Track the promotion immediately: the branch below may defer the value
        // while focused, and the next real note switch must still be detected.
        if (promotedFromDraft) documentIdRef.current = documentId
        const documentChanged = documentIdRef.current !== documentId
        // A resolved save re-renders `value` with the body that was persisted.
        // That is not an external edit: the user may have typed more since the
        // snapshot was taken, so replacing the buffer would lose those
        // keystrokes. Only a note switch or an explicit revision bump from the
        // host makes the incoming value authoritative — the draft promotion is
        // just as much an echo (the created row holds the saved draft) and is
        // deliberately not treated as a document change here.
        const revisionChanged =
          valueRevision === undefined
            ? !isSelfEmission
            : lastValueRevisionRef.current !== valueRevision
        lastValueRevisionRef.current = valueRevision

        const editorHasFocus =
          editorEl === document.activeElement || editorEl.contains(document.activeElement)

        const action = resolveValueSync({
          incoming: sanitizedValue,
          lastApplied: lastSyncedValueRef.current,
          documentChanged,
          externalRevisionChanged: revisionChanged,
          firstSync: !hasAppliedValueRef.current,
          hasFocus: editorHasFocus,
        })
        // The first pass counts as done even when it was a no-op (empty draft),
        // so a later value change still has to be justified by a document or
        // revision change.
        hasAppliedValueRef.current = true

        if (action === 'ignore' && documentChanged) {
          // Same body, different note: no DOM swap is needed, but the previous
          // document's undo stack must not leak into this one.
          try {
            historyManagerRef.current?.initialize()
          } catch (error) {
            console.error('Error capturing history:', error)
          }
        }

        if (action === 'defer') {
          pendingExternalValueRef.current = sanitizedValue
          return
        }

        if (action === 'apply') {
          const savedCursorPos = saveCursorPosition()

          editorEl.innerHTML = sanitizedValue
          lastSyncedValueRef.current = sanitizedValue
          pendingExternalValueRef.current = null
          documentIdRef.current = documentId

          // Collapsed headings carry their hidden children in the saved HTML.
          updateCollapsedVisibility(editorEl)

          if (savedCursorPos) {
            try {
              restoreCursorPosition(savedCursorPos, editorEl)
            } catch (error) {
              console.warn('Could not restore cursor position:', error)
            }
          }

          if (historyManagerRef.current) {
            try {
              // Genuine external load (e.g. a different note): reset history so
              // undo can't restore content from the previous document
              historyManagerRef.current.initialize()
            } catch (error) {
              console.error('Error capturing history:', error)
            }
          }

          scheduleChecklistNormalization()
          rehydrateExistingBlocks()
        }

        updateCollapsedVisibility(editorEl)
        ensureEditorHasContent(editorEl)
        if (documentIdRef.current !== documentId) documentIdRef.current = documentId
      } catch (error) {
        console.error('Error synchronizing editor value:', error)
      }
    }, [sanitize, value, valueRevision, documentId, scheduleChecklistNormalization, rehydrateExistingBlocks])

    const flushPendingExternalValue = useCallback(() => {
      const editorEl = editorRef.current
      const pendingValue = pendingExternalValueRef.current
      if (!editorEl || !editorEl.isConnected || !pendingValue) return

      try {
        const currentSanitized = sanitize(editorEl.innerHTML)
        if (currentSanitized === pendingValue) {
          lastSyncedValueRef.current = pendingValue
          pendingExternalValueRef.current = null
          return
        }

        editorEl.innerHTML = pendingValue
        lastSyncedValueRef.current = pendingValue
        pendingExternalValueRef.current = null

        if (historyManagerRef.current) {
          try {
            historyManagerRef.current.initialize()
          } catch (error) {
            console.error('Error capturing history after pending value flush:', error)
          }
        }

        scheduleChecklistNormalization()
        rehydrateExistingBlocks()
        ensureEditorHasContent(editorEl)
      } catch (error) {
        console.error('Error flushing pending external value:', error)
      }
    }, [sanitize, scheduleChecklistNormalization, rehydrateExistingBlocks])

    const handleEditorBlur = useCallback(() => {
      // Use rAF instead of setTimeout(0) to allow focus-regain within the same frame to cancel the flush
      requestAnimationFrame(() => {
        const editorEl = editorRef.current
        if (!editorEl) return
        // Only flush if the editor truly lost focus (not just a focus shift within the editor)
        const activeEl = document.activeElement
        if (editorEl === activeEl || editorEl.contains(activeEl)) return
        flushPendingExternalValue()
        emitChange() // Notify parent so hasChanges stays accurate after flush
      })
    }, [flushPendingExternalValue, emitChange])

    useEffect(() => {
      if (!editorRef.current) return

      const handleCheckboxChange = (event: Event) => {
        const target = event.target as HTMLInputElement | null
        if (!target || target.type !== 'checkbox') return
        target.setAttribute('data-checked', target.checked ? 'true' : 'false')
        if (target.checked) {
          target.setAttribute('checked', 'true')
        } else {
          target.removeAttribute('checked')
        }
        const parentList = getClosestList(target)
        if (parentList) {
          updateChecklistProgress(parentList)
        }
        emitChange()
      }

      const el = editorRef.current
      el.addEventListener('change', handleCheckboxChange)
      return () => {
        el.removeEventListener('change', handleCheckboxChange)
      }
    }, [emitChange])

    // Initialize image block interactions
    useEffect(() => {
      if (!editorRef.current) return

      let cleanupFn: (() => void) | undefined = undefined
      let mounted = true

      const initImageBlocks = async () => {
        try {
          const { initializeImageBlockInteractions } = await import('@/lib/editor/imageBlockInteractions')
          if (!mounted || !editorRef.current) return
          cleanupFn = initializeImageBlockInteractions(editorRef.current, emitChange, {
            onReplaceImage: onImageReplace,
          })
        } catch (error) {
          console.error('Failed to initialize image block interactions:', error)
        }
      }

      initImageBlocks()

      return () => {
        mounted = false
        if (cleanupFn) {
          cleanupFn()
        }
      }
    }, [emitChange, onImageReplace])

    // Initialize list drag-to-reorder
    useEffect(() => {
      if (!editorRef.current) return
      const cleanup = initListDragReorder(editorRef.current, () => {
        if (editorRef.current) {
          normalizeAllLists(editorRef.current)
        }
        emitChange()
      })
      return cleanup
    }, [emitChange])

    const handleInput = () => {
      try {
        if (isComposingRef.current) return
        if (!editorRef.current || !editorRef.current.isConnected) {
          console.warn('Editor disconnected during input')
          return
        }
        // Skip the DOMPurify pass on typed input — see emitChange()
        emitChange(true)
      } catch (error) {
        console.error('Error in handleInput:', error)
      }
    }

    const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
      try {
        if (disabled || !editorRef.current || !editorRef.current.isConnected) {
          return
        }

        // Guard: don't intercept keystrokes during IME composition
        if (event.nativeEvent.isComposing || isComposingRef.current) {
          return
        }

        // Alt+↑/↓ — move the whole block (paragraph, heading, list, …). This is
        // the keyboard/touch path for reordering; the hover handle adds drag.
        if (
          event.altKey &&
          !event.metaKey &&
          !event.ctrlKey &&
          !event.shiftKey &&
          (event.key === 'ArrowUp' || event.key === 'ArrowDown')
        ) {
          try {
            const editor = editorRef.current
            const selection = window.getSelection()
            const block = getTopLevelBlock(selection?.anchorNode ?? null, editor)

            if (editor && block) {
              event.preventDefault()
              historyManagerRef.current?.push(true)
              // Child blocks travel with their parent.
              if (moveBlocks(editor, getSubtree(editor, block), event.key === 'ArrowUp' ? 'up' : 'down')) {
                keepCaretVisibleInEditor(editor)
                emitChange()
              }
              return
            }
          } catch (error) {
            console.error('Error moving block:', error)
          }
        }

        // Handle autoformatting
        if (autoformatEnabled && shouldApplyAutoformat(event.nativeEvent)) {
          try {
            const selection = window.getSelection()
            if (selection && selection.rangeCount > 0) {
              const range = selection.getRangeAt(0)
              const node = range.startContainer

              // Inside a code block markdown must stay literal — no autoformat.
              const autoformatElement =
                node.nodeType === Node.ELEMENT_NODE
                  ? (node as Element)
                  : node.parentElement
              const insideCodeBlock = !!autoformatElement?.closest('pre')

              if (!insideCodeBlock && node.nodeType === Node.TEXT_NODE && event.key === ' ') {
                const textNode = node as Text
                const cursorOffset = range.startOffset

                if (applyAutoformat(textNode, cursorOffset)) {
                  event.preventDefault()
                  emitChange()
                  return
                }
              }

              if (!insideCodeBlock && event.key === ' ') {
                const textNode = node.nodeType === Node.TEXT_NODE ? node as Text : null
                if (textNode) {
                  const text = textNode.textContent?.substring(0, range.startOffset) || ''
                  const lineStart = text.lastIndexOf('\n') + 1
                  const lineText = text.substring(lineStart)
                  const action = checkListPrefixPattern(lineText)

                  if (action) {
                    event.preventDefault()

                    const patternLength = lineText.length
                    const removeRange = document.createRange()
                    removeRange.setStart(textNode, range.startOffset - patternLength)
                    removeRange.setEnd(textNode, range.startOffset)
                    removeRange.deleteContents()

                    switch (action) {
                      case 'unordered-list':
                        execCommand('insertUnorderedList')
                        break
                      case 'ordered-list':
                        execCommand('insertOrderedList')
                        break
                      case 'checklist':
                        toggleChecklist()
                        break
                      case 'heading1':
                        applyHeading(1)
                        break
                      case 'heading2':
                        applyHeading(2)
                        break
                      case 'heading3':
                        applyHeading(3)
                        break
                      case 'heading4':
                        applyHeading(4)
                        break
                      case 'heading5':
                        applyHeading(5)
                        break
                      case 'heading6':
                        applyHeading(6)
                        break
                      case 'blockquote':
                        execCommand('formatBlock', 'blockquote')
                        break
                      case 'code-block':
                        // ``` + space turns the (now empty) line into a code block.
                        insertCodeBlockAtTrigger()
                        break
                      case 'horizontal-rule':
                        insertHorizontalRule()
                        break
                    }

                    emitChange()
                    return
                  }
                }
              }
            }
          } catch (error) {
            console.error('Error in autoformatting:', error)
          }
        }

        // Handle Tab/Shift+Tab for list indent/outdent and table cell navigation
        if (event.key === 'Tab' && !event.metaKey && !event.ctrlKey && !event.altKey) {
          try {
            const selection = window.getSelection()
            if (selection && selection.anchorNode) {
              // Check if we're inside a list item first
              const li = getClosestListItem(selection.anchorNode)
              if (li) {
                event.preventDefault()
                const editor = editorRef.current
                if (event.shiftKey) {
                  outdentListItems(editor)
                } else {
                  indentListItems(editor)
                }
                normalizeAllLists(editor)
                emitChange()
                return
              }

              // Check if we're inside a table cell — navigate between cells
              const td = (selection.anchorNode.nodeType === Node.TEXT_NODE
                ? selection.anchorNode.parentElement
                : selection.anchorNode as Element
              )?.closest('td, th')
              if (td && editorRef.current?.contains(td)) {
                event.preventDefault()
                const row = td.parentElement as HTMLTableRowElement | null
                const table = td.closest('table')
                if (row && table) {
                  const cells = Array.from(table.querySelectorAll('td, th'))
                  const currentIndex = cells.indexOf(td as HTMLTableCellElement)
                  const nextIndex = event.shiftKey ? currentIndex - 1 : currentIndex + 1
                  if (nextIndex >= 0 && nextIndex < cells.length) {
                    const targetCell = cells[nextIndex] as HTMLElement
                    // Place cursor at start of next cell
                    const range = document.createRange()
                    if (targetCell.firstChild) {
                      range.setStart(targetCell.firstChild, 0)
                    } else {
                      range.setStart(targetCell, 0)
                    }
                    range.collapse(true)
                    selection.removeAllRanges()
                    selection.addRange(range)
                  }
                }
                return
              }

              // Plain blocks move sideways one step (persisted as data-indent).
              // Swallowed even at the limits so Tab never jumps out of the editor.
              const editor = editorRef.current
              const block = getTopLevelBlock(selection.anchorNode, editor)
              if (editor && block && canIndentBlock(block)) {
                event.preventDefault()

                const delta = event.shiftKey ? -1 : 1
                const nextIndent = getBlockIndent(block) + delta
                if (nextIndent >= 0 && nextIndent <= MAX_BLOCK_INDENT) {
                  historyManagerRef.current?.push(true)
                  if (indentBlock(block, delta)) {
                    keepCaretVisibleInEditor(editor)
                    emitChange()
                  }
                }
                return
              }
            }
          } catch (error) {
            console.error('Error handling Tab indent/outdent:', error)
          }
        }

        // Handle Backspace at start of list item
        if (event.key === 'Backspace' && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
          try {
            const editor = editorRef.current
            if (handleListBackspace(editor)) {
              event.preventDefault()
              normalizeAllLists(editor)
              emitChange()
              return
            }
          } catch (error) {
            console.error('Error handling list Backspace:', error)
          }
        }

        // Handle Enter key for list items
        if (event.key === 'Enter' && !event.shiftKey) {
          try {
            const selection = window.getSelection()
            if (!selection || !selection.anchorNode) {
              return
            }

            const currentListItem = getClosestListItem(selection.anchorNode)
            if (currentListItem && currentListItem.isConnected) {
              const editor = editorRef.current
              if (handleListEnter(editor)) {
                event.preventDefault()
                normalizeAllLists(editor)
                emitChange()
                return
              }
            }
          } catch (error) {
            console.error('Error handling list Enter key:', error)
          }
        }

        // Handle Shift+Enter for a soft line break (<br>) inside the current block.
        // Handled explicitly so Shift+Enter can never produce a new block on any engine.
        if (event.key === 'Enter' && event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey) {
          try {
            // Native soft-break command. If it is unavailable, fall through to
            // the browser default, which is a soft break as well.
            if (document.execCommand('insertLineBreak')) {
              event.preventDefault()
              emitChange()
              return
            }
          } catch (error) {
            console.error('Error handling soft line break:', error)
          }
        }

        // Handle Enter: always start a new paragraph block. Headings, quotes
        // and other blocks are left behind instead of being cloned — see
        // handleParagraphEnter for the full block model.
        if (
          event.key === 'Enter' &&
          !event.shiftKey &&
          !event.metaKey &&
          !event.ctrlKey &&
          !event.altKey
        ) {
          try {
            const editor = editorRef.current
            if (handleParagraphEnter(editor)) {
              event.preventDefault()
              emitChange()
              return
            }
          } catch (error) {
            console.error('Error handling paragraph Enter key:', error)
          }
        }

        // Handle Escape key: collapse selection, close floating toolbars/dialogs
        if (event.key === 'Escape') {
          const selection = window.getSelection()
          if (selection && !selection.isCollapsed) {
            selection.collapseToEnd()
            event.preventDefault()
            return
          }
          // Close the find bar if it is open
          if (showSearchDialog) {
            closeSearch()
            event.preventDefault()
            return
          }
        }

        // Handle keyboard shortcuts
        try {
          if (!(event.metaKey || event.ctrlKey)) return
          const key = event.key.toLowerCase()

          // Digit shortcuts must not depend on the keyboard layout: on macOS
          // Option+1 reports '¡' as `event.key`, so fall back to the physical
          // key code (Digit1…Digit0).
          const digitKey = /^[0-9]$/.test(event.key)
            ? event.key
            : /^Digit[0-9]$/.test(event.code)
              ? event.code.slice(5)
              : null

          // Ctrl+Y — redo (Windows convention)
          if (key === 'y' && !event.shiftKey && !event.altKey) {
            event.preventDefault()
            applyHistoryAction('redo')
            return
          }

          // Ctrl/Cmd+Shift+V — paste as plain text. The paste event itself
          // carries no modifier state, so remember the intent for the next one.
          if (event.shiftKey && key === 'v') {
            plainTextPasteRef.current = true
            if (plainTextPasteTimerRef.current !== null) {
              window.clearTimeout(plainTextPasteTimerRef.current)
            }
            plainTextPasteTimerRef.current = window.setTimeout(() => {
              plainTextPasteRef.current = false
              plainTextPasteTimerRef.current = null
            }, 1500)
            return
          }

          if (key === 'b' && !event.shiftKey) {
            event.preventDefault()
            execCommand('bold')
          } else if (key === 'i') {
            event.preventDefault()
            execCommand('italic')
          } else if (key === 'u') {
            event.preventDefault()
            execCommand('underline')
          } else if (event.shiftKey && key === 'x') {
            event.preventDefault()
            execCommand('strikeThrough')
          } else if (event.shiftKey && key === 'e') {
            event.preventDefault()
            applyTextAlignmentCmd('center')
          } else if (event.shiftKey && key === 'r') {
            event.preventDefault()
            applyTextAlignmentCmd('right')
          } else if (event.shiftKey && key === 'c') {
            event.preventDefault()
            toggleChecklist()
          } else if (event.shiftKey && key === 'b') {
            event.preventDefault()
            execCommand('formatBlock', 'blockquote')
          } else if (event.shiftKey && key === 'l') {
            event.preventDefault()
            execCommand('insertUnorderedList')
          } else if (event.shiftKey && key === 'o') {
            event.preventDefault()
            execCommand('insertOrderedList')
          } else if (event.altKey && digitKey === '1') {
            event.preventDefault()
            applyHeading(1)
          } else if (event.altKey && digitKey === '2') {
            event.preventDefault()
            applyHeading(2)
          } else if (event.altKey && digitKey === '3') {
            event.preventDefault()
            applyHeading(3)
          } else if (event.altKey && digitKey === '4') {
            event.preventDefault()
            applyHeading(4)
          } else if (event.altKey && digitKey === '5') {
            event.preventDefault()
            applyHeading(5)
          } else if (event.altKey && digitKey === '6') {
            event.preventDefault()
            applyHeading(6)
          } else if (event.altKey && digitKey === '0') {
            // ⌘/Ctrl+Alt+0 — back to a normal paragraph
            event.preventDefault()
            execCommand('formatBlock', 'p')
          } else if (key === '`') {
            event.preventDefault()
            applyCode()
          } else if (key === 'k') {
            event.preventDefault()
            insertLink()
          } else if (key === '\\' || event.code === 'Backslash' || event.code === 'IntlBackslash') {
            // ⌘/Ctrl+\ — clear formatting (Google Docs convention)
            event.preventDefault()
            const editor = editorRef.current
            if (editor && clearInlineFormatting(editor)) {
              normalizeEditorContent(editor)
              emitChange()
            }
          } else if (key === 'f') {
            event.preventDefault()
            openSearch()
          } else if (key === 'z') {
            event.preventDefault()
            if (event.shiftKey) {
              applyHistoryAction('redo')
            } else {
              applyHistoryAction('undo')
            }
          }
        } catch (error) {
          console.error('Error handling keyboard shortcut:', error)
        }
      } catch (error) {
        console.error('Critical error in handleKeyDown:', error)
      }
    }

    const handleAsyncImageInsertion = (
      file: File,
      kind: 'paste' | 'drop',
      placeholderText: string = 'Uploading image...'
    ): boolean => {
      const callback = kind === 'drop' ? (onImageDrop || onImagePaste) : onImagePaste
      const editor = editorRef.current
      if (!callback || !editor) {
        return false
      }

      const placeholderId = `image-placeholder-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
      activeImagePlaceholdersRef.current.add(placeholderId)
      const placeholderHtml = `<div id="${placeholderId}" data-block="true" data-block-type="image-placeholder" class="image-upload-placeholder" contenteditable="false" role="status" aria-live="polite"><span class="image-upload-spinner" aria-hidden="true"></span><span>${placeholderText}</span></div>`

      if (!insertCustomBlockAtSelection(placeholderHtml, true)) {
        activeImagePlaceholdersRef.current.delete(placeholderId)
        return false
      }

      // Keep block-level images out of paragraphs/headings when the caret sat
      // inside one, then leave the caret after the placeholder so multiple
      // pasted/dropped images keep their order.
      const placePlaceholder = () => {
        const placeholder = editor.querySelector(`#${placeholderId}`)
        if (!placeholder) return null
        const enclosing = placeholder.parentElement === editor
          ? placeholder
          : getTopLevelBlock(placeholder, editor)
        if (enclosing && enclosing !== placeholder && enclosing.parentElement === editor) {
          enclosing.after(placeholder)
        }
        const selection = window.getSelection()
        if (selection) {
          const range = document.createRange()
          range.setStartAfter(placeholder)
          range.collapse(true)
          selection.removeAllRanges()
          selection.addRange(range)
        }
        return placeholder
      }

      placePlaceholder()
      emitChange()

      const finishWithBlock = (placeholder: HTMLElement, blockEl: HTMLElement) => {
        placeholder.replaceWith(blockEl)
        const enclosing = blockEl.parentElement === editor
          ? blockEl
          : getTopLevelBlock(blockEl, editor)
        if (enclosing && enclosing !== blockEl && enclosing.parentElement === editor) {
          enclosing.after(blockEl)
        }

        // Make sure the user can keep typing after the image.
        if (!blockEl.nextElementSibling) {
          const paragraph = document.createElement('p')
          paragraph.appendChild(document.createElement('br'))
          blockEl.after(paragraph)
          const selection = window.getSelection()
          if (selection) {
            const range = document.createRange()
            range.setStart(paragraph, 0)
            range.collapse(true)
            selection.removeAllRanges()
            selection.addRange(range)
          }
        }
        emitChange()
      }

      callback(file)
        .then((result) => {
          const placeholder = editorRef.current?.querySelector(`#${placeholderId}`) as HTMLElement | null
          if (placeholder && result) {
            const blockDescriptor = (customBlocksRef.current || []).find((b) => b.type === 'image')
            if (blockDescriptor) {
              const blockHtml = blockDescriptor.render(result)
              const wrapper = document.createElement('div')
              wrapper.innerHTML = blockHtml
              const blockEl = wrapper.firstElementChild as HTMLElement | null
              if (blockEl) {
                activeImagePlaceholdersRef.current.delete(placeholderId)
                finishWithBlock(placeholder, blockEl)
                return
              }
            }
          }

          activeImagePlaceholdersRef.current.delete(placeholderId)
          if (placeholder) {
            placeholder.remove()
            if (editorRef.current) ensureEditorHasContent(editorRef.current)
            emitChange()
          }
        })
        .catch((err) => {
          console.error('Image upload failed:', err)
          activeImagePlaceholdersRef.current.delete(placeholderId)
          const placeholder = editorRef.current?.querySelector(`#${placeholderId}`) as HTMLElement | null
          if (placeholder) {
            placeholder.remove()
            if (editorRef.current) ensureEditorHasContent(editorRef.current)
            emitChange()
          }
        })

      return true
    }

    const handlePaste = (event: ReactClipboardEvent<HTMLDivElement>) => {
      if (disabled) return
      event.preventDefault()

      try {
        const finalizeInsertion = () => {
          try {
            if (editorRef.current) {
              normalizeEditorContent(editorRef.current)
              mergeAdjacentLists(editorRef.current)

              // Remove empty block-level elements left behind after paste
              const empties = editorRef.current.querySelectorAll(
                'p:empty, div:empty:not([data-block])'
              )
              empties.forEach((el) => el.remove())

              // Collapse consecutive BR elements (max 1 between content)
              const allBrs = Array.from(editorRef.current.querySelectorAll('br'))
              for (const br of allBrs) {
                let next = br.nextSibling
                while (next) {
                  if (
                    next.nodeType === Node.TEXT_NODE &&
                    (next.textContent || '').trim() === ''
                  ) {
                    const tmp = next.nextSibling
                    next.remove()
                    next = tmp
                    continue
                  }
                  if (
                    next.nodeType === Node.ELEMENT_NODE &&
                    (next as HTMLElement).tagName === 'BR'
                  ) {
                    const tmp = next.nextSibling
                    next.remove()
                    next = tmp
                    continue
                  }
                  break
                }
              }
            }
            scheduleChecklistNormalization()

            // Reapply editor link classes to pasted links so they match editor styling
            if (editorRef.current) {
              const links = editorRef.current.querySelectorAll('a')
              links.forEach((link) => {
                ;(link as HTMLAnchorElement).className =
                  'text-alpine-600 hover:text-alpine-800 underline decoration-alpine-400 decoration-2 underline-offset-2 transition-colors cursor-pointer inline-flex items-center gap-1'
              })
            }

            emitChange()
          } catch (error) {
            console.error('Error finalizing paste:', error)
          }
        }

        const html = event.clipboardData.getData('text/html')
        const rawText = event.clipboardData.getData('text/plain')
        const textWithoutGeminiCitations = normalizePastedText(
          stripGeminiCitationTags(rawText)
        )

        // ── 0. Explicit "paste as plain text" (⌘/Ctrl+Shift+V) ────────────
        // Checked before the image/HTML/markdown paths so the intent always
        // wins — unless the clipboard holds no text at all (e.g. a screenshot).
        const plainTextIntent = plainTextPasteRef.current
        plainTextPasteRef.current = false
        if (plainTextPasteTimerRef.current !== null) {
          window.clearTimeout(plainTextPasteTimerRef.current)
          plainTextPasteTimerRef.current = null
        }

        if (plainTextIntent && textWithoutGeminiCitations) {
          if (insertPlainTextAtSelection(textWithoutGeminiCitations)) {
            finalizeInsertion()
          }
          return
        }

        // ── 0b. Image/file paste path ─────────────────────────────────────
        // Check for pasted images (e.g., screenshots from clipboard). Several
        // files can be on the clipboard at once; each gets its own placeholder
        // so uploads finish independently without reordering the images.
        if (onImagePaste && event.clipboardData.items) {
          const imageFiles = Array.from(event.clipboardData.items)
            .filter((item) => item.type.startsWith('image/'))
            .map((item) => item.getAsFile())
            .filter((file): file is File => Boolean(file))

          if (imageFiles.length > 0) {
            const label = imageFiles.length > 1
              ? `Uploading ${imageFiles.length} images...`
              : 'Uploading pasted image...'
            let handled = false
            for (const file of imageFiles) {
              handled = handleAsyncImageInsertion(file, 'paste', label) || handled
            }
            if (handled) return // Don't process further — image paste handled
          }
        }
        const textForPlainPaste = textWithoutGeminiCitations

        // ── 1. Markdown path ──────────────────────────────────────────────
        if (textWithoutGeminiCitations && looksLikeMarkdown(textWithoutGeminiCitations)) {
          const selectionSnapshot = saveSelectionUtil()
          markdownToHtml(textWithoutGeminiCitations)
            .then((convertedHtml) => {
              try {
                if (selectionSnapshot) {
                  restoreSelectionUtil(selectionSnapshot)
                }

                const sanitized = sanitize(convertedHtml)
                if (insertHTMLAtSelection(sanitized)) {
                  finalizeInsertion()
                }
              } catch (error) {
                console.error('Error pasting markdown:', error)
              }
            })
            .catch((error) => {
              console.error('Error converting markdown:', error)
              try {
                if (textForPlainPaste && insertPlainTextAtSelection(textForPlainPaste)) {
                  finalizeInsertion()
                }
              } catch (e) {
                console.error('Error in markdown fallback:', e)
              }
            })
          return
        }

        // ── 2. Rich HTML path ─────────────────────────────────────────────
        if (html) {
          if (textForPlainPaste && shouldPreferPlainTextOverHtml(html, textForPlainPaste)) {
            if (insertPlainTextAtSelection(textForPlainPaste)) {
              finalizeInsertion()
            }
            return
          }

          try {
            // Clean up external-source HTML before sanitizing
            const cleaned = cleanPastedHtml(html)
            const sanitized = sanitize(cleaned)
            const withoutGeminiCitations = stripGeminiCitationTagsFromHtml(sanitized)
            if (insertHTMLAtSelection(withoutGeminiCitations)) {
              finalizeInsertion()
            }
          } catch (error) {
            console.error('Error pasting HTML:', error)
            if (textForPlainPaste && insertPlainTextAtSelection(textForPlainPaste)) {
              finalizeInsertion()
            }
          }
          return
        }

        // ── 3. Plain-text / URL path ──────────────────────────────────────
        if (!textForPlainPaste) {
          return
        }

        const trimmed = textForPlainPaste.trim()
        const urlPattern = /^https?:\/\/.+/i

        if (urlPattern.test(trimmed)) {
          try {
            const selection = window.getSelection()
            const selectedText = selection?.toString()

            if (selectedText && selectedText.length > 0 && selection && selection.rangeCount > 0) {
              const link = document.createElement('a')
              link.href = trimmed
              link.target = '_blank'
              link.rel = 'noopener noreferrer'
              link.textContent = selectedText

              const range = selection.getRangeAt(0)
              range.deleteContents()
              range.insertNode(link)

              const newRange = document.createRange()
              if (link.childNodes.length > 0) {
                newRange.setStart(link, link.childNodes.length)
              } else {
                newRange.setStartAfter(link)
              }
              newRange.collapse(true)
              selection.removeAllRanges()
              selection.addRange(newRange)

              finalizeInsertion()
              return
            }

            const fragment = document.createDocumentFragment()
            const anchor = document.createElement('a')
            anchor.href = trimmed
            anchor.target = '_blank'
            anchor.rel = 'noopener noreferrer'
            anchor.textContent = trimmed
            fragment.appendChild(anchor)

            if (insertFragmentAtSelection(fragment)) {
              finalizeInsertion()
            }
          } catch (error) {
            console.error('Error pasting URL:', error)
            if (insertPlainTextAtSelection(textForPlainPaste)) {
              finalizeInsertion()
            }
          }
          return
        }

        if (insertPlainTextAtSelection(textForPlainPaste)) {
          finalizeInsertion()
        }
      } catch (error) {
        console.error('Critical error in handlePaste:', error)
      }
    }

    const handleDragOver = (event: ReactDragEvent<HTMLDivElement>) => {
      if (disabled) return
      const hasImage = Array.from(event.dataTransfer?.items || []).some((item) => item.type.startsWith('image/'))
      if (hasImage) {
        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
      }
    }

    const handleDrop = (event: ReactDragEvent<HTMLDivElement>) => {
      if (disabled) return

      const imageFiles = Array.from(event.dataTransfer?.files || [])
        .filter((file) => file.type.startsWith('image/'))
      if (imageFiles.length === 0) return

      event.preventDefault()

      if (event.currentTarget) {
        event.currentTarget.focus()
      }

      const selection = window.getSelection()
      const caretRangeFromPoint = (document as any).caretRangeFromPoint as
        | ((x: number, y: number) => Range | null)
        | undefined
      const caretPositionFromPoint = (document as any).caretPositionFromPoint as
        | ((x: number, y: number) => { offsetNode: Node; offset: number } | null)
        | undefined

      if (selection && caretRangeFromPoint) {
        const range = caretRangeFromPoint(event.clientX, event.clientY)
        if (range) {
          selection.removeAllRanges()
          selection.addRange(range)
        }
      } else if (selection && caretPositionFromPoint) {
        const position = caretPositionFromPoint(event.clientX, event.clientY)
        if (position) {
          const range = document.createRange()
          range.setStart(position.offsetNode, position.offset)
          range.collapse(true)
          selection.removeAllRanges()
          selection.addRange(range)
        }
      }

      const label = imageFiles.length > 1
        ? `Uploading ${imageFiles.length} images...`
        : 'Uploading dropped image...'
      for (const file of imageFiles) {
        handleAsyncImageInsertion(file, 'drop', label)
      }
    }

    // Keep the outline toggle in sync with the currently selected table.
    // (Previously read from the DOM during render on every keystroke.)
    useEffect(() => {
      if (!tableToolbarVisible) return
      const table = getClosestFromSelection('table', editorRef.current) as HTMLElement | null
      setTableOutlinesVisible(table ? table.getAttribute('data-no-outline') !== 'true' : true)
    }, [tableToolbarVisible, tableToolbarPos])

    // Handle virtual keyboard on mobile: adjust editor padding so cursor stays visible
    useEffect(() => {
      const vv = typeof window !== 'undefined' ? window.visualViewport : null
      if (!vv) return

      const onResize = () => {
        const editor = editorRef.current
        if (!editor) return

        // Height difference between layout viewport and visual viewport = keyboard height
        const keyboardHeight = window.innerHeight - vv.height
        if (keyboardHeight > 50) {
          // Virtual keyboard is open — add bottom padding so user can scroll past it
          editor.style.paddingBottom = `${keyboardHeight + 16}px`

          // Scroll cursor into view if it's behind the keyboard
          const selection = window.getSelection()
          if (selection && selection.rangeCount > 0) {
            const range = selection.getRangeAt(0)
            const rect = range.getBoundingClientRect()
            const visibleBottom = vv.height + vv.offsetTop
            if (rect.bottom > visibleBottom - 40) {
              editor.scrollTop += rect.bottom - visibleBottom + 60
            }
          }
        } else {
          // Keyboard closed — reset padding
          editor.style.paddingBottom = ''
        }
      }

      vv.addEventListener('resize', onResize)
      return () => vv.removeEventListener('resize', onResize)
    }, [])

    const slashMenuRef = useRef<SlashMenuHandle | null>(null)

    return (
      <div className="flex h-full min-h-0 flex-col overflow-hidden">
        <div className="relative flex-1 min-h-0 overflow-hidden">
          <div
            ref={editorRef}
            className="h-full w-full overflow-y-auto whitespace-pre-wrap break-words p-3 pl-7 focus:outline-none sm:p-4 sm:pl-8"
            contentEditable={!disabled}
            data-placeholder={placeholder}
            onInput={handleInput}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            onDragOver={handleDragOver}
            onDrop={handleDrop}
            onBlur={handleEditorBlur}
            suppressContentEditableWarning
            spellCheck
            role="textbox"
            tabIndex={disabled ? -1 : 0}
            aria-label="Rich text editor"
            aria-multiline="true"
            aria-disabled={disabled}
          />

          <BlockControls
            editorRef={editorRef}
            disabled={disabled}
            onDropBlock={handleBlockDrop}
            onAction={handleBlockAction}
          />

          <SlashMenu
            ref={slashMenuRef}
            editorRef={editorRef}
            disabled={disabled}
            onSelect={handleSlashCommand}
            pickers={slashPickers}
            onRemoveQuery={handleSlashQueryRemoved}
          />
        </div>

        <LinkDialog
          isOpen={showLinkDialog}
          linkUrl={linkUrl}
          linkText={linkText}
          linkUrlError={linkUrlError}
          recentLinks={recentLinks}
          onClose={resetLinkDialog}
          onApply={applyLink}
          onUrlChange={(value) => {
            setLinkUrl(value)
            setLinkUrlError('')
          }}
          onTextChange={setLinkText}
          onUseRecent={(recent) => {
            setLinkUrl(recent.url)
            setLinkText(recent.text)
            setLinkUrlError('')
          }}
        />

        <LinkPopover
          isOpen={showLinkPopover}
          top={linkPopoverPos.top}
          left={linkPopoverPos.left}
          linkElement={hoveredLinkElement}
          copiedLink={copiedLink}
          onMouseEnter={keepPopoverOpen}
          onMouseLeave={hideLinkPopover}
          onOpen={openLink}
          onEdit={editLink}
          onCopy={copyLinkUrl}
          onRemove={removeLink}
        />

        <GrammarPopover
          state={grammarCheck.popover}
          onApply={grammarCheck.applySuggestion}
          onIgnore={grammarCheck.ignoreIssue}
          onAddWord={grammarCheck.addWord}
          onDismiss={grammarCheck.dismiss}
        />

        {showSearchDialog && (
          <SearchReplaceBar
            searchQuery={searchQuery}
            replaceQuery={replaceQuery}
            caseSensitive={caseSensitive}
            wholeWord={wholeWord}
            matchesCount={searchMatches.length}
            currentMatchIndex={currentMatchIndex}
            capped={searchMatches.length >= MAX_SEARCH_MATCHES}
            focusSignal={searchFocusSignal}
            onClose={closeSearch}
            onSearchQueryChange={setSearchQuery}
            onReplaceQueryChange={setReplaceQuery}
            onCaseSensitiveChange={setCaseSensitive}
            onWholeWordChange={setWholeWord}
            onPrevious={previousMatch}
            onNext={nextMatch}
            onReplace={replaceCurrentMatch}
            onReplaceAll={replaceAllMatches}
          />
        )}

        <TableInsertDialog
          isOpen={showTableDialog}
          tableRows={tableRows}
          tableCols={tableCols}
          hoverRows={hoverRows}
          hoverCols={hoverCols}
          onClose={closeTableDialog}
          onHoverCell={(rows, cols) => {
            setHoverRows(rows)
            setHoverCols(cols)
          }}
          onHoverLeave={() => {
            setHoverRows(null)
            setHoverCols(null)
          }}
          onSelectSize={(rows, cols) => {
            setTableRows(rows)
            setTableCols(cols)
          }}
          onInsert={() => {
            closeTableDialog()
            insertCustomBlock('table', { rows: tableRows, cols: tableCols })
            forceWebViewFocus()
          }}
        />

        <TableToolbar
          isVisible={tableToolbarVisible}
          top={tableToolbarPos.top}
          left={tableToolbarPos.left}
          dimensionsLabel={getTableDimensionsLabel()}
          onAddRow={addTableRow}
          onDeleteRow={deleteTableRow}
          onAddCol={addTableCol}
          onDeleteCol={deleteTableCol}
          onDeleteTable={deleteTable}
          onToggleHeaderRow={toggleHeaderRow}
          outlinesVisible={tableOutlinesVisible}
          onToggleOutlines={toggleTableOutlines}
        />

        <PdfPreviewModal
          isOpen={pdfPreview.isOpen}
          onClose={() => setPdfPreview({ isOpen: false, filePath: null, fileName: null })}
          filePath={pdfPreview.filePath}
          fileName={pdfPreview.fileName}
        />
      </div>
    )
  }
)

RichTextEditorImpl.displayName = 'RichTextEditor'

// Memoized so the heavy editor body skips re-rendering on parent updates that
// only touch the parent's `content` state (the editor is the source of truth
// while focused and syncs `value` internally via an effect).
const RichTextEditor = memo(RichTextEditorImpl)

export default RichTextEditor
