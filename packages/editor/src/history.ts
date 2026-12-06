/** Linear undo/redo stack. Pushing after an undo discards the undone states. */
export class History<T> {
  private items: T[] = []
  private index = -1

  constructor(private readonly limit = 50) {}

  reset(initial: T): void {
    this.items = [initial]
    this.index = 0
  }

  push(item: T): void {
    this.items.splice(this.index + 1)
    this.items.push(item)

    if (this.items.length > this.limit) {
      this.items.shift()
    }

    this.index = this.items.length - 1
  }

  get canUndo(): boolean {
    return this.index > 0
  }

  get canRedo(): boolean {
    return this.index < this.items.length - 1
  }

  undo(): T | undefined {
    return this.canUndo ? this.items[--this.index] : undefined
  }

  redo(): T | undefined {
    return this.canRedo ? this.items[++this.index] : undefined
  }
}
