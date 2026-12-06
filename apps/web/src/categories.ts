import type { ToolCategory } from '@morphberry/core'

/**
 * Each kind of tool has its own colour. The class names are written out in full so the
 * stylesheet builder can find them.
 */
export const categories: {
  category: ToolCategory
  label: string
  /** What this kind of tool is for, shown on the home page. */
  summary: string
  /** A dot or bar in the category colour. */
  swatch: string
  /** Text and icons in the category colour. */
  text: string
  /** The same, but only on the sidebar link for the page being viewed. */
  currentText: string
}[] = [
  {
    category: 'image',
    label: 'Image',
    summary: 'Edit, crop, resize and compress photos.',
    swatch: 'bg-image',
    text: 'text-image',
    currentText: 'group-[.is-current]:text-image',
  },
  {
    category: 'pdf',
    label: 'PDF',
    summary: 'Split, combine and convert documents.',
    swatch: 'bg-pdf',
    text: 'text-pdf',
    currentText: 'group-[.is-current]:text-pdf',
  },
  {
    category: 'ai',
    label: 'AI',
    summary: 'Models that run on your own computer.',
    swatch: 'bg-ai',
    text: 'text-ai',
    currentText: 'group-[.is-current]:text-ai',
  },
  {
    category: 'privacy',
    label: 'Privacy',
    summary: 'Strip hidden details before you share a file.',
    swatch: 'bg-privacy',
    text: 'text-privacy',
    currentText: 'group-[.is-current]:text-privacy',
  },
]
