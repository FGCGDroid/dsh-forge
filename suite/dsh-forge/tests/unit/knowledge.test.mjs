import test from 'node:test'
import assert from 'node:assert/strict'
import { ForgeStore } from '../../src/core/durable-store.js'
import { KnowledgeBase } from '../../src/knowledge/store.js'

const item = (project, id, extra = {}) => ({
  schema_version: '1.0', id, project_id: project, kind: 'fact', title: `Knowledge ${id}`,
  content: `Content for ${id}`, created_at: '2026-12-31T00:00:00.000Z', tags: ['alpha'], ...extra,
})

test('KnowledgeBase 追加、去重、revision 与事件关联', () => {
  const store = new ForgeStore(':memory:')
  try {
    const project = store.createProject('kb')
    const kb = new KnowledgeBase(store)
    const first = kb.append(project, item(project, 'k-1', { tags: ['alpha', 'auth'] }), { correlationId: 'req-1' })
    assert.equal(first.id, 'k-1')
    assert.equal(first.revision, 1)
    assert.deepEqual(first.tags, ['alpha', 'auth'])
    assert.throws(() => kb.append(project, item(project, 'k-1')), /Duplicate/)
    const revised = kb.append(project, item(project, 'k-2', {
      title: 'Knowledge k-1 revised', supersedes: 'k-1', created_at: '2026-12-31T01:00:00.000Z',
    }), { correlationId: 'req-2' })
    assert.equal(revised.revision, 2)
    assert.equal(revised.supersedes, 'k-1')
    const history = kb.revisions(project, 'k-2')
    assert.deepEqual(history.map((entry) => entry.id), ['k-1', 'k-2'])
    const events = store.db.prepare("SELECT payload FROM events WHERE project_id=? AND type='knowledge.appended' ORDER BY seq")
      .all(project).map((row) => JSON.parse(row.payload))
    assert.equal(events.length, 2)
    assert.equal(events[0].correlationId, 'req-1')
    assert.equal(events[1].revision, 2)
    assert.deepEqual(kb.list(project, { tag: 'auth' }).map((entry) => entry.id), ['k-1'])
  } finally { store.close() }
})

test('KnowledgeBase retrieve 分层、关系图和可选向量降级', async () => {
  const store = new ForgeStore(':memory:')
  try {
    const project = store.createProject('kb-retrieve')
    const kb = new KnowledgeBase(store)
    kb.append(project, item(project, 'k-exact', { title: 'Exact Title', tags: ['auth', 'entry'], content: 'Alpha unique content' }))
    kb.append(project, item(project, 'k-derived', {
      title: 'Derived knowledge', content: 'linked item', relationships: ['k-exact'],
    }))
    kb.append(project, item(project, 'k-vector', { title: 'Vector target', content: 'vector only' }))

    const byTitle = await kb.retrieve(project, 'Exact Title')
    assert.deepEqual(byTitle.stages.exact.ids, ['k-exact'])
    assert.ok(byTitle.stages.graph.ids.includes('k-derived'))

    const byTag = await kb.retrieve(project, 'auth', { includeGraph: false })
    assert.ok(byTag.stages.tags.ids.includes('k-exact'))

    const byText = await kb.retrieve(project, 'Alpha unique', { includeGraph: false })
    assert.ok(byText.stages.fulltext.ids.includes('k-exact'))

    const noVector = await kb.retrieve(project, 'Alpha unique')
    assert.equal(noVector.stages.vector.available, false)
    const vector = await kb.retrieve(project, 'semantic', {
      includeGraph: false,
      vectorProvider: { async search() { return ['k-vector'] } },
    })
    assert.equal(vector.stages.vector.available, true)
    assert.deepEqual(vector.stages.vector.ids, ['k-vector'])

    const broken = await kb.retrieve(project, 'semantic', {
      vectorProvider: { async search() { throw new Error('embedding unavailable') } },
    })
    assert.match(broken.stages.vector.error, /embedding unavailable/)
  } finally { store.close() }
})
