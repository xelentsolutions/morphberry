let modelBaseUrl = '/models'

/** Sets where model files are downloaded from. Call once at start-up. */
export function configureModelHost(baseUrl: string): void {
  modelBaseUrl = baseUrl
}

export function getModelHost(): string {
  return modelBaseUrl
}
