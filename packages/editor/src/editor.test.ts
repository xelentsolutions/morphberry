import { describe, expect, it } from 'vitest'
import {
  arrowPath,
  boxFromPoints,
  centredBox,
  clampBox,
  flipMatrix,
  polygonPoints,
  quarterTurnMatrix,
  rotateAboutMatrix,
  transformBox,
  transformPoint,
  withOpacity,
} from './geometry'
import { History } from './history'

describe('History', () => {
  it('undoes and redoes in order', () => {
    const history = new History<string>()
    history.reset('a')
    history.push('b')
    history.push('c')

    expect(history.undo()).toBe('b')
    expect(history.undo()).toBe('a')
    expect(history.canUndo).toBe(false)
    expect(history.undo()).toBeUndefined()
    expect(history.redo()).toBe('b')
    expect(history.canRedo).toBe(true)
  })

  it('drops undone states when something new is pushed', () => {
    const history = new History<string>()
    history.reset('a')
    history.push('b')
    history.undo()
    history.push('c')

    expect(history.canRedo).toBe(false)
    expect(history.undo()).toBe('a')
  })

  it('keeps at most the configured number of states', () => {
    const history = new History<number>(3)
    history.reset(0)
    ;[1, 2, 3, 4].forEach((value) => history.push(value))

    expect(history.undo()).toBe(3)
    expect(history.undo()).toBe(2)
    expect(history.canUndo).toBe(false)
  })
})

describe('geometry', () => {
  it('builds a box from a drag in any direction', () => {
    expect(boxFromPoints({ x: 50, y: 80 }, { x: 10, y: 20 })).toEqual({ x: 10, y: 20, width: 40, height: 60 })
  })

  it('puts the arrow head at the end point', () => {
    const path = arrowPath({ x: 0, y: 0 }, { x: 100, y: 0 }, 20)
    expect(path.startsWith('M 0.00 0.00 L 100.00 0.00 M ')).toBe(true)
    expect(path).toContain('L 100.00 0.00 L ')

    const numbers = path.match(/-?\d+\.\d+/g)!.map(Number)
    // Wings sit behind the tip, one above and one below the line.
    expect(numbers[4]).toBeLessThan(100)
    expect(numbers[5]! * numbers[9]!).toBeLessThan(0)
  })

  it('creates polygon corners inside the box, starting at the top', () => {
    const points = polygonPoints({ x: 0, y: 0, width: 100, height: 100 }, 4)
    expect(points).toHaveLength(4)
    expect(Math.round(points[0]!.x)).toBe(50)
    expect(Math.round(points[0]!.y)).toBe(0)
    expect(polygonPoints({ x: 0, y: 0, width: 10, height: 10 }, 1)).toHaveLength(3)
  })

  it('clamps a box to the image', () => {
    expect(clampBox({ x: -10, y: 20, width: 200, height: 500 }, 100, 100)).toEqual({ x: 0, y: 20, width: 100, height: 80 })
    expect(clampBox({ x: 500, y: 500, width: 5, height: 5 }, 100, 100)).toEqual({ x: 99, y: 99, width: 1, height: 1 })
  })

  it('centres a box with an aspect ratio', () => {
    expect(centredBox({ x: 0, y: 0, width: 400, height: 200 }, 1)).toEqual({ x: 100, y: 0, width: 200, height: 200 })
  })

  it('turns a picture a quarter turn to the right', () => {
    // In a 400 × 300 picture, the top-left corner ends up top-right of the 300 × 400 result.
    const matrix = quarterTurnMatrix('right', 400, 300)
    expect(transformPoint(matrix, { x: 0, y: 0 })).toEqual({ x: 300, y: 0 })
    expect(transformPoint(matrix, { x: 400, y: 0 })).toEqual({ x: 300, y: 400 })
    expect(transformPoint(matrix, { x: 0, y: 300 })).toEqual({ x: 0, y: 0 })
  })

  it('turning left undoes turning right', () => {
    const right = quarterTurnMatrix('right', 400, 300)
    const left = quarterTurnMatrix('left', 300, 400)
    expect(transformPoint(left, transformPoint(right, { x: 120, y: 45 }))).toEqual({ x: 120, y: 45 })
  })

  it('mirrors a picture', () => {
    expect(transformPoint(flipMatrix('horizontal', 400, 300), { x: 100, y: 50 })).toEqual({ x: 300, y: 50 })
    expect(transformPoint(flipMatrix('vertical', 400, 300), { x: 100, y: 50 })).toEqual({ x: 100, y: 250 })
  })

  it('rotates about a point and leaves that point where it is', () => {
    const matrix = rotateAboutMatrix(200, 150, 30, 1.2)
    const centre = transformPoint(matrix, { x: 200, y: 150 })
    expect(centre.x).toBeCloseTo(200, 9)
    expect(centre.y).toBeCloseTo(150, 9)

    // A quarter turn clockwise moves a point to the right of the centre to below it.
    const moved = transformPoint(rotateAboutMatrix(0, 0, 90, 1), { x: 10, y: 0 })
    expect(moved.x).toBeCloseTo(0, 9)
    expect(moved.y).toBeCloseTo(10, 9)
  })

  it('finds the box around a turned box', () => {
    expect(transformBox(quarterTurnMatrix('right', 400, 300), { x: 10, y: 20, width: 100, height: 50 })).toEqual({
      x: 230,
      y: 10,
      width: 50,
      height: 100,
    })
  })

  it('converts hex and opacity to rgba', () => {
    expect(withOpacity('#ff8000', 50)).toBe('rgba(255, 128, 0, 0.5)')
  })
})
