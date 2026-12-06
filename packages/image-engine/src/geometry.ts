export interface Size {
  width: number
  height: number
}

/** Computes the missing dimension so the aspect ratio is kept. */
export function fitSize(original: Size, target: Partial<Size>): Size {
  const ratio = original.width / original.height

  if (target.width && target.height) {
    return { width: Math.round(target.width), height: Math.round(target.height) }
  }

  if (target.width) {
    return { width: Math.round(target.width), height: Math.max(1, Math.round(target.width / ratio)) }
  }

  if (target.height) {
    return { width: Math.max(1, Math.round(target.height * ratio)), height: Math.round(target.height) }
  }

  return { ...original }
}

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/** Clamps a rectangle to whole pixels inside the given bounds. */
export function clampRect(rect: Rect, bounds: Size): Rect {
  const x = Math.min(Math.max(0, Math.round(rect.x)), Math.max(0, bounds.width - 1))
  const y = Math.min(Math.max(0, Math.round(rect.y)), Math.max(0, bounds.height - 1))

  return {
    x,
    y,
    width: Math.min(Math.max(1, Math.round(rect.width)), bounds.width - x),
    height: Math.min(Math.max(1, Math.round(rect.height)), bounds.height - y),
  }
}

/** Largest centred rectangle of the given aspect ratio, scaled by `fraction` of the bounds. */
export function centeredRect(bounds: Size, aspect: number | null, fraction = 1): Rect {
  let width = bounds.width * fraction
  let height = bounds.height * fraction

  if (aspect) {
    if (width / height > aspect) {
      width = height * aspect
    } else {
      height = width / aspect
    }
  }

  return clampRect(
    { x: (bounds.width - width) / 2, y: (bounds.height - height) / 2, width, height },
    bounds,
  )
}
