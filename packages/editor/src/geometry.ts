export interface Point {
  x: number
  y: number
}

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

/** The rectangle spanned by two drag points, whichever direction the drag went. */
export function boxFromPoints(a: Point, b: Point): Box {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(b.x - a.x),
    height: Math.abs(b.y - a.y),
  }
}

/** SVG path for a line from `from` to `to` with an open arrowhead at `to`. */
export function arrowPath(from: Point, to: Point, headLength: number): string {
  const angle = Math.atan2(to.y - from.y, to.x - from.x)
  const spread = Math.PI / 7
  const wing = (offset: number): Point => ({
    x: to.x - headLength * Math.cos(angle + offset),
    y: to.y - headLength * Math.sin(angle + offset),
  })
  const left = wing(-spread)
  const right = wing(spread)
  const n = (value: number): string => value.toFixed(2)

  return `M ${n(from.x)} ${n(from.y)} L ${n(to.x)} ${n(to.y)} M ${n(left.x)} ${n(left.y)} L ${n(to.x)} ${n(to.y)} L ${n(right.x)} ${n(right.y)}`
}

/** Corner points of a regular polygon stretched to fill the box, first corner at the top. */
export function polygonPoints(box: Box, sides: number): Point[] {
  const count = Math.max(3, Math.round(sides))
  const centreX = box.x + box.width / 2
  const centreY = box.y + box.height / 2

  return Array.from({ length: count }, (_, index) => {
    const angle = -Math.PI / 2 + (index * 2 * Math.PI) / count

    return {
      x: centreX + (box.width / 2) * Math.cos(angle),
      y: centreY + (box.height / 2) * Math.sin(angle),
    }
  })
}

/** The part of `box` that lies inside a `width` × `height` image, in whole pixels. */
export function clampBox(box: Box, width: number, height: number): Box {
  const left = Math.min(Math.max(0, Math.round(box.x)), width - 1)
  const top = Math.min(Math.max(0, Math.round(box.y)), height - 1)
  const right = Math.min(width, Math.max(left + 1, Math.round(box.x + box.width)))
  const bottom = Math.min(height, Math.max(top + 1, Math.round(box.y + box.height)))

  return { x: left, y: top, width: right - left, height: bottom - top }
}

/** Largest centred box of the given aspect ratio inside `bounds`, scaled by `fraction`. */
export function centredBox(bounds: Box, aspect: number | null, fraction = 1): Box {
  let width = bounds.width * fraction
  let height = bounds.height * fraction

  if (aspect) {
    if (width / height > aspect) {
      width = height * aspect
    } else {
      height = width / aspect
    }
  }

  return {
    x: bounds.x + (bounds.width - width) / 2,
    y: bounds.y + (bounds.height - height) / 2,
    width,
    height,
  }
}

/** Turns "#rrggbb" plus a 0–100 opacity into an rgba() colour. */
export function withOpacity(hex: string, opacity: number): string {
  const value = hex.replace('#', '')
  const channel = (start: number): number => parseInt(value.slice(start, start + 2), 16) || 0

  return `rgba(${channel(0)}, ${channel(2)}, ${channel(4)}, ${Math.min(100, Math.max(0, opacity)) / 100})`
}

/** A 2-D transform as [a, b, c, d, e, f]: x′ = a·x + c·y + e, y′ = b·x + d·y + f. */
export type Matrix = [number, number, number, number, number, number]

/** Moves every point of a width × height picture to where it lands after a quarter turn. */
export function quarterTurnMatrix(direction: 'left' | 'right', width: number, height: number): Matrix {
  return direction === 'right' ? [0, 1, -1, 0, height, 0] : [0, -1, 1, 0, 0, width]
}

/** Mirrors a width × height picture left-to-right ("horizontal") or top-to-bottom ("vertical"). */
export function flipMatrix(axis: 'horizontal' | 'vertical', width: number, height: number): Matrix {
  return axis === 'horizontal' ? [-1, 0, 0, 1, width, 0] : [1, 0, 0, -1, 0, height]
}

/** Rotates by `degrees` (clockwise) and enlarges by `scale`, both about the point (cx, cy). */
export function rotateAboutMatrix(cx: number, cy: number, degrees: number, scale: number): Matrix {
  const radians = (degrees * Math.PI) / 180
  const a = Math.cos(radians) * scale
  const b = Math.sin(radians) * scale

  return [a, b, -b, a, cx - (a * cx - b * cy), cy - (b * cx + a * cy)]
}

export function transformPoint(matrix: Matrix, point: Point): Point {
  return {
    x: matrix[0] * point.x + matrix[2] * point.y + matrix[4],
    y: matrix[1] * point.x + matrix[3] * point.y + matrix[5],
  }
}

/** The upright box that contains a box after it has been transformed. */
export function transformBox(matrix: Matrix, box: Box): Box {
  const corners = [
    { x: box.x, y: box.y },
    { x: box.x + box.width, y: box.y },
    { x: box.x, y: box.y + box.height },
    { x: box.x + box.width, y: box.y + box.height },
  ].map((corner) => transformPoint(matrix, corner))
  const xs = corners.map((corner) => corner.x)
  const ys = corners.map((corner) => corner.y)
  const left = Math.min(...xs)
  const top = Math.min(...ys)

  return { x: left, y: top, width: Math.max(...xs) - left, height: Math.max(...ys) - top }
}
