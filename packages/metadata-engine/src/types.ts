export interface CleanOptions {
  /** Keep photos the right way up after their camera details are removed. */
  keepOrientation: boolean
  /** Keep the colour profile, so colours look the same as before. */
  keepColorProfile: boolean
  /** Keep the print resolution (DPI), so prints stay the same size. */
  keepResolution: boolean
}

export interface CleanResult {
  bytes: Uint8Array
  /** What was taken out, in plain words. Empty when the file had nothing to remove. */
  removed: string[]
}

export class UnsupportedFileError extends Error {
  constructor(message = 'This kind of file cannot be cleaned yet.') {
    super(message)
    this.name = 'UnsupportedFileError'
  }
}

export class DamagedFileError extends Error {
  constructor() {
    super('This file is damaged or incomplete, so it was left alone.')
    this.name = 'DamagedFileError'
  }
}

/** The names shown to people for each kind of hidden detail. */
export const labels = {
  location: 'Location',
  camera: 'Camera and photo details',
  history: 'Editing history and tags',
  captions: 'Captions and credits',
  comments: 'Comments and text notes',
  thumbnail: 'Embedded thumbnail',
  profile: 'Colour profile',
  resolution: 'Print size',
  dates: 'Dates',
  device: 'Device and recording details',
  author: 'Author and title',
  company: 'Company',
  software: 'Software used',
  names: 'Names on comments and edits',
  pictures: 'Hidden details in embedded pictures',
  custom: 'Custom properties',
  trailing: 'Extra data after the picture',
  other: 'Other hidden data',
} as const
