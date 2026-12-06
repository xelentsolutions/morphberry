import { describe, expect, it } from 'vitest'
import { handOffFiles, takeHandedOffFiles } from './handoff'

const file = (name: string, type: string) => ({ name, type, bytes: new Uint8Array(1) })

describe('file hand-off', () => {
  it('gives the files to the first tool that can open them, once', () => {
    handOffFiles([file('a.png', 'image/png'), file('b.png', 'image/png')])

    expect(takeHandedOffFiles(['application/pdf'], true)).toEqual([])
    expect(takeHandedOffFiles(['image/png'], true).map((item) => item.name)).toEqual(['a.png', 'b.png'])
    expect(takeHandedOffFiles(['image/png'], true)).toEqual([])
  })

  it('gives a single-file tool only the first file', () => {
    handOffFiles([file('a.png', 'image/png'), file('b.png', 'image/png')])

    expect(takeHandedOffFiles(['image/png'], false).map((item) => item.name)).toEqual(['a.png'])
  })
})
