import { type Page, test } from '@playwright/test'
import { openTab, seedDocument } from '../support/documentTabs'

// Prints save times for comparison; it has no limits of its own.
test('measure local autosave and two-tab contention', async ({ page }) => {
  test.setTimeout(120000)
  await seedDocument(page)
  const b = await openTab(page)
  async function measure(
    p: Page,
    id: string,
    size: number,
    mode: 'baseline' | 'verified' | 'unverified',
  ) {
    return p.evaluate(
      async ({ id, size, mode }) => {
        const path = '/src/storage/db.ts',
          repo = '/src/features/documents/documentRepository.ts',
          revision = '/src/features/documents/revision.ts'
        const { db } = (await import(path)) as typeof import('@/storage/db')
        const { saveBodyChecked } = (await import(
          repo
        )) as typeof import('@/features/documents/documentRepository')
        const { baseOf, withFreshRevision } = (await import(
          revision
        )) as typeof import('@/features/documents/revision')
        const source = { id, title: 'measure', content: { text: 'a'.repeat(size) }, updatedAt: 1 }
        const record = withFreshRevision(source)
        const legacy = baseOf(source)
        await db.documents.put(record)
        const times: number[] = []
        for (let j = 0; j < 24; j++) {
          if (mode === 'unverified') await db.documents.put(source)
          const start = performance.now()
          if (mode === 'baseline') await db.documents.put(record)
          else
            record.rev = await saveBodyChecked(
              record,
              mode === 'verified' ? baseOf(record) : legacy,
            )
          if (j >= 4) times.push(performance.now() - start)
        }
        await db.documents.delete(id)
        times.sort((a, b) => a - b)
        return { size, mode, p50: times[9], p95: times[18] }
      },
      { id, size, mode },
    )
  }
  for (const size of [10000, 1000000, 5000000])
    for (const mode of ['baseline', 'verified', 'unverified'] as const)
      console.log('save ms', await measure(page, 'timing', size, mode))
  console.log(
    'concurrent ms',
    await Promise.all([
      measure(page, 'one', 1000000, 'verified'),
      measure(b, 'two', 1000000, 'verified'),
    ]),
  )
})
