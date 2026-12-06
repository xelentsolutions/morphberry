export interface StoredFont {
  id: string
  family: string
  fileName: string
  bytes: ArrayBuffer
}

const databaseName = 'morphberry'
const storeName = 'fonts'

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(storeName, { keyPath: 'id' })
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('Storage is not available.'))
  })
}

async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const database = await open()

  try {
    return await new Promise<T>((resolve, reject) => {
      const request = action(database.transaction(storeName, mode).objectStore(storeName))
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error ?? new Error('Storage request failed.'))
    })
  } finally {
    database.close()
  }
}

/** Uploaded fonts are kept in the browser's own storage on this device, never sent anywhere. */
export const fontStorage = {
  all: (): Promise<StoredFont[]> => run('readonly', (store) => store.getAll() as IDBRequest<StoredFont[]>),
  save: (font: StoredFont): Promise<IDBValidKey> => run('readwrite', (store) => store.put(font)),
  remove: (id: string): Promise<undefined> => run('readwrite', (store) => store.delete(id)),
}
