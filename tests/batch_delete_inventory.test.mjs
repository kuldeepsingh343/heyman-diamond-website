import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

process.env.FLOMIZ_API_KEY = 'test_flomiz_key'

import {
  handleBatchDeleteAdminDiamonds,
  handleGetAdminDiamonds,
  handleGetCatalog,
  getInventoryItemBySku,
  resetMemoryInventory,
} from '../server/services/inventory.mjs'

function createMockRes() {
  const res = {
    statusCode: null,
    headers: {},
    body: '',
    writeHead(code, headers) {
      res.statusCode = code
      res.headers = { ...res.headers, ...headers }
    },
    end(data) {
      res.body = data || ''
    },
    get json() {
      try {
        return JSON.parse(res.body)
      } catch {
        return null
      }
    },
  }
  return res
}

function createMockReq(headers = {}, body = null) {
  async function* generator() {
    if (body !== null) {
      yield Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))
    }
  }
  const req = generator()
  req.headers = { ...headers }
  req.socket = { remoteAddress: '127.0.0.1' }
  return req
}

const authorizedAdmin = {
  user: { id: 'admin-batch-del-1', email: 'admin@heymandiamond.com' },
  permissions: { can_manage_inventory: true },
}

const unauthorizedAdmin = {
  user: { id: 'sales-manager-1', email: 'sales@heymandiamond.com' },
  permissions: { can_manage_inventory: false },
}

test('Batch Delete Inventory — Authorization and Validation Boundaries', async () => {
  const res401 = createMockRes()
  await handleBatchDeleteAdminDiamonds(createMockReq({}, { all: true }), res401, null)
  assert.strictEqual(res401.statusCode, 401)

  const res403 = createMockRes()
  await handleBatchDeleteAdminDiamonds(createMockReq({}, { all: true }), res403, unauthorizedAdmin)
  assert.strictEqual(res403.statusCode, 403)

  const res400Empty = createMockRes()
  await handleBatchDeleteAdminDiamonds(createMockReq({}, {}), res400Empty, authorizedAdmin)
  assert.strictEqual(res400Empty.statusCode, 400)

  const res400BadIds = createMockRes()
  await handleBatchDeleteAdminDiamonds(
    createMockReq({}, { ids: ['HMD-1; DROP TABLE'] }),
    res400BadIds,
    authorizedAdmin
  )
  assert.strictEqual(res400BadIds.statusCode, 400)
})

test('Batch Delete Inventory — Soft-deletes selected SKUs and preserves unselected items', async () => {
  resetMemoryInventory(true)
  try {
    const adminUrl = new URL('http://localhost:3000/api/admin/diamonds')
    const listRes = createMockRes()
    await handleGetAdminDiamonds(createMockReq(), listRes, authorizedAdmin, adminUrl)
    assert.strictEqual(listRes.statusCode, 200)
    assert.ok(listRes.json.items.length >= 3, 'Should have multiple seeded items')

    const firstTwo = listRes.json.items.slice(0, 2)
    const remainingSku = listRes.json.items[2].sku
    const selectedIds = firstTwo.map(item => String(item.id || item.sku))

    const batchRes = createMockRes()
    await handleBatchDeleteAdminDiamonds(
      createMockReq({}, { ids: selectedIds }),
      batchRes,
      authorizedAdmin
    )
    assert.strictEqual(batchRes.statusCode, 200)
    assert.strictEqual(batchRes.json.success, true)
    assert.strictEqual(batchRes.json.deleted, 2)

    for (const item of firstTwo) {
      const mem = getInventoryItemBySku(item.sku)
      assert.ok(mem.deletedAt || mem.deleted_at, `${item.sku} must be soft-deleted`)
    }

    const activeMem = getInventoryItemBySku(remainingSku)
    assert.ok(!activeMem.deletedAt && !activeMem.deleted_at, `${remainingSku} must stay active`)
  } finally {
    resetMemoryInventory(true)
  }
})

test('Batch Delete Inventory — Deletes entire active inventory when all=true', async () => {
  resetMemoryInventory(true)
  try {
    const adminAllUrl = new URL('http://localhost:3000/api/admin/diamonds')
    const beforeRes = createMockRes()
    await handleGetAdminDiamonds(createMockReq(), beforeRes, authorizedAdmin, adminAllUrl)
    const initialCount = beforeRes.json.items.length
    assert.ok(initialCount > 0, 'Should start with active diamonds')

    const deleteAllRes = createMockRes()
    await handleBatchDeleteAdminDiamonds(
      createMockReq({}, { all: true }),
      deleteAllRes,
      authorizedAdmin
    )
    assert.strictEqual(deleteAllRes.statusCode, 200)
    assert.strictEqual(deleteAllRes.json.success, true)
    assert.strictEqual(deleteAllRes.json.deleted, initialCount)

    const afterActiveRes = createMockRes()
    await handleGetAdminDiamonds(createMockReq(), afterActiveRes, authorizedAdmin, adminAllUrl)
    assert.strictEqual(afterActiveRes.statusCode, 200)
    assert.strictEqual(afterActiveRes.json.items.length, 0, 'Active admin inventory must be empty')

    const deletedUrl = new URL('http://localhost:3000/api/admin/diamonds?status=deleted')
    const afterDeletedRes = createMockRes()
    await handleGetAdminDiamonds(createMockReq(), afterDeletedRes, authorizedAdmin, deletedUrl)
    assert.strictEqual(afterDeletedRes.statusCode, 200)
    assert.strictEqual(afterDeletedRes.json.items.length, initialCount, 'All deleted stones must move to Deleted Stones filter')

    const catalogRes = createMockRes()
    await handleGetCatalog(
      createMockReq(),
      catalogRes,
      new URL('http://localhost:3000/api/catalog?perPage=50'),
      null
    )
    assert.strictEqual(catalogRes.statusCode, 200)
    assert.strictEqual(catalogRes.json.items.length, 0, 'Public storefront must have 0 stones after full delete')
  } finally {
    resetMemoryInventory(true)
  }
})

test('Batch Delete Inventory — Frontend UI and Server Route Wiring', () => {
  const root = process.cwd()
  const authTsx = fs.readFileSync(path.join(root, 'src/AuthPages.tsx'), 'utf8')
  const authCss = fs.readFileSync(path.join(root, 'src/AuthPages.css'), 'utf8')
  const serverJs = fs.readFileSync(path.join(root, 'server/index.mjs'), 'utf8')

  assert.match(serverJs, /\/api\/admin\/diamonds\/batch-delete/)
  assert.match(authTsx, /aria-label="Select all visible diamonds"/)
  assert.match(authTsx, /Delete Entire Inventory/)
  assert.match(authTsx, /Delete Selected/)
  assert.match(authCss, /\.bulk-delete-all-btn/)
  assert.match(authCss, /\.diamonds-bulk-bar/)
  assert.match(authCss, /\.diamond-select-checkbox/)
})
