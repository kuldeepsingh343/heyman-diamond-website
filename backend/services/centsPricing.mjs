import crypto from 'node:crypto'

/**
 * Exact Integer-Cents & Decimal Pricing Engine for Bulk Diamond Operations
 * Hey Man Diamond LLC
 *
 * Uses BigInt integer cents (1 dollar = 100n cents) and basis points (1% = 100n bps, 100% = 10000n bps)
 * so all bulk price and discount calculations avoid binary floating-point rounding drift.
 */

export const MAX_BULK_BATCH_ROWS = 5000

const DECIMAL_REGEX = /^(-)?(\d+)(?:\.(\d+))?$/

/**
 * Parses a decimal string or number into exact BigInt minor units scaled by `scaleDigits`.
 * Example: scaleDigits=2 parses dollars to cents ("73.60" -> 7360n).
 * Values with more fractional digits than `scaleDigits` are rounded half-up.
 */
export function parseDecimalToScaledInt(rawValue, scaleDigits = 2) {
  if (rawValue === null || rawValue === undefined) {
    throw new TypeError('Numeric value is required.')
  }
  const cleaned = String(rawValue).trim().replace(/[$,%\s]/g, '')
  if (!cleaned) {
    throw new TypeError('Numeric value is required.')
  }
  const match = DECIMAL_REGEX.exec(cleaned)
  if (!match) {
    throw new TypeError(`Invalid decimal value: "${rawValue}"`)
  }

  const isNegative = Boolean(match[1])
  const intPart = BigInt(match[2])
  const fracRaw = match[3] || ''
  const factor = 10n ** BigInt(scaleDigits)

  let scaledFrac = 0n
  let carry = 0n

  if (fracRaw.length <= scaleDigits) {
    scaledFrac = BigInt(fracRaw.padEnd(scaleDigits, '0'))
  } else {
    const mainFrac = fracRaw.slice(0, scaleDigits)
    const nextDigit = Number(fracRaw[scaleDigits])
    scaledFrac = BigInt(mainFrac)
    if (nextDigit >= 5) {
      scaledFrac += 1n
      if (scaledFrac >= factor) {
        scaledFrac -= factor
        carry = 1n
      }
    }
  }

  const total = (intPart + carry) * factor + scaledFrac
  return isNegative ? -total : total
}

export function parseDollarsToCents(rawValue) {
  return parseDecimalToScaledInt(rawValue, 2)
}

export function parsePercentToBps(rawValue) {
  return parseDecimalToScaledInt(rawValue, 2)
}

/**
 * Divides positive BigInt `numerator` by positive BigInt `denominator` using standard half-up rounding.
 */
export function divRoundHalfUp(numerator, denominator) {
  if (denominator <= 0n) {
    throw new RangeError('Denominator must be greater than zero.')
  }
  if (numerator < 0n) {
    return -((-numerator + denominator / 2n) / denominator)
  }
  return (numerator + denominator / 2n) / denominator
}

export function roundCentsToNearestDollar(cents) {
  return divRoundHalfUp(cents, 100n) * 100n
}

export function formatScaledInt(scaledVal, scaleDigits = 2) {
  const isNeg = scaledVal < 0n
  const abs = isNeg ? -scaledVal : scaledVal
  const factor = 10n ** BigInt(scaleDigits)
  const intPart = abs / factor
  const fracPart = (abs % factor).toString().padStart(scaleDigits, '0')
  return `${isNeg ? '-' : ''}${intPart}.${fracPart}`
}

export function centsToNumber(cents) {
  if (cents === null || cents === undefined) return null
  return Number(formatScaledInt(cents, 2))
}

export function bpsToNumber(bps) {
  if (bps === null || bps === undefined) return null
  return Number(formatScaledInt(bps, 2))
}

export function centsToDbString(cents) {
  if (cents === null || cents === undefined) return null
  return formatScaledInt(cents, 2)
}

export function bpsToDbString(bps) {
  if (bps === null || bps === undefined) return null
  return formatScaledInt(bps, 2)
}

function readRowCents(rawVal, fallback = null) {
  if (rawVal === null || rawVal === undefined || String(rawVal).trim() === '') return fallback
  try {
    return parseDollarsToCents(rawVal)
  } catch {
    return fallback
  }
}

function readRowBps(rawVal, fallback = null) {
  if (rawVal === null || rawVal === undefined || String(rawVal).trim() === '') return fallback
  try {
    return parsePercentToBps(rawVal)
  } catch {
    return fallback
  }
}

function applyPriceOperation(baseCents, operation, operandCents, operandBps, roundToDollar, dealerBaseCents = null) {
  let resultCents
  switch (operation) {
    case 'increase_percent':
      resultCents = divRoundHalfUp(baseCents * (10000n + operandBps), 10000n)
      break
    case 'decrease_percent':
      resultCents = divRoundHalfUp(baseCents * (10000n - operandBps), 10000n)
      break
    case 'add_amount':
      resultCents = baseCents + operandCents
      break
    case 'subtract_amount':
      resultCents = baseCents - operandCents
      break
    case 'set_exact':
      resultCents = operandCents
      break
    case 'customer_from_dealer_percent':
      if (dealerBaseCents === null || dealerBaseCents <= 0n) {
        return { error: 'Dealer list price must be greater than $0 to calculate Customer = Dealer + X%.' }
      }
      resultCents = divRoundHalfUp(dealerBaseCents * (10000n + operandBps), 10000n)
      break
    default:
      return { error: `Unsupported price operation: "${operation}"` }
  }

  if (roundToDollar) {
    resultCents = roundCentsToNearestDollar(resultCents)
  }

  if (resultCents <= 0n) {
    return { error: `Resulting price ($${formatScaledInt(resultCents, 2)}) must be greater than $0.` }
  }

  return { cents: resultCents }
}

function recalculateDiscountAfterListChange(newListCents, existingDiscCents, existingDiscPctBps) {
  if (existingDiscPctBps !== null && existingDiscPctBps > 0n && existingDiscPctBps < 10000n) {
    const newDiscCents = divRoundHalfUp(newListCents * (10000n - existingDiscPctBps), 10000n)
    if (newDiscCents <= 0n || newDiscCents >= newListCents) {
      return {
        error: `Existing ${formatScaledInt(existingDiscPctBps, 2)}% discount leaves discounted price ($${formatScaledInt(newDiscCents, 2)}) outside valid range (must be > $0 and < $${formatScaledInt(newListCents, 2)}).`,
      }
    }
    return { discCents: newDiscCents, discPctBps: existingDiscPctBps }
  }

  if (existingDiscCents !== null && existingDiscCents > 0n) {
    if (existingDiscCents >= newListCents) {
      return {
        error: `Existing discount price ($${formatScaledInt(existingDiscCents, 2)}) would be >= new list price ($${formatScaledInt(newListCents, 2)}).`,
      }
    }
    const recomputedBps = divRoundHalfUp((newListCents - existingDiscCents) * 10000n, newListCents)
    if (recomputedBps <= 0n || recomputedBps >= 10000n) {
      return { error: 'Resulting discount percentage must be between 0.01% and 99.99%.' }
    }
    return { discCents: existingDiscCents, discPctBps: recomputedBps }
  }

  return { discCents: null, discPctBps: null }
}

function applyDiscountOperation(listCents, operation, operandCents, operandBps, roundToDollar) {
  if (listCents <= 0n) {
    return { error: 'Cannot set discount when list price is $0 or less.' }
  }

  if (operation === 'remove') {
    return { discCents: null, discPctBps: null }
  }

  if (operation === 'set_percent') {
    if (operandBps <= 0n || operandBps >= 10000n) {
      return { error: 'Discount percentage must be strictly greater than 0% and less than 100%.' }
    }
    let discCents = divRoundHalfUp(listCents * (10000n - operandBps), 10000n)
    if (roundToDollar) {
      discCents = roundCentsToNearestDollar(discCents)
    }
    if (discCents <= 0n || discCents >= listCents) {
      return {
        error: `Calculated discount price ($${formatScaledInt(discCents, 2)}) must be > $0 and < list price ($${formatScaledInt(listCents, 2)}).`,
      }
    }
    const finalBps = roundToDollar
      ? divRoundHalfUp((listCents - discCents) * 10000n, listCents)
      : operandBps
    if (finalBps <= 0n || finalBps >= 10000n) {
      return { error: 'Resulting discount percentage must be between 0.01% and 99.99%.' }
    }
    return { discCents, discPctBps: finalBps }
  }

  if (operation === 'set_amount') {
    let discCents = operandCents
    if (roundToDollar) {
      discCents = roundCentsToNearestDollar(discCents)
    }
    if (discCents <= 0n) {
      return { error: 'Discount price must be greater than $0.' }
    }
    if (discCents >= listCents) {
      return {
        error: `Discount price ($${formatScaledInt(discCents, 2)}) must be strictly less than list price ($${formatScaledInt(listCents, 2)}).`,
      }
    }
    const pctBps = divRoundHalfUp((listCents - discCents) * 10000n, listCents)
    if (pctBps <= 0n || pctBps >= 10000n) {
      return {
        error: `Calculated discount percentage (${formatScaledInt(pctBps, 2)}%) is outside valid 0.01%–99.99% bounds.`,
      }
    }
    return { discCents, discPctBps: pctBps }
  }

  return { error: `Unsupported discount operation: "${operation}"` }
}

/**
 * Computes preview, validation errors, warnings, and atomic DB patch payloads for a list of diamonds.
 * Shared identically by preview and apply handlers so preview always matches execution.
 */
export function computeBulkInventoryPlan(diamonds, payload) {
  const action = String(payload?.action || '').trim()
  const target = String(payload?.target || 'customer').trim()
  const operation = String(payload?.operation || '').trim()
  const roundToDollar = Boolean(payload?.roundToNearestDollar)
  const rawValue = payload?.value

  const allowedActions = [
    'bulk_price_update',
    'bulk_discount_update',
    'bulk_status_update',
    'bulk_delete',
    'bulk_soft_delete',
    'bulk_unlock',
  ]
  if (!allowedActions.includes(action)) {
    return { valid: false, statusCode: 400, error: `Unsupported bulk action: "${action}"` }
  }

  if (diamonds.length > MAX_BULK_BATCH_ROWS) {
    return {
      valid: false,
      statusCode: 400,
      error: `Selected row count (${diamonds.length}) exceeds maximum batch limit of ${MAX_BULK_BATCH_ROWS} rows. Narrow your filters first.`,
    }
  }

  // Pre-parse numeric operands once and validate global inputs
  let operandCents = 0n
  let operandBps = 0n

  if (action === 'bulk_price_update') {
    if (!['customer', 'dealer', 'both'].includes(target)) {
      return { valid: false, statusCode: 400, error: 'Target must be customer, dealer, or both.' }
    }
    const validOps = [
      'increase_percent',
      'decrease_percent',
      'add_amount',
      'subtract_amount',
      'set_exact',
      'customer_from_dealer_percent',
    ]
    if (!validOps.includes(operation)) {
      return { valid: false, statusCode: 400, error: `Invalid price operation: "${operation}"` }
    }
    if (operation === 'customer_from_dealer_percent' && target !== 'customer') {
      return { valid: false, statusCode: 400, error: 'Customer = Dealer + X% can only target Customer price.' }
    }

    try {
      if (operation === 'increase_percent' || operation === 'decrease_percent' || operation === 'customer_from_dealer_percent') {
        operandBps = parsePercentToBps(rawValue)
        if (operation === 'decrease_percent' && (operandBps <= 0n || operandBps >= 10000n)) {
          return { valid: false, statusCode: 400, error: 'Decrease percentage must be strictly between 0% and 100%.' }
        }
        if ((operation === 'increase_percent' || operation === 'customer_from_dealer_percent') && operandBps < 0n) {
          return { valid: false, statusCode: 400, error: 'Percentage cannot be negative.' }
        }
        if (operation === 'increase_percent' && operandBps === 0n) {
          return { valid: false, statusCode: 400, error: 'Increase percentage must be greater than 0%.' }
        }
      } else {
        operandCents = parseDollarsToCents(rawValue)
        if (operation === 'set_exact' && operandCents <= 0n) {
          return { valid: false, statusCode: 400, error: 'Exact price must be greater than $0.' }
        }
        if ((operation === 'add_amount' || operation === 'subtract_amount') && operandCents <= 0n) {
          return { valid: false, statusCode: 400, error: 'Adjustment dollar amount must be greater than $0.' }
        }
      }
    } catch (err) {
      return { valid: false, statusCode: 400, error: err.message }
    }
  } else if (action === 'bulk_discount_update') {
    if (!['customer', 'dealer', 'both'].includes(target)) {
      return { valid: false, statusCode: 400, error: 'Target must be customer, dealer, or both.' }
    }
    if (!['set_percent', 'set_amount', 'remove'].includes(operation)) {
      return { valid: false, statusCode: 400, error: `Invalid discount operation: "${operation}"` }
    }
    if (operation === 'set_percent') {
      try {
        operandBps = parsePercentToBps(rawValue)
      } catch (err) {
        return { valid: false, statusCode: 400, error: err.message }
      }
      if (operandBps <= 0n || operandBps >= 10000n) {
        return { valid: false, statusCode: 400, error: 'Discount percentage must be strictly greater than 0% and less than 100%.' }
      }
    } else if (operation === 'set_amount') {
      try {
        operandCents = parseDollarsToCents(rawValue)
      } catch (err) {
        return { valid: false, statusCode: 400, error: err.message }
      }
      if (operandCents <= 0n) {
        return { valid: false, statusCode: 400, error: 'Discount price must be greater than $0.' }
      }
    }
  } else if (action === 'bulk_status_update') {
    if (!['published', 'hidden'].includes(operation)) {
      return { valid: false, statusCode: 400, error: 'Status operation must be published or hidden.' }
    }
  }

  const updates = []
  const previewRows = []
  const skipped = []
  const errors = []
  const warnings = []

  for (const d of diamonds) {
    const sku = String(d.sku || d.id || 'UNKNOWN')
    const id = String(d.id || d.sku || '')
    const isDeleted = Boolean(d.deleted_at || d.deletedAt)

    if (isDeleted) {
      skipped.push({ id, sku, reason: 'Diamond is already soft-deleted.' })
      continue
    }

    const oldCustList = readRowCents(d.customer_price ?? d.customerPrice ?? d.price, 0n)
    const oldCustDisc = readRowCents(d.customer_discount_price ?? d.customerDiscountPrice, null)
    const oldCustPct = readRowBps(d.customer_discount_percent ?? d.customerDiscountPercent, null)
    const oldCustSale = oldCustDisc !== null && oldCustDisc < oldCustList ? oldCustDisc : oldCustList

    const oldDealerList = readRowCents(d.dealer_price ?? d.dealerPrice ?? d.wholesalePrice, 0n)
    const oldDealerDisc = readRowCents(d.dealer_discount_price ?? d.dealerDiscountPrice, null)
    const oldDealerPct = readRowBps(d.dealer_discount_percent ?? d.dealerDiscountPercent, null)
    const oldDealerSale = oldDealerDisc !== null && oldDealerDisc < oldDealerList ? oldDealerDisc : oldDealerList

    let newCustList = oldCustList
    let newCustDisc = oldCustDisc
    let newCustPct = oldCustPct

    let newDealerList = oldDealerList
    let newDealerDisc = oldDealerDisc
    let newDealerPct = oldDealerPct

    let newStatus = d.status || 'pending_review'
    let rowFailed = false

    if (action === 'bulk_price_update') {
      if (target === 'customer' || target === 'both') {
        const res = applyPriceOperation(oldCustList, operation, operandCents, operandBps, roundToDollar, oldDealerList)
        if (res.error) {
          errors.push({ id, sku, reason: `Customer: ${res.error}` })
          rowFailed = true
        } else {
          newCustList = res.cents
          const discRes = recalculateDiscountAfterListChange(newCustList, oldCustDisc, oldCustPct)
          if (discRes.error) {
            errors.push({ id, sku, reason: `Customer discount: ${discRes.error}` })
            rowFailed = true
          } else {
            newCustDisc = discRes.discCents
            newCustPct = discRes.discPctBps
          }
        }
      }

      if (!rowFailed && (target === 'dealer' || target === 'both')) {
        const res = applyPriceOperation(oldDealerList, operation, operandCents, operandBps, roundToDollar, oldDealerList)
        if (res.error) {
          errors.push({ id, sku, reason: `Dealer: ${res.error}` })
          rowFailed = true
        } else {
          newDealerList = res.cents
          const discRes = recalculateDiscountAfterListChange(newDealerList, oldDealerDisc, oldDealerPct)
          if (discRes.error) {
            errors.push({ id, sku, reason: `Dealer discount: ${discRes.error}` })
            rowFailed = true
          } else {
            newDealerDisc = discRes.discCents
            newDealerPct = discRes.discPctBps
          }
        }
      }
    } else if (action === 'bulk_discount_update') {
      if (target === 'customer' || target === 'both') {
        const discRes = applyDiscountOperation(oldCustList, operation, operandCents, operandBps, roundToDollar)
        if (discRes.error) {
          errors.push({ id, sku, reason: `Customer discount: ${discRes.error}` })
          rowFailed = true
        } else {
          newCustDisc = discRes.discCents
          newCustPct = discRes.discPctBps
        }
      }

      if (!rowFailed && (target === 'dealer' || target === 'both')) {
        const discRes = applyDiscountOperation(oldDealerList, operation, operandCents, operandBps, roundToDollar)
        if (discRes.error) {
          errors.push({ id, sku, reason: `Dealer discount: ${discRes.error}` })
          rowFailed = true
        } else {
          newDealerDisc = discRes.discCents
          newDealerPct = discRes.discPctBps
        }
      }
    } else if (action === 'bulk_status_update') {
      newStatus = operation
    } else if (action === 'bulk_delete' || action === 'bulk_soft_delete') {
      newStatus = 'deleted'
    } else if (action === 'bulk_unlock') {
      if (!d.price_locked && !d.priceLocked && !d.status_locked && !d.statusLocked) {
        skipped.push({ id, sku, reason: 'Row is not locked.' })
        continue
      }
    }

    if (rowFailed) {
      continue
    }

    const newCustSale = newCustDisc !== null && newCustDisc < newCustList ? newCustDisc : newCustList
    const newDealerSale = newDealerDisc !== null && newDealerDisc < newDealerList ? newDealerDisc : newDealerList

    // Non-blocking margin warning when Customer price drops below Dealer price
    let rowWarning = null
    if ((action === 'bulk_price_update' || action === 'bulk_discount_update') && newDealerSale > 0n) {
      if (newCustSale < newDealerSale || newCustList < newDealerList) {
        rowWarning = `Customer price ($${formatScaledInt(newCustSale, 2)}) is below Dealer price ($${formatScaledInt(newDealerSale, 2)})`
        warnings.push({ id, sku, message: rowWarning })
      }
    }

    const rawExpectedUpdated = d.updated_at || d.updatedAt || null
    if (!rawExpectedUpdated || String(rawExpectedUpdated).trim() === '') {
      errors.push({ id, sku, reason: 'Row has no expected_updated_at timestamp. Concurrency tracking requires updated_at.' })
      continue
    }

    const patch = {
      id,
      expected_updated_at: String(rawExpectedUpdated).trim(),
    }

    if (action === 'bulk_price_update' || action === 'bulk_discount_update') {
      if (target === 'customer' || target === 'both') {
        patch.customer_price = centsToDbString(newCustList)
        patch.customer_discount_price = centsToDbString(newCustDisc)
        patch.customer_discount_percent = bpsToDbString(newCustPct)
      }
      if (target === 'dealer' || target === 'both') {
        patch.dealer_price = centsToDbString(newDealerList)
        patch.dealer_discount_price = centsToDbString(newDealerDisc)
        patch.dealer_discount_percent = bpsToDbString(newDealerPct)
      }
    } else if (action === 'bulk_status_update') {
      patch.status = newStatus
    }

    updates.push(patch)

    if (previewRows.length < 20) {
      previewRows.push({
        id,
        sku,
        oldCustomerListPrice: centsToNumber(oldCustList),
        newCustomerListPrice: centsToNumber(newCustList),
        oldCustomerSalePrice: centsToNumber(oldCustSale),
        newCustomerSalePrice: centsToNumber(newCustSale),
        oldCustomerDiscountPercent: bpsToNumber(oldCustPct),
        newCustomerDiscountPercent: bpsToNumber(newCustPct),
        oldDealerListPrice: centsToNumber(oldDealerList),
        newDealerListPrice: centsToNumber(newDealerList),
        oldDealerSalePrice: centsToNumber(oldDealerSale),
        newDealerSalePrice: centsToNumber(newDealerSale),
        oldDealerDiscountPercent: bpsToNumber(oldDealerPct),
        newDealerDiscountPercent: bpsToNumber(newDealerPct),
        oldStatus: d.status || 'pending_review',
        newStatus,
        warning: rowWarning,
      })
    }
  }

  return {
    valid: errors.length === 0,
    canApply: errors.length === 0 && updates.length > 0,
    action,
    target,
    operation,
    roundToNearestDollar: roundToDollar,
    affectedCount: updates.length,
    skippedCount: skipped.length,
    errorCount: errors.length,
    warningCount: warnings.length,
    previewRows,
    skipped: skipped.slice(0, 20),
    errors: errors.slice(0, 20),
    warnings: warnings.slice(0, 20),
    updates,
  }
}

const PREVIEW_HMAC_SECRET = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.JWT_SECRET || 'heyman-bulk-preview-hmac-secret-v1'

export function createBulkPreviewToken(plan, input) {
  const snapshot = plan.updates.map(u => ({
    id: u.id,
    sku: u.sku,
    expected_updated_at: u.expected_updated_at,
  }))

  const payload = {
    action: plan.action,
    target: plan.target,
    operation: plan.operation,
    value: input?.value ?? '',
    roundToNearestDollar: plan.roundToNearestDollar,
    affectedCount: plan.affectedCount,
    snapshot,
    issuedAt: Date.now(),
  }

  const payloadStr = JSON.stringify(payload)
  const signature = crypto.createHmac('sha256', PREVIEW_HMAC_SECRET).update(payloadStr).digest('hex')
  return Buffer.from(JSON.stringify({ payloadStr, signature })).toString('base64url')
}

export function verifyAndExtractBulkPreviewToken(token) {
  if (!token || typeof token !== 'string') {
    return { valid: false, error: 'Missing preview token. You must preview changes before applying.' }
  }
  try {
    const raw = Buffer.from(token, 'base64url').toString('utf8')
    const { payloadStr, signature } = JSON.parse(raw)
    const expectedSig = crypto.createHmac('sha256', PREVIEW_HMAC_SECRET).update(payloadStr).digest('hex')
    if (!crypto.timingSafeEqual(Buffer.from(signature, 'hex'), Buffer.from(expectedSig, 'hex'))) {
      return { valid: false, error: 'Invalid preview token signature. Please preview changes again.' }
    }
    const payload = JSON.parse(payloadStr)
    // 15-minute expiration
    if (Date.now() - payload.issuedAt > 15 * 60 * 1000) {
      return { valid: false, error: 'Preview has expired (15 minute limit). Please preview changes again.' }
    }
    return { valid: true, payload }
  } catch {
    return { valid: false, error: 'Malformed preview token. Please preview changes again.' }
  }
}
