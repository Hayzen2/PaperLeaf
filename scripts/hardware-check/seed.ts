import type { DeviceKind } from './judge'

/**
 * Starts a check with an empty handwritten note. This page has an address of its own, so notes of
 * the person who tests are never opened or deleted. The library is written in an older format,
 * which the app upgrades when it opens.
 */
async function start() {
  const { device, token } = document.body.dataset as { device: DeviceKind; token: string }
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase('paperleaf')
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('Close the other tabs with this check first.'))
  })
  localStorage.clear()
  localStorage.setItem('paperleaf.settings', JSON.stringify({ theme: 'light' }))
  localStorage.setItem('paperleaf.session', JSON.stringify({ activeId: 'note', tabs: ['note'] }))
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('paperleaf', 30)
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      request.result.close()
      resolve()
    }
    request.onupgradeneeded = () => {
      const db = request.result
      const items = db.createObjectStore('items', { keyPath: 'id' })
      const documents = db.createObjectStore('documents', { keyPath: 'id' })
      const versions = db.createObjectStore('versions', { keyPath: 'id', autoIncrement: true })
      db.createObjectStore('models', { keyPath: 'id' })
      for (const key of ['parentId', 'kind', 'updatedAt', 'lastOpenedAt', 'trashedAt'])
        items.createIndex(key, key)
      for (const key of ['documentId', 'createdAt']) versions.createIndex(key, key)
      documents.createIndex('updatedAt', 'updatedAt')
      for (const n of [0, 1, 2, 3]) {
        const id = n ? `p${n}` : 'note'
        const title = n ? `Page ${n}` : 'Ink check'
        items.add({
          id,
          title,
          kind: n ? 'page' : 'note',
          surface: n ? 'ink' : undefined,
          writing: 'handwritten',
          parentId: n ? 'note' : null,
          order: n,
          updatedAt: 1,
          createdAt: 1,
          trashedAt: null,
          lastOpenedAt: null,
          favorite: false,
          tags: [],
        })
        const node = n
          ? { type: 'inkBlock', attrs: { id, strokes: [], conversions: [] } }
          : { type: 'paragraph' }
        documents.add({ id, title, updatedAt: 1, content: { type: 'doc', content: [node] } })
      }
    }
  })
  sessionStorage.setItem('hardware-check', JSON.stringify({ device, token, step: 0, results: [] }))
  location.replace('/')
}

start().catch((error: Error) => {
  document.body.textContent = `The check could not start. ${error.message}`
})
