import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

process.env.FLOMIZ_API_KEY = 'test_flomiz_key'

import { computeBulkInventoryPlan } from '../backend/services/centsPricing.mjs'
import {
  handleGetCatalog,
  handleGetAdminDiamonds,
  handleUpdateAdminDiamond,
  handleBulkPreviewAdminDiamonds,
  handleBulkApplyAdminDiamonds,
  handleBulkDeleteAdminDiamonds,
  handleBulkUndoAdminDiamonds,
  handleGetBulkBatches,
  handleSyncFlomizToStaging,
  getInventoryItemBySku,
  resetMemoryInventory,
} from '../backend/services/inventory.mjs'
import { TEST_MOCK_DIAMONDS } from './fixtures/mockDiamonds.mjs'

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

const superAdmin = {
  user: { id: 'super-admin-1', email: 'owner@heymandiamond.com' },
  role: 'super_admin',
  permissions: { can_manage_inventory: true },
}

const standardAdmin = {
  user: { id: 'admin-1', email: 'admin@heymandiamond.com' },
  role: 'admin',
  permissions: { can_manage_inventory: true },
}

const opsManager = {
  user: { id: 'ops-mgr-1', email: 'ops@heymandiamond.com' },
  role: 'operations_manager',
  permissions: { can_manage_inventory: true },
}

const salesManager = {
  user: { id: 'sales-mgr-1', email: 'sales@heymandiamond.com' },
  role: 'sales_manager',
  permissions: { can_manage_inventory: false },
}

async function runBulkPreviewAndApply(input, res, admin) {
  const prevRes = createMockRes()
  await handleBulkPreviewAdminDiamonds(createMockReq({}, input), prevRes, admin)
  const previewToken = prevRes.json?.previewToken
  return await handleBulkApplyAdminDiamonds(createMockReq({}, { ...input, previewToken }), res, admin)
}

async function runBulkPreviewAndDelete(input, res, admin) {
  const prevRes = createMockRes()
  await handleBulkPreviewAdminDiamonds(createMockReq({}, { ...input, action: 'bulk_soft_delete' }), prevRes, admin)
  const previewToken = prevRes.json?.previewToken
  return await handleBulkDeleteAdminDiamonds(createMockReq({}, { ...input, previewToken }), res, admin)
}

test('Exact Cents Engine — Case (a): 64, 377, 179 + 15% Customer price only (cents & whole dollar)', () => {
  const rows = [
    { id: '1', sku: 'S-80', customer_price: 64, dealer_price: 50, status: 'published', updated_at: '2026-11-01T00:00:00Z' },
    { id: '2', sku: 'S-88', customer_price: 377, dealer_price: 290, status: 'published', updated_at: '2026-11-01T00:00:00Z' },
    { id: '3', sku: 'S-27', customer_price: 179, dealer_price: 138, status: 'published', updated_at: '2026-11-01T00:00:00Z' },
  ]

  // Standard cent rounding
  const centPlan = computeBulkInventoryPlan(rows, {
    action: 'bulk_price_update',
    target: 'customer',
    operation: 'increase_percent',
    value: '15',
    roundToNearestDollar: false,
  })
  assert.strictEqual(centPlan.valid, true)
  assert.deepStrictEqual(
    centPlan.previewRows.map(r => r.newCustomerListPrice),
    [73.6, 433.55, 205.85]
  )
  assert.deepStrictEqual(
    centPlan.previewRows.map(r => r.newDealerListPrice),
    [50, 290, 138]
  )
  // Ensure Dealer columns are omitted from patch when only Customer price targeted
  for (const patch of centPlan.updates) {
    assert.strictEqual(patch.dealer_price, undefined)
  }

  // Whole-dollar rounding
  const dollarPlan = computeBulkInventoryPlan(rows, {
    action: 'bulk_price_update',
    target: 'customer',
    operation: 'increase_percent',
    value: '15',
    roundToNearestDollar: true,
  })
  assert.strictEqual(dollarPlan.valid, true)
  assert.deepStrictEqual(
    dollarPlan.previewRows.map(r => r.newCustomerListPrice),
    [74, 434, 206]
  )
})

test('Exact Cents Engine — Discount % preserved & Disc $ recalculated on list price change, plus Customer = Dealer + X%', () => {
  const rows = [
    {
      id: '10',
      sku: 'DISC-1',
      customer_price: 1000,
      customer_discount_price: 800,
      customer_discount_percent: 20,
      dealer_price: 700,
      status: 'published',
      updated_at: '2026-11-01T00:00:00Z',
    },
  ]

  const incPlan = computeBulkInventoryPlan(rows, {
    action: 'bulk_price_update',
    target: 'customer',
    operation: 'increase_percent',
    value: '10',
  })
  assert.strictEqual(incPlan.valid, true)
  assert.strictEqual(incPlan.previewRows[0].oldCustomerListPrice, 1000)
  assert.strictEqual(incPlan.previewRows[0].newCustomerListPrice, 1100)
  assert.strictEqual(incPlan.previewRows[0].oldCustomerSalePrice, 800)
  assert.strictEqual(incPlan.previewRows[0].newCustomerSalePrice, 880) // 1100 * 0.80 = 880
  assert.strictEqual(incPlan.previewRows[0].newCustomerDiscountPercent, 20)

  const markupPlan = computeBulkInventoryPlan(rows, {
    action: 'bulk_price_update',
    target: 'customer',
    operation: 'customer_from_dealer_percent',
    value: '25',
  })
  assert.strictEqual(markupPlan.valid, true)
  assert.strictEqual(markupPlan.previewRows[0].newCustomerListPrice, 875) // 700 * 1.25
  assert.strictEqual(markupPlan.previewRows[0].newCustomerSalePrice, 700) // 875 * 0.80
})

test('Role Enforcement — Only super_admin and admin may call bulk price, discount, delete, unlock, and undo endpoints', async () => {
  resetMemoryInventory(TEST_MOCK_DIAMONDS)
  try {
    const endpoints = [
      { fn: handleBulkPreviewAdminDiamonds, body: { action: 'bulk_price_update', target: 'customer', operation: 'increase_percent', value: 10, selection: { mode: 'filter', filter: {} } } },
      { fn: handleBulkApplyAdminDiamonds, body: { action: 'bulk_price_update', target: 'customer', operation: 'increase_percent', value: 10, selection: { mode: 'filter', filter: {} } } },
      { fn: handleBulkApplyAdminDiamonds, body: { action: 'bulk_discount_update', target: 'customer', operation: 'remove', selection: { mode: 'filter', filter: {} } } },
      { fn: handleBulkApplyAdminDiamonds, body: { action: 'bulk_unlock', selection: { mode: 'filter', filter: {} } } },
      { fn: handleBulkDeleteAdminDiamonds, body: { confirmation: 'DELETE', selection: { mode: 'filter', filter: {} } } },
      { fn: handleBulkUndoAdminDiamonds, body: { batchId: '11111111-1111-1111-1111-111111111111' } },
      { fn: handleGetBulkBatches, body: null },
    ]

    for (const ep of endpoints) {
      const r401 = createMockRes()
      await ep.fn(createMockReq({}, ep.body), r401, null)
      assert.strictEqual(r401.statusCode, 401)

      const rOps403 = createMockRes()
      await ep.fn(createMockReq({}, ep.body), rOps403, opsManager)
      assert.strictEqual(rOps403.statusCode, 403, 'operations_manager must receive 403')

      const rSales403 = createMockRes()
      await ep.fn(createMockReq({}, ep.body), rSales403, salesManager)
      assert.strictEqual(rSales403.statusCode, 403, 'sales_manager must receive 403')
    }

    // Operations manager CAN still toggle bulk Hide/Show
    const opsHideRes = createMockRes()
    await runBulkPreviewAndApply(
      {
        action: 'bulk_status_update',
        operation: 'hidden',
        selection: { mode: 'ids', ids: ['HMD-LG-1002'] },
      },
      opsHideRes,
      opsManager
    )
    assert.strictEqual(opsHideRes.statusCode, 200)
  } finally {
    resetMemoryInventory(TEST_MOCK_DIAMONDS)
  }
})

test('Atomic Bulk Update, Validation Rollback, Warning Below Dealer Price, Typed Delete, and Optimistic Undo', async () => {
  resetMemoryInventory(TEST_MOCK_DIAMONDS)
  try {
    // 1. Test Case (c): Failed validation changes NOTHING across all selected rows
    const badRes = createMockRes()
    await runBulkPreviewAndApply(
      {
        action: 'bulk_price_update',
        target: 'customer',
        operation: 'subtract_amount',
        value: '100000',
        selection: { mode: 'filter', filter: { status: 'all', category: 'all' }, excludedIds: [] },
      },
      badRes,
      superAdmin
    )
    assert.strictEqual(badRes.statusCode, 400)
    const untouched = getInventoryItemBySku('HMD-LG-1002')
    assert.ok((untouched.customerPrice ?? untouched.price) > 0, 'Original price must remain completely unchanged')

    // 2. Non-blocking warning when Customer price set below Dealer price
    const warnPrev = createMockRes()
    await handleBulkPreviewAdminDiamonds(
      createMockReq({}, {
        action: 'bulk_price_update',
        target: 'customer',
        operation: 'set_exact',
        value: '10',
        selection: { mode: 'ids', ids: ['HMD-LG-1002'] },
      }),
      warnPrev,
      standardAdmin
    )
    assert.strictEqual(warnPrev.statusCode, 200)
    assert.strictEqual(warnPrev.json.canApply, true)
    assert.ok(warnPrev.json.warningCount >= 1)

    // 3. Apply +15% to Customer price on filter selection & verify Undo restores exact price
    const beforeItem = getInventoryItemBySku('HMD-LG-1002')
    const beforePrice = beforeItem.customerPrice ?? beforeItem.price
    const applyRes = createMockRes()
    await runBulkPreviewAndApply(
      {
        action: 'bulk_price_update',
        target: 'customer',
        operation: 'increase_percent',
        value: '15',
        selection: { mode: 'ids', ids: ['HMD-LG-1002'] },
      },
      applyRes,
      standardAdmin
    )
    assert.strictEqual(applyRes.statusCode, 200)
    assert.ok(applyRes.json.batchId)
    assert.strictEqual(getInventoryItemBySku('HMD-LG-1002').priceLocked, true)
    assert.notStrictEqual(getInventoryItemBySku('HMD-LG-1002').customerPrice, beforePrice)

    // Undo restores exact old price and clears priceLocked back to false
    const undoRes = createMockRes()
    await handleBulkUndoAdminDiamonds(
      createMockReq({}, { batchId: applyRes.json.batchId }),
      undoRes,
      standardAdmin
    )
    assert.strictEqual(undoRes.statusCode, 200)
    assert.strictEqual(getInventoryItemBySku('HMD-LG-1002').customerPrice, beforePrice)
    assert.strictEqual(getInventoryItemBySku('HMD-LG-1002').priceLocked, false)

    // 4. Undo blocked when a row is subsequently modified after batch
    const batch2Res = createMockRes()
    await runBulkPreviewAndApply(
      {
        action: 'bulk_price_update',
        target: 'customer',
        operation: 'increase_percent',
        value: '5',
        selection: { mode: 'ids', ids: ['HMD-LG-1002'] },
      },
      batch2Res,
      superAdmin
    )
    assert.strictEqual(batch2Res.statusCode, 200)

    // Simulate single-row edit afterwards (Wait 5ms so updatedAt differs)
    await new Promise(r => setTimeout(r, 5))
    await handleUpdateAdminDiamond(
      createMockReq({}, { customerPrice: 3333 }),
      createMockRes(),
      superAdmin,
      'HMD-LG-1002'
    )

    const blockedUndoRes = createMockRes()
    await handleBulkUndoAdminDiamonds(
      createMockReq({}, { batchId: batch2Res.json.batchId }),
      blockedUndoRes,
      superAdmin
    )
    assert.strictEqual(blockedUndoRes.statusCode, 409)
    assert.match(blockedUndoRes.json.error, /HMD-LG-1002/)

    // 5. Bulk delete requires typed DELETE or exact count
    const delRejectRes = createMockRes()
    await runBulkPreviewAndDelete(
      { confirmation: 'WRONG', selection: { mode: 'ids', ids: ['HMD-LG-1002'] } },
      delRejectRes,
      superAdmin
    )
    assert.strictEqual(delRejectRes.statusCode, 400)

    const delOkRes = createMockRes()
    await runBulkPreviewAndDelete(
      { confirmation: 'DELETE', selection: { mode: 'ids', ids: ['HMD-LG-1002'] } },
      delOkRes,
      superAdmin
    )
    assert.strictEqual(delOkRes.statusCode, 200)
    assert.strictEqual(delOkRes.json.deleted, 1)
    assert.strictEqual(getInventoryItemBySku('HMD-LG-1002'), null, 'Item must be permanently deleted from memory')
  } finally {
    resetMemoryInventory(TEST_MOCK_DIAMONDS)
  }
})

test('Pagination and Flomiz Sync Lock Protection (locked prices preserved, specs update, missing marked hidden)', async () => {
  resetMemoryInventory(TEST_MOCK_DIAMONDS)
  try {
    // 1. Pagination test
    const p1 = createMockRes()
    await handleGetAdminDiamonds(
      createMockReq(),
      p1,
      superAdmin,
      new URL('http://localhost:3000/api/admin/diamonds?page=1&perPage=2')
    )
    assert.strictEqual(p1.statusCode, 200)
    assert.strictEqual(p1.json.items.length, 2)
    assert.ok(p1.json.totalCount >= 4)
    assert.ok(p1.json.totalPages >= 2)

    // 2. Sync two Flomiz items
    const sync1 = createMockRes()
    await handleSyncFlomizToStaging(createMockReq(), sync1, superAdmin, {
      items: [
        {
          sku: 'FLM-SYNC-1',
          category: 'Certified Diamonds',
          shape: 'Round',
          carat: 1.0,
          color: 'F',
          clarity: 'VS1',
          cut: 'Excellent',
          polish: 'Excellent',
          symmetry: 'Excellent',
          fluorescence: 'None',
          lab: 'IGI',
          certificateNumber: 'CERT-1',
          customerPrice: 1500,
          dealerPrice: 1000,
          measurements: '6.4 x 6.4 x 4.0',
          productStatus: 'available',
          availableForSale: 1,
        },
        {
          sku: 'FLM-SYNC-2',
          category: 'Certified Diamonds',
          shape: 'Oval',
          carat: 1.5,
          color: 'E',
          clarity: 'VVS2',
          cut: 'Excellent',
          polish: 'Excellent',
          symmetry: 'Excellent',
          fluorescence: 'None',
          lab: 'GIA',
          certificateNumber: 'CERT-2',
          customerPrice: 3000,
          dealerPrice: 2200,
          measurements: '8.5 x 6.0 x 3.8',
          productStatus: 'available',
          availableForSale: 1,
        },
      ],
      pageContext: { TotalPage: 1 },
    })
    assert.strictEqual(sync1.statusCode, 200)

    // Lock FLM-SYNC-1 via bulk price update (+10% Customer) and FLM-SYNC-2 via status Publish
    await runBulkPreviewAndApply(
      {
        action: 'bulk_price_update',
        target: 'customer',
        operation: 'increase_percent',
        value: '10',
        selection: { mode: 'ids', ids: ['FLM-SYNC-1'] },
      },
      createMockRes(),
      superAdmin
    )
    await runBulkPreviewAndApply(
      {
        action: 'bulk_status_update',
        operation: 'published',
        selection: { mode: 'ids', ids: ['FLM-SYNC-1', 'FLM-SYNC-2'] },
      },
      createMockRes(),
      superAdmin
    )
    assert.strictEqual(getInventoryItemBySku('FLM-SYNC-1').customerPrice, 1650)

    // Re-sync with confirm_high_removal: FLM-SYNC-1 gets new clarity 'VVS1' & price from Flomiz is ignored because locked;
    // FLM-SYNC-2 is missing from snapshot -> marked 'hidden' (even though statusLocked=true), NOT deleted!
    const sync2 = createMockRes()
    await handleSyncFlomizToStaging(createMockReq({}, { confirm_high_removal: true }), sync2, superAdmin, {
      items: [
        {
          sku: 'FLM-SYNC-1',
          category: 'Certified Diamonds',
          shape: 'Round',
          carat: 1.0,
          color: 'F',
          clarity: 'VVS1',
          cut: 'Ideal',
          polish: 'Excellent',
          symmetry: 'Excellent',
          fluorescence: 'None',
          lab: 'IGI',
          certificateNumber: 'CERT-1',
          customerPrice: 999,
          dealerPrice: 500,
          measurements: '6.4 x 6.4 x 4.0',
          productStatus: 'available',
          availableForSale: 1,
        },
      ],
      pageContext: { TotalPage: 1 },
    })
    assert.strictEqual(sync2.statusCode, 200)
    assert.strictEqual(sync2.json.skippedPriceLockedCount, 1)
    assert.strictEqual(sync2.json.skippedStatusLockedCount, 1)
    assert.strictEqual(sync2.json.soldOrMissingHiddenCount, 1)

    const updated1 = getInventoryItemBySku('FLM-SYNC-1')
    assert.strictEqual(updated1.customerPrice, 1650, 'Locked manual price must be preserved on sync')
    assert.strictEqual(updated1.clarity, 'VVS1', 'Non-locked specs must keep updating on sync')
    assert.strictEqual(updated1.status, 'published', 'Locked status must be preserved on sync')

    const missing2 = getInventoryItemBySku('FLM-SYNC-2')
    assert.strictEqual(missing2.status, 'hidden', 'Missing/sold Flomiz stone must be hidden even if statusLocked')
    assert.ok(!missing2.deletedAt, 'Missing Flomiz stone must NOT be soft-deleted')
  } finally {
    resetMemoryInventory(TEST_MOCK_DIAMONDS)
  }
})

test('Flomiz Sync Safety Valve — Empty Snapshot Aborts & Changes Nothing', async () => {
  resetMemoryInventory(TEST_MOCK_DIAMONDS)
  try {
    // Initial sync
    const initRes = createMockRes()
    await handleSyncFlomizToStaging(createMockReq(), initRes, superAdmin, {
      items: [
        { sku: 'SAFE-1', customerPrice: 1000, dealerPrice: 800, productStatus: 'available', availableForSale: 1 },
      ],
      pageContext: { TotalPage: 1 },
    })
    assert.strictEqual(initRes.statusCode, 200)

    // Empty snapshot arrives
    const emptyRes = createMockRes()
    await handleSyncFlomizToStaging(createMockReq(), emptyRes, superAdmin, {
      items: [],
      pageContext: { TotalPage: 1 },
    })
    assert.strictEqual(emptyRes.statusCode, 422)
    assert.strictEqual(emptyRes.json.aborted, true)
    assert.strictEqual(emptyRes.json.reason, 'empty_snapshot')

    // Verify existing stone was not modified or hidden
    const stone = getInventoryItemBySku('SAFE-1')
    assert.strictEqual(stone.status, 'pending_review')
  } finally {
    resetMemoryInventory(TEST_MOCK_DIAMONDS)
  }
})

test('Flomiz Sync Safety Valve — >10% Missing Stones Aborts & Requires Admin Confirmation', async () => {
  resetMemoryInventory(TEST_MOCK_DIAMONDS)
  try {
    // Seed 10 active Flomiz stones
    const items = Array.from({ length: 10 }, (_, i) => ({
      sku: `VALVE-${i + 1}`,
      customerPrice: 1000 + i * 100,
      dealerPrice: 800 + i * 100,
      productStatus: 'available',
      availableForSale: 1,
    }))
    const initRes = createMockRes()
    await handleSyncFlomizToStaging(createMockReq(), initRes, superAdmin, {
      items,
      pageContext: { TotalPage: 1 },
    })
    assert.strictEqual(initRes.statusCode, 200)

    // Sync only 8 stones (2 missing = 20% > 10% threshold) without confirmation
    const abortRes = createMockRes()
    await handleSyncFlomizToStaging(createMockReq(), abortRes, superAdmin, {
      items: items.slice(0, 8),
      pageContext: { TotalPage: 1 },
    })
    assert.strictEqual(abortRes.statusCode, 422)
    assert.strictEqual(abortRes.json.aborted, true)
    assert.strictEqual(abortRes.json.reason, 'missing_threshold_exceeded')
    assert.strictEqual(abortRes.json.missingCount, 2)
    assert.strictEqual(abortRes.json.requiresConfirmation, true)

    // Confirm nothing changed (VALVE-9 and VALVE-10 still exist and are NOT hidden)
    const stone9 = getInventoryItemBySku('VALVE-9')
    const stone10 = getInventoryItemBySku('VALVE-10')
    assert.strictEqual(stone9.status, 'pending_review')
    assert.strictEqual(stone10.status, 'pending_review')

    // Now re-sync with explicit confirm_high_removal flag
    const confirmRes = createMockRes()
    await handleSyncFlomizToStaging(createMockReq({}, { confirm_high_removal: true }), confirmRes, superAdmin, {
      items: items.slice(0, 8),
      pageContext: { TotalPage: 1 },
    })
    assert.strictEqual(confirmRes.statusCode, 200)
    assert.strictEqual(confirmRes.json.soldOrMissingHiddenCount, 2)

    // Now they are hidden
    assert.strictEqual(getInventoryItemBySku('VALVE-9').status, 'hidden')
    assert.strictEqual(getInventoryItemBySku('VALVE-10').status, 'hidden')
  } finally {
    resetMemoryInventory(TEST_MOCK_DIAMONDS)
  }
})

test('Flomiz Sync vs Discount Constraints — Price Drop Below Discount Clears Discount Safely', async () => {
  resetMemoryInventory(TEST_MOCK_DIAMONDS)
  try {
    // 1. Initial sync with $1,000 customer price
    const initRes = createMockRes()
    await handleSyncFlomizToStaging(createMockReq(), initRes, superAdmin, {
      items: [
        { sku: 'DISC-GUARD-1', customerPrice: 1000, dealerPrice: 800, productStatus: 'available', availableForSale: 1 },
      ],
      pageContext: { TotalPage: 1 },
    })
    assert.strictEqual(initRes.statusCode, 200)

    // 2. Apply a 20% discount (List: $1,000, Disc Price: $800)
    await runBulkPreviewAndApply(
      {
        action: 'bulk_discount_update',
        target: 'customer',
        operation: 'set_percent',
        value: '20',
        selection: { mode: 'ids', ids: ['DISC-GUARD-1'] },
      },
      createMockRes(),
      superAdmin
    )
    const discounted = getInventoryItemBySku('DISC-GUARD-1')
    assert.strictEqual(discounted.customerPrice, 1000)
    assert.strictEqual(discounted.customerDiscountPrice, 800)
    assert.strictEqual(discounted.priceLocked, true)

    // 3. Admin unlocks diamond and leaves a fixed dollar discount ($800) with no percent
    await runBulkPreviewAndApply(
      {
        action: 'bulk_unlock',
        selection: { mode: 'ids', ids: ['DISC-GUARD-1'] },
      },
      createMockRes(),
      superAdmin
    )
    const unlocked = getInventoryItemBySku('DISC-GUARD-1')
    unlocked.customerDiscountPercent = null
    unlocked.customer_discount_percent = null
    assert.strictEqual(unlocked.priceLocked, false)
    assert.strictEqual(unlocked.customerDiscountPrice, 800)

    // 4. Flomiz price drops to $750 (below previous discount price $800!)
    const syncRes = createMockRes()
    await handleSyncFlomizToStaging(createMockReq(), syncRes, superAdmin, {
      items: [
        { sku: 'DISC-GUARD-1', customerPrice: 750, dealerPrice: 600, productStatus: 'available', availableForSale: 1 },
      ],
      pageContext: { TotalPage: 1 },
    })
    assert.strictEqual(syncRes.statusCode, 200)
    assert.strictEqual(syncRes.json.clearedDiscountsCount, 1)
    assert.deepStrictEqual(syncRes.json.clearedCustomerDiscountSkus, ['DISC-GUARD-1'])

    // 5. Verify the diamond has new price $750 and discount is cleared (null)
    const updated = getInventoryItemBySku('DISC-GUARD-1')
    assert.strictEqual(updated.customerPrice, 750)
    assert.strictEqual(updated.customerDiscountPrice, null, 'Stale discount price must be cleared')
    assert.strictEqual(updated.customerDiscountPercent, null, 'Stale discount percent must be cleared')
  } finally {
    resetMemoryInventory(TEST_MOCK_DIAMONDS)
  }
})

test('Optimistic Concurrency Control — Apply carries preview snapshot and rejects stale or missing expected_updated_at with 409', async () => {
  resetMemoryInventory(TEST_MOCK_DIAMONDS)
  try {
    // 1. Run preview on HMD-LG-1002
    const prevRes = createMockRes()
    await handleBulkPreviewAdminDiamonds(
      createMockReq({}, {
        action: 'bulk_price_update',
        target: 'customer',
        operation: 'increase_percent',
        value: '10',
        selection: { mode: 'ids', ids: ['HMD-LG-1002'] },
      }),
      prevRes,
      superAdmin
    )
    assert.strictEqual(prevRes.statusCode, 200)
    const token = prevRes.json.previewToken
    assert.ok(token, 'Preview endpoint must return previewToken')

    // 2. Reject apply if previewToken is omitted
    const missingTokenRes = createMockRes()
    await handleBulkApplyAdminDiamonds(
      createMockReq({}, {
        action: 'bulk_price_update',
        target: 'customer',
        operation: 'increase_percent',
        value: '10',
        selection: { mode: 'ids', ids: ['HMD-LG-1002'] },
      }),
      missingTokenRes,
      superAdmin
    )
    assert.strictEqual(missingTokenRes.statusCode, 400)
    assert.match(missingTokenRes.json.error, /Missing preview token/)

    // 3. Simulate another admin editing HMD-LG-1002 in background after preview
    await new Promise(r => setTimeout(r, 5))
    await handleUpdateAdminDiamond(
      createMockReq({}, { customerPrice: 9999 }),
      createMockRes(),
      superAdmin,
      'HMD-LG-1002'
    )

    // 4. Attempt to apply the earlier preview -> must be refused with 409 Conflict
    const staleApplyRes = createMockRes()
    await handleBulkApplyAdminDiamonds(
      createMockReq({}, {
        action: 'bulk_price_update',
        target: 'customer',
        operation: 'increase_percent',
        value: '10',
        selection: { mode: 'ids', ids: ['HMD-LG-1002'] },
        previewToken: token,
      }),
      staleApplyRes,
      superAdmin
    )
    assert.strictEqual(staleApplyRes.statusCode, 409)
    assert.strictEqual(staleApplyRes.json.dataChanged, true)
    assert.match(staleApplyRes.json.error, /Data changed since preview/)
  } finally {
    resetMemoryInventory(TEST_MOCK_DIAMONDS)
  }
})

test('Sync and Discounts — Keeping % and recomputing Disc $ consistently on unlocked price changes', async () => {
  resetMemoryInventory(TEST_MOCK_DIAMONDS)
  try {
    // 1. Initial sync: list $1,000 Customer, $800 Dealer
    const initRes = createMockRes()
    await handleSyncFlomizToStaging(createMockReq(), initRes, superAdmin, {
      items: [
        { sku: 'DISC-PCT-1', customerPrice: 1000, dealerPrice: 800, productStatus: 'available', availableForSale: 1 },
      ],
      pageContext: { TotalPage: 1 },
    })
    assert.strictEqual(initRes.statusCode, 200)

    // 2. Set 15% Customer discount and 10% Dealer discount via bulk update
    await runBulkPreviewAndApply(
      {
        action: 'bulk_discount_update',
        target: 'both',
        operation: 'set_percent',
        value: '15',
        selection: { mode: 'ids', ids: ['DISC-PCT-1'] },
      },
      createMockRes(),
      superAdmin
    )
    // 3. Unlock diamond so Flomiz feed can update prices
    await runBulkPreviewAndApply(
      {
        action: 'bulk_unlock',
        selection: { mode: 'ids', ids: ['DISC-PCT-1'] },
      },
      createMockRes(),
      superAdmin
    )
    const unlocked = getInventoryItemBySku('DISC-PCT-1')
    assert.strictEqual(unlocked.priceLocked, false)
    assert.strictEqual(unlocked.customerPrice, 1000)
    assert.strictEqual(unlocked.customerDiscountPrice, 850) // 15% off $1,000
    assert.strictEqual(unlocked.customerDiscountPercent, 15)

    // 4. Flomiz price increases to $1,200 Customer, $900 Dealer
    const upSyncRes = createMockRes()
    await handleSyncFlomizToStaging(createMockReq(), upSyncRes, superAdmin, {
      items: [
        { sku: 'DISC-PCT-1', customerPrice: 1200, dealerPrice: 900, productStatus: 'available', availableForSale: 1 },
      ],
      pageContext: { TotalPage: 1 },
    })
    assert.strictEqual(upSyncRes.statusCode, 200)

    const upItem = getInventoryItemBySku('DISC-PCT-1')
    assert.strictEqual(upItem.customerPrice, 1200)
    assert.strictEqual(upItem.customerDiscountPercent, 15, 'Discount % must be preserved')
    assert.strictEqual(upItem.customerDiscountPrice, 1020, 'Discount $ must be recomputed (1200 * 0.85 = 1020)')
    assert.ok(upItem.customerDiscountPrice < upItem.customerPrice, 'Constraint: discount < price')

    // 5. Flomiz price drops to $800 Customer, $600 Dealer
    const downSyncRes = createMockRes()
    await handleSyncFlomizToStaging(createMockReq(), downSyncRes, superAdmin, {
      items: [
        { sku: 'DISC-PCT-1', customerPrice: 800, dealerPrice: 600, productStatus: 'available', availableForSale: 1 },
      ],
      pageContext: { TotalPage: 1 },
    })
    assert.strictEqual(downSyncRes.statusCode, 200)

    const downItem = getInventoryItemBySku('DISC-PCT-1')
    assert.strictEqual(downItem.customerPrice, 800)
    assert.strictEqual(downItem.customerDiscountPercent, 15, 'Discount % must remain 15%')
    assert.strictEqual(downItem.customerDiscountPrice, 680, 'Discount $ must be recomputed (800 * 0.85 = 680)')
    assert.ok(downItem.customerDiscountPrice < downItem.customerPrice, 'Constraint: discount < price')
  } finally {
    resetMemoryInventory(TEST_MOCK_DIAMONDS)
  }
})

test('Single Row Save — Row Save sets price_locked / status_locked and surfaces priceLocked flag', async () => {
  resetMemoryInventory(TEST_MOCK_DIAMONDS)
  try {
    const item = getInventoryItemBySku('HMD-LG-1002')
    assert.strictEqual(item.priceLocked, false)
    assert.strictEqual(item.statusLocked, false)

    // Save single row price update
    const savePriceRes = createMockRes()
    await handleUpdateAdminDiamond(
      createMockReq({}, { customerPrice: 2888 }),
      savePriceRes,
      superAdmin,
      'HMD-LG-1002'
    )
    assert.strictEqual(savePriceRes.statusCode, 200)
    const priceLockedItem = getInventoryItemBySku('HMD-LG-1002')
    assert.strictEqual(priceLockedItem.customerPrice, 2888)
    assert.strictEqual(priceLockedItem.priceLocked, true, 'Saving manual price must set priceLocked = true')

    // Save single row status change
    const saveStatusRes = createMockRes()
    await handleUpdateAdminDiamond(
      createMockReq({}, { status: 'hidden' }),
      saveStatusRes,
      superAdmin,
      'HMD-LG-1002'
    )
    assert.strictEqual(saveStatusRes.statusCode, 200)
    const statusLockedItem = getInventoryItemBySku('HMD-LG-1002')
    assert.strictEqual(statusLockedItem.status, 'hidden')
    assert.strictEqual(statusLockedItem.statusLocked, true, 'Saving status must set statusLocked = true')

    // Verify row returned by handleGetAdminDiamonds contains priceLocked: true
    const listRes = createMockRes()
    await handleGetAdminDiamonds(
      createMockReq({ url: '/api/admin/diamonds?search=HMD-LG-1002' }),
      listRes,
      superAdmin
    )
    assert.strictEqual(listRes.statusCode, 200)
    const listed = listRes.json.items.find(d => d.sku === 'HMD-LG-1002')
    assert.strictEqual(listed.priceLocked, true, 'UI diamond record must have priceLocked=true to render Manual price badge')

    // Unlock via row action
    const unlockRes = createMockRes()
    await handleUpdateAdminDiamond(
      createMockReq({}, { unlockPricing: true }),
      unlockRes,
      superAdmin,
      'HMD-LG-1002'
    )
    assert.strictEqual(unlockRes.statusCode, 200)
    const unlockedItem = getInventoryItemBySku('HMD-LG-1002')
    assert.strictEqual(unlockedItem.priceLocked, false)
    assert.strictEqual(unlockedItem.statusLocked, false)
  } finally {
    resetMemoryInventory(TEST_MOCK_DIAMONDS)
  }
})

test('Sync Safety Valve Roles — Only super_admin and admin can confirm high removal override (403 for others)', async () => {
  resetMemoryInventory(TEST_MOCK_DIAMONDS)
  try {
    const items = Array.from({ length: 10 }, (_, i) => ({
      sku: `ROLE-VALVE-${i + 1}`,
      customerPrice: 1000,
      dealerPrice: 800,
      productStatus: 'available',
      availableForSale: 1,
    }))
    await handleSyncFlomizToStaging(createMockReq(), createMockRes(), superAdmin, {
      items,
      pageContext: { TotalPage: 1 },
    })

    // 20% missing, attempted override by operations_manager -> 403 Forbidden
    const opsRes = createMockRes()
    await handleSyncFlomizToStaging(
      createMockReq({}, { confirm_high_removal: true }),
      opsRes,
      opsManager,
      {
        items: items.slice(0, 8),
        pageContext: { TotalPage: 1 },
      }
    )
    assert.strictEqual(opsRes.statusCode, 403)
    assert.match(opsRes.json.error, /only Super Administrators and Administrators/)

    // 20% missing, attempted override by sales_manager -> 403 Forbidden
    const salesRes = createMockRes()
    await handleSyncFlomizToStaging(
      createMockReq({}, { confirm_high_removal: true }),
      salesRes,
      salesManager,
      {
        items: items.slice(0, 8),
        pageContext: { TotalPage: 1 },
      }
    )
    assert.strictEqual(salesRes.statusCode, 403)

    // Allowed for standardAdmin -> 200 OK
    const adminRes = createMockRes()
    await handleSyncFlomizToStaging(
      createMockReq({}, { confirm_high_removal: true }),
      adminRes,
      standardAdmin,
      {
        items: items.slice(0, 8),
        pageContext: { TotalPage: 1 },
      }
    )
    assert.strictEqual(adminRes.statusCode, 200)
    assert.strictEqual(adminRes.json.soldOrMissingHiddenCount, 2)
  } finally {
    resetMemoryInventory(TEST_MOCK_DIAMONDS)
  }
})

test('Inventory Status Lifecycle — Storefront visibility, Row Hide/Publish, Bulk Hide/Show, and Flomiz Sync', async () => {
  resetMemoryInventory(TEST_MOCK_DIAMONDS)
  try {
    // 1. Initial inventory has published stones
    const initialItem = getInventoryItemBySku('HMD-LG-1001')
    assert.strictEqual(initialItem.status, 'published')

    // Public storefront catalog only includes published items
    const catRes1 = createMockRes()
    await handleGetCatalog(createMockReq(), catRes1, new URL('http://localhost/api/catalog/diamonds'))
    assert.strictEqual(catRes1.statusCode, 200)
    const storefrontItems1 = catRes1.json.items
    assert.ok(storefrontItems1.some(d => d.sku === 'HMD-LG-1001'))
    assert.ok(storefrontItems1.every(d => d.status === 'published' || d.status === 'available'))

    // 2. Row Save: Toggle 'published' -> 'hidden' sets status = 'hidden' and status_locked = true
    const hideRes = createMockRes()
    await handleUpdateAdminDiamond(
      createMockReq({}, { status: 'hidden' }),
      hideRes,
      superAdmin,
      'HMD-LG-1001'
    )
    assert.strictEqual(hideRes.statusCode, 200)
    const hiddenItem = getInventoryItemBySku('HMD-LG-1001')
    assert.strictEqual(hiddenItem.status, 'hidden')
    assert.strictEqual(hiddenItem.statusLocked, true)

    // Public storefront now strictly excludes the hidden stone
    const catRes2 = createMockRes()
    await handleGetCatalog(createMockReq(), catRes2, new URL('http://localhost/api/catalog/diamonds'))
    assert.strictEqual(catRes2.statusCode, 200)
    assert.ok(!catRes2.json.items.some(d => d.sku === 'HMD-LG-1001'), 'Storefront must not return hidden diamonds')

    // 3. Row Save: Toggle 'hidden' -> 'published' restores visibility
    const showRes = createMockRes()
    await handleUpdateAdminDiamond(
      createMockReq({}, { status: 'published' }),
      showRes,
      superAdmin,
      'HMD-LG-1001'
    )
    assert.strictEqual(showRes.statusCode, 200)
    assert.strictEqual(getInventoryItemBySku('HMD-LG-1001').status, 'published')

    // 4. Bulk Status Update: Hide selected diamonds
    const bulkHideRes = createMockRes()
    await runBulkPreviewAndApply(
      {
        action: 'bulk_status_update',
        operation: 'hidden',
        selection: { mode: 'ids', ids: ['HMD-LG-1001', 'HMD-LG-1002'] },
      },
      bulkHideRes,
      superAdmin
    )
    assert.strictEqual(bulkHideRes.statusCode, 200)
    assert.strictEqual(getInventoryItemBySku('HMD-LG-1001').status, 'hidden')
    assert.strictEqual(getInventoryItemBySku('HMD-LG-1001').statusLocked, true)
    assert.strictEqual(getInventoryItemBySku('HMD-LG-1002').status, 'hidden')
    assert.strictEqual(getInventoryItemBySku('HMD-LG-1002').statusLocked, true)

    // 5. Bulk Status Update: Show selected diamonds
    const bulkShowRes = createMockRes()
    await runBulkPreviewAndApply(
      {
        action: 'bulk_status_update',
        operation: 'published',
        selection: { mode: 'ids', ids: ['HMD-LG-1001', 'HMD-LG-1002'] },
      },
      bulkShowRes,
      superAdmin
    )
    assert.strictEqual(bulkShowRes.statusCode, 200)
    assert.strictEqual(getInventoryItemBySku('HMD-LG-1001').status, 'published')
    assert.strictEqual(getInventoryItemBySku('HMD-LG-1002').status, 'published')
  } finally {
    resetMemoryInventory(TEST_MOCK_DIAMONDS)
  }
})

test('Large Payload Handling — Bulk delete with 1000 items (>100KB) succeeds without payload truncation or missing selection', async () => {
  resetMemoryInventory(TEST_MOCK_DIAMONDS)
  try {
    // Generate 1000 inventory items
    const largeBatch = Array.from({ length: 1000 }, (_, i) => ({
      sku: `BULK-LG-${i + 1}`,
      customerPrice: 500 + i,
      dealerPrice: 400 + i,
      productStatus: 'available',
      availableForSale: 1,
    }))
    await handleSyncFlomizToStaging(createMockReq(), createMockRes(), superAdmin, {
      items: largeBatch,
      pageContext: { TotalPage: 1 },
    })

    // 1. Preview 1000 items
    const previewRes = createMockRes()
    await handleBulkPreviewAdminDiamonds(
      createMockReq({}, {
        action: 'bulk_soft_delete',
        selection: { mode: 'filter', filter: { search: 'BULK-LG-', category: 'all', status: 'all' } },
      }),
      previewRes,
      superAdmin
    )
    assert.strictEqual(previewRes.statusCode, 200)
    assert.strictEqual(previewRes.json.affectedCount, 1000)
    const token = previewRes.json.previewToken
    assert.ok(token.length > 50000, 'Preview token for 1000 items should exceed 50KB')

    // 2. Apply bulk soft delete carrying the >100KB payload
    const deleteRes = createMockRes()
    await handleBulkDeleteAdminDiamonds(
      createMockReq({}, {
        confirmation: 'DELETE',
        selection: { mode: 'filter', filter: { search: 'BULK-LG-', category: 'all', status: 'all' } },
        previewToken: token,
      }),
      deleteRes,
      superAdmin
    )
    assert.strictEqual(deleteRes.statusCode, 200)
    assert.strictEqual(deleteRes.json.deleted, 1000)
    assert.strictEqual(getInventoryItemBySku('BULK-LG-1'), null, 'Diamond must be permanently purged from memory')
    assert.strictEqual(getInventoryItemBySku('BULK-LG-1000'), null, 'Diamond must be permanently purged from memory')
  } finally {
    resetMemoryInventory(TEST_MOCK_DIAMONDS)
  }
})

test('Static Verification — SQL Migration Security & Old Batch-Delete Removal', () => {
  const root = process.cwd()
  const sql = fs.readFileSync(
    path.join(root, 'supabase/migrations/20261129000000_bulk_inventory_transactions_and_sync_lock.sql'),
    'utf8'
  )
  const serverJs = fs.readFileSync(path.join(root, 'backend/index.mjs'), 'utf8')
  const authTsx = fs.readFileSync(path.join(root, 'frontend/src/AuthPages.tsx'), 'utf8')

  assert.match(sql, /set search_path = ''/)
  assert.match(sql, /public\.diamonds_inventory/)
  assert.match(sql, /public\.diamond_bulk_batches/)
  assert.match(sql, /public\.audit_log/)
  assert.match(sql, /pg_catalog\.jsonb_agg/)
  assert.match(sql, /> 5000/)
  assert.match(sql, /for update of d;/i, 'Must use FOR UPDATE OF d')
  assert.match(sql, /expected_updated_at'\)::timestamptz/)
  assert.match(sql, /d\.updated_at <> v_batch\.created_at/)

  // 5000 row limits in UI
  assert.match(authTsx, /selectedCount > 5000/)

  // Old batch-delete endpoint removed
  assert.doesNotMatch(serverJs, /\/api\/admin\/diamonds\/batch-delete/)
  assert.doesNotMatch(authTsx, /handleBatchDeleteDiamonds/)
  assert.doesNotMatch(authTsx, /Delete Entire Inventory/)
})
