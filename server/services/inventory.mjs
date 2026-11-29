import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import {
  json,
  bodyJson,
  db,
  supabaseReady,
  getSupabaseUrl,
  getSupabaseServiceRoleKey,
} from './shared.mjs'
import {
  computeDiscount,
  processDiamondPricingUpdates,
  roundMoney,
  roundPercent,
} from './pricing.mjs'
import {
  computeBulkInventoryPlan,
  MAX_BULK_BATCH_ROWS,
  createBulkPreviewToken,
  verifyAndExtractBulkPreviewToken,
} from './centsPricing.mjs'
import { sendEmailNotification } from './mailer.mjs'

// ── Flomiz Stock Pull API Configuration ─────────────────────────────────────
const FLOMIZ_CONFIG_FILE = path.resolve(process.cwd(), '.flomiz_config.json')

let dynamicFlomizConfig = {
  apiKey: null,
  baseUrl: null,
}

// Attempt to load persisted config if present
try {
  if (fs.existsSync(FLOMIZ_CONFIG_FILE)) {
    const raw = fs.readFileSync(FLOMIZ_CONFIG_FILE, 'utf8')
    const saved = JSON.parse(raw)
    if (saved.apiKey) dynamicFlomizConfig.apiKey = saved.apiKey
    if (saved.baseUrl) dynamicFlomizConfig.baseUrl = saved.baseUrl
  }
} catch {
  // ignore
}

const ALLOWED_FLOMIZ_HOST_PATTERNS = [
  /^([a-zA-Z0-9-]+\.)*flomiz\.com$/i,
]

export function isAllowedFlomizUrl(rawUrl) {
  try {
    let testUrl = String(rawUrl || '').trim()
    if (!testUrl) return true
    if (!/^https?:\/\//i.test(testUrl)) testUrl = `https://${testUrl}`
    const parsed = new URL(testUrl)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false

    if (process.env.NODE_ENV !== 'production' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')) {
      return true
    }

    return ALLOWED_FLOMIZ_HOST_PATTERNS.some(p => p.test(parsed.hostname))
  } catch {
    return false
  }
}

export function cleanFlomizBaseUrl(rawUrl) {
  if (!rawUrl) return 'https://diamond.flomiz.com'
  let url = String(rawUrl).trim()
  if (!/^https?:\/\//i.test(url)) {
    url = `https://${url}`
  }

  // Strip the stock API path suffix if someone pastes the full endpoint URL
  url = url.replace(/\/+api\/stock-api\/products.*$/i, '')

  // Normalize consecutive slashes in the path (after the protocol)
  url = url.replace(/^(https?:\/\/)(.+)$/, (_, proto, rest) => proto + rest.replace(/\/+/g, '/'))

  // Drop www. prefix from billing subdomain for canonical form
  url = url.replace(/^(https?:\/\/)www\.(billing\.flomiz\.com)/i, '$1$2')

  // SSRF defense: enforce allowed domain pattern
  if (!isAllowedFlomizUrl(url)) {
    return 'https://diamond.flomiz.com'
  }

  return url.replace(/\/+$/, '')
}

export const getFlomizApiKey = () => (dynamicFlomizConfig.apiKey ?? (process.env.FLOMIZ_API_KEY || process.env.FLOMIZ_KEY || '')).trim()
export const getFlomizBaseUrl = () => cleanFlomizBaseUrl(dynamicFlomizConfig.baseUrl ?? (process.env.FLOMIZ_BASE_URL || process.env.FLOMIZ_STOCK_URL || 'https://diamond.flomiz.com'))
export function setFlomizConfig(apiKey, baseUrl) {
  if (apiKey !== undefined) dynamicFlomizConfig.apiKey = String(apiKey || '').trim()
  if (baseUrl !== undefined) dynamicFlomizConfig.baseUrl = cleanFlomizBaseUrl(baseUrl)

  try {
    fs.writeFileSync(FLOMIZ_CONFIG_FILE, JSON.stringify({
      apiKey: dynamicFlomizConfig.apiKey,
      baseUrl: dynamicFlomizConfig.baseUrl,
      updatedAt: new Date().toISOString(),
    }, null, 2), 'utf8')
  } catch {
    // ignore
  }
}

export function isFlomizConfigured() {
  const key = getFlomizApiKey()
  return Boolean(key && key.length > 0)
}

// In-memory inventory store for instant uploads and fallback caching
const INITIAL_SEED_DIAMONDS = [
  {
    id: 'seed-hmd-lg-1001',
    sku: 'HMD-LG-1001',
    category: 'Certified Diamonds',
    shape: 'Round',
    carat: 1.52,
    color: 'E',
    clarity: 'VVS2',
    cut: 'Ideal',
    polish: 'Excellent',
    symmetry: 'Excellent',
    fluorescence: 'None',
    lab: 'IGI',
    certificateNumber: 'LG624918231',
    price: 1850,
    customerPrice: 1850,
    customerDiscountPrice: 1480,
    customerDiscountPercent: 20,
    wholesalePrice: 1350,
    dealerPrice: 1350,
    dealerDiscountPrice: 1080,
    dealerDiscountPercent: 20,
    measurements: '7.38 x 7.42 x 4.55 mm',
    imageUrl: 'https://images.unsplash.com/photo-1599643478518-a784e5dc4c8f?auto=format&fit=crop&w=800&q=85',
    videoUrl: 'https://assets.mixkit.co/videos/preview/mixkit-diamond-rotating-on-a-black-background-41584-large.mp4',
    status: 'published',
    source: 'seed',
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'seed-hmd-lg-1002',
    sku: 'HMD-LG-1002',
    category: 'Certified Diamonds',
    shape: 'Oval',
    carat: 2.05,
    color: 'F',
    clarity: 'VS1',
    cut: 'Excellent',
    polish: 'Excellent',
    symmetry: 'Very Good',
    fluorescence: 'None',
    lab: 'IGI',
    certificateNumber: 'LG628104928',
    price: 2650,
    wholesalePrice: 1950,
    measurements: '10.12 x 7.15 x 4.48 mm',
    imageUrl: 'https://images.unsplash.com/photo-1605100804763-247f67b3557e?auto=format&fit=crop&w=800&q=85',
    videoUrl: 'https://assets.mixkit.co/videos/preview/mixkit-diamond-rotating-on-a-black-background-41584-large.mp4',
    status: 'published',
    source: 'seed',
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'seed-hmd-lg-1003',
    sku: 'HMD-LG-1003',
    category: 'Certified Diamonds',
    shape: 'Emerald',
    carat: 2.50,
    color: 'D',
    clarity: 'VVS1',
    cut: 'Ideal',
    polish: 'Excellent',
    symmetry: 'Excellent',
    fluorescence: 'None',
    lab: 'GIA',
    certificateNumber: '2487192831',
    price: 4200,
    wholesalePrice: 3100,
    measurements: '9.20 x 6.50 x 4.30 mm',
    imageUrl: 'https://images.unsplash.com/photo-1603561591411-07134e71a2a9?auto=format&fit=crop&w=800&q=85',
    videoUrl: 'https://assets.mixkit.co/videos/preview/mixkit-diamond-rotating-on-a-black-background-41584-large.mp4',
    status: 'published',
    source: 'seed',
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'seed-hmd-lg-1004',
    sku: 'HMD-LG-1004',
    category: 'Loose Fancy Diamonds',
    shape: 'Radiant',
    carat: 3.01,
    color: 'E',
    clarity: 'VS2',
    cut: 'Excellent',
    polish: 'Excellent',
    symmetry: 'Excellent',
    fluorescence: 'None',
    lab: 'IGI',
    certificateNumber: 'LG639201948',
    price: 4900,
    wholesalePrice: 3600,
    measurements: '9.80 x 7.40 x 4.90 mm',
    imageUrl: 'https://images.unsplash.com/photo-1603561591411-07134e71a2a9?auto=format&fit=crop&w=800&q=85',
    videoUrl: 'https://assets.mixkit.co/videos/preview/mixkit-diamond-rotating-on-a-black-background-41584-large.mp4',
    status: 'published',
    source: 'seed',
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'seed-hmd-lg-1005',
    sku: 'HMD-LG-1005',
    category: 'Loose Fancy Diamonds',
    shape: 'Pear',
    carat: 1.80,
    color: 'G',
    clarity: 'VS1',
    cut: 'Very Good',
    polish: 'Excellent',
    symmetry: 'Very Good',
    fluorescence: 'None',
    lab: 'IGI',
    certificateNumber: 'LG619028341',
    price: 2100,
    wholesalePrice: 1550,
    measurements: '10.50 x 6.70 x 4.10 mm',
    imageUrl: 'https://images.unsplash.com/photo-1617038220319-276d3cfab638?auto=format&fit=crop&w=800&q=85',
    videoUrl: 'https://assets.mixkit.co/videos/preview/mixkit-diamond-rotating-on-a-black-background-41584-large.mp4',
    status: 'published',
    source: 'seed',
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'seed-hmd-rm-2001',
    sku: 'HMD-RM-2001',
    category: 'Round Melee Diamonds',
    shape: 'Round',
    carat: 0.05,
    color: 'DEF',
    clarity: 'VVS-VS',
    cut: 'Ideal',
    polish: 'Excellent',
    symmetry: 'Excellent',
    fluorescence: 'None',
    lab: 'In-House',
    certificateNumber: 'Calibrated Parcel',
    price: 350,
    wholesalePrice: 240,
    measurements: '0.8mm - 2.5mm',
    imageUrl: '/round-melee-diamonds.jpg',
    videoUrl: 'https://assets.mixkit.co/videos/preview/mixkit-diamond-rotating-on-a-black-background-41584-large.mp4',
    status: 'published',
    source: 'seed',
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'seed-hmd-cp-3001',
    sku: 'HMD-CP-3001',
    category: 'Solitaire Non-Certified Diamonds',
    shape: 'Radiant',
    carat: 2.15,
    color: 'Fancy Vivid Pink',
    clarity: 'VS1',
    cut: 'Excellent',
    polish: 'Excellent',
    symmetry: 'Excellent',
    fluorescence: 'Faint',
    lab: 'In-House',
    certificateNumber: 'N/A',
    price: 3400,
    wholesalePrice: 2500,
    measurements: '8.40 x 6.20 x 4.10 mm',
    status: 'published',
    source: 'seed',
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'seed-hmd-mp-4001',
    sku: 'HMD-MP-4001',
    category: 'Matched Pairs',
    shape: 'Pear',
    carat: 2.02,
    color: 'E',
    clarity: 'VVS2',
    cut: 'Ideal',
    polish: 'Excellent',
    symmetry: 'Excellent',
    fluorescence: 'None',
    lab: 'IGI',
    certificateNumber: 'LG652819001/02',
    price: 3600,
    wholesalePrice: 2650,
    measurements: '8.90 x 5.80 mm (Matched Pair)',
    status: 'published',
    source: 'seed',
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'seed-hmd-lg-1006',
    sku: 'HMD-LG-1006',
    category: 'Certified Diamonds',
    shape: 'Princess',
    carat: 1.75,
    color: 'E',
    clarity: 'VVS1',
    cut: 'Ideal',
    polish: 'Excellent',
    symmetry: 'Excellent',
    fluorescence: 'None',
    lab: 'IGI',
    certificateNumber: 'LG641029182',
    price: 2450,
    wholesalePrice: 1800,
    measurements: '6.85 x 6.82 x 4.90 mm',
    status: 'published',
    source: 'seed',
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'seed-hmd-lg-1007',
    sku: 'HMD-LG-1007',
    category: 'Certified Diamonds',
    shape: 'Cushion',
    carat: 2.20,
    color: 'F',
    clarity: 'VS1',
    cut: 'Excellent',
    polish: 'Excellent',
    symmetry: 'Excellent',
    fluorescence: 'None',
    lab: 'IGI',
    certificateNumber: 'LG649821033',
    price: 2950,
    wholesalePrice: 2150,
    measurements: '8.10 x 7.35 x 4.75 mm',
    status: 'published',
    source: 'seed',
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'seed-hmd-lg-1008',
    sku: 'HMD-LG-1008',
    category: 'Certified Diamonds',
    shape: 'Asscher',
    carat: 2.08,
    color: 'D',
    clarity: 'VVS2',
    cut: 'Ideal',
    polish: 'Excellent',
    symmetry: 'Excellent',
    fluorescence: 'None',
    lab: 'IGI',
    certificateNumber: 'LG651039812',
    price: 3300,
    wholesalePrice: 2400,
    measurements: '7.15 x 7.12 x 4.85 mm',
    status: 'published',
    source: 'seed',
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'seed-hmd-lf-1009',
    sku: 'HMD-LF-1009',
    category: 'Loose Fancy Diamonds',
    shape: 'Marquise',
    carat: 1.65,
    color: 'E',
    clarity: 'VS1',
    cut: 'Excellent',
    polish: 'Excellent',
    symmetry: 'Very Good',
    fluorescence: 'None',
    lab: 'IGI',
    certificateNumber: 'LG655910244',
    price: 2200,
    wholesalePrice: 1600,
    measurements: '12.40 x 6.10 x 3.85 mm',
    status: 'published',
    source: 'seed',
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'seed-hmd-lf-1010',
    sku: 'HMD-LF-1010',
    category: 'Loose Fancy Diamonds',
    shape: 'Heart',
    carat: 1.50,
    color: 'Fancy Intense Pink',
    clarity: 'VVS2',
    cut: 'Excellent',
    polish: 'Excellent',
    symmetry: 'Excellent',
    fluorescence: 'None',
    lab: 'IGI',
    certificateNumber: 'LG660192841',
    price: 2850,
    wholesalePrice: 2050,
    measurements: '7.50 x 7.80 x 4.50 mm',
    status: 'published',
    source: 'seed',
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'seed-hmd-mp-4002',
    sku: 'HMD-MP-4002',
    category: 'Matched Pairs',
    shape: 'Baguette',
    carat: 1.20,
    color: 'DEF',
    clarity: 'VVS',
    cut: 'Excellent',
    polish: 'Excellent',
    symmetry: 'Excellent',
    fluorescence: 'None',
    lab: 'In-House',
    certificateNumber: 'Matched Side Stone Pair',
    price: 1400,
    wholesalePrice: 980,
    measurements: '6.50 x 3.20 mm (Matched Pair)',
    status: 'published',
    source: 'seed',
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'seed-hmd-cp-3002',
    sku: 'HMD-CP-3002',
    category: 'Solitaire Non-Certified Diamonds',
    shape: 'Square Cushion',
    carat: 2.55,
    color: 'Fancy Vivid Yellow',
    clarity: 'VS1',
    cut: 'Excellent',
    polish: 'Excellent',
    symmetry: 'Excellent',
    fluorescence: 'Medium',
    lab: 'In-House',
    certificateNumber: 'N/A',
    price: 3800,
    wholesalePrice: 2750,
    measurements: '8.10 x 8.05 x 5.15 mm',
    status: 'published',
    source: 'seed',
    updatedAt: new Date().toISOString(),
  },
]

const LOCAL_INVENTORY_FILE = path.resolve(process.cwd(), '.inventory_local.json')

function loadLocalInventory() {
  try {
    if (fs.existsSync(LOCAL_INVENTORY_FILE)) {
      const content = fs.readFileSync(LOCAL_INVENTORY_FILE, 'utf8')
      const parsed = JSON.parse(content)
      if (Array.isArray(parsed)) {
        return parsed
      }
    }
  } catch (err) {
    console.warn('Failed to load local inventory persistence:', err.message)
  }
  return JSON.parse(JSON.stringify(INITIAL_SEED_DIAMONDS))
}

export function saveLocalInventory(items) {
  try {
    fs.writeFileSync(LOCAL_INVENTORY_FILE, JSON.stringify(items, null, 2), 'utf8')
  } catch (err) {
    console.warn('Failed to save local inventory persistence:', err.message)
  }
}

let memoryInventory = loadLocalInventory()
let memoryBulkBatches = []

export function resetMemoryInventory(toSeeds = true) {
  if (toSeeds) {
    memoryInventory = JSON.parse(JSON.stringify(INITIAL_SEED_DIAMONDS)).map(item => ({
      priceLocked: false,
      statusLocked: false,
      updatedAt: item.updatedAt || '2026-11-01T00:00:00.000Z',
      ...item,
    }))
  } else {
    memoryInventory = []
  }
  memoryBulkBatches = []
  saveLocalInventory(memoryInventory)
}

/**
 * Robust CSV/TSV parser supporting quotes, commas within quotes, and newlines.
 */
export function parseCSV(text, delimiter = ',') {
  const rows = []
  let currentRow = []
  let currentCell = ''
  let insideQuotes = false

  // Detect delimiter if not strictly specified
  if (text.includes('\t') && !text.includes(',')) delimiter = '\t'

  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    const nextChar = text[i + 1]

    if (char === '"') {
      if (insideQuotes && nextChar === '"') {
        currentCell += '"'
        i++ // Skip escaped quote
      } else {
        insideQuotes = !insideQuotes
      }
    } else if (char === delimiter && !insideQuotes) {
      currentRow.push(currentCell.trim())
      currentCell = ''
    } else if ((char === '\r' || char === '\n') && !insideQuotes) {
      if (char === '\r' && nextChar === '\n') i++
      currentRow.push(currentCell.trim())
      if (currentRow.some(c => c.length > 0)) {
        rows.push(currentRow)
      }
      currentRow = []
      currentCell = ''
    } else {
      currentCell += char
    }
  }

  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell.trim())
    if (currentRow.some(c => c.length > 0)) {
      rows.push(currentRow)
    }
  }

  return rows
}

/**
 * Normalizes user-entered category strings to official catalog categories.
 */
export function normalizeCategoryName(raw) {
  if (!raw || typeof raw !== 'string') return null
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9]/g, '')
  if (cleaned.includes('melee') || cleaned.includes('sieve')) {
    return 'Round Melee Diamonds'
  }
  if (cleaned.includes('loosefancy') || cleaned.includes('fancy')) {
    return 'Loose Fancy Diamonds'
  }
  if (cleaned.includes('solitairenon') || cleaned.includes('noncertified') || cleaned.includes('solitaire') || cleaned.includes('color')) {
    return 'Solitaire Non-Certified Diamonds'
  }
  if (cleaned.includes('pair') || cleaned.includes('matched')) {
    return 'Matched Pairs'
  }
  if (cleaned.includes('certified') || cleaned.includes('solitaire')) {
    return 'Certified Diamonds'
  }
  return raw.trim()
}

/**
 * Normalizes diamond spreadsheet rows into structured inventory records.
 */
export function parseDiamondSpreadsheet(fileContent, defaultCategory = 'all') {
  const rows = parseCSV(fileContent)
  if (!rows || rows.length < 2) {
    throw new Error('Spreadsheet must contain a header row and at least one diamond row.')
  }

  const normalizeHeader = (h) => {
    return String(h || '')
      .replace(/%/g, 'pct')
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]/g, '')
  }
  const rawHeaders = rows[0].map(normalizeHeader)

  // Mapping aliases to standard diamond fields
  const fieldAliases = {
    sku: ['sku', 'stock', 'stocknum', 'stocknumber', 'id', 'itemid', 'stoneid'],
    category: ['category', 'categoryname', 'type', 'diamondtype', 'group'],
    shape: ['shape', 'stoneshape', 'cutshape'],
    carat: ['carat', 'carats', 'weight', 'cts', 'caratweight', 'size'],
    color: ['color', 'colour', 'col'],
    clarity: ['clarity', 'cla', 'purity'],
    cut: ['cut', 'cutgrade', 'make'],
    polish: ['polish', 'pol'],
    symmetry: ['symmetry', 'sym'],
    fluorescence: ['fluorescence', 'fluor', 'flour', 'flr'],
    lab: ['lab', 'certlab', 'gradinglab', 'laboratory'],
    certificateNumber: ['certificatenumber', 'certnumber', 'certno', 'cert', 'reportnumber', 'reportno', 'reportnum'],
    price: [
      'price',
      'customerprice',
      'retailprice',
      'priceusd',
      'customerpriceusd',
      'retailpriceusd',
      'amount',
      'totalprice',
      'saleprice',
      'listprice',
      'listpriceusd',
      'customer',
      'customerusd',
      'customerrate',
      'customerrateusd',
      'customerpricesegment',
      'customerpricesegmentusd',
      'customersegment',
      'customersegmentusd',
      'customersegmentprice',
      'customersegmentpriceusd',
      'retail',
      'retailusd',
      'retailrate',
      'retailrateusd',
      'retailpricesegment',
      'retailpricesegmentusd',
      'retailsegment',
      'retailsegmentusd',
      'retailsegmentprice',
      'retailsegmentpriceusd',
    ],
    customerDiscountPrice: [
      'customerdiscountprice',
      'customerdiscountpriceusd',
      'discountprice',
      'discountpriceusd',
      'retaildiscountprice',
      'retaildiscountpriceusd',
      'customerdiscprice',
      'customerdiscount',
      'retaildiscount',
      'retaildiscprice',
      'discprice',
      'customerdiscountamount',
    ],
    customerDiscountPercent: [
      'customerdiscountpercent',
      'customerdiscountpct',
      'discountpercent',
      'discountpct',
      'customerdiscount',
      'discount',
      'customerdiscpercent',
      'customerdisc',
      'customerpct',
      'retaildiscountpct',
      'retaildiscountpercent',
    ],
    wholesalePrice: [
      'wholesaleprice',
      'wholesalepriceusd',
      'dealerprice',
      'dealerpriceusd',
      'wholesalerate',
      'wholesalerateusd',
      'dealerrate',
      'dealerrateusd',
      'wholesale',
      'wholesaleusd',
      'dealer',
      'dealerusd',
      'tradeprice',
      'tradepriceusd',
      'traderate',
      'traderateusd',
      'b2bprice',
      'b2bpriceusd',
      'b2brate',
      'b2brateusd',
      'cost',
      'costusd',
      'costprice',
      'costpriceusd',
      'dealerpricesegment',
      'dealerpricesegmentusd',
      'dealersegment',
      'dealersegmentusd',
      'dealersegmentprice',
      'dealersegmentpriceusd',
      'wholesalepricesegment',
      'wholesalepricesegmentusd',
      'wholesalesegment',
      'wholesalesegmentusd',
      'wholesalesegmentprice',
      'wholesalesegmentpriceusd',
      'tradepricesegment',
      'tradepricesegmentusd',
      'tradesegment',
      'tradesegmentusd',
      'b2bpricesegment',
      'b2bpricesegmentusd',
      'b2bsegment',
      'b2bsegmentusd',
    ],
    dealerDiscountPrice: [
      'dealerdiscountprice',
      'dealerdiscountpriceusd',
      'wholesalediscountprice',
      'wholesalediscountpriceusd',
      'b2bdiscountprice',
      'b2bdiscountpriceusd',
      'dealerdiscprice',
      'wholesalediscprice',
      'dealerdiscountamount',
      'wholesalediscountamount',
    ],
    dealerDiscountPercent: [
      'dealerdiscountpercent',
      'dealerdiscountpct',
      'wholesalediscountpercent',
      'wholesalediscountpct',
      'dealerdiscount',
      'wholesalediscount',
      'b2bdiscountpercent',
      'b2bdiscountpct',
      'dealerdiscpercent',
      'dealerdisc',
      'dealerpct',
      'wholesaledisc',
      'wholesalepct',
    ],
    measurements: ['measurements', 'dimensions', 'measurement', 'size_mm'],
    imageUrl: ['imageurl', 'image', 'picture', 'photo', 'photourl'],
    videoUrl: ['videourl', 'video', '360video', 'movie'],
  }

  const headerIndices = {}
  for (const [standardKey, aliases] of Object.entries(fieldAliases)) {
    const index = rawHeaders.findIndex(h => aliases.includes(h))
    if (index !== -1) {
      headerIndices[standardKey] = index
    }
  }

  if (headerIndices.carat === undefined && headerIndices.shape === undefined) {
    throw new Error('Spreadsheet must contain at least "Carat" and "Shape" columns.')
  }

  const parseNumber = (val) => {
    if (val === null || val === undefined) return null
    const str = String(val).trim()
    if (str === '') return null
    const clean = str.replace(/[^0-9.-]/g, '')
    if (!clean) return null
    const num = parseFloat(clean)
    return isNaN(num) ? null : num
  }

  const validItems = []
  const skippedRows = []

  for (let rowIndex = 1; rowIndex < rows.length; rowIndex++) {
    const row = rows[rowIndex]
    const getVal = key => (headerIndices[key] !== undefined ? row[headerIndices[key]] || '' : '')

    const rawCarat = getVal('carat')
    const carat = parseNumber(rawCarat)
    const shape = getVal('shape') || 'Round'
    const color = (getVal('color') || 'G').toUpperCase()
    const clarity = (getVal('clarity') || 'VS1').toUpperCase()
    const cut = getVal('cut') || 'Excellent'

    if (carat === null || carat <= 0) {
      skippedRows.push({ row: rowIndex + 1, reason: `Invalid carat weight: "${rawCarat}"` })
      continue
    }

    const rawPrice = parseNumber(getVal('price'))
    const rawWholesale = parseNumber(getVal('wholesalePrice'))
    const price = rawPrice !== null ? rawPrice : (rawWholesale !== null ? Math.round(rawWholesale * 1.30) : 0)
    const wholesalePrice = rawWholesale !== null ? rawWholesale : (price > 0 ? Math.round(price * 0.75) : 0)
    const sku = getVal('sku') || `HMD-UPL-${Date.now().toString().slice(-6)}-${rowIndex}`

    let customerDiscountPrice = null
    let customerDiscountPercent = null
    let dealerDiscountPrice = null
    let dealerDiscountPercent = null

    const rawCustDiscPrice = parseNumber(getVal('customerDiscountPrice'))
    const rawCustDiscPct = parseNumber(getVal('customerDiscountPercent'))
    if (rawCustDiscPrice !== null || rawCustDiscPct !== null) {
      try {
        const disc = computeDiscount(price, rawCustDiscPrice, rawCustDiscPct)
        customerDiscountPrice = disc.discountPrice
        customerDiscountPercent = disc.discountPercent
      } catch (err) {
        skippedRows.push({ row: rowIndex + 1, sku, reason: `Customer discount validation failed: ${err.message}` })
        continue
      }
    }

    const rawDealDiscPrice = parseNumber(getVal('dealerDiscountPrice'))
    const rawDealDiscPct = parseNumber(getVal('dealerDiscountPercent'))
    if (rawDealDiscPrice !== null || rawDealDiscPct !== null) {
      try {
        const disc = computeDiscount(wholesalePrice, rawDealDiscPrice, rawDealDiscPct)
        dealerDiscountPrice = disc.discountPrice
        dealerDiscountPercent = disc.discountPercent
      } catch (err) {
        skippedRows.push({ row: rowIndex + 1, sku, reason: `Dealer discount validation failed: ${err.message}` })
        continue
      }
    }

    const rawCat = getVal('category')
    const normalizedCat = normalizeCategoryName(rawCat)
    let category = normalizedCat
    if (!category) {
      if (defaultCategory && defaultCategory !== 'all' && defaultCategory !== 'All Categories') {
        category = normalizeCategoryName(defaultCategory) || defaultCategory
      } else {
        category = 'Loose Fancy Diamonds'
      }
    }

    const rowId = `upl-${sku.toLowerCase().replace(/[^a-z0-9_-]/g, '-')}-${rowIndex}`
    validItems.push({
      id: rowId,
      sku,
      category,
      shape: shape.trim().split(/\s+/).map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' '),
      carat,
      color,
      clarity,
      cut,
      polish: getVal('polish') || 'Excellent',
      symmetry: getVal('symmetry') || 'Very Good',
      fluorescence: getVal('fluorescence') || 'None',
      lab: (getVal('lab') || 'IGI').toUpperCase(),
      certificateNumber: getVal('certificateNumber') || 'N/A',
      price,
      customerPrice: price,
      customerDiscountPrice,
      customerDiscountPercent,
      wholesalePrice,
      dealerPrice: wholesalePrice,
      dealerDiscountPrice,
      dealerDiscountPercent,
      measurements: getVal('measurements') || 'N/A',
      imageUrl: (() => {
        let rawImg = (getVal('imageUrl') || '').trim()
        const rawVid = (getVal('videoUrl') || '').trim()
        const clean = rawImg.split('?')[0].split('#')[0].toLowerCase()
        const isImage = clean.endsWith('.jpg') || clean.endsWith('.jpeg') || clean.endsWith('.png') || clean.endsWith('.webp') || rawImg.includes('V360Images.aspx')
        const isHtmlViewer = !isImage && (rawImg.toLowerCase().includes('.html') || rawImg.toLowerCase().includes('.htm'))
        if (isHtmlViewer && !rawVid) {
          return null
        }
        return rawImg || null
      })(),
      videoUrl: (() => {
        const rawImg = (getVal('imageUrl') || '').trim()
        let rawVid = (getVal('videoUrl') || '').trim()
        const clean = rawImg.split('?')[0].split('#')[0].toLowerCase()
        const isImage = clean.endsWith('.jpg') || clean.endsWith('.jpeg') || clean.endsWith('.png') || clean.endsWith('.webp') || rawImg.includes('V360Images.aspx')
        const isHtmlViewer = !isImage && (rawImg.toLowerCase().includes('.html') || rawImg.toLowerCase().includes('.htm'))
        if (!rawVid && isHtmlViewer) {
          rawVid = rawImg
        }
        return rawVid || null
      })(),
      status: 'published',
      source: 'excel_upload',
      updatedAt: new Date().toISOString(),
    })
  }

  return { items: validItems, skipped: skippedRows, totalProcessed: rows.length - 1 }
}

/**
 * Returns a downloadable CSV template with standard diamond columns, including Category.
 */
export function generateInventoryTemplate() {
  const headers = [
    'SKU',
    'Category',
    'Shape',
    'Carat',
    'Color',
    'Clarity',
    'Cut',
    'Polish',
    'Symmetry',
    'Fluorescence',
    'Lab',
    'Certificate Number',
    'Price (USD)',
    'Customer Discount Price',
    'Customer Discount %',
    'Wholesale Price (USD)',
    'Dealer Discount Price',
    'Dealer Discount %',
    'Measurements',
    'Image URL',
    'Video URL',
  ]
  const sample1 = [
    'HMD-001',
    'Loose Fancy Diamonds',
    'Round',
    '1.50',
    'E',
    'VVS2',
    'Ideal',
    'Excellent',
    'Excellent',
    'None',
    'IGI',
    'LG624918231',
    '1850',
    '1480',
    '20',
    '1350',
    '1080',
    '20',
    '7.35 x 7.39 x 4.52 mm',
    'https://example.com/images/hmd-001.jpg',
    'https://example.com/videos/hmd-001.mp4',
  ]
  const sample2 = [
    'HMD-002',
    'Certified Diamonds',
    'Oval',
    '2.01',
    'F',
    'VS1',
    'Excellent',
    'Excellent',
    'Very Good',
    'None',
    'IGI',
    'LG628104928',
    '2650',
    '',
    '',
    '1950',
    '',
    '',
    '10.12 x 7.15 x 4.48 mm',
    '',
    '',
  ]
  const sample3 = [
    'HMD-003',
    'Round Melee Diamonds',
    'Round',
    '0.05',
    'F-G',
    'VS-SI',
    'Very Good',
    'Very Good',
    'Good',
    'None',
    'None',
    'N/A',
    '45',
    '32',
    '',
    '',
    '',
    '',
    '2.4 mm',
    '',
    '',
  ]
  const sample4 = [
    'HMD-004',
    'Matched Pairs',
    'Pear',
    '1.00',
    'E',
    'VVS1',
    'Excellent',
    'Excellent',
    'Excellent',
    'None',
    'IGI',
    'LG629100122',
    '1400',
    '1050',
    '',
    '',
    '',
    '',
    '7.80 x 5.20 x 3.25 mm',
    '',
    '',
  ]
  const sample5 = [
    'HMD-005',
    'Solitaire Non-Certified Diamonds',
    'Cushion',
    '2.50',
    'Fancy Vivid Pink',
    'VVS2',
    'Excellent',
    'Excellent',
    'Excellent',
    'None',
    'None',
    'N/A',
    '3200',
    '2400',
    '8.10 x 7.95 x 5.10 mm',
    '',
    '',
  ]
  return [
    headers.join(','),
    sample1.join(','),
    sample2.join(','),
    sample3.join(','),
    sample4.join(','),
    sample5.join(','),
  ].join('\n')
}

/**
 * Normalizes a Flomiz Stock API product into Hey Man Diamond catalog schema.
 * 
 * Flomiz product schema (21 fixed fields + dynamic custom fields):
 * SerialNo, ProductName, SKU, CategoryName, Branch, Lab, ProductStatus,
 * Stock, CommittedStock, AvailableForSale, RapPrice, RapBack, RapBackValue,
 * PricePerCarat, TotalPrice, OPStock, QuantityIN, QuantityOUT, SOStock, POStock, lstImages,
 * Color, Clarity, Shape, Cut, CertificateNo, Measurement, Polish, Symmetry, Fluorescence...
 */
export function normalizeFlomizProduct(raw) {
  if (!raw || typeof raw !== 'object') return null

  const sku = String(raw.SKU || raw.ProductName || raw.SerialNo || '').trim()
  if (!sku) return null

  const shapeRaw = String(raw.Shape || 'Round').trim()
  const shape = shapeRaw.trim().split(/\s+/).map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ')

  const carat = parseFloat(raw.AvailableForSale ?? raw.Stock ?? 0)
  const wholesaleTotal = parseFloat(raw.TotalPrice) || (parseFloat(raw.PricePerCarat) * (carat || 1)) || 0
  const retailPrice = Math.round(wholesaleTotal * 1.30) // Standard 30% retail markup over wholesale partner cost

  // Inferred category mapping for Certified, Matched Pairs, Color Non-Cert, Melee & Loose Fancy
  const rawCat = String(raw.CategoryName || '').toLowerCase()
  const rawName = String(raw.ProductName || '').toLowerCase()
  const rawShape = shapeRaw.toLowerCase()
  const rawColor = String(raw.Color || '').toUpperCase()
  const rawLab = String(raw.Lab || '').toUpperCase().trim()

  let category = 'Certified Diamonds'
  if (rawCat.includes('pair') || rawName.includes('pair') || rawShape.includes('pair')) {
    category = 'Matched Pairs'
  } else if (
    ['FANCY', 'PINK', 'YELLOW', 'BLUE', 'GREEN', 'ORANGE', 'PURPLE', 'CHAMPAGNE'].some(c => rawColor.includes(c)) ||
    !rawLab || rawLab === 'NONE' || rawLab === 'N/A' || rawCat.includes('non cert') || rawCat.includes('color') || rawCat.includes('solitaire')
  ) {
    category = 'Solitaire Non-Certified Diamonds'
  } else if (rawCat.includes('melee') || rawName.includes('melee')) {
    category = 'Round Melee Diamonds'
  } else if (rawCat.includes('loose fancy') || (!rawShape.includes('round') && (!rawLab || rawLab === 'NONE'))) {
    category = 'Loose Fancy Diamonds'
  }

  // Extract primary image if available
  let imageUrl = null
  if (Array.isArray(raw.lstImages) && raw.lstImages.length > 0) {
    const firstImg = raw.lstImages[0]
    if (firstImg?.base64FileByte && firstImg.base64FileByte.length > 10) {
      imageUrl = `data:image/jpeg;base64,${firstImg.base64FileByte}`
    } else if (firstImg?.url || firstImg?.imageUrl) {
      imageUrl = firstImg.url || firstImg.imageUrl
    }
  }

  return {
    sku,
    category,
    shape,
    carat: isNaN(carat) ? 0 : carat,
    color: String(raw.Color || 'G').trim().toUpperCase(),
    clarity: String(raw.Clarity || 'VS1').trim().toUpperCase(),
    cut: String(raw.Cut || 'Excellent').trim(),
    polish: String(raw.Polish || 'Excellent').trim(),
    symmetry: String(raw.Symmetry || 'Very Good').trim(),
    fluorescence: String(raw.Fluorescence || 'None').trim(),
    lab: String(raw.Lab || 'IGI').trim().toUpperCase(),
    certificateNumber: String(raw.CertificateNo || raw.certificateNumber || 'N/A').trim(),
    price: retailPrice,
    customerPrice: retailPrice,
    wholesalePrice: Math.round(wholesaleTotal),
    dealerPrice: Math.round(wholesaleTotal),
    pricePerCarat: parseFloat(raw.PricePerCarat) || 0,
    measurements: String(raw.Measurement || raw.Measurements || 'N/A').trim(),
    imageUrl,
    videoUrl: raw.videoUrl || null,
    status: String(raw.ProductStatus || 'Available').toLowerCase(),
    productStatus: String(raw.ProductStatus || 'Available').toLowerCase(),
    availableForSale: raw.AvailableForSale !== undefined && raw.AvailableForSale !== null
      ? Number(raw.AvailableForSale)
      : (raw.Stock !== undefined && raw.Stock !== null ? Number(raw.Stock) : 1),
    source: 'flomiz_api',
    branch: raw.Branch || '',
    categoryName: raw.CategoryName || '',
    serialNo: raw.SerialNo || null,
    updatedAt: new Date().toISOString(),
  }
}

// In-memory cache for live Flomiz catalog to respect 300 req / 60s limit
let flomizCache = {
  items: [],
  timestamp: 0,
  pageContext: null,
  ttlMs: 15 * 60 * 1000, // 15 minute cache TTL
}

export function getFlomizCache() {
  return flomizCache
}

export function clearFlomizCache() {
  flomizCache = { items: [], timestamp: 0, pageContext: null, ttlMs: 15 * 60 * 1000 }
}

/**
 * Synchronizes inventory from Flomiz Stock API (Pull Method).
 * Endpoint: GET {baseUrl}/api/stock-api/products
 * Header: x-api-key: {apiKey}
 * When page and perPage are omitted/null, Flomiz returns the complete unpaginated snapshot.
 */
export async function syncFlomizCatalog(page = 1, perPage = 100, forceRefresh = false) {
  const apiKey = getFlomizApiKey()
  const baseUrl = getFlomizBaseUrl()

  if (!apiKey) return null

  const now = Date.now()
  if (!forceRefresh && flomizCache.items.length > 0 && (now - flomizCache.timestamp) < flomizCache.ttlMs) {
    return {
      items: flomizCache.items,
      cached: true,
      pageContext: flomizCache.pageContext,
      totalRecord: flomizCache.items.length,
    }
  }

  const queryParams = new URLSearchParams()
  if (page !== null && page !== undefined) queryParams.set('Page', String(page))
  if (perPage !== null && perPage !== undefined) queryParams.set('PerPage', String(perPage))

  const qs = queryParams.toString()
  const endpoint = qs ? `${baseUrl}/api/stock-api/products?${qs}` : `${baseUrl}/api/stock-api/products`

  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), 10000)

  try {
    const response = await fetch(endpoint, {
      method: 'GET',
      headers: {
        'x-api-key': apiKey,
        'Accept': 'application/json',
      },
      signal: controller.signal,
    })

    clearTimeout(timeoutId)

    if (response.status === 401) {
      console.warn('Flomiz API: 401 Authentication failed. Verify that server outbound IP is allowlisted with Flomiz administrator and API key is valid.')
      return null
    }

    if (response.status === 429) {
      console.warn('Flomiz API: 429 Rate limit or quota exceeded.')
      return flomizCache.items.length > 0 ? { items: flomizCache.items, cached: true } : null
    }

    if (!response.ok) {
      console.warn(`Flomiz API responded with status ${response.status}`)
      return null
    }

    const payload = await response.json()
    if (payload && payload.Code === 1 && Array.isArray(payload.lstProduct)) {
      const normalized = payload.lstProduct
        .map(normalizeFlomizProduct)
        .filter(Boolean)

      flomizCache = {
        items: normalized,
        timestamp: now,
        pageContext: payload.PageContext || null,
        ttlMs: 15 * 60 * 1000,
      }

      // Merge into local memory inventory without clobbering soft-deleted stones or locked price/status
      const skuMap = new Map(memoryInventory.map(item => [item.sku, item]))
      for (const item of normalized) {
        const existing = skuMap.get(item.sku)
        if (existing) {
          if (existing.deletedAt || existing.deleted_at) continue
          const isSoldOrUnavailable = item.productStatus !== 'available' || !(item.availableForSale > 0)
          skuMap.set(item.sku, {
            ...existing,
            category: item.category || existing.category,
            shape: item.shape,
            carat: item.carat,
            color: item.color,
            clarity: item.clarity,
            cut: item.cut,
            polish: item.polish,
            symmetry: item.symmetry,
            fluorescence: item.fluorescence,
            lab: item.lab,
            certificateNumber: item.certificateNumber,
            measurements: item.measurements,
            imageUrl: item.imageUrl || existing.imageUrl,
            videoUrl: item.videoUrl || existing.videoUrl,
            customerPrice: existing.priceLocked ? existing.customerPrice : item.customerPrice,
            price: existing.priceLocked ? existing.price : item.price,
            dealerPrice: existing.priceLocked ? existing.dealerPrice : item.dealerPrice,
            wholesalePrice: existing.priceLocked ? existing.wholesalePrice : item.wholesalePrice,
            status: isSoldOrUnavailable ? 'hidden' : (existing.statusLocked ? existing.status : item.status),
            updatedAt: item.updatedAt,
          })
        } else {
          skuMap.set(item.sku, item)
        }
      }
      memoryInventory = Array.from(skuMap.values())

      return {
        items: normalized,
        cached: false,
        pageContext: payload.PageContext,
        totalRecord: payload.PageContext?.TotalRecord || normalized.length,
      }
    } else {
      console.warn('Flomiz API response code was not 1:', payload?.Message)
      return null
    }
  } catch (err) {
    clearTimeout(timeoutId)
    console.warn('Flomiz API sync error:', err.message)
    return null
  }
}

/**
 * Filters inventory by 4Cs, price, shape, lab, and query.
 */
export function filterInventory(items, query = {}) {
  let filtered = [...items]

  if (query.shape) {
    const rawShapes = query.shape.split(',').map(s => s.trim().toLowerCase())
    const normShapes = rawShapes.map(s => s.replace(/[\s-_]/g, ''))
    filtered = filtered.filter(item => {
      const is = item.shape.toLowerCase()
      const normIs = is.replace(/[\s-_]/g, '')
      return rawShapes.includes(is) || normShapes.some(s => s === normIs || normIs.includes(s) || s.includes(normIs))
    })
  }
  if (query.minCarat) {
    const min = parseFloat(query.minCarat)
    if (!isNaN(min)) filtered = filtered.filter(item => item.carat >= min)
  }
  if (query.maxCarat) {
    const max = parseFloat(query.maxCarat)
    if (!isNaN(max)) filtered = filtered.filter(item => item.carat <= max)
  }
  if (query.color) {
    const colors = query.color.split(',').map(c => c.trim().toUpperCase())
    filtered = filtered.filter(item => colors.includes(item.color.toUpperCase()))
  }
  if (query.clarity) {
    const clarities = query.clarity.split(',').map(c => c.trim().toUpperCase())
    filtered = filtered.filter(item => clarities.includes(item.clarity.toUpperCase()))
  }
  if (query.cut) {
    const cuts = query.cut.split(',').map(c => c.trim().toLowerCase())
    filtered = filtered.filter(item => cuts.includes(item.cut.toLowerCase()))
  }
  if (query.lab) {
    const labs = query.lab.split(',').map(l => l.trim().toUpperCase())
    filtered = filtered.filter(item => labs.includes(item.lab.toUpperCase()))
  }
  if (query.minPrice) {
    const min = parseFloat(query.minPrice)
    if (!isNaN(min)) filtered = filtered.filter(item => item.price >= min)
  }
  if (query.maxPrice) {
    const max = parseFloat(query.maxPrice)
    if (!isNaN(max)) filtered = filtered.filter(item => item.price <= max)
  }
  if (query.q) {
    const search = query.q.toLowerCase()
    filtered = filtered.filter(item =>
      item.sku.toLowerCase().includes(search) ||
      item.certificateNumber.toLowerCase().includes(search) ||
      item.shape.toLowerCase().includes(search)
    )
  }

  return filtered
}

// ── HTTP Handlers ──────────────────────────────────────────────────────────

export async function handleGetCatalog(req, res, url, user = null) {
  try {
    const isConfigured = isFlomizConfigured()
    if (url.pathname === '/api/catalog' && !isConfigured) {
      return json(res, 503, { error: 'Diamond inventory is not connected yet.' })
    }

    const hasPaging = url.searchParams.has('page') || url.searchParams.has('perPage')
    const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10))
    const perPage = url.searchParams.has('perPage')
      ? Math.max(1, parseInt(url.searchParams.get('perPage'), 10))
      : 24
    const categoryParam = url.searchParams.get('category')

    let activeItems = []
    let source = 'diamonds_inventory'
    let isCached = false

    // 1. Fetch published diamonds from database if Supabase is connected
    if (supabaseReady()) {
      try {
        let dbQuery = 'diamonds_inventory?select=*&status=eq.published&deleted_at=is.null&order=created_at.desc&limit=10000'
        if (categoryParam && categoryParam !== 'all') {
          if (categoryParam === 'Solitaire Non-Certified Diamonds' || categoryParam === 'Color Non-Certified Diamonds') {
            dbQuery += `&or=(category.eq.${encodeURIComponent('Solitaire Non-Certified Diamonds')},category.eq.${encodeURIComponent('Color Non-Certified Diamonds')})`
          } else if (categoryParam === 'Matched Pairs' || categoryParam === 'Match Pairs') {
            dbQuery += `&or=(category.eq.${encodeURIComponent('Matched Pairs')},category.eq.${encodeURIComponent('Match Pairs')})`
          } else {
            dbQuery += `&category=eq.${encodeURIComponent(categoryParam)}`
          }
        }
        const rows = await db(dbQuery)
        if (Array.isArray(rows) && rows.length > 0) {
          activeItems = rows.map(r => {
            const customerListPrice = parseFloat(r.customer_price) || 0
            const customerDiscPrice = r.customer_discount_price != null ? parseFloat(r.customer_discount_price) : null
            const customerDiscPct = r.customer_discount_percent != null ? parseFloat(r.customer_discount_percent) : null
            const customerEffectivePrice = customerDiscPrice != null ? customerDiscPrice : customerListPrice

            const dealerListPrice = parseFloat(r.dealer_price) || 0
            const dealerDiscPrice = r.dealer_discount_price != null ? parseFloat(r.dealer_discount_price) : null
            const dealerDiscPct = r.dealer_discount_percent != null ? parseFloat(r.dealer_discount_percent) : null
            const dealerEffectivePrice = dealerDiscPrice != null ? dealerDiscPrice : dealerListPrice

            return {
              id: r.id,
              sku: r.sku,
              category: r.category === 'Color Non-Certified Diamonds'
                ? 'Solitaire Non-Certified Diamonds'
                : (r.category === 'Match Pairs' ? 'Matched Pairs' : (r.category || 'Certified Diamonds')),
              shape: r.shape,
              carat: parseFloat(r.carat) || 0,
              color: r.color,
              clarity: r.clarity,
              cut: r.cut,
              polish: r.polish,
              symmetry: r.symmetry,
              fluorescence: r.fluorescence,
              lab: r.lab,
              certificateNumber: r.certificate_number,
              customerPrice: customerListPrice,
              customerDiscountPrice: customerDiscPrice,
              customerDiscountPercent: customerDiscPct,
              customerEffectivePrice,
              dealerPrice: dealerListPrice,
              dealerDiscountPrice: dealerDiscPrice,
              dealerDiscountPercent: dealerDiscPct,
              dealerEffectivePrice,
              measurements: r.measurements,
              imageUrl: r.image_url,
              videoUrl: r.video_url,
              status: r.status,
              source: r.source,
              updatedAt: r.updated_at,
            }
          })
        }
      } catch (dbErr) {
        console.warn('DB diamonds fetch fallback to memory:', dbErr.message)
      }
    }

    // 2. Fallback to memory inventory if DB returned 0 items
    if (activeItems.length === 0) {
      activeItems = memoryInventory
        .filter(item => (item.status === 'published' || item.status === 'available') && !item.deletedAt && !item.deleted_at)
        .map(item => {
          const customerListPrice = parseFloat(item.customerPrice ?? item.price) || 0
          const customerDiscPrice = item.customerDiscountPrice != null ? parseFloat(item.customerDiscountPrice) : null
          const customerDiscPct = item.customerDiscountPercent != null ? parseFloat(item.customerDiscountPercent) : null
          const customerEffectivePrice = customerDiscPrice != null ? customerDiscPrice : customerListPrice

          const dealerListPrice = parseFloat(item.dealerPrice ?? item.wholesalePrice) || 0
          const dealerDiscPrice = item.dealerDiscountPrice != null ? parseFloat(item.dealerDiscountPrice) : null
          const dealerDiscPct = item.dealerDiscountPercent != null ? parseFloat(item.dealerDiscountPercent) : null
          const dealerEffectivePrice = dealerDiscPrice != null ? dealerDiscPrice : dealerListPrice

          return {
            ...item,
            customerPrice: customerListPrice,
            customerDiscountPrice: customerDiscPrice,
            customerDiscountPercent: customerDiscPct,
            customerEffectivePrice,
            dealerPrice: dealerListPrice,
            dealerDiscountPrice: dealerDiscPrice,
            dealerDiscountPercent: dealerDiscPct,
            dealerEffectivePrice,
          }
        })
      if (categoryParam && categoryParam !== 'all') {
        const isNonCert = categoryParam === 'Solitaire Non-Certified Diamonds' || categoryParam === 'Color Non-Certified Diamonds'
        const isMatchedPairs = categoryParam === 'Matched Pairs' || categoryParam === 'Match Pairs'
        activeItems = activeItems.filter(item => {
          const cat = item.category || 'Certified Diamonds'
          if (isNonCert) {
            return cat === 'Solitaire Non-Certified Diamonds' || cat === 'Color Non-Certified Diamonds'
          }
          if (isMatchedPairs) {
            return cat === 'Matched Pairs' || cat === 'Match Pairs'
          }
          return cat.toLowerCase() === categoryParam.toLowerCase()
        })
      }
      source = 'inventory_catalog'
    }

    // 3. Filter inventory according to 4Cs, search, and query params
    const queryParams = Object.fromEntries(url.searchParams.entries())
    const filtered = filterInventory(activeItems, queryParams)

    // 4. Resolve user dealer status
    let isApprovedDealer = false
    let isDealerPending = false

    if (user) {
      let accountType = user.account_type || user.user_metadata?.account_type || 'customer'
      let dealerStatus = user.dealer_status || user.user_metadata?.dealer_status || 'not_applied'

      if (user.id && supabaseReady()) {
        try {
          const profileRows = await db(`profiles?id=eq.${encodeURIComponent(user.id)}&select=account_type,dealer_status`)
          if (Array.isArray(profileRows) && profileRows.length > 0) {
            accountType = profileRows[0].account_type || accountType
            dealerStatus = profileRows[0].dealer_status || dealerStatus
          }
        } catch {
          // ignore
        }
      }

      isApprovedDealer = accountType === 'dealer' && dealerStatus === 'approved'
      isDealerPending = accountType === 'dealer' && dealerStatus !== 'approved'
    }

    // 5. Strictly isolate retail and dealer pricing per audience
    const sanitized = filtered.map(item => {
      const copy = { ...item }
      if (isApprovedDealer) {
        // Approved Dealer View: dealer list price, discount price, discount percent
        copy.price = copy.dealerEffectivePrice
        copy.listPrice = copy.dealerPrice
        copy.discountPrice = copy.dealerDiscountPrice
        copy.discountPercent = copy.dealerDiscountPercent
        copy.wholesalePrice = copy.dealerPrice
        copy.dealerPrice = copy.dealerPrice
        copy.dealerDiscountPrice = copy.dealerDiscountPrice
        copy.dealerDiscountPercent = copy.dealerDiscountPercent

        // Strictly purge retail customer prices & discounts
        delete copy.customerPrice
        delete copy.customer_price
        delete copy.customerDiscountPrice
        delete copy.customer_discount_price
        delete copy.customerDiscountPercent
        delete copy.customer_discount_percent
        delete copy.customerEffectivePrice
        delete copy.dealerEffectivePrice
      } else {
        // Retail Customer & Anonymous Visitor View: customer list price, discount price, discount percent
        copy.price = copy.customerEffectivePrice
        copy.listPrice = copy.customerPrice
        copy.discountPrice = copy.customerDiscountPrice
        copy.discountPercent = copy.customerDiscountPercent
        copy.customerPrice = copy.customerPrice
        copy.customerDiscountPrice = copy.customerDiscountPrice
        copy.customerDiscountPercent = copy.customerDiscountPercent

        // Strictly purge wholesale dealer prices & discounts
        delete copy.wholesalePrice
        delete copy.dealerPrice
        delete copy.dealer_price
        delete copy.dealerDiscountPrice
        delete copy.dealer_discount_price
        delete copy.dealerDiscountPercent
        delete copy.dealer_discount_percent
        delete copy.customerEffectivePrice
        delete copy.dealerEffectivePrice
      }
      return copy
    })

    const itemsToReturn = hasPaging
      ? sanitized.slice((page - 1) * perPage, (page - 1) * perPage + perPage)
      : sanitized

    return json(res, 200, {
      items: itemsToReturn,
      source,
      cached: isCached,
      page,
      perPage: hasPaging ? perPage : sanitized.length,
      totalRecords: filtered.length,
      totalPages: hasPaging ? Math.ceil(filtered.length / perPage) : 1,
      isDealerPricing: isApprovedDealer,
      dealerPendingApproval: isDealerPending,
    })
  } catch (error) {
    console.error('Catalog fetch error:', error)
    return json(res, 500, { error: 'Unable to load diamond catalog.' })
  }
}

export function handleFlomizStatus(req, res) {
  const apiKey = getFlomizApiKey()
  const baseUrl = getFlomizBaseUrl()
  const isConfigured = isFlomizConfigured()

  return json(res, 200, {
    configured: isConfigured,
    baseUrl,
    keyConfigured: Boolean(apiKey),
    cachedItems: flomizCache.items.length,
    lastSync: flomizCache.timestamp ? new Date(flomizCache.timestamp).toISOString() : null,
    status: isConfigured ? 'Ready to sync' : 'API key missing',
  })
}

export async function handleUploadInventory(req, res, admin) {
  try {
    if (!admin) {
      return json(res, 401, { error: 'Admin authentication required.' })
    }

    const input = await bodyJson(req, 50 * 1024 * 1024)
    const content = input.content || input.fileContent || input.csv
    const rawMode = String(input.mode || '').toLowerCase().trim()
    const mode = rawMode === 'skip_duplicate' || rawMode === 'skip_duplicates' || rawMode === 'skip'
      ? 'skip_duplicate'
      : (rawMode === 'replace' ? 'replace' : 'overwrite')

    if (!content || typeof content !== 'string' || content.trim().length === 0) {
      return json(res, 400, { error: 'Spreadsheet content (CSV or TSV string) is required.' })
    }

    const defaultCat = input.defaultCategory || 'all'
    const result = parseDiamondSpreadsheet(content, defaultCat)

    // Retrieve all soft-deleted SKUs to strictly prevent accidental resurrection
    const deletedSkus = new Set()
    for (const mem of memoryInventory) {
      if (mem.deletedAt || mem.deleted_at) {
        deletedSkus.add(mem.sku)
      }
    }
    if (supabaseReady()) {
      try {
        const delRows = await db('diamonds_inventory?deleted_at=not.is.null&select=sku')
        if (Array.isArray(delRows)) {
          for (const r of delRows) if (r.sku) deletedSkus.add(r.sku)
        }
      } catch {
        // ignore
      }
    }

    let skippedDeletedCount = 0
    const nonDeletedItems = []
    for (const item of result.items) {
      if (deletedSkus.has(item.sku)) {
        skippedDeletedCount++
        result.skipped.push({ row: 0, sku: item.sku, reason: 'SKU is soft-deleted and cannot be resurrected by upload.' })
      } else {
        nonDeletedItems.push(item)
      }
    }
    result.items = nonDeletedItems

    if (result.items.length === 0) {
      return json(res, 400, {
        error: skippedDeletedCount > 0
          ? `All ${skippedDeletedCount} diamond(s) in this upload are soft-deleted and were skipped.`
          : 'No valid diamond rows found in the uploaded file.',
        skipped: result.skipped,
        skippedDeletedCount,
      })
    }

    let newItems = []
    const skippedDuplicates = []
    let overwrittenCount = 0
    let newCount = 0

    if (mode === 'skip_duplicate') {
      const existingSkuSet = new Set(memoryInventory.map(item => item.sku))
      if (supabaseReady()) {
        try {
          const existingDbRows = await db('diamonds_inventory?select=sku')
          if (Array.isArray(existingDbRows)) {
            for (const r of existingDbRows) if (r.sku) existingSkuSet.add(r.sku)
          }
        } catch {
          // ignore
        }
      }

      for (const item of result.items) {
        if (existingSkuSet.has(item.sku)) {
          skippedDuplicates.push(item.sku)
          result.skipped.push({ row: 0, sku: item.sku, reason: 'Duplicate SKU skipped (existing inventory preserved).' })
        } else {
          newItems.push(item)
          existingSkuSet.add(item.sku)
        }
      }

      memoryInventory = [...memoryInventory, ...newItems]
      saveLocalInventory(memoryInventory)
    } else if (mode === 'replace') {
      memoryInventory = result.items
      newItems = result.items
    } else {
      // Overwrite mode:
      // If defaultCat === 'all', all old active inventory across all categories is deleted and replaced solely by the uploaded excel.
      // If defaultCat !== 'all', only old active inventory in that specific category is deleted and replaced.
      const existingSkuMap = new Map(memoryInventory.map(item => [item.sku, item]))
      for (const item of result.items) {
        const existing = existingSkuMap.get(item.sku)
        if (existing) {
          overwrittenCount++
          if (item.customerDiscountPrice === null && item.customerDiscountPercent === null) {
            item.customerDiscountPrice = existing.customerDiscountPrice ?? null
            item.customerDiscountPercent = existing.customerDiscountPercent ?? null
          }
          if (item.dealerDiscountPrice === null && item.dealerDiscountPercent === null) {
            item.dealerDiscountPrice = existing.dealerDiscountPrice ?? null
            item.dealerDiscountPercent = existing.dealerDiscountPercent ?? null
          }
        } else {
          newCount++
        }
      }

      const softDeletedItems = memoryInventory.filter(item => Boolean(item.deletedAt || item.deleted_at))
      if (defaultCat === 'all') {
        // Delete all old active inventory across all categories; only show uploaded inventory
        memoryInventory = [...softDeletedItems, ...result.items]
      } else {
        // Delete old inventory in the selected category only; keep other categories
        const otherCategories = memoryInventory.filter(item =>
          item.category !== defaultCat && !item.deletedAt && !item.deleted_at
        )
        memoryInventory = [...softDeletedItems, ...otherCategories, ...result.items]
      }
      newItems = result.items
    }

    saveLocalInventory(memoryInventory)

    // Attempt persistence to Supabase if database is available
    let dbPersisted = false
    const itemsToPersist = mode === 'skip_duplicate' ? newItems : result.items

    if (supabaseReady() && itemsToPersist.length > 0) {
      try {
        if (mode === 'overwrite') {
          if (defaultCat === 'all') {
            await db('diamonds_inventory?deleted_at=is.null', { method: 'DELETE' })
          } else {
            await db(`diamonds_inventory?category=eq.${encodeURIComponent(defaultCat)}&deleted_at=is.null`, { method: 'DELETE' })
          }
        }

        const dbRows = itemsToPersist.map(item => ({
          sku: item.sku,
          category: item.category || (defaultCat !== 'all' ? defaultCat : 'Loose Fancy Diamonds'),
          shape: item.shape,
          carat: item.carat,
          color: item.color,
          clarity: item.clarity,
          cut: item.cut,
          polish: item.polish,
          symmetry: item.symmetry,
          fluorescence: item.fluorescence,
          lab: item.lab,
          certificate_number: item.certificateNumber || 'N/A',
          customer_price: item.price || 0,
          customer_discount_price: item.customerDiscountPrice || null,
          customer_discount_percent: item.customerDiscountPercent || null,
          dealer_price: item.wholesalePrice || 0,
          dealer_discount_price: item.dealerDiscountPrice || null,
          dealer_discount_percent: item.dealerDiscountPercent || null,
          measurements: item.measurements || 'N/A',
          image_url: item.imageUrl || null,
          video_url: item.videoUrl || null,
          status: 'published',
          source: 'excel_upload',
          updated_at: new Date().toISOString(),
        }))

        // Chunk into batches of 200 to ensure seamless persistence for 1000+ items without database timeouts
        const BATCH_SIZE = 200
        const preferHeader = mode === 'skip_duplicate'
          ? 'resolution=ignore-duplicates'
          : 'resolution=merge-duplicates'

        for (let i = 0; i < dbRows.length; i += BATCH_SIZE) {
          const chunk = dbRows.slice(i, i + BATCH_SIZE)
          await db('diamonds_inventory?on_conflict=sku', {
            method: 'POST',
            headers: { Prefer: preferHeader },
            body: JSON.stringify(chunk),
          })
        }
        dbPersisted = true
      } catch (dbErr) {
        console.warn('Note: Diamonds table sync to Supabase skipped:', dbErr.message)
      }
    } else if (mode === 'skip_duplicate' && itemsToPersist.length === 0) {
      dbPersisted = true
    }

    let responseMsg = ''
    if (mode === 'skip_duplicate') {
      responseMsg = `Successfully imported ${newItems.length} diamonds (${skippedDuplicates.length} duplicates skipped). Total active stock: ${memoryInventory.filter(i => !i.deletedAt && !i.deleted_at).length}.`
    } else if (mode === 'replace' || (mode === 'overwrite' && defaultCat === 'all')) {
      responseMsg = `Successfully replaced catalog with ${result.items.length} diamonds. Previous inventory cleared. Total active stock: ${memoryInventory.filter(i => !i.deletedAt && !i.deleted_at).length}.`
    } else {
      responseMsg = `Successfully processed ${result.items.length} diamonds (${newCount} new, ${overwrittenCount} overwritten). Total active stock: ${memoryInventory.filter(i => !i.deletedAt && !i.deleted_at).length}.`
    }

    return json(res, 200, {
      success: true,
      mode,
      importedCount: mode === 'skip_duplicate' ? newItems.length : result.items.length,
      overwrittenCount,
      newCount,
      skippedDuplicatesCount: skippedDuplicates.length,
      skippedCount: result.skipped.length,
      totalCatalogCount: memoryInventory.length,
      dbPersisted,
      message: responseMsg,
      skipped: result.skipped.slice(0, 10), // Return first 10 skipped warnings if any
    })
  } catch (error) {
    console.error('Inventory upload failed:', error)
    return json(res, 400, { error: error.message || 'Failed to parse and upload inventory file.' })
  }
}

export function handleDownloadTemplate(req, res) {
  const csv = generateInventoryTemplate()
  res.writeHead(200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': 'attachment; filename="heyman_diamond_inventory_template.csv"',
    'Cache-Control': 'no-cache',
  })
  res.end(csv)
}

/**
 * ── Admin Diamonds Inventory & Price Management Handlers ──────────────────
 */

async function dbQueryWithExactCount(pathWithQuery) {
  const baseUrl = getSupabaseUrl()
  const key = getSupabaseServiceRoleKey()
  const response = await fetch(`${baseUrl}/rest/v1/${pathWithQuery}`, {
    method: 'GET',
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      Prefer: 'count=exact',
    },
  })
  const text = await response.text()
  if (!response.ok) {
    throw new Error(`Database request failed (${response.status}): ${text.slice(0, 300)}`)
  }
  const rows = text ? JSON.parse(text) : []
  const contentRange = response.headers.get('content-range') || ''
  const match = /\/(\d+)$/.exec(contentRange)
  const totalCount = match ? Number(match[1]) : (Array.isArray(rows) ? rows.length : 0)
  return { rows, totalCount }
}

let hasDbLockColumnsCache = null
let hasDbLockColumnsCheckedAt = 0

export async function checkDbHasLockColumns() {
  const now = Date.now()
  if (hasDbLockColumnsCache === true) return true
  if (hasDbLockColumnsCache === false && now - hasDbLockColumnsCheckedAt < 30000) {
    return false
  }
  if (!supabaseReady()) {
    hasDbLockColumnsCache = false
    hasDbLockColumnsCheckedAt = now
    return false
  }
  try {
    const test = await db('diamonds_inventory?select=price_locked&limit=1')
    hasDbLockColumnsCache = Array.isArray(test)
    hasDbLockColumnsCheckedAt = now
    return hasDbLockColumnsCache
  } catch {
    hasDbLockColumnsCache = false
    hasDbLockColumnsCheckedAt = now
    return false
  }
}

function buildAdminFilterQuery({ status, category, search }) {
  let query = 'diamonds_inventory?select=*&order=created_at.desc'
  if (status === 'deleted') {
    query += '&deleted_at=not.is.null'
  } else {
    query += '&deleted_at=is.null'
    if (status && status !== 'all') {
      query += `&status=eq.${encodeURIComponent(status)}`
    }
  }
  if (category && category !== 'all') {
    query += `&category=eq.${encodeURIComponent(category)}`
  }
  if (search) {
    const cleanSearch = String(search).trim().replace(/[(),*]/g, ' ')
    if (cleanSearch) {
      const pattern = encodeURIComponent(`*${cleanSearch}*`)
      query += `&or=(sku.ilike.${pattern},certificate_number.ilike.${pattern},shape.ilike.${pattern},category.ilike.${pattern})`
    }
  }
  return query
}

function formatAdminDiamondRow(r) {
  const customerListPrice = parseFloat(r.customer_price ?? r.customerPrice ?? r.price) || 0
  const customerDiscPrice = (r.customer_discount_price ?? r.customerDiscountPrice) != null
    ? parseFloat(r.customer_discount_price ?? r.customerDiscountPrice)
    : null
  const customerDiscPct = (r.customer_discount_percent ?? r.customerDiscountPercent) != null
    ? parseFloat(r.customer_discount_percent ?? r.customerDiscountPercent)
    : null
  const customerEffectivePrice = customerDiscPrice != null ? customerDiscPrice : customerListPrice

  const dealerListPrice = parseFloat(r.dealer_price ?? r.dealerPrice ?? r.wholesalePrice) || 0
  const dealerDiscPrice = (r.dealer_discount_price ?? r.dealerDiscountPrice) != null
    ? parseFloat(r.dealer_discount_price ?? r.dealerDiscountPrice)
    : null
  const dealerDiscPct = (r.dealer_discount_percent ?? r.dealerDiscountPercent) != null
    ? parseFloat(r.dealer_discount_percent ?? r.dealerDiscountPercent)
    : null
  const dealerEffectivePrice = dealerDiscPrice != null ? dealerDiscPrice : dealerListPrice

  return {
    id: r.id,
    sku: r.sku,
    category: r.category || 'Certified Diamonds',
    shape: r.shape,
    carat: parseFloat(r.carat) || 0,
    color: r.color,
    clarity: r.clarity,
    cut: r.cut,
    polish: r.polish,
    symmetry: r.symmetry,
    fluorescence: r.fluorescence,
    lab: r.lab,
    certificateNumber: r.certificate_number ?? r.certificateNumber,
    customerPrice: customerListPrice,
    customerDiscountPrice: customerDiscPrice,
    customerDiscountPercent: customerDiscPct,
    customerEffectivePrice,
    dealerPrice: dealerListPrice,
    dealerDiscountPrice: dealerDiscPrice,
    dealerDiscountPercent: dealerDiscPct,
    dealerEffectivePrice,
    price: customerListPrice,
    wholesalePrice: dealerListPrice,
    measurements: r.measurements,
    imageUrl: r.image_url ?? r.imageUrl ?? null,
    videoUrl: r.video_url ?? r.videoUrl ?? null,
    status: r.status || 'published',
    source: r.source || 'excel_upload',
    priceLocked: Boolean(r.price_locked ?? r.priceLocked),
    statusLocked: Boolean(r.status_locked ?? r.statusLocked),
    deletedAt: r.deleted_at || r.deletedAt || null,
    updatedAt: r.updated_at || r.updatedAt || null,
    createdAt: r.created_at || r.createdAt || null,
  }
}

export async function handleGetAdminDiamonds(req, res, admin, url) {
  if (!admin) return json(res, 401, { error: 'Admin authorization required.' })

  const parsedUrl = url || new URL(req?.url || '/api/admin/diamonds', 'http://localhost')
  const category = parsedUrl.searchParams.get('category') || 'all'
  const status = parsedUrl.searchParams.get('status') || 'all'
  const search = parsedUrl.searchParams.get('search') || parsedUrl.searchParams.get('q') || ''

  const hasPaging = parsedUrl.searchParams.has('page') || parsedUrl.searchParams.has('perPage')
  const page = Math.max(1, parseInt(parsedUrl.searchParams.get('page') || '1', 10) || 1)
  const perPage = Math.min(250, Math.max(1, parseInt(parsedUrl.searchParams.get('perPage') || '25', 10) || 25))

  let items = []
  let totalCount = 0
  let loadedFromDb = false

  if (supabaseReady()) {
    try {
      let query = buildAdminFilterQuery({ status, category, search })
      if (hasPaging) {
        const offset = (page - 1) * perPage
        query += `&limit=${perPage}&offset=${offset}`
      } else {
        query += `&limit=${MAX_BULK_BATCH_ROWS}`
      }
      const result = await dbQueryWithExactCount(query)
      if (Array.isArray(result.rows)) {
        loadedFromDb = true
        items = result.rows.map(formatAdminDiamondRow)
        totalCount = result.totalCount
      }
    } catch (err) {
      console.warn('Failed to load admin diamonds from DB:', err.message)
    }
  }

  // Fallback to memoryInventory if DB is not connected or errored
  if (!loadedFromDb && memoryInventory.length > 0) {
    let memSource = memoryInventory
    if (status === 'deleted') {
      memSource = memSource.filter(item => Boolean(item.deletedAt || item.deleted_at))
    } else {
      memSource = memSource.filter(item => !item.deletedAt && !item.deleted_at)
      if (status && status !== 'all') {
        memSource = memSource.filter(item => item.status === status)
      }
    }
    if (category && category !== 'all') {
      memSource = memSource.filter(item => (item.category || 'Certified Diamonds') === category)
    }
    if (search) {
      const s = search.toLowerCase()
      memSource = memSource.filter(i =>
        i.sku?.toLowerCase().includes(s) ||
        (i.certificateNumber || i.certificate_number)?.toLowerCase().includes(s) ||
        i.shape?.toLowerCase().includes(s) ||
        i.category?.toLowerCase().includes(s)
      )
    }

    totalCount = memSource.length
    const sliced = hasPaging
      ? memSource.slice((page - 1) * perPage, page * perPage)
      : memSource
    items = sliced.map(formatAdminDiamondRow)
  }

  // Guarantee every diamond returned from admin diamonds API has a strictly non-null, unique id
  const seenIds = new Set()
  items = items.map((item, index) => {
    let id = item.id ? String(item.id).trim() : ''
    if (!id) {
      id = item.sku ? `dia-${String(item.sku).toLowerCase().replace(/[^a-z0-9_-]/g, '-')}` : `dia-${Date.now()}-${index}`
    }
    if (seenIds.has(id)) {
      id = `${id}-${index}`
    }
    seenIds.add(id)
    return {
      ...item,
      id,
    }
  })

  const allDiamonds = memoryInventory
  const counts = {
    total: allDiamonds.filter(i => !i.deletedAt && !i.deleted_at).length,
    pendingReview: allDiamonds.filter(i => i.status === 'pending_review' && !i.deletedAt && !i.deleted_at).length,
    published: allDiamonds.filter(i => i.status === 'published' && !i.deletedAt && !i.deleted_at).length,
    hidden: allDiamonds.filter(i => i.status === 'hidden' && !i.deletedAt && !i.deleted_at).length,
    deleted: allDiamonds.filter(i => Boolean(i.deletedAt || i.deleted_at)).length,
  }

  return json(res, 200, {
    items,
    totalCount,
    page: hasPaging ? page : 1,
    perPage: hasPaging ? perPage : items.length || 25,
    totalPages: hasPaging ? Math.max(1, Math.ceil(totalCount / perPage)) : 1,
    counts,
  })
}

export function hasBulkPricePrivilege(admin) {
  return admin?.role === 'super_admin' || admin?.role === 'admin'
}

export async function handleUpdateAdminDiamond(req, res, admin, diamondId) {
  if (!admin) return json(res, 401, { error: 'Admin authorization required.' })
  if (admin.permissions && admin.permissions.can_manage_inventory === false) {
    return json(res, 403, { error: 'Inventory management permission required.' })
  }
  const cleanId = String(diamondId || '').trim()
  if (!cleanId || !/^[a-zA-Z0-9_-]+$/.test(cleanId)) {
    return json(res, 400, { error: 'Invalid diamond identifier.' })
  }
  const safeId = encodeURIComponent(cleanId)
  const input = await bodyJson(req)

  if (input.unlockPricing === true && !hasBulkPricePrivilege(admin)) {
    return json(res, 403, { error: 'Only Super Admin and Admin roles can resume Flomiz pricing.' })
  }

  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanId)
  const filterQuery = isUuid ? `id=eq.${safeId}` : `sku=eq.${safeId}`

  // Find existing diamond record to get baseline prices and capture before/after audit data
  let existing = null
  if (supabaseReady()) {
    try {
      const rows = await db(`diamonds_inventory?${filterQuery}&limit=1`)
      if (Array.isArray(rows) && rows.length > 0) existing = rows[0]
    } catch {
      // ignore
    }
  }
  if (!existing) {
    existing = memoryInventory.find(i => i.id === cleanId || i.sku === cleanId)
  }

  if (!existing) {
    return json(res, 404, { error: 'Diamond item not found.' })
  }

  let pricingUpdates = {}
  if (input.unlockPricing !== true) {
    try {
      pricingUpdates = processDiamondPricingUpdates(existing, input)
    } catch (err) {
      return json(res, 400, { error: err.message })
    }
  }

  const nowIso = new Date().toISOString()
  const updates = {
    ...pricingUpdates,
    updated_at: nowIso,
  }

  if (input.unlockPricing === true) {
    updates.price_locked = false
    updates.status_locked = false
  } else {
    const oldCustPrice = Number(existing.customer_price ?? existing.customerPrice ?? existing.price ?? 0)
    const oldDealerPrice = Number(existing.dealer_price ?? existing.dealerPrice ?? existing.wholesalePrice ?? 0)
    const oldCustDisc = existing.customer_discount_price ?? existing.customerDiscountPrice ?? null
    const oldDealerDisc = existing.dealer_discount_price ?? existing.dealerDiscountPrice ?? null
    const priceChanged =
      (updates.customer_price !== undefined && updates.customer_price !== oldCustPrice) ||
      (updates.dealer_price !== undefined && updates.dealer_price !== oldDealerPrice) ||
      (updates.customer_discount_price !== undefined && updates.customer_discount_price !== (oldCustDisc != null ? Number(oldCustDisc) : null)) ||
      (updates.dealer_discount_price !== undefined && updates.dealer_discount_price !== (oldDealerDisc != null ? Number(oldDealerDisc) : null))

    if (priceChanged || input.lockPrice === true) {
      updates.price_locked = true
    }
    if (input.category !== undefined) updates.category = String(input.category).trim()
    if (input.status !== undefined) {
      updates.status = input.status
      if (input.status !== existing.status) {
        updates.status_locked = true
      }
    }
  }

  if (supabaseReady()) {
    const hasLocks = await checkDbHasLockColumns()
    const dbPatch = { ...updates }
    if (!hasLocks) {
      delete dbPatch.price_locked
      delete dbPatch.status_locked
    }
    try {
      await db(`diamonds_inventory?id=eq.${safeId}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(dbPatch),
      })
    } catch (err) {
      try {
        await db(`diamonds_inventory?sku=eq.${safeId}`, {
          method: 'PATCH',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify(dbPatch),
        })
      } catch (e) {
        console.warn('DB update diamond failed:', e.message)
      }
    }
  }

  // Update in memoryInventory
  const memItem = memoryInventory.find(i => i.id === cleanId || i.sku === cleanId)
  if (memItem) {
    if (updates.category) memItem.category = updates.category
    if (updates.status) memItem.status = updates.status
    if (updates.price_locked !== undefined) {
      memItem.priceLocked = updates.price_locked
      memItem.price_locked = updates.price_locked
    }
    if (updates.status_locked !== undefined) {
      memItem.statusLocked = updates.status_locked
      memItem.status_locked = updates.status_locked
    }
    if (updates.customer_price !== undefined) {
      memItem.customerPrice = updates.customer_price
      memItem.price = updates.customer_price
    }
    if (updates.customer_discount_price !== undefined) {
      memItem.customerDiscountPrice = updates.customer_discount_price
    }
    if (updates.customer_discount_percent !== undefined) {
      memItem.customerDiscountPercent = updates.customer_discount_percent
    }
    if (updates.dealer_price !== undefined) {
      memItem.dealerPrice = updates.dealer_price
      memItem.wholesalePrice = updates.dealer_price
    }
    if (updates.dealer_discount_price !== undefined) {
      memItem.dealerDiscountPrice = updates.dealer_discount_price
    }
    if (updates.dealer_discount_percent !== undefined) {
      memItem.dealerDiscountPercent = updates.dealer_discount_percent
    }
    memItem.updatedAt = nowIso
    memItem.updated_at = nowIso
    saveLocalInventory(memoryInventory)
  }

  // Audit log price & inventory update
  if (supabaseReady()) {
    try {
      await db('audit_log', {
        method: 'POST',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({
          actor_user_id: admin?.user?.id || 'admin',
          action: 'diamond_price_updated',
          entity_type: 'diamond',
          entity_id: cleanId,
          metadata: {
            sku: existing.sku,
            before: {
              customer_price: existing.customer_price ?? existing.customerPrice ?? existing.price,
              customer_discount_price: existing.customer_discount_price ?? existing.customerDiscountPrice ?? null,
              customer_discount_percent: existing.customer_discount_percent ?? existing.customerDiscountPercent ?? null,
              dealer_price: existing.dealer_price ?? existing.dealerPrice ?? existing.wholesalePrice,
              dealer_discount_price: existing.dealer_discount_price ?? existing.dealerDiscountPrice ?? null,
              dealer_discount_percent: existing.dealer_discount_percent ?? existing.dealerDiscountPercent ?? null,
            },
            after: {
              customer_price: updates.customer_price,
              customer_discount_price: updates.customer_discount_price,
              customer_discount_percent: updates.customer_discount_percent,
              dealer_price: updates.dealer_price,
              dealer_discount_price: updates.dealer_discount_price,
              dealer_discount_percent: updates.dealer_discount_percent,
            },
          },
        }),
      })
    } catch (auditErr) {
      console.warn('Audit log write error:', auditErr.message)
    }
  }

  return json(res, 200, { success: true, message: 'Diamond updated successfully.' })
}

export async function handleDeleteAdminDiamond(req, res, admin, diamondId) {
  if (!admin) return json(res, 401, { error: 'Admin authorization required.' })
  if (admin.permissions && admin.permissions.can_manage_inventory === false) {
    return json(res, 403, { error: 'Inventory management permission required.' })
  }
  const cleanId = String(diamondId || '').trim()
  if (!cleanId || !/^[a-zA-Z0-9_-]+$/.test(cleanId)) {
    return json(res, 400, { error: 'Invalid diamond identifier.' })
  }
  const safeId = encodeURIComponent(cleanId)
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanId)
  const filterQuery = isUuid ? `id=eq.${safeId}` : `sku=eq.${safeId}`

  let existing = null
  if (supabaseReady()) {
    try {
      const rows = await db(`diamonds_inventory?${filterQuery}&limit=1`)
      if (Array.isArray(rows) && rows.length > 0) existing = rows[0]
    } catch {
      // ignore
    }
  }
  if (!existing) {
    existing = memoryInventory.find(i => i.id === cleanId || i.sku === cleanId)
  }

  if (!existing) {
    return json(res, 404, { error: 'Diamond item not found.' })
  }

  const now = new Date().toISOString()
  const deletedBy = admin.user?.id || null
  const urlObj = new URL(req.url || '', 'http://localhost')
  const isPermanent = urlObj.searchParams.get('permanent') === 'true'

  if (isPermanent) {
    if (supabaseReady()) {
      try {
        await db(`diamonds_inventory?${filterQuery}`, {
          method: 'DELETE',
          headers: { Prefer: 'return=minimal' },
        })
      } catch (err) {
        console.warn('DB permanent delete failed:', err.message)
      }
    }

    // Purge from memoryInventory to free RAM and storage
    memoryInventory = memoryInventory.filter(i => i.id !== cleanId && i.sku !== cleanId)
    saveLocalInventory(memoryInventory)

    if (supabaseReady()) {
      try {
        await db('audit_log', {
          method: 'POST',
          headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({
            actor_user_id: admin?.user?.id || 'admin',
            action: 'diamond_permanently_deleted',
            entity_type: 'diamond',
            entity_id: cleanId,
            metadata: { sku: existing.sku },
          }),
        })
      } catch (auditErr) {
        console.warn('Audit log write error:', auditErr.message)
      }
    }

    return json(res, 200, { success: true, message: `Diamond ${existing.sku} permanently deleted.` })
  }

  if (supabaseReady()) {
    try {
      await db(`diamonds_inventory?${filterQuery}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          deleted_at: now,
          deleted_by: deletedBy,
          status: 'hidden',
          updated_at: now,
        }),
      })
    } catch (err) {
      console.warn('DB soft delete failed:', err.message)
    }
  }

  // Update in memoryInventory
  const memItem = memoryInventory.find(i => i.id === cleanId || i.sku === cleanId)
  if (memItem) {
    memItem.deletedAt = now
    memItem.deleted_at = now
    memItem.deletedBy = deletedBy
    memItem.status = 'hidden'
    saveLocalInventory(memoryInventory)
  }

  // Write audit log
  if (supabaseReady()) {
    try {
      await db('audit_log', {
        method: 'POST',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({
          actor_user_id: admin?.user?.id || 'admin',
          action: 'diamond_deleted',
          entity_type: 'diamond',
          entity_id: cleanId,
          metadata: { sku: existing.sku },
        }),
      })
    } catch (auditErr) {
      console.warn('Audit log write error:', auditErr.message)
    }
  }

  return json(res, 200, { success: true, message: `Diamond ${existing.sku} soft-deleted successfully.` })
}

function checkBulkRoleAuthorization(res, admin, action) {
  if (!admin) {
    json(res, 401, { error: 'Admin authorization required.' })
    return false
  }
  if (action === 'bulk_status_update') {
    if (admin.permissions && admin.permissions.can_manage_inventory === false) {
      json(res, 403, { error: 'Inventory management permission required.' })
      return false
    }
    return true
  }
  if (!hasBulkPricePrivilege(admin)) {
    json(res, 403, {
      error: 'Only Super Admin and Admin roles can perform bulk price, discount, delete, unlock, or undo actions.',
    })
    return false
  }
  return true
}

function buildBulkSummary(plan) {
  const targetLabel =
    plan.target === 'both' ? 'Customer & Dealer' : plan.target === 'dealer' ? 'Dealer' : 'Customer'
  switch (plan.action) {
    case 'bulk_price_update':
      return `${plan.affectedCount} diamond(s) — ${targetLabel} price (${plan.operation})`
    case 'bulk_discount_update':
      return `${plan.affectedCount} diamond(s) — ${targetLabel} discount (${plan.operation})`
    case 'bulk_status_update':
      return `${plan.affectedCount} diamond(s) — set status to ${plan.operation}`
    case 'bulk_delete':
    case 'bulk_soft_delete':
      return `${plan.affectedCount} diamond(s) — permanently deleted`
    case 'bulk_unlock':
      return `${plan.affectedCount} diamond(s) — resumed Flomiz pricing/status sync`
    default:
      return `${plan.affectedCount} diamond(s)`
  }
}

async function resolveBulkTargetDiamonds(selection) {
  const mode = selection?.mode === 'filter' ? 'filter' : 'ids'
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

  if (mode === 'filter') {
    const filter = selection?.filter || {}
    const excludedSet = new Set(
      Array.isArray(selection?.excludedIds)
        ? selection.excludedIds.map(v => String(v || '').trim()).filter(Boolean)
        : []
    )

    if (supabaseReady()) {
      const query = `${buildAdminFilterQuery({
        status: filter.status || 'all',
        category: filter.category || 'all',
        search: filter.search || '',
      })}&limit=${MAX_BULK_BATCH_ROWS + 1}`

      const rows = await db(query)
      const safeRows = Array.isArray(rows) ? rows : []
      const filtered = safeRows.filter(
        r => !excludedSet.has(String(r.id || '')) && !excludedSet.has(String(r.sku || ''))
      )
      if (filtered.length > MAX_BULK_BATCH_ROWS) {
        const err = new Error(`Selection matches more than the ${MAX_BULK_BATCH_ROWS}-row batch limit. Narrow your filters first.`)
        err.statusCode = 400
        throw err
      }
      return { rows: filtered, fromDb: true }
    }

    // In-memory resolution
    let memRows = memoryInventory.filter(item => {
      if (filter.status === 'deleted') {
        if (!item.deletedAt && !item.deleted_at) return false
      } else {
        if (item.deletedAt || item.deleted_at) return false
        if (filter.status && filter.status !== 'all' && item.status !== filter.status) return false
      }
      if (filter.category && filter.category !== 'all' && (item.category || 'Certified Diamonds') !== filter.category) {
        return false
      }
      if (filter.search) {
        const s = String(filter.search).toLowerCase()
        const match =
          item.sku?.toLowerCase().includes(s) ||
          (item.certificateNumber || item.certificate_number)?.toLowerCase().includes(s) ||
          item.shape?.toLowerCase().includes(s) ||
          item.category?.toLowerCase().includes(s)
        if (!match) return false
      }
      if (excludedSet.has(String(item.id || '')) || excludedSet.has(String(item.sku || ''))) {
        return false
      }
      return true
    })

    if (memRows.length > MAX_BULK_BATCH_ROWS) {
      const err = new Error(`Selection matches more than the ${MAX_BULK_BATCH_ROWS}-row batch limit.`)
      err.statusCode = 400
      throw err
    }
    return { rows: memRows, fromDb: false }
  }

  // mode === 'ids'
  const rawIds = Array.isArray(selection?.ids)
    ? Array.from(new Set(selection.ids.map(v => String(v || '').trim()).filter(v => /^[a-zA-Z0-9._-]+$/.test(v))))
    : []

  if (rawIds.length === 0) {
    const err = new Error('Select at least one diamond.')
    err.statusCode = 400
    throw err
  }
  if (rawIds.length > MAX_BULK_BATCH_ROWS) {
    const err = new Error(`Selection (${rawIds.length} rows) exceeds maximum batch limit of ${MAX_BULK_BATCH_ROWS} rows.`)
    err.statusCode = 400
    throw err
  }

  if (supabaseReady()) {
    const uuidIds = rawIds.filter(id => uuidRegex.test(id))
    const skuIds = rawIds.filter(id => !uuidRegex.test(id))
    const collected = new Map()

    const fetchChunks = async (list, col, quote) => {
      for (let i = 0; i < list.length; i += 50) {
        const chunk = list.slice(i, i + 50)
        const filterVals = chunk
          .map(v => (quote ? `"${encodeURIComponent(v)}"` : encodeURIComponent(v)))
          .join(',')
        const rows = await db(`diamonds_inventory?${col}=in.(${filterVals})&select=*`)
        if (Array.isArray(rows)) {
          for (const r of rows) {
            collected.set(String(r.id), r)
          }
        }
      }
    }

    if (uuidIds.length > 0) await fetchChunks(uuidIds, 'id', false)
    if (skuIds.length > 0) await fetchChunks(skuIds, 'sku', true)
    return { rows: Array.from(collected.values()), fromDb: true }
  }

  const rawIdSet = new Set(rawIds)
  const memRows = memoryInventory.filter(
    item => rawIdSet.has(String(item.id || '')) || rawIdSet.has(String(item.sku || ''))
  )
  return { rows: memRows, fromDb: false }
}

function executeInMemoryBulkBatch(action, summary, planUpdates, actorUserId) {
  const nowIso = new Date().toISOString()
  const batchId = randomUUID()

  // 1. Validate target rows that exist in memory and verify timestamps match
  const matchedPairs = []
  for (const patch of planUpdates) {
    const target = memoryInventory.find(m => String(m.id || m.sku) === String(patch.id) || String(m.sku) === String(patch.id))
    if (!target) {
      continue
    }
    const currentUpdated = target.updated_at || target.updatedAt || null
    if (patch.expected_updated_at && currentUpdated && String(currentUpdated) !== String(patch.expected_updated_at)) {
      const err = new Error(`Conflict: diamond ${target.sku} was modified after preview. Please run preview again.`)
      err.statusCode = 409
      throw err
    }
    matchedPairs.push({ target, patch })
  }

  if (action === 'bulk_delete' || action === 'bulk_soft_delete') {
    const targetIdSet = new Set(planUpdates.map(p => String(p.id)))
    const targetSkuSet = new Set(matchedPairs.map(p => String(p.target.sku || '')).filter(Boolean))
    memoryInventory = memoryInventory.filter(
      item => !targetIdSet.has(String(item.id || '')) && !targetIdSet.has(String(item.sku || '')) && !targetSkuSet.has(String(item.sku || ''))
    )
    saveLocalInventory(memoryInventory)

    const batch = {
      id: batchId,
      actorUserId,
      action,
      summary,
      affectedCount: planUpdates.length,
      changes: [],
      createdAt: nowIso,
      undoneAt: null,
      undoneBy: null,
    }
    memoryBulkBatches.unshift(batch)
    if (memoryBulkBatches.length > 50) memoryBulkBatches.length = 50
    return { batch_id: batchId, affected_count: planUpdates.length, created_at: nowIso }
  }

  // 2. Apply atomically and capture snapshots
  const changes = []
  for (const { target, patch } of matchedPairs) {
    const before = {
      customer_price: target.customerPrice ?? target.price ?? 0,
      customer_discount_price: target.customerDiscountPrice ?? null,
      customer_discount_percent: target.customerDiscountPercent ?? null,
      dealer_price: target.dealerPrice ?? target.wholesalePrice ?? 0,
      dealer_discount_price: target.dealerDiscountPrice ?? null,
      dealer_discount_percent: target.dealerDiscountPercent ?? null,
      status: target.status || 'published',
      deleted_at: target.deletedAt || target.deleted_at || null,
      deleted_by: target.deletedBy || null,
      price_locked: Boolean(target.priceLocked ?? target.price_locked),
      status_locked: Boolean(target.statusLocked ?? target.status_locked),
    }

    if (action === 'bulk_soft_delete') {
      target.deletedAt = nowIso
      target.deleted_at = nowIso
      target.deletedBy = actorUserId
      target.status = 'hidden'
      target.statusLocked = true
      target.status_locked = true
    } else if (action === 'bulk_unlock') {
      target.priceLocked = false
      target.price_locked = false
      target.statusLocked = false
      target.status_locked = false
    } else if (action === 'bulk_status_update') {
      target.status = patch.status
      target.statusLocked = true
      target.status_locked = true
    } else if (action === 'bulk_price_update' || action === 'bulk_discount_update') {
      if (patch.customer_price !== undefined) {
        const val = Number(patch.customer_price)
        target.customerPrice = val
        target.price = val
      }
      if (patch.customer_discount_price !== undefined) {
        target.customerDiscountPrice = patch.customer_discount_price != null ? Number(patch.customer_discount_price) : null
      }
      if (patch.customer_discount_percent !== undefined) {
        target.customerDiscountPercent = patch.customer_discount_percent != null ? Number(patch.customer_discount_percent) : null
      }
      if (patch.dealer_price !== undefined) {
        const val = Number(patch.dealer_price)
        target.dealerPrice = val
        target.wholesalePrice = val
      }
      if (patch.dealer_discount_price !== undefined) {
        target.dealerDiscountPrice = patch.dealer_discount_price != null ? Number(patch.dealer_discount_price) : null
      }
      if (patch.dealer_discount_percent !== undefined) {
        target.dealerDiscountPercent = patch.dealer_discount_percent != null ? Number(patch.dealer_discount_percent) : null
      }
      target.priceLocked = true
      target.price_locked = true
    }

    target.updatedAt = nowIso
    target.updated_at = nowIso

    const after = {
      customer_price: target.customerPrice ?? target.price ?? 0,
      customer_discount_price: target.customerDiscountPrice ?? null,
      customer_discount_percent: target.customerDiscountPercent ?? null,
      dealer_price: target.dealerPrice ?? target.wholesalePrice ?? 0,
      dealer_discount_price: target.dealerDiscountPrice ?? null,
      dealer_discount_percent: target.dealerDiscountPercent ?? null,
      status: target.status,
      deleted_at: target.deletedAt || null,
      deleted_by: target.deletedBy || null,
      price_locked: Boolean(target.priceLocked),
      status_locked: Boolean(target.statusLocked),
    }

    changes.push({ id: String(target.id || target.sku), sku: target.sku, before, after })
  }

  saveLocalInventory(memoryInventory)

  const batch = {
    id: batchId,
    actorUserId,
    action,
    summary,
    affectedCount: changes.length,
    changes,
    createdAt: nowIso,
    undoneAt: null,
    undoneBy: null,
  }
  memoryBulkBatches.unshift(batch)
  if (memoryBulkBatches.length > 50) memoryBulkBatches.length = 50
  return { batch_id: batchId, affected_count: changes.length, created_at: nowIso }
}

function syncMemoryFromBulkPlan(action, planUpdates, timestampIso, actorUserId) {
  if (action === 'bulk_delete' || action === 'bulk_soft_delete') {
    const idSet = new Set(planUpdates.map(p => String(p.id)))
    const skuSet = new Set(planUpdates.map(p => String(p.sku || '')).filter(Boolean))
    const prevLen = memoryInventory.length
    memoryInventory = memoryInventory.filter(
      item => !idSet.has(String(item.id || '')) && !idSet.has(String(item.sku || '')) && !skuSet.has(String(item.sku || ''))
    )
    if (memoryInventory.length !== prevLen) {
      saveLocalInventory(memoryInventory)
    }
    return
  }

  let touched = false
  for (const patch of planUpdates) {
    const item = memoryInventory.find(m => String(m.id || '') === String(patch.id) || String(m.sku) === String(patch.id))
    if (!item) continue
    touched = true
    if (action === 'bulk_unlock') {
      item.priceLocked = false
      item.price_locked = false
      item.statusLocked = false
      item.status_locked = false
    } else if (action === 'bulk_status_update') {
      item.status = patch.status
      item.statusLocked = true
      item.status_locked = true
    } else {
      if (patch.customer_price !== undefined) {
        item.customerPrice = Number(patch.customer_price)
        item.price = Number(patch.customer_price)
      }
      if (patch.customer_discount_price !== undefined) {
        item.customerDiscountPrice = patch.customer_discount_price != null ? Number(patch.customer_discount_price) : null
      }
      if (patch.customer_discount_percent !== undefined) {
        item.customerDiscountPercent = patch.customer_discount_percent != null ? Number(patch.customer_discount_percent) : null
      }
      if (patch.dealer_price !== undefined) {
        item.dealerPrice = Number(patch.dealer_price)
        item.wholesalePrice = Number(patch.dealer_price)
      }
      if (patch.dealer_discount_price !== undefined) {
        item.dealerDiscountPrice = patch.dealer_discount_price != null ? Number(patch.dealer_discount_price) : null
      }
      if (patch.dealer_discount_percent !== undefined) {
        item.dealerDiscountPercent = patch.dealer_discount_percent != null ? Number(patch.dealer_discount_percent) : null
      }
      item.priceLocked = true
      item.price_locked = true
    }
    item.updatedAt = timestampIso
    item.updated_at = timestampIso
  }
  if (touched) saveLocalInventory(memoryInventory)
}

async function executeDirectDbBulkUpdates(action, summary, updates, actorUserId) {
  const nowIso = new Date().toISOString()
  if (action === 'bulk_delete' || action === 'bulk_soft_delete') {
    const ids = updates.map(u => u.id).filter(Boolean)
    for (let i = 0; i < ids.length; i += 100) {
      const chunk = ids.slice(i, i + 100)
      try {
        await db(`diamonds_inventory?id=in.(${chunk.map(id => encodeURIComponent(id)).join(',')})`, {
          method: 'DELETE',
          headers: { Prefer: 'return=minimal' },
        })
      } catch (err) {
        console.warn('Direct bulk delete chunk failed:', err.message)
      }
    }
    const idSet = new Set(ids.map(String))
    const skuSet = new Set(updates.map(u => String(u.sku || '')).filter(Boolean))
    memoryInventory = memoryInventory.filter(
      item => !idSet.has(String(item.id || '')) && !skuSet.has(String(item.sku || ''))
    )
    saveLocalInventory(memoryInventory)
  } else if (action === 'bulk_unlock') {
    // If lock columns don't exist yet in DB, no-op DB update
    try {
      const ids = updates.map(u => u.id).filter(Boolean)
      for (let i = 0; i < ids.length; i += 100) {
        const chunk = ids.slice(i, i + 100)
        await db(`diamonds_inventory?id=in.(${chunk.map(id => encodeURIComponent(id)).join(',')})`, {
          method: 'PATCH',
          headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({
            updated_at: nowIso,
          }),
        })
      }
    } catch (err) {
      console.warn('Direct bulk unlock chunk failed:', err.message)
    }
  } else {
    for (const upd of updates) {
      const patch = { updated_at: nowIso }
      if (action === 'bulk_status_update') {
        patch.status = upd.status
      } else if (action === 'bulk_price_update' || action === 'bulk_discount_update') {
        if (upd.customer_price !== undefined) patch.customer_price = upd.customer_price
        if (upd.customer_discount_price !== undefined) patch.customer_discount_price = upd.customer_discount_price
        if (upd.customer_discount_percent !== undefined) patch.customer_discount_percent = upd.customer_discount_percent
        if (upd.dealer_price !== undefined) patch.dealer_price = upd.dealer_price
        if (upd.dealer_discount_price !== undefined) patch.dealer_discount_price = upd.dealer_discount_price
        if (upd.dealer_discount_percent !== undefined) patch.dealer_discount_percent = upd.dealer_discount_percent
      }
      try {
        await db(`diamonds_inventory?id=eq.${encodeURIComponent(upd.id)}`, {
          method: 'PATCH',
          headers: { Prefer: 'return=minimal' },
          body: JSON.stringify(patch),
        })
      } catch (err) {
        console.warn(`Direct patch for diamond ${upd.id} failed:`, err.message)
      }
    }
  }

  // Audit log entry
  try {
    await db('audit_log', {
      method: 'POST',
      body: JSON.stringify({
        actor_user_id: actorUserId,
        action: action,
        entity_type: 'diamond',
        metadata: {
          affected_count: updates.length,
          summary,
        },
        created_at: nowIso,
      }),
    })
  } catch (auditErr) {
    console.warn('Audit log write in direct bulk mode failed:', auditErr.message)
  }

  const batchId = randomUUID()
  memoryBulkBatches.unshift({
    id: batchId,
    batchId,
    actorUserId,
    action,
    summary,
    affectedCount: updates.length,
    changes: [],
    createdAt: nowIso,
  })
  if (memoryBulkBatches.length > 50) memoryBulkBatches.length = 50

  return {
    batch_id: batchId,
    affected_count: updates.length,
    created_at: nowIso,
  }
}

export async function handleBulkPreviewAdminDiamonds(req, res, admin) {
  const input = await bodyJson(req, 10 * 1024 * 1024).catch(() => ({}))
  const action = String(input?.action || '').trim()

  if (!checkBulkRoleAuthorization(res, admin, action)) return

  try {
    const { rows } = await resolveBulkTargetDiamonds(input.selection)
    const plan = computeBulkInventoryPlan(rows, input)
    if (plan.statusCode && !plan.valid && !plan.previewRows) {
      return json(res, plan.statusCode, { error: plan.error })
    }
    const previewToken = createBulkPreviewToken(plan, input)
    return json(res, 200, {
      valid: plan.valid,
      canApply: plan.canApply,
      action: plan.action,
      target: plan.target,
      operation: plan.operation,
      roundToNearestDollar: plan.roundToNearestDollar,
      affectedCount: plan.affectedCount,
      skippedCount: plan.skippedCount,
      errorCount: plan.errorCount,
      warningCount: plan.warningCount,
      previewRows: plan.previewRows,
      skipped: plan.skipped,
      errors: plan.errors,
      warnings: plan.warnings,
      summary: buildBulkSummary(plan),
      previewToken,
    })
  } catch (err) {
    return json(res, err.statusCode || 400, { error: err.message || 'Unable to compute bulk preview.' })
  }
}

export async function handleBulkApplyAdminDiamonds(req, res, admin) {
  let input
  try {
    input = await bodyJson(req, 10 * 1024 * 1024)
  } catch (err) {
    return json(res, err.statusCode || 400, { error: err.message || 'Invalid request body.' })
  }
  const action = String(input?.action || '').trim()

  if (action === 'bulk_undo') {
    return json(res, 400, { error: 'Undo must be called via /api/admin/diamonds/bulk-undo.' })
  }
  if (action === 'bulk_soft_delete') {
    return json(res, 400, { error: 'Bulk delete must be called via /api/admin/diamonds/bulk-delete with confirmation.' })
  }
  if (!checkBulkRoleAuthorization(res, admin, action)) return

  // Cryptographic preview token check — enforces that apply only executes an active, verified preview
  const tokenCheck = verifyAndExtractBulkPreviewToken(input.previewToken)
  if (!tokenCheck.valid) {
    return json(res, 400, { error: tokenCheck.error })
  }
  const previewPayload = tokenCheck.payload

  // Snapshot map of expected_updated_at from the preview
  const snapshotExpectedMap = new Map()
  for (const s of previewPayload.snapshot) {
    if (!s.expected_updated_at || String(s.expected_updated_at).trim() === '') {
      return json(res, 400, {
        error: `Diamond ${s.sku || s.id} has no valid expected_updated_at in the preview snapshot.`,
      })
    }
    snapshotExpectedMap.set(s.id, s.expected_updated_at)
  }

  try {
    const { rows, fromDb } = await resolveBulkTargetDiamonds(input.selection)
    const plan = computeBulkInventoryPlan(rows, input)

    if (!plan.valid || plan.errorCount > 0) {
      return json(res, 400, {
        error: plan.error || plan.errors?.[0]?.reason || 'Validation failed. No rows were updated.',
        errors: plan.errors,
        errorCount: plan.errorCount,
      })
    }
    if (plan.affectedCount === 0) {
      return json(res, 400, { error: 'No eligible active diamonds to update.', skipped: plan.skipped })
    }

    // Verify current database/memory rows against the preview snapshot
    const conflictSkus = []
    for (const r of rows) {
      const expected = snapshotExpectedMap.get(r.id)
      if (!expected) {
        conflictSkus.push(r.sku || r.id)
        continue
      }
      const currentUpdated = r.updated_at || r.updatedAt
      if (!currentUpdated || String(currentUpdated) !== String(expected)) {
        conflictSkus.push(r.sku || r.id)
      }
    }

    if (conflictSkus.length > 0 || rows.length !== previewPayload.snapshot.length) {
      return json(res, 409, {
        error: `Data changed since preview: diamond(s) ${conflictSkus.slice(0, 10).join(', ')}${conflictSkus.length > 10 ? '…' : ''} were modified. Please preview again before applying.`,
        dataChanged: true,
        conflictSkus,
      })
    }

    // Attach exact preview snapshot timestamps to plan.updates to protect the database RPC
    for (const upd of plan.updates) {
      const snapExpected = snapshotExpectedMap.get(upd.id)
      if (!snapExpected) {
        return json(res, 400, { error: `Update row ${upd.sku || upd.id} missing expected_updated_at from preview snapshot.` })
      }
      upd.expected_updated_at = snapExpected
    }

    const summary = buildBulkSummary(plan)
    let rpcResult

    if (fromDb && supabaseReady()) {
      try {
        rpcResult = await db('rpc/apply_diamond_bulk_batch', {
          method: 'POST',
          body: JSON.stringify({
            p_actor_user_id: admin.user?.id || null,
            p_action: action,
            p_summary: summary,
            p_updates: plan.updates,
          }),
        })
        syncMemoryFromBulkPlan(action, plan.updates, rpcResult?.created_at || new Date().toISOString(), admin.user?.id || null)
      } catch (dbErr) {
        const msg = String(dbErr?.message || '')
        if (msg.includes('apply_diamond_bulk_batch') || msg.includes('schema cache') || msg.includes('PGRST202') || msg.includes('404')) {
          console.warn('apply_diamond_bulk_batch RPC not yet installed in database. Executing direct fallback update:', msg)
          rpcResult = await executeDirectDbBulkUpdates(action, summary, plan.updates, admin.user?.id || null)
          syncMemoryFromBulkPlan(action, plan.updates, rpcResult?.created_at || new Date().toISOString(), admin.user?.id || null)
        } else {
          throw dbErr
        }
      }
    } else {
      rpcResult = executeInMemoryBulkBatch(action, summary, plan.updates, admin.user?.id || null)
    }

    return json(res, 200, {
      success: true,
      batchId: rpcResult?.batch_id,
      affectedCount: rpcResult?.affected_count ?? plan.affectedCount,
      createdAt: rpcResult?.created_at || null,
      summary,
      warningCount: plan.warningCount,
      warnings: plan.warnings,
      message: `${summary} applied atomically.`,
    })
  } catch (err) {
    const msg = err.message || 'Bulk update failed.'
    const code = err.statusCode || (msg.includes('Conflict') || msg.includes('modified after preview') ? 409 : 400)
    return json(res, code, { error: msg })
  }
}

export async function handleBulkDeleteAdminDiamonds(req, res, admin) {
  if (!checkBulkRoleAuthorization(res, admin, 'bulk_delete')) return

  let input
  try {
    input = await bodyJson(req, 10 * 1024 * 1024)
  } catch (err) {
    return json(res, err.statusCode || 400, { error: err.message || 'Invalid request body.' })
  }
  const selection = input?.selection
  if (!selection) {
    return json(res, 400, { error: 'Selection payload is required.' })
  }

  // Cryptographic preview token check
  const tokenCheck = verifyAndExtractBulkPreviewToken(input.previewToken)
  if (!tokenCheck.valid) {
    return json(res, 400, { error: tokenCheck.error })
  }
  const previewPayload = tokenCheck.payload

  const snapshotExpectedMap = new Map()
  for (const s of previewPayload.snapshot) {
    if (!s.expected_updated_at || String(s.expected_updated_at).trim() === '') {
      return json(res, 400, {
        error: `Diamond ${s.sku || s.id} has no valid expected_updated_at in the preview snapshot.`,
      })
    }
    snapshotExpectedMap.set(s.id, s.expected_updated_at)
  }

  try {
    const { rows, fromDb } = await resolveBulkTargetDiamonds(selection)

    const conflictSkus = []
    for (const r of rows) {
      const expected = snapshotExpectedMap.get(r.id)
      if (!expected || String(r.updated_at || r.updatedAt) !== String(expected)) {
        conflictSkus.push(r.sku || r.id)
      }
    }
    if (conflictSkus.length > 0 || rows.length !== previewPayload.snapshot.length) {
      return json(res, 409, {
        error: `Data changed since preview: diamond(s) ${conflictSkus.slice(0, 10).join(', ')}${conflictSkus.length > 10 ? '…' : ''} were modified. Please preview again before applying.`,
        dataChanged: true,
        conflictSkus,
      })
    }

    const plan = computeBulkInventoryPlan(rows, { action: 'bulk_delete' })

    if (!plan.valid) {
      return json(res, 400, { error: plan.error || 'Bulk delete validation failed.', errors: plan.errors })
    }
    if (plan.affectedCount === 0) {
      return json(res, 400, { error: 'No eligible active diamonds matched your selection.', skipped: plan.skipped })
    }

    // Attach preview snapshot timestamps
    for (const upd of plan.updates) {
      const snapExpected = snapshotExpectedMap.get(upd.id)
      if (!snapExpected) {
        return json(res, 400, { error: `Update row ${upd.sku || upd.id} missing expected_updated_at from preview snapshot.` })
      }
      upd.expected_updated_at = snapExpected
    }

    // Require strong typed confirmation: either exact "DELETE" or exact count string
    const confirmation = String(input.confirmation || '').trim()
    if (confirmation !== 'DELETE' && confirmation !== String(plan.affectedCount)) {
      return json(res, 400, {
        error: `Confirmation required: type DELETE or ${plan.affectedCount} to permanently delete ${plan.affectedCount} diamond(s).`,
      })
    }

    const summary = `${plan.affectedCount} diamond(s) permanently deleted`
    const nowIso = new Date().toISOString()
    const targetIds = plan.updates.map(u => String(u.id)).filter(Boolean)
    const idSet = new Set(targetIds)
    const skuSet = new Set(rows.map(r => String(r.sku || '')).filter(Boolean))

    if (fromDb && supabaseReady()) {
      for (let i = 0; i < targetIds.length; i += 100) {
        const chunk = targetIds.slice(i, i + 100)
        try {
          await db(`diamonds_inventory?id=in.(${chunk.map(id => encodeURIComponent(id)).join(',')})`, {
            method: 'DELETE',
            headers: { Prefer: 'return=minimal' },
          })
        } catch (dbErr) {
          console.error('Direct DB chunk delete error:', dbErr.message)
          throw dbErr
        }
      }

      // Purge matching items from memoryInventory to free RAM and storage
      memoryInventory = memoryInventory.filter(
        item => !idSet.has(String(item.id || '')) && !skuSet.has(String(item.sku || ''))
      )
      saveLocalInventory(memoryInventory)

      try {
        await db('audit_log', {
          method: 'POST',
          body: JSON.stringify({
            actor_user_id: admin.user?.id || null,
            action: 'bulk_delete',
            entity_type: 'diamond',
            metadata: {
              affected_count: targetIds.length,
              summary,
            },
            created_at: nowIso,
          }),
        })
      } catch (auditErr) {
        console.warn('Audit log write in bulk delete failed:', auditErr.message)
      }
    } else {
      memoryInventory = memoryInventory.filter(
        item => !idSet.has(String(item.id || '')) && !skuSet.has(String(item.sku || ''))
      )
      saveLocalInventory(memoryInventory)
    }

    const batchId = randomUUID()
    memoryBulkBatches.unshift({
      id: batchId,
      batchId,
      actorUserId: admin.user?.id || null,
      action: 'bulk_delete',
      summary,
      affectedCount: targetIds.length,
      changes: [],
      createdAt: nowIso,
    })
    if (memoryBulkBatches.length > 50) memoryBulkBatches.length = 50

    return json(res, 200, {
      success: true,
      batchId,
      deleted: targetIds.length,
      affectedCount: targetIds.length,
      createdAt: nowIso,
      summary,
      message: `${targetIds.length} diamond(s) permanently deleted.`,
    })
  } catch (err) {
    const msg = err.message || 'Bulk delete failed.'
    const code = err.statusCode || (msg.includes('Conflict') || msg.includes('modified after preview') ? 409 : 400)
    return json(res, code, { error: msg })
  }
}

export async function handleBulkUndoAdminDiamonds(req, res, admin) {
  if (!checkBulkRoleAuthorization(res, admin, 'bulk_undo')) return

  let input
  try {
    input = await bodyJson(req, 10 * 1024 * 1024)
  } catch (err) {
    return json(res, err.statusCode || 400, { error: err.message || 'Invalid request body.' })
  }
  const batchId = String(input?.batchId || '').trim()
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(batchId)) {
    return json(res, 400, { error: 'Valid batchId UUID is required.' })
  }

  if (supabaseReady()) {
    try {
      const rpcResult = await db('rpc/undo_diamond_bulk_batch', {
        method: 'POST',
        body: JSON.stringify({
          p_actor_user_id: admin.user?.id || null,
          p_batch_id: batchId,
        }),
      })
      // Keep memory mirror aligned if any matching items exist locally
      return json(res, 200, {
        success: true,
        batchId: rpcResult?.batch_id || batchId,
        restoredCount: rpcResult?.restored_count ?? 0,
        message: `Undo completed: restored ${rpcResult?.restored_count ?? 0} diamond(s).`,
      })
    } catch (err) {
      const msg = err.message || 'Undo failed.'
      if (msg.includes('undo_diamond_bulk_batch') || msg.includes('schema cache') || msg.includes('PGRST202') || msg.includes('404')) {
        console.warn('undo_diamond_bulk_batch RPC not yet installed in database. Falling back to memory batch undo:', msg)
      } else {
        const code = msg.includes('Undo blocked') || msg.includes('modified') || msg.includes('already been undone') ? 409 : 400
        return json(res, code, { error: msg })
      }
    }
  }

  // In-memory atomic undo simulation
  const batch = memoryBulkBatches.find(b => b.id === batchId)
  if (!batch) {
    return json(res, 404, { error: `Bulk batch ${batchId} not found.` })
  }
  if (batch.undoneAt) {
    return json(res, 409, { error: 'This bulk action has already been undone.' })
  }

  const changedSkus = []
  const targets = []
  for (const ch of batch.changes) {
    const item = memoryInventory.find(m => String(m.id || m.sku) === String(ch.id) || String(m.sku) === String(ch.sku))
    if (!item) {
      return json(res, 409, { error: `Undo blocked: diamond ${ch.sku} no longer exists.` })
    }
    const currentUpdated = item.updated_at || item.updatedAt
    if (String(currentUpdated) !== String(batch.createdAt)) {
      changedSkus.push(item.sku || ch.sku)
    }
    targets.push({ item, before: ch.before })
  }

  if (changedSkus.length > 0) {
    return json(res, 409, {
      error: `Undo blocked: the following diamond(s) were modified after this batch: ${changedSkus.join(', ')}`,
      changedSkus,
    })
  }

  const nowIso = new Date().toISOString()
  for (const { item, before } of targets) {
    item.customerPrice = before.customer_price
    item.price = before.customer_price
    item.customerDiscountPrice = before.customer_discount_price
    item.customerDiscountPercent = before.customer_discount_percent
    item.dealerPrice = before.dealer_price
    item.wholesalePrice = before.dealer_price
    item.dealerDiscountPrice = before.dealer_discount_price
    item.dealerDiscountPercent = before.dealer_discount_percent
    item.status = before.status
    item.deletedAt = before.deleted_at
    item.deleted_at = before.deleted_at
    item.deletedBy = before.deleted_by
    item.priceLocked = Boolean(before.price_locked)
    item.price_locked = Boolean(before.price_locked)
    item.statusLocked = Boolean(before.status_locked)
    item.status_locked = Boolean(before.status_locked)
    item.updatedAt = nowIso
    item.updated_at = nowIso
  }

  batch.undoneAt = nowIso
  batch.undoneBy = admin.user?.id || null
  saveLocalInventory(memoryInventory)

  return json(res, 200, {
    success: true,
    batchId: batch.id,
    restoredCount: targets.length,
    message: `Undo completed: restored ${targets.length} diamond(s).`,
  })
}

export async function handleGetBulkBatches(req, res, admin) {
  if (!checkBulkRoleAuthorization(res, admin, 'bulk_undo')) return

  if (supabaseReady()) {
    try {
      const rows = await db(
        'diamond_bulk_batches?select=id,actor_user_id,action,summary,affected_count,undone_at,created_at&order=created_at.desc&limit=10'
      )
      const batches = Array.isArray(rows)
        ? rows.map(r => ({
            id: r.id,
            action: r.action,
            summary: r.summary,
            affectedCount: r.affected_count,
            undoneAt: r.undone_at,
            createdAt: r.created_at,
          }))
        : []
      return json(res, 200, { batches })
    } catch (err) {
      console.warn('Fetch bulk batches failed:', err.message)
    }
  }

  return json(res, 200, {
    batches: memoryBulkBatches.slice(0, 10).map(b => ({
      id: b.id,
      action: b.action,
      summary: b.summary,
      affectedCount: b.affectedCount,
      undoneAt: b.undoneAt,
      createdAt: b.createdAt,
    })),
  })
}

export async function handleRestoreAdminDiamond(req, res, admin, diamondId) {
  if (!admin) return json(res, 401, { error: 'Admin authorization required.' })
  if (admin.permissions && admin.permissions.can_manage_inventory === false) {
    return json(res, 403, { error: 'Inventory management permission required.' })
  }
  const cleanId = String(diamondId || '').trim()
  if (!cleanId || !/^[a-zA-Z0-9_-]+$/.test(cleanId)) {
    return json(res, 400, { error: 'Invalid diamond identifier.' })
  }
  const safeId = encodeURIComponent(cleanId)
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanId)
  const filterQuery = isUuid ? `id=eq.${safeId}` : `sku=eq.${safeId}`

  let existing = null
  if (supabaseReady()) {
    try {
      const rows = await db(`diamonds_inventory?${filterQuery}&limit=1`)
      if (Array.isArray(rows) && rows.length > 0) existing = rows[0]
    } catch {
      // ignore
    }
  }
  if (!existing) {
    existing = memoryInventory.find(i => i.id === cleanId || i.sku === cleanId)
  }

  if (!existing) {
    return json(res, 404, { error: 'Diamond item not found.' })
  }

  const now = new Date().toISOString()

  if (supabaseReady()) {
    try {
      await db(`diamonds_inventory?${filterQuery}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          deleted_at: null,
          deleted_by: null,
          status: 'pending_review',
          updated_at: now,
        }),
      })
    } catch (err) {
      console.warn('DB restore failed:', err.message)
    }
  }

  // Update in memoryInventory
  const memItem = memoryInventory.find(i => i.id === cleanId || i.sku === cleanId)
  if (memItem) {
    memItem.deletedAt = null
    memItem.deleted_at = null
    memItem.deletedBy = null
    memItem.status = 'pending_review'
    saveLocalInventory(memoryInventory)
  }

  // Write audit log
  if (supabaseReady()) {
    try {
      await db('audit_log', {
        method: 'POST',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({
          actor_user_id: admin?.user?.id || 'admin',
          action: 'diamond_restored',
          entity_type: 'diamond',
          entity_id: cleanId,
          metadata: { sku: existing.sku },
        }),
      })
    } catch (auditErr) {
      console.warn('Audit log write error:', auditErr.message)
    }
  }

  return json(res, 200, { success: true, message: `Diamond ${existing.sku} restored successfully.` })
}

export async function handleBatchPublishAdminDiamonds(req, res, admin) {
  if (!admin) return json(res, 401, { error: 'Admin authorization required.' })
  const input = await bodyJson(req).catch(() => ({}))

  if (supabaseReady()) {
    try {
      if (Array.isArray(input.ids) && input.ids.length > 0) {
        const validIds = input.ids
          .map(id => String(id || '').trim())
          .filter(id => /^[a-zA-Z0-9_-]+$/.test(id))
        for (const id of validIds) {
          await db(`diamonds_inventory?id=eq.${encodeURIComponent(id)}&deleted_at=is.null`, {
            method: 'PATCH',
            body: JSON.stringify({ status: 'published', updated_at: new Date().toISOString() }),
          })
        }
      } else {
        await db('diamonds_inventory?status=eq.pending_review&deleted_at=is.null', {
          method: 'PATCH',
          body: JSON.stringify({ status: 'published', updated_at: new Date().toISOString() }),
        })
      }
    } catch (err) {
      console.warn('Batch publish DB failed:', err.message)
    }
  }

  memoryInventory.forEach(item => {
    if (item.status === 'pending_review' && !item.deletedAt && !item.deleted_at) {
      item.status = 'published'
    }
  })
  saveLocalInventory(memoryInventory)

  return json(res, 200, { success: true, message: 'All pending diamonds have been published to the live website.' })
}

export async function handleSyncFlomizToStaging(req, res, admin, preFetchedFlomizData = null) {
  if (!admin) return json(res, 401, { error: 'Admin authorization required.' })
  if (!preFetchedFlomizData && !isFlomizConfigured()) {
    return json(res, 503, { error: 'Flomiz API key or domain is not configured yet. Set FLOMIZ_API_KEY and FLOMIZ_BASE_URL.' })
  }

  const reqBody = await bodyJson(req).catch(() => ({}))

  // Pull full unpaginated snapshot (Page and PerPage omitted)
  const flomizData = preFetchedFlomizData || (await syncFlomizCatalog(null, null, true))
  if (!flomizData || !Array.isArray(flomizData.items)) {
    return json(res, 502, {
      error: 'Unable to fetch diamonds from Flomiz API at this moment. Ensure server outbound domain or IP is registered in Flomiz Origin Allowlist.',
    })
  }

  // Safety valve 1: If incoming snapshot is empty, abort immediately and change nothing.
  if (flomizData.items.length === 0) {
    return json(res, 422, {
      aborted: true,
      reason: 'empty_snapshot',
      error: 'Flomiz sync aborted: incoming catalog snapshot is completely empty (0 diamonds). No changes were made to protect inventory from accidental bulk removal.',
      requiresConfirmation: true,
    })
  }

  // Load existing inventory state from DB (if ready) and memory to preserve locks
  const existingBySku = new Map()

  for (const mem of memoryInventory) {
    if (mem.sku) {
      existingBySku.set(mem.sku, mem)
    }
  }

  const hasLocks = await checkDbHasLockColumns()

  if (supabaseReady()) {
    try {
      const selectCols = hasLocks
        ? 'id,sku,status,source,deleted_at,price_locked,status_locked,customer_price,customer_discount_price,customer_discount_percent,dealer_price,dealer_discount_price,dealer_discount_percent'
        : 'id,sku,status,source,deleted_at,customer_price,customer_discount_price,customer_discount_percent,dealer_price,dealer_discount_price,dealer_discount_percent'

      const dbExistingRows = await db(`diamonds_inventory?select=${selectCols}`)
      if (Array.isArray(dbExistingRows)) {
        for (const r of dbExistingRows) {
          if (!r.sku) continue
          existingBySku.set(r.sku, r)
        }
      }
    } catch (err) {
      console.warn('Failed to load existing inventory from DB:', err.message)
    }
  }

  let skippedDeletedCount = 0
  let skippedPriceLockedCount = 0
  let skippedStatusLockedCount = 0
  let soldOrMissingHiddenCount = 0

  const flomizAllSkus = new Set()
  const syncableFlomizItems = []

  for (const item of flomizData.items) {
    if (item.sku) flomizAllSkus.add(item.sku)
    syncableFlomizItems.push(item)
  }

  // Count active Flomiz stones in existing inventory
  let activeFlomizCount = 0
  for (const [, existing] of existingBySku.entries()) {
    const isFlomiz = existing.source === 'flomiz_api'
    const isActive = existing.status !== 'hidden' && !existing.deleted_at && !existing.deletedAt
    if (isFlomiz && isActive) {
      activeFlomizCount++
    }
  }

  // Pre-calculate stones missing from a complete snapshot
  const isCompleteSnapshot = !flomizData.pageContext || Number(flomizData.pageContext.TotalPage || 1) <= 1
  const missingFlomizSkus = []

  if (isCompleteSnapshot) {
    for (const [sku, existing] of existingBySku.entries()) {
      const isFlomiz = existing.source === 'flomiz_api'
      const isActive = existing.status !== 'hidden' && !existing.deleted_at && !existing.deletedAt
      if (isFlomiz && isActive && !flomizAllSkus.has(sku)) {
        missingFlomizSkus.push(sku)
      }
    }
  }

  // Safety valve 2: If > 10% of active stones would be hidden, abort and change nothing unless admin confirmed.
  const parsedUrl = new URL(req?.url || '', 'http://localhost')
  const isConfirmedByAdmin = Boolean(
    reqBody?.confirm_high_removal ||
    reqBody?.confirmThresholdOverride ||
    parsedUrl.searchParams.get('confirm_high_removal') === 'true'
  )

  // Only super_admin and admin can confirm high removal
  if (isConfirmedByAdmin) {
    const role = admin?.role || admin?.user?.role
    if (role !== 'super_admin' && role !== 'admin') {
      return json(res, 403, {
        error: 'Forbidden: only Super Administrators and Administrators can override the 10% removal safety limit.',
      })
    }
  }

  const missingPercent = activeFlomizCount > 0 ? (missingFlomizSkus.length / activeFlomizCount) * 100 : 0
  const thresholdExceeded = activeFlomizCount > 0 && missingFlomizSkus.length > Math.ceil(activeFlomizCount * 0.10)

  if (thresholdExceeded && !isConfirmedByAdmin) {
    if (supabaseReady()) {
      try {
        await db('audit_log', {
          method: 'POST',
          headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({
            actor_user_id: admin?.user?.id || null,
            action: 'flomiz_sync_aborted',
            entity_type: 'sync',
            entity_id: null,
            metadata: {
              reason: 'missing_threshold_exceeded',
              activeFlomizCount,
              missingCount: missingFlomizSkus.length,
              missingPercent: Math.round(missingPercent),
              triggered_by: admin?.user?.email || 'admin',
            },
          }),
        })
      } catch (err) {
        console.warn('Audit log write error:', err.message)
      }
    }

    sendEmailNotification({
      to: process.env.ADMIN_ALERT_EMAIL || 'sales@heymandiamond.com',
      subject: '⚠️ Flomiz Inventory Sync Aborted — Safety Valve Triggered',
      text: `Flomiz Sync was aborted by the safety valve.\n\n${missingFlomizSkus.length} of ${activeFlomizCount} (${Math.round(missingPercent)}%) active diamonds are missing from the latest Flomiz feed and would be hidden.\n\nNo changes were made to database or memory.\nAn administrator must review and confirm in the Admin Portal to apply this removal.`,
    }).catch(() => {})

    return json(res, 422, {
      aborted: true,
      reason: 'missing_threshold_exceeded',
      error: `Flomiz sync aborted: ${missingFlomizSkus.length} of ${activeFlomizCount} (${Math.round(missingPercent)}%) active Flomiz diamonds would be hidden, which exceeds the 10% safety limit. No changes were made to database or memory. Please review and confirm with an administrator before proceeding.`,
      activeFlomizCount,
      missingCount: missingFlomizSkus.length,
      missingPercent: Math.round(missingPercent),
      missingSkusPreview: missingFlomizSkus.slice(0, 20),
      requiresConfirmation: true,
    })
  }

  if (thresholdExceeded && isConfirmedByAdmin && supabaseReady()) {
    try {
      await db('audit_log', {
        method: 'POST',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({
          actor_user_id: admin?.user?.id || null,
          action: 'flomiz_sync_override',
          entity_type: 'sync',
          entity_id: null,
          metadata: {
            confirmed_by: admin?.user?.email || 'admin',
            hidden_missing_count: missingFlomizSkus.length,
            active_count_before: activeFlomizCount,
          },
        }),
      })
    } catch (err) {
      console.warn('Audit log write error:', err.message)
    }
  }

  const nowIso = new Date().toISOString()
  const clearedCustomerDiscountSkus = []
  const clearedDealerDiscountSkus = []

  const dbRows = syncableFlomizItems.map(item => {
    const existing = existingBySku.get(item.sku)
    const isPriceLocked = Boolean(existing?.price_locked ?? existing?.priceLocked)
    const isStatusLocked = Boolean(existing?.status_locked ?? existing?.statusLocked)
    const isSoldInFeed =
      (item.productStatus && item.productStatus !== 'available') ||
      (item.availableForSale !== undefined && item.availableForSale <= 0)

    if (existing && isPriceLocked) {
      skippedPriceLockedCount++
    }
    if (existing && isStatusLocked && !isSoldInFeed) {
      skippedStatusLockedCount++
    }
    if (isSoldInFeed) {
      soldOrMissingHiddenCount++
    }

    // Locks cover only price, discount, and status. Sold items are always hidden so sold stock isn't left live.
    const nextStatus = isSoldInFeed
      ? 'hidden'
      : (isStatusLocked && existing?.status ? existing.status : 'pending_review')

    const customerPrice = isPriceLocked && existing
      ? Number(existing.customerPrice ?? existing.customer_price ?? existing.price ?? 0)
      : (item.customerPrice || item.price || 0)

    const dealerPrice = isPriceLocked && existing
      ? Number(existing.dealerPrice ?? existing.dealer_price ?? existing.wholesalePrice ?? 0)
      : (item.dealerPrice || item.wholesalePrice || 0)

    let custDiscPrice = null
    let custDiscPct = null
    let dealerDiscPrice = null
    let dealerDiscPct = null

    if (isPriceLocked && existing) {
      custDiscPrice = existing.customerDiscountPrice ?? existing.customer_discount_price ?? null
      custDiscPct = existing.customerDiscountPercent ?? existing.customer_discount_percent ?? null
      dealerDiscPrice = existing.dealerDiscountPrice ?? existing.dealer_discount_price ?? null
      dealerDiscPct = existing.dealerDiscountPercent ?? existing.dealer_discount_percent ?? null
    } else if (existing) {
      const existingCustDiscPrice = Number(existing.customerDiscountPrice ?? existing.customer_discount_price ?? 0)
      const existingCustDiscPct = Number(existing.customerDiscountPercent ?? existing.customer_discount_percent ?? 0)
      const existingDealerDiscPrice = Number(existing.dealerDiscountPrice ?? existing.dealer_discount_price ?? 0)
      const existingDealerDiscPct = Number(existing.dealerDiscountPercent ?? existing.dealer_discount_percent ?? 0)

      // Customer discount: Keep % and recompute Disc $
      if (existingCustDiscPct > 0 && existingCustDiscPct < 100 && customerPrice > 0) {
        const newDiscPrice = Math.round(customerPrice * (100 - existingCustDiscPct)) / 100
        if (newDiscPrice > 0 && newDiscPrice < customerPrice) {
          custDiscPrice = newDiscPrice
          custDiscPct = existingCustDiscPct
        } else {
          clearedCustomerDiscountSkus.push(item.sku)
          custDiscPrice = null
          custDiscPct = null
        }
      } else if (existingCustDiscPrice > 0 && customerPrice > 0) {
        if (customerPrice <= existingCustDiscPrice) {
          clearedCustomerDiscountSkus.push(item.sku)
          custDiscPrice = null
          custDiscPct = null
        } else {
          const computedPct = Math.round(((customerPrice - existingCustDiscPrice) / customerPrice) * 10000) / 100
          if (computedPct > 0 && computedPct < 100) {
            custDiscPrice = existingCustDiscPrice
            custDiscPct = computedPct
          } else {
            clearedCustomerDiscountSkus.push(item.sku)
            custDiscPrice = null
            custDiscPct = null
          }
        }
      }

      // Dealer discount: Keep % and recompute Disc $
      if (existingDealerDiscPct > 0 && existingDealerDiscPct < 100 && dealerPrice > 0) {
        const newDealerDiscPrice = Math.round(dealerPrice * (100 - existingDealerDiscPct)) / 100
        if (newDealerDiscPrice > 0 && newDealerDiscPrice < dealerPrice) {
          dealerDiscPrice = newDealerDiscPrice
          dealerDiscPct = existingDealerDiscPct
        } else {
          clearedDealerDiscountSkus.push(item.sku)
          dealerDiscPrice = null
          dealerDiscPct = null
        }
      } else if (existingDealerDiscPrice > 0 && dealerPrice > 0) {
        if (dealerPrice <= existingDealerDiscPrice) {
          clearedDealerDiscountSkus.push(item.sku)
          dealerDiscPrice = null
          dealerDiscPct = null
        } else {
          const computedDealerPct = Math.round(((dealerPrice - existingDealerDiscPrice) / dealerPrice) * 10000) / 100
          if (computedDealerPct > 0 && computedDealerPct < 100) {
            dealerDiscPrice = existingDealerDiscPrice
            dealerDiscPct = computedDealerPct
          } else {
            clearedDealerDiscountSkus.push(item.sku)
            dealerDiscPrice = null
            dealerDiscPct = null
          }
        }
      }
    }

    const row = {
      sku: item.sku,
      category: item.category || 'Certified Diamonds',
      shape: item.shape,
      carat: item.carat,
      color: item.color,
      clarity: item.clarity,
      cut: item.cut,
      polish: item.polish,
      symmetry: item.symmetry,
      fluorescence: item.fluorescence,
      lab: item.lab,
      certificate_number: item.certificateNumber,
      customer_price: customerPrice,
      customer_discount_price: custDiscPrice,
      customer_discount_percent: custDiscPct,
      dealer_price: dealerPrice,
      dealer_discount_price: dealerDiscPrice,
      dealer_discount_percent: dealerDiscPct,
      measurements: item.measurements,
      image_url: item.imageUrl,
      video_url: item.videoUrl,
      status: nextStatus,
      source: 'flomiz_api',
      deleted_at: null,
      deleted_by: null,
      updated_at: nowIso,
    }

    if (hasLocks) {
      row.price_locked = isPriceLocked
      row.status_locked = isStatusLocked
    }

    return row
  })

  if (supabaseReady() && dbRows.length > 0) {
    for (let i = 0; i < dbRows.length; i += 100) {
      const chunk = dbRows.slice(i, i + 100)
      try {
        await db('diamonds_inventory?on_conflict=sku', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates' },
          body: JSON.stringify(chunk),
        })
      } catch (err) {
        console.error(`Flomiz staging insert chunk ${i} failed:`, err.message)
        if (err.message && (err.message.includes('price_locked') || err.message.includes('status_locked') || err.message.includes('column'))) {
          const stripped = chunk.map(r => {
            const c = { ...r }
            delete c.price_locked
            delete c.status_locked
            return c
          })
          try {
            await db('diamonds_inventory?on_conflict=sku', {
              method: 'POST',
              headers: { Prefer: 'resolution=merge-duplicates' },
              body: JSON.stringify(stripped),
            })
          } catch (retryErr) {
            console.error(`Flomiz staging insert retry chunk ${i} failed:`, retryErr.message)
            throw retryErr
          }
        } else {
          throw err
        }
      }
    }
  }

  // Handle Flomiz-sourced active stones missing from a complete snapshot (sold or removed on Flomiz).
  // Locks do NOT prevent marking missing/sold Flomiz items hidden from the storefront, and never delete them.
  if (missingFlomizSkus.length > 0) {
    soldOrMissingHiddenCount += missingFlomizSkus.length
    if (supabaseReady()) {
      try {
        for (let i = 0; i < missingFlomizSkus.length; i += 50) {
          const chunk = missingFlomizSkus.slice(i, i + 50)
          const filterVals = chunk.map(s => `"${encodeURIComponent(s)}"`).join(',')
          await db(`diamonds_inventory?sku=in.(${filterVals})&deleted_at=is.null`, {
            method: 'PATCH',
            headers: { Prefer: 'return=minimal' },
            body: JSON.stringify({ status: 'hidden', updated_at: nowIso }),
          })
        }
      } catch (err) {
        console.warn('Marking missing Flomiz SKUs hidden in DB failed:', err.message)
      }
    }
  }

  // Also stage/update in local memoryInventory respecting locks & missing/sold handling
  const missingSkuSet = new Set(missingFlomizSkus)
  for (const mem of memoryInventory) {
    if (!mem.deletedAt && !mem.deleted_at && missingSkuSet.has(mem.sku)) {
      mem.status = 'hidden'
      mem.updatedAt = nowIso
      mem.updated_at = nowIso
    }
  }

  for (const row of dbRows) {
    const existing = memoryInventory.find(m => m.sku === row.sku)
    if (existing) {
      Object.assign(existing, {
        category: row.category,
        shape: row.shape,
        carat: row.carat,
        color: row.color,
        clarity: row.clarity,
        cut: row.cut,
        polish: row.polish,
        symmetry: row.symmetry,
        fluorescence: row.fluorescence,
        lab: row.lab,
        certificateNumber: row.certificate_number,
        measurements: row.measurements,
        imageUrl: row.image_url,
        videoUrl: row.video_url,
        customerPrice: row.customer_price,
        customerDiscountPrice: row.customer_discount_price,
        customerDiscountPercent: row.customer_discount_percent,
        dealerPrice: row.dealer_price,
        dealerDiscountPrice: row.dealer_discount_price,
        dealerDiscountPercent: row.dealer_discount_percent,
        price: row.customer_price,
        wholesalePrice: row.dealer_price,
        status: row.status,
        source: row.source,
        deletedAt: null,
        deleted_at: null,
        deletedBy: null,
        deleted_by: null,
        priceLocked: Boolean(row.price_locked),
        price_locked: Boolean(row.price_locked),
        statusLocked: Boolean(row.status_locked),
        status_locked: Boolean(row.status_locked),
        updatedAt: nowIso,
        updated_at: nowIso,
      })
    } else {
      memoryInventory.push({
        id: `flm-${row.sku}`,
        sku: row.sku,
        category: row.category,
        shape: row.shape,
        carat: row.carat,
        color: row.color,
        clarity: row.clarity,
        cut: row.cut,
        polish: row.polish,
        symmetry: row.symmetry,
        fluorescence: row.fluorescence,
        lab: row.lab,
        certificateNumber: row.certificate_number,
        measurements: row.measurements,
        imageUrl: row.image_url,
        videoUrl: row.video_url,
        customerPrice: row.customer_price,
        customerDiscountPrice: row.customer_discount_price,
        customerDiscountPercent: row.customer_discount_percent,
        dealerPrice: row.dealer_price,
        dealerDiscountPrice: row.dealer_discount_price,
        dealerDiscountPercent: row.dealer_discount_percent,
        price: row.customer_price,
        wholesalePrice: row.dealer_price,
        status: row.status,
        source: row.source,
        deletedAt: null,
        deleted_at: null,
        deletedBy: null,
        deleted_by: null,
        priceLocked: Boolean(row.price_locked),
        price_locked: Boolean(row.price_locked),
        statusLocked: Boolean(row.status_locked),
        status_locked: Boolean(row.status_locked),
        updatedAt: nowIso,
        updated_at: nowIso,
      })
    }
  }
  saveLocalInventory(memoryInventory)

  const notes = []
  if (skippedPriceLockedCount > 0) notes.push(`${skippedPriceLockedCount} manual price(s) preserved (locked)`)
  if (skippedStatusLockedCount > 0) notes.push(`${skippedStatusLockedCount} locked status(es) preserved`)
  if (skippedDeletedCount > 0) notes.push(`${skippedDeletedCount} soft-deleted skipped`)
  if (soldOrMissingHiddenCount > 0) notes.push(`${soldOrMissingHiddenCount} sold/missing from Flomiz hidden`)
  const clearedTotal = clearedCustomerDiscountSkus.length + clearedDealerDiscountSkus.length
  if (clearedTotal > 0) notes.push(`${clearedTotal} discount(s) cleared due to lower feed prices`)

  return json(res, 200, {
    success: true,
    count: dbRows.length,
    skippedDeletedCount,
    skippedPriceLockedCount,
    skippedStatusLockedCount,
    soldOrMissingHiddenCount,
    clearedDiscountsCount: clearedTotal,
    clearedCustomerDiscountSkus,
    clearedDealerDiscountSkus,
    message: `Synced ${dbRows.length} diamonds from Flomiz API.${notes.length > 0 ? ` (${notes.join('; ')}).` : ''}`,
  })
}

export async function handleTestFlomizConnection(req, res, admin) {
  if (!admin) {
    return json(res, 401, {
      success: false,
      code: 401,
      error: 'Admin authorization required. Please sign in to your administrator account.',
      message: 'Admin authorization required. Please sign in to your administrator account.',
    })
  }

  // Accept URL and Key directly from body if tested on-the-fly
  const body = await bodyJson(req).catch(() => ({}))
  if (body.baseUrl && !isAllowedFlomizUrl(body.baseUrl)) {
    return json(res, 400, {
      success: false,
      code: 400,
      error: 'Invalid Flomiz server URL.',
      message: 'Only official *.flomiz.com endpoints are allowed.',
    })
  }
  const rawBaseUrl = body.baseUrl || getFlomizBaseUrl() || ''
  const baseUrl = cleanFlomizBaseUrl(rawBaseUrl)
  const apiKey = (body.apiKey || getFlomizApiKey() || '').trim()

  if (body.baseUrl || body.apiKey) {
    setFlomizConfig(apiKey || undefined, baseUrl || undefined)
  }

  if (!apiKey) {
    return json(res, 400, {
      success: false,
      code: 400,
      error: 'Flomiz API Key is missing.',
      message: 'Please enter your issued Flomiz API Key (sk_live_...) before testing connection.',
    })
  }

  if (!baseUrl) {
    return json(res, 400, {
      success: false,
      code: 400,
      error: 'Flomiz Instance Base URL is missing.',
      message: 'Please enter your Flomiz server URL.',
    })
  }

  const endpoint = `${baseUrl}/api/stock-api/products?PerPage=1`
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), 9000)

  try {
    const response = await fetch(endpoint, {
      method: 'GET',
      headers: {
        'x-api-key': apiKey,
        'Accept': 'application/json',
      },
      signal: controller.signal,
    })
    clearTimeout(timeoutId)

    const contentType = response.headers.get('content-type') || ''
    const isJson = contentType.includes('application/json')
    const responseBody = isJson ? await response.json().catch(() => ({})) : await response.text().catch(() => '')

    if (response.status === 200) {
      const data = isJson ? responseBody : {}
      const total = data.PageContext?.TotalRecord ?? (Array.isArray(data.lstProduct) ? data.lstProduct.length : 0)
      return json(res, 200, {
        success: true,
        code: 200,
        message: `Connection successful! Connected to Flomiz B2B Stock API (${total} products currently available).`,
        endpoint,
        baseUrl,
        totalRecord: total,
      })
    }

    if (response.status === 401) {
      return json(res, 200, {
        success: false,
        code: 401,
        endpoint,
        baseUrl,
        error: 'Authentication failed (401). Origin allowlist rejected request.',
        message: 'Authentication failed (401): Flomiz rejected this request. Per Flomiz Stock API integration guidelines, your API Key is locked to an Origin / IP allowlist. Please contact your Flomiz administrator to register Hey Man Diamond website domain (heymandiamond.com) and hosting outbound IP in your key allowlist.',
      })
    }

    if (response.status === 404) {
      const isNextJsBilling = typeof responseBody === 'string' && (responseBody.includes('Page Not Found - Flomiz') || baseUrl.includes('billing.flomiz.com'))
      const diagnosticMsg = isNextJsBilling
        ? `Flomiz returned 404 Not Found at "${endpoint}". "billing.flomiz.com" is Flomiz's customer billing dashboard, not the inventory API server. The Stock API is hosted on Flomiz's ERP system (e.g. https://diamond.flomiz.com). Please check with Flomiz support for your dedicated API Server URL.`
        : `Flomiz returned 404 Not Found at "${endpoint}". The server instance at "${baseUrl}" does not expose the stock API endpoint.`

      return json(res, 200, {
        success: false,
        code: 404,
        endpoint,
        baseUrl,
        error: 'Flomiz Endpoint Not Found (404)',
        message: diagnosticMsg,
      })
    }

    const msg = isJson && responseBody?.Message
      ? `Flomiz responded with: ${responseBody.Message}`
      : `Flomiz responded with HTTP status ${response.status}.`

    return json(res, 200, {
      success: false,
      code: response.status,
      endpoint,
      baseUrl,
      error: `HTTP Error ${response.status}`,
      message: msg,
    })
  } catch (err) {
    clearTimeout(timeoutId)
    const errMsg = err?.message || 'Network error'
    const isDnsError = errMsg.includes('ENOTFOUND') || errMsg.includes('getaddrinfo')
    const userFriendlyMsg = isDnsError
      ? `Could not resolve domain "${baseUrl}". "www.billing.flomiz.com" does not exist in public DNS. Please use billing.flomiz.com or diamond.flomiz.com without "www."`
      : `Network connection to Flomiz failed: ${errMsg}`

    return json(res, 200, {
      success: false,
      code: 504,
      endpoint,
      baseUrl,
      error: isDnsError ? 'DNS Resolution Failed' : 'Connection Failed',
      message: userFriendlyMsg,
    })
  }
}

export async function handleUpdateFlomizConfig(req, res, admin) {
  if (!admin) return json(res, 401, { error: 'Admin authorization required.', message: 'Admin authorization required.' })
  const body = await bodyJson(req).catch(() => ({}))
  if (body.apiKey) setFlomizConfig(body.apiKey, body.baseUrl)
  else if (body.baseUrl) setFlomizConfig(undefined, body.baseUrl)

  return json(res, 200, {
    success: true,
    message: 'Flomiz configuration updated successfully.',
    baseUrl: getFlomizBaseUrl(),
    apiKeyConfigured: Boolean(getFlomizApiKey()),
    keyPrefix: getFlomizApiKey() ? `${getFlomizApiKey().slice(0, 10)}...` : null,
  })
}

/**
 * Returns the authoritative server-side effective price for a stone, respecting
 * audience discounts (customer vs approved dealer).
 */
export async function getEffectiveDiamondPrice(sku, isApprovedDealer = false) {
  const cleanSku = String(sku || '').trim()
  if (!cleanSku) return 0

  let item = null
  if (supabaseReady()) {
    try {
      const rows = await db(`diamonds_inventory?sku=eq.${encodeURIComponent(cleanSku)}&select=customer_price,customer_discount_price,dealer_price,dealer_discount_price&limit=1`)
      if (Array.isArray(rows) && rows.length > 0) {
        item = rows[0]
      }
    } catch {
      // ignore
    }
  }

  if (!item) {
    const mem = memoryInventory.find(m => m.sku === cleanSku || m.id === cleanSku)
    if (mem) {
      item = {
        customer_price: mem.customerPrice ?? mem.price,
        customer_discount_price: mem.customerDiscountPrice ?? null,
        dealer_price: mem.dealerPrice ?? mem.wholesalePrice,
        dealer_discount_price: mem.dealerDiscountPrice ?? null,
      }
    }
  }

  if (!item) return 0

  if (isApprovedDealer) {
    if (item.dealer_discount_price !== null && item.dealer_discount_price !== undefined) {
      return Number(item.dealer_discount_price)
    }
    return Number(item.dealer_price) || 0
  }

  if (item.customer_discount_price !== null && item.customer_discount_price !== undefined) {
    return Number(item.customer_discount_price)
  }
  return Number(item.customer_price) || 0
}

export function getInventoryItemBySku(sku) {
  return memoryInventory.find(m => m.sku === sku || m.id === sku) || null
}
