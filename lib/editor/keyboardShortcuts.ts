/**
 * Keyboard Shortcuts Reference
 * Complete list of keyboard shortcuts available in the Rich Text Editor
 */

export interface KeyboardShortcut {
  keys: string[]
  description: string
  category: 'formatting' | 'blocks' | 'navigation' | 'editing'
}

export const KEYBOARD_SHORTCUTS: KeyboardShortcut[] = [
  // Formatting shortcuts
  {
    keys: ['⌘B', 'Ctrl+B'],
    description: 'Bold',
    category: 'formatting'
  },
  {
    keys: ['⌘I', 'Ctrl+I'],
    description: 'Italic',
    category: 'formatting'
  },
  {
    keys: ['⌘U', 'Ctrl+U'],
    description: 'Underline',
    category: 'formatting'
  },
  {
    keys: ['⌘⇧X', 'Ctrl+Shift+X'],
    description: 'Strikethrough',
    category: 'formatting'
  },
  {
    keys: ['⌘`', 'Ctrl+`'],
    description: 'Code',
    category: 'formatting'
  },
  {
    keys: ['⌘K', 'Ctrl+K'],
    description: 'Insert Link',
    category: 'formatting'
  },
  
  // Block shortcuts
  {
    keys: ['⌘⇧B', 'Ctrl+Shift+B'],
    description: 'Blockquote',
    category: 'blocks'
  },
  {
    keys: ['⌘⇧L', 'Ctrl+Shift+L'],
    description: 'Bulleted List',
    category: 'blocks'
  },
  {
    keys: ['⌘⇧O', 'Ctrl+Shift+O'],
    description: 'Numbered List',
    category: 'blocks'
  },
  {
    keys: ['⌘⇧C', 'Ctrl+Shift+C'],
    description: 'Checklist',
    category: 'blocks'
  },
  {
    keys: ['⌘⌥1', 'Ctrl+Alt+1'],
    description: 'Heading 1',
    category: 'blocks'
  },
  {
    keys: ['⌘⌥2', 'Ctrl+Alt+2'],
    description: 'Heading 2',
    category: 'blocks'
  },
  {
    keys: ['⌘⌥3', 'Ctrl+Alt+3'],
    description: 'Heading 3',
    category: 'blocks'
  },
  {
    keys: ['⌘⌥4', 'Ctrl+Alt+4'],
    description: 'Heading 4',
    category: 'blocks'
  },
  {
    keys: ['⌘⌥5', 'Ctrl+Alt+5'],
    description: 'Heading 5',
    category: 'blocks'
  },
  {
    keys: ['⌘⌥6', 'Ctrl+Alt+6'],
    description: 'Heading 6',
    category: 'blocks'
  },
  {
    keys: ['⌘⌥0', 'Ctrl+Alt+0'],
    description: 'Normal text (paragraph)',
    category: 'blocks'
  },
  {
    keys: ['⌥↑', 'Alt+↑'],
    description: 'Move block up',
    category: 'blocks'
  },
  {
    keys: ['⌥↓', 'Alt+↓'],
    description: 'Move block down',
    category: 'blocks'
  },
  {
    keys: ['Tab'],
    description: 'Indent block or list item',
    category: 'blocks'
  },
  {
    keys: ['⇧Tab', 'Shift+Tab'],
    description: 'Outdent block or list item',
    category: 'blocks'
  },
  {
    keys: ['/'],
    description: 'Block inserter (at start of a line)',
    category: 'blocks'
  },
  {
    keys: ['+'],
    description: 'Block inserter at the caret',
    category: 'blocks'
  },
  {
    keys: ['⇧Click', 'Shift+Click'],
    description: 'Select a range of blocks (on the block handle)',
    category: 'blocks'
  },
  {
    keys: ['⌘⇧E', 'Ctrl+Shift+E'],
    description: 'Align Center',
    category: 'blocks'
  },
  {
    keys: ['⌘⇧R', 'Ctrl+Shift+R'],
    description: 'Align Right',
    category: 'blocks'
  },
  
  // Editing shortcuts
  {
    keys: ['⌘Z', 'Ctrl+Z'],
    description: 'Undo',
    category: 'editing'
  },
  {
    keys: ['⌘⇧Z', 'Ctrl+Shift+Z'],
    description: 'Redo',
    category: 'editing'
  },
  {
    keys: ['Ctrl+Y'],
    description: 'Redo (Windows)',
    category: 'editing'
  },
  {
    keys: ['⌘F', 'Ctrl+F'],
    description: 'Find & Replace',
    category: 'editing'
  },
  {
    keys: ['⌘⇧V', 'Ctrl+Shift+V'],
    description: 'Paste as plain text',
    category: 'editing'
  },
  {
    keys: ['⌘\\', 'Ctrl+\\'],
    description: 'Clear formatting',
    category: 'editing'
  },
  {
    keys: ['Enter'],
    description: 'New paragraph block',
    category: 'editing'
  },
  {
    keys: ['⇧Enter', 'Shift+Enter'],
    description: 'Line break in the current block',
    category: 'editing'
  },
  
  // Workspace navigation (app-level, available everywhere)
  {
    keys: ['⌘K', 'Ctrl+K'],
    description: 'Search notes, folders, projects or run a command',
    category: 'navigation'
  },
  {
    keys: ['⌘N', 'Ctrl+N'],
    description: 'New in the current view (note, deck, task, chat or upload)',
    category: 'navigation'
  },
  {
    keys: ['⌘1', 'Ctrl+1'],
    description: 'Go to Home',
    category: 'navigation'
  },
  {
    keys: ['⌘2', 'Ctrl+2'],
    description: 'Go to Notes',
    category: 'navigation'
  },
  {
    keys: ['⌘3', 'Ctrl+3'],
    description: 'Go to Planner',
    category: 'navigation'
  },
  {
    keys: ['⌘4', 'Ctrl+4'],
    description: 'Go to Learn',
    category: 'navigation'
  },
  {
    keys: ['⌘5', 'Ctrl+5'],
    description: 'Go to Chat',
    category: 'navigation'
  },
  {
    keys: ['⌘6', 'Ctrl+6'],
    description: 'Go to Files',
    category: 'navigation'
  },
  {
    keys: ['⌘J', 'Ctrl+J'],
    description: 'Open Chat',
    category: 'navigation'
  },
  {
    keys: ['⌘[' , 'Ctrl+['],
    description: 'Back',
    category: 'navigation'
  },
  {
    keys: ['⌘]', 'Ctrl+]'],
    description: 'Forward',
    category: 'navigation'
  },
  {
    keys: ['⌘\\', 'Ctrl+\\'],
    description: 'Show or hide the library sidebar',
    category: 'navigation'
  },
  {
    keys: ['⇧⌘D', 'Ctrl+Shift+D'],
    description: 'Show or hide the details inspector',
    category: 'navigation'
  },
  // Editor navigation shortcuts
  {
    keys: ['Tab'],
    description: 'Next table cell (in a table)',
    category: 'navigation'
  },
  {
    keys: ['⇧Tab', 'Shift+Tab'],
    description: 'Previous table cell (in a table)',
    category: 'navigation'
  },
  {
    keys: ['Escape'],
    description: 'Collapse selection / Close dialogs',
    category: 'navigation'
  },
]

/**
 * Autoformat patterns that work as you type
 */
export const AUTOFORMAT_HELP = [
  { pattern: '**text**', description: 'Bold text' },
  { pattern: '*text*', description: 'Italic text' },
  { pattern: '~~text~~', description: 'Strikethrough text' },
  { pattern: '`code`', description: 'Inline code' },
  { pattern: '__text__', description: 'Underline text' },
  { pattern: '# ', description: 'Heading 1 (at start of line)' },
  { pattern: '## ', description: 'Heading 2 (at start of line)' },
  { pattern: '### ', description: 'Heading 3 (at start of line, up to ######)' },
  { pattern: '- or * ', description: 'Bulleted list (at start of line)' },
  { pattern: '1. ', description: 'Numbered list (at start of line)' },
  { pattern: '[ ] ', description: 'Checklist (at start of line)' },
  { pattern: '> ', description: 'Blockquote (at start of line)' },
  { pattern: '``` ', description: 'Code block (at start of line)' },
  { pattern: '---', description: 'Horizontal rule' },
]

/**
 * Get shortcuts by category
 */
export function getShortcutsByCategory(category: KeyboardShortcut['category']): KeyboardShortcut[] {
  return KEYBOARD_SHORTCUTS.filter(s => s.category === category)
}

/**
 * Format shortcut keys for display (show Mac or Windows version)
 */
export function formatShortcutKeys(keys: string[]): string {
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform)
  return isMac ? keys[0] : keys[1] || keys[0]
}
