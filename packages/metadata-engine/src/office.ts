import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate'
import { cleanGif } from './gif'
import { cleanJpeg } from './jpeg'
import { cleanPng } from './png'
import { DamagedFileError, labels, UnsupportedFileError, type CleanOptions, type CleanResult } from './types'

const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'

const emptyCore =
  head +
  '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"></cp:coreProperties>'

const emptyApp =
  head +
  '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"></Properties>'

const emptyCustom =
  head +
  '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"></Properties>'

/** True when the XML holds an element of this name with something in it. */
function filled(xml: string, ...names: string[]): boolean {
  return names.some((name) => new RegExp(`<(?:\\w+:)?${name}[^>]*>[^<]+<`).test(xml))
}

/** Swaps people's names for the word "Author" wherever comments and edits record them. */
function hideNames(path: string, xml: string): string {
  if (/^word\/[^/]+\.xml$/.test(path)) {
    return xml
      .replace(/(\sw\d*:author=")[^"]*"/g, '$1Author"')
      .replace(/(\sw\d*:initials=")[^"]*"/g, '$1A"')
      .replace(/(\sw\d*:userId=")[^"]*"/g, '$1Author"')
  }

  if (/^ppt\/(commentAuthors|authors)\.xml$/.test(path)) {
    return xml
      .replace(/(\sname=")[^"]*"/g, '$1Author"')
      .replace(/(\sinitials=")[^"]*"/g, '$1A"')
      .replace(/(\suserId=")[^"]*"/g, '$1Author"')
  }

  if (/^xl\/comments\d*\.xml$/.test(path)) {
    return xml.replace(/<author>[^<]*<\/author>/g, '<author>Author</author>')
  }

  if (/^xl\/persons\/[^/]+\.xml$/.test(path)) {
    return xml.replace(/(\sdisplayName=")[^"]*"/g, '$1Author"').replace(/(\suserId=")[^"]*"/g, '$1Author"')
  }

  return xml
}

function cleanPicture(path: string, bytes: Uint8Array, options: CleanOptions): CleanResult | null {
  try {
    if (/\.jpe?g$/i.test(path)) {
      return cleanJpeg(bytes, options)
    }

    if (/\.png$/i.test(path)) {
      return cleanPng(bytes, options)
    }

    if (/\.gif$/i.test(path)) {
      return cleanGif(bytes, options)
    }
  } catch {
    // A picture that cannot be read is left exactly as it was.
  }

  return null
}

/**
 * Cleans a Word, Excel or PowerPoint file (.docx, .xlsx, .pptx). These are ZIP folders: the
 * properties live in a few small files, which are emptied; names on comments and tracked
 * changes are replaced; and pictures placed in the document are cleaned as photos are.
 */
export function cleanOffice(bytes: Uint8Array, options: CleanOptions): CleanResult {
  let files: Record<string, Uint8Array>

  try {
    files = unzipSync(bytes)
  } catch {
    throw new DamagedFileError()
  }

  if (!files['[Content_Types].xml']) {
    throw new UnsupportedFileError('Only Word, Excel and PowerPoint files (.docx, .xlsx, .pptx) can be cleaned.')
  }

  const removed = new Set<string>()
  const out: Zippable = {}

  for (const [path, content] of Object.entries(files)) {
    let next = content

    if (path === 'docProps/core.xml') {
      const xml = strFromU8(content)

      if (filled(xml, 'creator', 'lastModifiedBy', 'title', 'subject', 'keywords', 'description', 'category')) {
        removed.add(labels.author)
      }

      if (filled(xml, 'created', 'modified', 'lastPrinted')) {
        removed.add(labels.dates)
      }

      next = strToU8(emptyCore)
    } else if (path === 'docProps/app.xml') {
      const xml = strFromU8(content)

      if (filled(xml, 'Company', 'Manager')) {
        removed.add(labels.company)
      }

      if (filled(xml, 'Application', 'Template', 'TotalTime')) {
        removed.add(labels.software)
      }

      next = strToU8(emptyApp)
    } else if (path === 'docProps/custom.xml') {
      if (strFromU8(content).includes('<property')) {
        removed.add(labels.custom)
      }

      next = strToU8(emptyCustom)
    } else if (/^(word|xl|ppt)\/media\//.test(path)) {
      const picture = cleanPicture(path, content, options)

      if (picture && picture.removed.length > 0) {
        removed.add(labels.pictures)
        next = picture.bytes
      }
    } else if (path.endsWith('.xml') && content[0] === 0x3c) {
      const xml = strFromU8(content)
      const hidden = hideNames(path, xml)

      if (hidden !== xml) {
        removed.add(labels.names)
        next = strToU8(hidden)
      }
    }

    out[path] = next
  }

  // Every file inside gets the same fixed date, so the ZIP does not record when it was cleaned.
  return { bytes: zipSync(out, { level: 6, mtime: new Date(1980, 0, 1, 12) }), removed: [...removed] }
}
