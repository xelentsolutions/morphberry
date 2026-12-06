import { describe, expect, it } from 'vitest'
import {
  assertFileSize,
  exportFileName,
  formatBytes,
  JobCancelledError,
  LimitExceededError,
  pageFileName,
  startJob,
  ToolRegistry,
} from './index'

describe('naming', () => {
  it('builds predictable export names', () => {
    expect(exportFileName('photo.final.JPG', 'resized')).toBe('photo.final-resized.jpg')
    expect(exportFileName('photo.jpg', 'resized', 'png')).toBe('photo-resized.png')
    expect(exportFileName('noext', 'resized')).toBe('noext-resized')
  })

  it('pads page numbers to the total width', () => {
    expect(pageFileName('doc.pdf', 3, 120, 'pdf')).toBe('doc-page-003.pdf')
    expect(pageFileName('doc.pdf', 3, 5, 'pdf')).toBe('doc-page-03.pdf')
  })
})

describe('limits', () => {
  it('formats byte sizes', () => {
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(1536)).toBe('1.5 KB')
    expect(formatBytes(50 * 1024 * 1024)).toBe('50 MB')
  })

  it('rejects oversized files', () => {
    const limits = { maxFileBytes: 10, maxDecodedPixels: 10, maxPdfPages: 10 }
    expect(() => assertFileSize(11, limits)).toThrow(LimitExceededError)
    expect(() => assertFileSize(10, limits)).not.toThrow()
  })
})

describe('jobs', () => {
  it('reports progress and resolves', async () => {
    const seen: number[] = []
    const job = startJob(async ({ progress }) => {
      progress(0.5)
      progress(7)

      return 42
    }, (fraction) => seen.push(fraction))

    await expect(job.result).resolves.toBe(42)
    expect(seen).toEqual([0.5, 1, 1])
  })

  it('rejects when cancelled', async () => {
    const job = startJob(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5))

      return 1
    })
    job.cancel()

    await expect(job.result).rejects.toBeInstanceOf(JobCancelledError)
  })
})

describe('ToolRegistry', () => {
  it('registers and filters tools', () => {
    const registry = new ToolRegistry()
    const tool = {
      id: 'split-pdf',
      title: 'Split PDF',
      description: '',
      category: 'pdf' as const,
      accepts: ['application/pdf'],
      local: true,
    }
    registry.register(tool)

    expect(registry.get('split-pdf')).toBe(tool)
    expect(registry.byCategory('image')).toEqual([])
    expect(() => registry.register(tool)).toThrow()
  })
})
