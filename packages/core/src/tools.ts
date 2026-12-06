export type ToolCategory = 'image' | 'pdf' | 'ai' | 'privacy'

export interface ToolDefinition {
  /** Stable id, also used as the route segment (e.g. "resize-image"). */
  id: string
  title: string
  description: string
  category: ToolCategory
  /** Accepted MIME types for the file picker and drop zone. */
  accepts: string[]
  /** True when the tool never sends files off the device. */
  local: boolean
}

export class ToolRegistry {
  private readonly tools = new Map<string, ToolDefinition>()

  register(tool: ToolDefinition): void {
    if (this.tools.has(tool.id)) {
      throw new Error(`Tool "${tool.id}" is already registered`)
    }
    this.tools.set(tool.id, tool)
  }

  get(id: string): ToolDefinition | undefined {
    return this.tools.get(id)
  }

  all(): ToolDefinition[] {
    return [...this.tools.values()]
  }

  byCategory(category: ToolCategory): ToolDefinition[] {
    return this.all().filter((tool) => tool.category === category)
  }
}
