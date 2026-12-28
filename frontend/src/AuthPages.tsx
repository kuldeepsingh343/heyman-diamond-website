import './AuthPages.css'
import { useState, useEffect, useRef, useCallback, useMemo, Fragment } from 'react'
import type { FormEvent, ChangeEvent } from 'react'
import { parseAuthStatusFromHash } from './routeUtils'
import type { PromotionOffer } from './OffersHero'
import { getDiamondMedia } from './diamondUtils'
import { computeAudiencePricingDraft, validateRowDiscount } from './discountHelpers'
import { sanitizeAdminDiamonds } from './inventoryUtils'

type Mode = 'signup-customer' | 'signup-dealer' | 'signin' | 'account' | 'admin' | 'forgot-password' | 'reset-password'
type AccountTab = 'overview' | 'cart' | 'profile' | 'orders' | 'admin-orders' | 'admin-inquiries' | 'tools' | 'dealers' | 'offers' | 'reviews' | 'team'

export interface AdminInquiryItem {
  id: string
  inquiry_number: number
  user_id?: string | null
  diamond_sku: string
  diamond_shape?: string | null
  diamond_carat?: number | null
  diamond_color?: string | null
  diamond_clarity?: string | null
  diamond_cut?: string | null
  diamond_price?: number | null
  diamond_details?: {
    certificateNumber?: string
    measurements?: string
    lab?: string
    imageUrl?: string
    audience?: string
    inquiryType?: string
    companyName?: string | null
  }
  customer_name: string
  customer_email: string
  customer_phone?: string | null
  remarks: string
  status: 'new' | 'in_progress' | 'replied' | 'closed'
  admin_reply?: string | null
  replied_at?: string | null
  replied_by?: string | null
  created_at: string
  updated_at: string
}

export interface StaffPermissions {
  can_manage_inventory?: boolean
  can_manage_orders?: boolean
  can_review_kyc?: boolean
  can_manage_reviews?: boolean
  can_delete_reviews?: boolean
  can_manage_promotions?: boolean
  can_manage_users?: boolean
  can_manage_team?: boolean
}

export interface StaffMember {
  id: string
  user_id?: string
  email: string
  full_name: string
  role?: 'super_admin' | 'admin' | 'sales_manager' | 'operations_manager'
  role_title: string
  is_super_admin?: boolean
  is_active?: boolean
  status?: string
  created_at?: string
  updated_at?: string
  permissions: StaffPermissions
}

export interface AdminReviewItem {
  id: string
  customer_name: string
  customer_email?: string
  rating: number
  remarks: string
  status: string
  submitted_at: string
  reply?: string | null
  reply_created_at?: string | null
}

export interface DealerApplication {
  id: string
  user_id: string
  status: string
  registered_business_name: string
  primary_contact: string
  primary_email: string
  business_phone?: string
  business_address?: { address?: string } | string
  submitted_at: string
  reviewed_at?: string
}

export interface UserProfile {
  id?: string
  email: string
  full_name?: string
  phone?: string
  address?: string
  gender?: string
  account_type?: 'customer' | 'dealer' | 'admin'
  dealer_status?: string
  avatar_url?: string | null
  role?: 'super_admin' | 'admin' | 'sales_manager' | 'operations_manager'
  role_title?: string
  is_super_admin?: boolean
  is_admin?: boolean
  permissions?: StaffPermissions
}

export interface DiamondItem {
  sku: string
  shape: string
  carat: number
  color: string
  clarity: string
  cut: string
  polish?: string
  symmetry?: string
  fluorescence?: string
  lab: string
  certificateNumber: string
  price: number
  listPrice?: number
  discountPrice?: number | null
  discountPercent?: number | null
  customerPrice?: number
  wholesalePrice?: number
  dealerPrice?: number
  measurements?: string
  stockQuantity?: number
  status?: string
  imageUrl?: string | null
  videoUrl?: string | null
}

export interface DiamondMediaItem {
  id: string
  diamond_id: string
  type: 'image' | 'video'
  storage_path: string
  public_url: string
  sort_order: number
  is_primary: boolean
  alt_text?: string
  created_at?: string
}

export interface CartItem extends DiamondItem {
  quantity: number
  customQuotePrice?: number | null
  isCustomQuote?: boolean
}

export interface AdminQuoteItem {
  id?: string
  flomiz_sku: string
  product_name: string
  quantity: number
  current_unit_price: number
  requested_unit_price: number
  product_snapshot?: {
    submitted_snapshot?: unknown
    server_effective_unit_price?: number
    catalog_unit_price?: number
    customer_requested_price?: number
    is_custom_offer?: boolean
    audience?: string
    sku?: string
    flomiz_sku?: string
    shape?: string
    carat?: number
    color?: string
    clarity?: string
    cut?: string
    lab?: string
    certificateNumber?: string
    price?: number
    disclaimer?: string
  }
}

export interface AdminQuote {
  id: string
  quote_number?: string | number
  order_number?: string | number
  user_id?: string
  customer_name: string
  customer_email: string
  customer_message?: string
  status: 'new' | 'under_review' | 'counter_offered' | 'accepted' | 'declined' | 'converted_to_order' | 'closed' | string
  created_at: string
  updated_at?: string
  quote_request_items?: AdminQuoteItem[]
}

interface UserOrder {
  id: string
  quote_number?: string | number
  order_number?: string | number
  customer_name: string
  customer_email?: string
  status: string
  created_at: string
  customer_message?: string
  quote_request_items?: Array<{
    id?: string
    flomiz_sku: string
    product_name: string
    quantity: number
    current_unit_price?: number
    requested_unit_price?: number
    product_snapshot?: {
      sku?: string
    flomiz_sku?: string
      shape?: string
      carat?: number
      color?: string
      clarity?: string
      cut?: string
      lab?: string
      certificateNumber?: string
      price?: number
      catalog_unit_price?: number
      customer_requested_price?: number
      is_custom_offer?: boolean
      audience?: string
      disclaimer?: string
    }
  }>
}

function formatOrderStatus(status: string): string {
  switch (status) {
    case 'new':
    case 'pending':
      return 'Under Sales Review'
    case 'under_review':
      return 'In Review'
    case 'accepted':
    case 'confirmed':
      return 'Confirmed & Approved'
    case 'counter_offered':
      return 'Counter-Offer Ready'
    case 'declined':
    case 'rejected':
      return 'Declined'
    case 'converted_to_order':
      return 'Order In Fulfillment'
    case 'closed':
    case 'completed':
      return 'Completed'
    default:
      return status.replace(/_/g, ' ')
  }
}

export interface AdminDiamond {
  id?: string
  sku: string
  category: string
  shape: string
  carat: number
  color: string
  clarity: string
  cut?: string
  polish?: string
  symmetry?: string
  fluorescence?: string
  lab?: string
  certificateNumber?: string
  customerPrice: number
  customerDiscountPrice?: number | null
  customerDiscountPercent?: number | null
  customerEffectivePrice?: number
  dealerPrice: number
  dealerDiscountPrice?: number | null
  dealerDiscountPercent?: number | null
  dealerEffectivePrice?: number
  deletedAt?: string | null
  stockQuantity?: number
  priceLocked?: boolean
  statusLocked?: boolean
  updatedAt?: string | null
  status: 'published' | 'pending_review' | 'hidden'
  source?: string
  imageUrl?: string | null
  videoUrl?: string | null
}

export interface BulkPreviewRow {
  id: string
  sku: string
  oldCustomerListPrice: number
  newCustomerListPrice: number
  oldCustomerSalePrice: number
  newCustomerSalePrice: number
  oldCustomerDiscountPercent?: number | null
  newCustomerDiscountPercent?: number | null
  oldDealerListPrice: number
  newDealerListPrice: number
  oldDealerSalePrice: number
  newDealerSalePrice: number
  oldDealerDiscountPercent?: number | null
  newDealerDiscountPercent?: number | null
  oldStatus: string
  newStatus: string
  warning?: string | null
}

export interface BulkPreviewResult {
  valid: boolean
  canApply: boolean
  action: string
  target: string
  operation: string
  roundToNearestDollar: boolean
  affectedCount: number
  skippedCount: number
  errorCount: number
  warningCount: number
  previewRows: BulkPreviewRow[]
  skipped: Array<{ id: string; sku: string; reason: string }>
  errors: Array<{ id: string; sku: string; reason: string }>
  warnings: Array<{ id: string; sku: string; message: string }>
  summary: string
  previewToken?: string
}

export interface BulkBatchSummary {
  id: string
  action: string
  summary: string
  affectedCount: number
  undoneAt?: string | null
  createdAt: string
}

export type BulkActionType =
  | 'bulk_price_update'
  | 'bulk_discount_update'
  | 'bulk_status_update'
  | 'bulk_delete'
  | 'bulk_soft_delete'
  | 'bulk_unlock'

export interface DiamondRowDraft {
  category?: string
  stockQuantity?: number
  stockQuantityInput?: string
  customerPrice?: number
  customerPriceInput?: string
  customerDiscountPrice?: number | null
  customerDiscountPriceInput?: string
  customerDiscountPercent?: number | null
  customerDiscountPercentInput?: string
  customerDiscountError?: string | null
  dealerPrice?: number
  dealerPriceInput?: string
  dealerDiscountPrice?: number | null
  dealerDiscountPriceInput?: string
  dealerDiscountPercent?: number | null
  dealerDiscountPercentInput?: string
  dealerDiscountError?: string | null
  isDirty?: boolean
}

export interface DiamondMediaItem {
  id: string
  diamond_id: string
  type: 'image' | 'video'
  storage_path: string
  public_url: string
  sort_order: number
  is_primary: boolean
  alt_text?: string
  created_at?: string
}

function getInitialStatus(): { text: string; kind: 'info' | 'error' | 'success' } {
  if (typeof window === 'undefined') return { text: '', kind: 'info' }
  const result = parseAuthStatusFromHash(window.location.hash)
  if (result.accessToken) {
    localStorage.setItem('hmd_access_token', result.accessToken)
    if (result.refreshToken) localStorage.setItem('hmd_refresh_token', result.refreshToken)
    if (result.intent) {
      try {
        sessionStorage.setItem('hmd_social_intent', result.intent)
      } catch {
        // ignore storage error
      }
    }
    if (result.accountType) {
      try {
        sessionStorage.setItem('hmd_social_account_type', result.accountType)
      } catch {
        // ignore storage error
      }
    }
    window.history.replaceState(null, '', window.location.pathname + '#signin')
  } else if (result.kind === 'error') {
    window.history.replaceState(null, '', window.location.pathname + '#signin')
  }
  return { text: result.text, kind: result.kind }
}

async function authFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
  onSessionExpired?: () => void
): Promise<Response> {
  const token = typeof window !== 'undefined' ? localStorage.getItem('hmd_access_token') || '' : ''
  const headers = new Headers(init?.headers || {})
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`)
  }

  let res = await fetch(input, { ...init, headers })

  if (res.status === 401 && typeof window !== 'undefined') {
    const refreshToken = localStorage.getItem('hmd_refresh_token')
    if (refreshToken) {
      try {
        const refreshRes = await fetch('/api/auth/refresh', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken }),
        })
        if (refreshRes.ok) {
          const refreshData = await refreshRes.json()
          if (refreshData.accessToken) {
            localStorage.setItem('hmd_access_token', refreshData.accessToken)
            if (refreshData.refreshToken) {
              localStorage.setItem('hmd_refresh_token', refreshData.refreshToken)
            }
            if (refreshData.user) {
              localStorage.setItem('hmd_user', JSON.stringify(refreshData.user))
            }
            const retryHeaders = new Headers(init?.headers || {})
            retryHeaders.set('Authorization', `Bearer ${refreshData.accessToken}`)
            res = await fetch(input, { ...init, headers: retryHeaders })
            return res
          }
        }
      } catch (err) {
        console.warn('Auto token refresh attempt failed:', err)
      }
    }

    if (res.status === 401 && onSessionExpired) {
      onSessionExpired()
    }
  }

  return res
}

function CustomerReviewsLogo({ size = 56 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      style={{ display: 'inline-block', verticalAlign: 'middle', flexShrink: 0 }}
    >
      {/* Top Left Star (Antique Gold) */}
      <path
        d="M12.5 8.9 L13.9 12.6 L17.8 12.8 L14.8 15.2 L15.8 19.0 L12.5 16.9 L9.2 19.0 L10.2 15.2 L7.2 12.8 L11.1 12.6 Z"
        fill="#d1ae58"
      />
      <path
        d="M12.5 8.9 L13.9 12.6 L17.8 12.8 L14.8 15.2 L15.8 19.0 L12.5 16.9 Z"
        fill="#b38d34"
      />

      {/* Top Right Star (Antique Gold) */}
      <path
        d="M51.5 8.9 L52.9 12.6 L56.8 12.8 L53.8 15.2 L54.8 19.0 L51.5 16.9 L48.2 19.0 L49.2 15.2 L46.2 12.8 L50.1 12.6 Z"
        fill="#d1ae58"
      />
      <path
        d="M51.5 8.9 L52.9 12.6 L56.8 12.8 L53.8 15.2 L54.8 19.0 L51.5 16.9 Z"
        fill="#b38d34"
      />

      {/* Top Center Star (Larger Royal Gold) */}
      <path
        d="M32 2.7 L33.9 7.8 L39.4 8.1 L35.1 11.5 L36.6 16.8 L32 13.8 L27.4 16.8 L28.9 11.5 L24.6 8.1 L30.1 7.8 Z"
        fill="#dfb960"
      />
      <path
        d="M32 2.7 L33.9 7.8 L39.4 8.1 L35.1 11.5 L36.6 16.8 L32 13.8 Z"
        fill="#b38d34"
      />

      {/* Left Customer (Background Layer) */}
      <circle cx="14.5" cy="32.5" r="5.4" fill="#eedfc5" />
      <path d="M14.5 27.1 A5.4 5.4 0 0 1 14.5 37.9 Z" fill="#dfc9a3" />
      <path
        d="M5.5 52 V45.5 C5.5 41.2 9 38.5 13.5 38.5 H19.5 C21.2 38.5 22.8 39.2 23.8 40.4 V52 Z"
        fill="#244b38"
      />
      <path
        d="M14.5 38.5 H19.5 C21.2 38.5 22.8 39.2 23.8 40.4 V52 H14.5 Z"
        fill="#1a392a"
      />

      {/* Right Customer (Background Layer) */}
      <circle cx="49.5" cy="32.5" r="5.4" fill="#eedfc5" />
      <path d="M49.5 27.1 A5.4 5.4 0 0 1 49.5 37.9 Z" fill="#dfc9a3" />
      <path
        d="M40.2 52 V40.4 C41.2 39.2 42.8 38.5 44.5 38.5 H50.5 C55 38.5 58.5 41.2 58.5 45.5 V52 Z"
        fill="#244b38"
      />
      <path
        d="M49.5 38.5 H50.5 C55 38.5 58.5 41.2 58.5 45.5 V52 H49.5 Z"
        fill="#1a392a"
      />

      {/* Center Customer (Foreground Hero - Royal Emerald & Champagne) */}
      <circle cx="32" cy="30.5" r="7.5" fill="#f4e8d4" />
      <path d="M32 23 A7.5 7.5 0 0 1 32 38 Z" fill="#e5d1b0" />
      <path
        d="M24.5 29.8 C24.5 24.8 27.9 21.8 32 21.8 C36.1 21.8 39.5 24.8 39.5 29.8 C37.2 29.5 34.8 28.4 33.2 26.8 C31.4 28.6 28 29.8 24.5 29.8 Z"
        fill="#4f3929"
      />
      <path
        d="M32 21.8 C36.1 21.8 39.5 24.8 39.5 29.8 C37.2 29.5 34.8 28.4 33.2 26.8 C32.8 27.2 32.4 27.5 32 27.8 Z"
        fill="#3c2a1d"
      />

      {/* Center Torso */}
      <path
        d="M17.5 60 V48.5 C17.5 43.2 21.8 39.5 27.2 39.5 H36.8 C42.2 39.5 46.5 43.2 46.5 48.5 V60 Z"
        fill="#163d28"
      />
      <path
        d="M32 39.5 H36.8 C42.2 39.5 46.5 43.2 46.5 48.5 V60 H32 Z"
        fill="#0e271a"
      />
      {/* Subtle Sleeve Seam Accents */}
      <rect x="23" y="49" width="2.2" height="11" rx="1.1" fill="#0e271a" opacity="0.7" />
      <rect x="38.8" y="49" width="2.2" height="11" rx="1.1" fill="#07170f" opacity="0.65" />
    </svg>
  )
}

function InventoryPricingLogo({ size = 56 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      style={{ display: 'inline-block', verticalAlign: 'middle', flexShrink: 0 }}
    >
      {/* Inventory Clipboard Sheet */}
      <rect x="7" y="11" width="36" height="46" rx="4.5" fill="#f7f4ec" stroke="#0e271a" strokeWidth="2.4" />
      {/* Subtle Left Edge Highlight / Shading */}
      <path d="M11.5 12.2 H13 V55.8 H11.5 C9.4 55.8 8.2 54.4 8.2 52.5 V15.5 C8.2 13.6 9.4 12.2 11.5 12.2 Z" fill="#e6decb" />

      {/* 4 List Rows (Champagne Dots + Royal Emerald Lines) */}
      <circle cx="14.5" cy="26" r="2" fill="#e2be6c" stroke="#0e271a" strokeWidth="1.6" />
      <line x1="20" y1="26" x2="36.5" y2="26" stroke="#0e271a" strokeWidth="2.4" strokeLinecap="round" />

      <circle cx="14.5" cy="33" r="2" fill="#e2be6c" stroke="#0e271a" strokeWidth="1.6" />
      <line x1="20" y1="33" x2="34.5" y2="33" stroke="#0e271a" strokeWidth="2.4" strokeLinecap="round" />

      <circle cx="14.5" cy="40" r="2" fill="#e2be6c" stroke="#0e271a" strokeWidth="1.6" />
      <line x1="20" y1="40" x2="31" y2="40" stroke="#0e271a" strokeWidth="2.4" strokeLinecap="round" />

      <circle cx="14.5" cy="47" r="2" fill="#e2be6c" stroke="#0e271a" strokeWidth="1.6" />
      <line x1="20" y1="47" x2="29" y2="47" stroke="#0e271a" strokeWidth="2.4" strokeLinecap="round" />

      {/* Top Centered Dual-Price Dollar Badge (Royal Emerald + Gold $) */}
      <circle cx="25" cy="11.5" r="8.5" fill="#163d28" stroke="#0e271a" strokeWidth="2.2" />
      <path
        d="M25 6.4 V16.6 M27.3 8.8 C27.3 7.7 26.2 7.1 24.9 7.1 C23.5 7.1 22.6 7.8 22.6 8.8 C22.6 9.9 23.7 10.3 25 10.6 C26.4 10.9 27.5 11.4 27.5 12.6 C27.5 13.7 26.4 14.5 24.9 14.5 C23.5 14.5 22.4 13.8 22.4 12.7"
        stroke="#dfb960"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Bottom-Right Inventory Package Cube Badge (Antique Gold + Emerald Cube) */}
      <circle cx="44.5" cy="45" r="13.5" fill="#e2be6c" stroke="#0e271a" strokeWidth="2.4" />
      <path d="M54.3 35.8 A13.5 13.5 0 0 1 35 54.6 A13.5 13.5 0 0 0 54.3 35.8 Z" fill="#cca043" />

      {/* Isometric Cube Inside Badge */}
      <polygon points="44.5,37 52,41.2 44.5,45.3 37,41.2" fill="#215238" stroke="#0e271a" strokeWidth="1.8" strokeLinejoin="round" />
      <polygon points="37,41.2 44.5,45.3 44.5,53.5 37,49.4" fill="#f7f4ec" stroke="#0e271a" strokeWidth="1.8" strokeLinejoin="round" />
      <polygon points="52,41.2 44.5,45.3 44.5,53.5 52,49.4" fill="#dcd1ba" stroke="#0e271a" strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  )
}

function CustomerInquiriesLogo({ size = 56 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      style={{ display: 'inline-block', verticalAlign: 'middle', flexShrink: 0 }}
    >
      {/* Outer Orbit Arrows (Royal Emerald Ink) */}
      <path
        d="M42.5 8.5 A26 26 0 0 0 6.2 32.5"
        stroke="#0e271a"
        strokeWidth="2.3"
        strokeLinecap="round"
      />
      <path
        d="M3.2 29.3 L6.2 33.2 L9.8 29.6"
        stroke="#0e271a"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M31.5 58 A26 26 0 0 0 57.5 25"
        stroke="#0e271a"
        strokeWidth="2.3"
        strokeLinecap="round"
      />

      {/* Specialist Hair Back Layer */}
      <path
        d="M22.5 27 C22.5 21 26.8 18 32 18 C37.2 18 41.5 21 41.5 27 V38.5 C41.5 39.8 40.5 40.8 39.2 40.8 H24.8 C23.5 40.8 22.5 39.8 22.5 38.5 Z"
        fill="#5c412f"
        stroke="#0e271a"
        strokeWidth="2.1"
      />

      {/* Specialist Torso & Royal Emerald Blazer */}
      <path
        d="M17.5 50.5 V45 C17.5 41.5 20.8 39.2 25 39.2 H39 C43.2 39.2 46.5 41.5 46.5 45 V50.5 Z"
        fill="#163d28"
        stroke="#0e271a"
        strokeWidth="2.1"
        strokeLinejoin="round"
      />
      {/* Ivory Inner Top & Neck */}
      <path d="M28.5 36.5 H35.5 V40.5 L32 45 L28.5 40.5 Z" fill="#f4e8d4" stroke="#0e271a" strokeWidth="1.9" strokeLinejoin="round" />
      <path d="M26.5 39.2 L32 46.5 L37.5 39.2" stroke="#0e271a" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M28 41.2 L32 46.5 L36 41.2 L34.8 50.5 H29.2 Z" fill="#f7f4ec" stroke="#0e271a" strokeWidth="1.6" strokeLinejoin="round" />

      {/* Head & Parted Hair */}
      <ellipse cx="32" cy="28.5" rx="7.2" ry="8.4" fill="#f4e8d4" stroke="#0e271a" strokeWidth="2.1" />
      <path
        d="M24.8 27 C25 22.2 28.2 19.8 32 19.8 C35.8 19.8 39 22.2 39.2 27 C36.5 26.5 34.4 25.1 33 23.4 C31 25.3 28 26.7 24.8 27 Z"
        fill="#5c412f"
        stroke="#0e271a"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />

      {/* Headset Band, Ear Cups & Boom Mic */}
      <path
        d="M22.2 28 C22.2 14.5 41.8 14.5 41.8 28"
        stroke="#0e271a"
        strokeWidth="4.2"
        strokeLinecap="round"
      />
      <path
        d="M22.8 25.5 C24 15.8 40 15.8 41.2 25.5"
        stroke="#f7f4ec"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <rect x="20.2" y="25.5" width="4.4" height="7.5" rx="2.1" fill="#244b38" stroke="#0e271a" strokeWidth="2" />
      <rect x="39.4" y="25.5" width="4.4" height="7.5" rx="2.1" fill="#244b38" stroke="#0e271a" strokeWidth="2" />
      <path d="M41.5 33 C41.2 35.6 38.2 36.2 33.8 36.2" stroke="#0e271a" strokeWidth="2" strokeLinecap="round" />
      <rect x="31.2" y="34.9" width="3.8" height="2.6" rx="1.3" fill="#0e271a" />

      {/* Top-Right Inquiry Chat Bubble (Antique Gold) */}
      <path
        d="M42.5 5 H57.5 A3.5 3.5 0 0 1 61 8.5 V18.5 A3.5 3.5 0 0 1 57.5 22 H50.5 L45.5 26.5 V22 H42.5 A3.5 3.5 0 0 1 39 18.5 V8.5 A3.5 3.5 0 0 1 42.5 5 Z"
        fill="#e2be6c"
        stroke="#0e271a"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      <line x1="44" y1="11.2" x2="56" y2="11.2" stroke="#0e271a" strokeWidth="2.2" strokeLinecap="round" />
      <line x1="44" y1="15.8" x2="51.2" y2="15.8" stroke="#0e271a" strokeWidth="2.2" strokeLinecap="round" />
      <line x1="54.2" y1="15.8" x2="56" y2="15.8" stroke="#0e271a" strokeWidth="2.2" strokeLinecap="round" />

      {/* Bottom-Left Phone Receiver (Antique Gold) */}
      <path
        d="M7 40.5 C7 38.6 8.5 37.2 10.4 37.2 H13.5 C15 37.2 16.2 38.2 16.5 39.6 L17.1 42.2 C17.3 43.3 16.9 44.4 16 45.1 L14.7 46.1 C15.9 48.4 17.8 50.3 20.1 51.5 L21.1 50.2 C21.8 49.3 22.9 48.9 24 49.1 L26.6 49.7 C28 50 29 51.2 29 52.7 V55.8 C29 57.7 27.6 59.2 25.7 59.2 C15.4 59.2 7 50.8 7 40.5 Z"
        fill="#e2be6c"
        stroke="#0e271a"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export default function AuthPages({
  mode,
  onUserChange,
}: {
  mode: string
  onUserChange?: (user: UserProfile | null) => void
}) {
  const current = (['signup-customer', 'signup-dealer', 'signin', 'account', 'admin', 'forgot-password', 'reset-password'].includes(mode) ? mode : 'signin') as Mode
  const dealer = current === 'signup-dealer'
  const signup = current === 'signup-customer' || current === 'signup-dealer'
  const isForgotPassword = current === 'forgot-password'
  const isResetPassword = current === 'reset-password'

  // ── user session state ──────────────────────────────────────────────────
  const [user, setUser] = useState<UserProfile | null>(() => {
    if (typeof window === 'undefined') return null
    const token = localStorage.getItem('hmd_access_token')
    const saved = localStorage.getItem('hmd_user')
    if (token && saved) {
      try {
        const parsed = JSON.parse(saved)
        return parsed
      } catch {
        return null
      }
    }
    return null
  })

  const [activeTab, setActiveTab] = useState<AccountTab>(() => {
    if (typeof window !== 'undefined') {
      const savedTab = localStorage.getItem('hmd_active_tab') as AccountTab | null
      if (savedTab && ['overview', 'cart', 'profile', 'orders', 'tools', 'dealers', 'promotions'].includes(savedTab)) {
        localStorage.removeItem('hmd_active_tab')
        return savedTab
      }
    }
    return 'overview'
  })

  // ── signup / signin form state ──────────────────────────────────────────
  const [fullName, setFullName] = useState('')
  const [address, setAddress] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [gender, setGender] = useState('prefer_not_to_say')
  const [companyName, setCompanyName] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)

  // ── reCAPTCHA state ─────────────────────────────────────────────────────
  const [captchaToken, setCaptchaToken] = useState('')
  const recaptchaContainerRef = useRef<HTMLDivElement>(null)
  const recaptchaWidgetIdRef = useRef<number | null>(null)
  const [recaptchaSiteKey, setRecaptchaSiteKey] = useState<string>(() =>
    ((import.meta.env.VITE_RECAPTCHA_SITE_KEY as string) || '').trim()
  )

  // ── async / UX state ────────────────────────────────────────────────────
  const [status, setStatus] = useState<{ text: string; kind: 'info' | 'error' | 'success' }>(getInitialStatus)
  const [busy, setBusy] = useState(false)
  const [resendBusy, setResendBusy] = useState(false)
  const [canResend, setCanResend] = useState(false)
  const [needsSignupPrompt, setNeedsSignupPrompt] = useState(false)
  const [needsSigninPrompt, setNeedsSigninPrompt] = useState(false)

  // ── profile editing state ───────────────────────────────────────────────
  const [editName, setEditName] = useState(user?.full_name || '')
  const [editPhone, setEditPhone] = useState(user?.phone || '')
  const [editAddress, setEditAddress] = useState(user?.address || '')
  const [editGender, setEditGender] = useState(user?.gender || 'prefer_not_to_say')
  const [profileSaving, setProfileSaving] = useState(false)
  const [profileMsg, setProfileMsg] = useState<{ text: string; kind: 'info' | 'error' | 'success' } | null>(null)

  // ── catalog pricing sync state (for cart items) ─────────────────────────
  const [catalogItems, setCatalogItems] = useState<DiamondItem[]>([])

  // ── cart state ──────────────────────────────────────────────────────────
  const [cart, setCart] = useState<CartItem[]>(() => {
    if (typeof window === 'undefined') return []
    try {
      const token = localStorage.getItem('hmd_access_token')
      const raw = localStorage.getItem('hmd_user')
      const isGuestActive = sessionStorage.getItem('hmd_guest_cart_active') === 'true'
      const saved = localStorage.getItem('hmd_cart')
      if (!token && !raw && !isGuestActive && !saved) {
        return []
      }
      return saved ? JSON.parse(saved) : []
    } catch {
      return []
    }
  })
  const [submittingCart, setSubmittingCart] = useState(false)
  const [cartMsg, setCartMsg] = useState<{ text: string; kind: 'info' | 'error' | 'success' } | null>(null)

  // ── cart & checkout fulfillment state ────────────────────────────────────
  const [checkoutAddress, setCheckoutAddress] = useState(user?.address || '')
  const [checkoutPhone, setCheckoutPhone] = useState(user?.phone || '')
  const [deliveryPreference, setDeliveryPreference] = useState<'Armored Courier (Insured)' | 'Diamond District Office Pick-Up'>('Armored Courier (Insured)')
  const [orderNotes, setOrderNotes] = useState('')
  const [submittedQuoteSummary, setSubmittedQuoteSummary] = useState<{
    quoteNumber: string | number
    quoteId?: string
    estimatedTotal: number
    itemsCount: number
    deliveryPreference: string
    shippingAddress: string
    hasCustomOffer?: boolean
  } | null>(null)
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null)

  // ── custom quote offer state in cart ─────────────────────────────────────
  const [editingCustomQuoteSkus, setEditingCustomQuoteSkus] = useState<Record<string, boolean>>({})

  // ── Admin Orders from Website State ──────────────────────────────────────
  const [adminQuotes, setAdminQuotes] = useState<AdminQuote[]>([])
  const [loadingAdminQuotes, setLoadingAdminQuotes] = useState(false)
  const [adminQuotesUnread, setAdminQuotesUnread] = useState(0)
  const [adminQuotesFilter, setAdminQuotesFilter] = useState<string>('all')
  const [adminQuotesSearch, setAdminQuotesSearch] = useState<string>('')
  const [expandedAdminOrderId, setExpandedAdminOrderId] = useState<string | null>(null)
  const [adminQuoteActionBusy, setAdminQuoteActionBusy] = useState<string | null>(null)
  const [adminQuoteMsg, setAdminQuoteMsg] = useState<{ text: string; kind: 'info' | 'error' | 'success' } | null>(null)
  const [activeCounterQuoteId, setActiveCounterQuoteId] = useState<string | null>(null)
  const [counterPriceInput, setCounterPriceInput] = useState<string>('')
  const [counterNoteInput, setCounterNoteInput] = useState<string>('')

  // ── Admin Diamond Inquiries State ────────────────────────────────────────
  const [adminInquiries, setAdminInquiries] = useState<AdminInquiryItem[]>([])
  const [loadingAdminInquiries, setLoadingAdminInquiries] = useState(false)
  const [adminInquiriesUnread, setAdminInquiriesUnread] = useState(0)
  const [adminInquirySearch, setAdminInquirySearch] = useState('')
  const [adminInquiryFilter, setAdminInquiryFilter] = useState<string>('all')
  const [replyingInquiryId, setReplyingInquiryId] = useState<string | null>(null)
  const [adminReplyText, setAdminReplyText] = useState('')
  const [adminReplySubmitting, setAdminReplySubmitting] = useState(false)
  const [adminInquiryMsg, setAdminInquiryMsg] = useState<{ text: string; kind: 'info' | 'error' | 'success' } | null>(null)

  // ── Admin Email Notification Settings State (sales@heymandiamond.com) ───
  const [emailConfigStatus, setEmailConfigStatus] = useState<{
    configured: boolean
    activeProvider: string
    providerPref: string
    notificationEmail: string
    fromEmail: string
    hasResendKey: boolean
    hasBrevoKey: boolean
    hasSendgridKey: boolean
    smtpHost: string
    smtpPort: number
    smtpUser: string
    hasSmtpPass: boolean
    smtpSecure: boolean
  } | null>(null)
  const [showEmailConfigPanel, setShowEmailConfigPanel] = useState(false)
  const [emailProviderInput, setEmailProviderInput] = useState<'auto' | 'brevo' | 'resend' | 'sendgrid' | 'smtp'>('brevo')
  const [emailNotifTarget, setEmailNotifTarget] = useState('sales@heymandiamond.com')
  const [emailFromInput, setEmailFromInput] = useState('sales@heymandiamond.com')
  const [emailBrevoKeyInput, setEmailBrevoKeyInput] = useState('')
  const [emailResendKeyInput, setEmailResendKeyInput] = useState('')
  const [emailSendgridKeyInput, setEmailSendgridKeyInput] = useState('')
  const [emailSmtpHostInput, setEmailSmtpHostInput] = useState('')
  const [emailSmtpPortInput, setEmailSmtpPortInput] = useState('587')
  const [emailSmtpUserInput, setEmailSmtpUserInput] = useState('')
  const [emailSmtpPassInput, setEmailSmtpPassInput] = useState('')
  const [emailSmtpSecureInput, setEmailSmtpSecureInput] = useState(false)
  const [savingEmailConfig, setSavingEmailConfig] = useState(false)
  const [testingEmailConfig, setTestingEmailConfig] = useState(false)
  const [emailConfigMsg, setEmailConfigMsg] = useState<{ text: string; kind: 'info' | 'error' | 'success' } | null>(null)

  // ── forgot & reset password state ────────────────────────────────────────
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showNewPassword, setShowNewPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [forgotSubmitted, setForgotSubmitted] = useState(false)
  const [resetSubmitted, setResetSubmitted] = useState(false)
  const [recoveryToken, setRecoveryToken] = useState<string>(() => {
    if (typeof window === 'undefined') return ''
    const authStatus = parseAuthStatusFromHash()
    return authStatus.accessToken || ''
  })

  // ── orders & quotes state ───────────────────────────────────────────────
  const [orders, setOrders] = useState<UserOrder[]>([])
  const [loadingOrders, setLoadingOrders] = useState(false)

  // ── inventory upload state (Admin / Dealer portal) ──────────────────────
  const [uploadFile, setUploadFile] = useState<File | null>(null)
  const [uploadBusy, setUploadBusy] = useState(false)
  const [uploadStatus, setUploadStatus] = useState<{ text: string; kind: 'info' | 'error' | 'success' } | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  // ── Admin Diamonds Inventory & Price Manager state ───────────────────────
  const [adminDiamonds, setAdminDiamonds] = useState<AdminDiamond[]>([])
  const [diamondDrafts, setDiamondDrafts] = useState<Record<string, DiamondRowDraft>>({})
  const [loadingAdminDiamonds, setLoadingAdminDiamonds] = useState(false)
  const [diamondFilterCategory, setDiamondFilterCategory] = useState('all')
  const [diamondFilterStatus, setDiamondFilterStatus] = useState('all')
  const [diamondSearch, setDiamondSearch] = useState('')
  const [debouncedDiamondSearch, setDebouncedDiamondSearch] = useState('')
  const [diamondPage, setDiamondPage] = useState(1)
  const [diamondPerPage, setDiamondPerPage] = useState(25)
  const [diamondTotalCount, setDiamondTotalCount] = useState(0)
  const [diamondTotalPages, setDiamondTotalPages] = useState(1)
  const [uploadCategory, setUploadCategory] = useState('all')
  const [uploadMode, setUploadMode] = useState<'overwrite' | 'skip_duplicate'>('overwrite')
  const [syncingFlomiz, setSyncingFlomiz] = useState(false)
  const [flomizSyncMsg, setFlomizSyncMsg] = useState<{ text: string; kind: 'info' | 'error' | 'success' } | null>(null)
  const [flomizAbortReport, setFlomizAbortReport] = useState<{
    activeFlomizCount: number
    missingCount: number
    missingPercent: number
    missingSkusPreview: string[]
    error: string
  } | null>(null)
  const [savedDiamondId, setSavedDiamondId] = useState<string | null>(null)
  const [inventoryActionMsg, setInventoryActionMsg] = useState<{ text: string; kind: 'info' | 'error' | 'success' } | null>(null)
  const [restoringDiamondId, setRestoringDiamondId] = useState<string | null>(null)
  const [unlockingDiamondId, setUnlockingDiamondId] = useState<string | null>(null)
  const [selectionMode, setSelectionMode] = useState<'ids' | 'all_matching'>('ids')
  const [selectedDiamondIds, setSelectedDiamondIds] = useState<Set<string>>(new Set())
  const [excludedDiamondIds, setExcludedDiamondIds] = useState<Set<string>>(new Set())
  const [lastBulkBatch, setLastBulkBatch] = useState<BulkBatchSummary | null>(null)
  const [undoBusy, setUndoBusy] = useState(false)
  const [bulkModal, setBulkModal] = useState<{
    action: BulkActionType
    step: 'configure' | 'preview'
    target: 'customer' | 'dealer' | 'both'
    operation: string
    value: string
    roundToNearestDollar: boolean
    confirmation: string
    preview: BulkPreviewResult | null
    loadingPreview: boolean
    applying: boolean
    error: string | null
  } | null>(null)
  const selectAllCheckboxRef = useRef<HTMLInputElement | null>(null)
  const [flomizBaseUrlInput, setFlomizBaseUrlInput] = useState('https://diamond.flomiz.com')
  const [flomizApiKeyInput, setFlomizApiKeyInput] = useState('')
  const [testingFlomiz, setTestingFlomiz] = useState(false)
  const [flomizTestResult, setFlomizTestResult] = useState<{ success: boolean; code?: number; message: string; error?: string; endpoint?: string } | null>(null)
  const [mediaModalDiamond, setMediaModalDiamond] = useState<AdminDiamond | null>(null)
  const [diamondMediaList, setDiamondMediaList] = useState<DiamondMediaItem[]>([])
  const [loadingMediaList, setLoadingMediaList] = useState(false)
  const [uploadingMedia, setUploadingMedia] = useState(false)
  const [mediaManagerMsg, setMediaManagerMsg] = useState<{ text: string; kind: 'info' | 'error' | 'success' } | null>(null)
  const [mediaAltDraft, setMediaAltDraft] = useState<Record<string, string>>({})

  // ── Offers & Schemes state (Admin / Owner portal) ───────────────────────
  const [promotions, setPromotions] = useState<PromotionOffer[]>([])
  const [loadingPromotions, setLoadingPromotions] = useState(false)
  const [editingPromoId, setEditingPromoId] = useState<string | null>(null)
  const [promoName, setPromoName] = useState('')
  const [promoDesc, setPromoDesc] = useState('')
  const [promoMediaType, setPromoMediaType] = useState<'image' | 'video'>('image')
  const [promoMediaUrl, setPromoMediaUrl] = useState('')
  const [promoCtaText, setPromoCtaText] = useState('Explore Offer')
  const [promoCtaLink, setPromoCtaLink] = useState('#collection')
  const [promoActive, setPromoActive] = useState(true)
  const [promoSaving, setPromoSaving] = useState(false)
  const [promoMsg, setPromoMsg] = useState<{ text: string; kind: 'info' | 'error' | 'success' } | null>(null)

  // ── Wholesale Dealer Applications state (Admin) ──────────────────────────
  const [dealerApps, setDealerApps] = useState<DealerApplication[]>([])
  const [loadingDealerApps, setLoadingDealerApps] = useState(false)
  const [updatingDealerAppId, setUpdatingDealerAppId] = useState<string | null>(null)
  const [dealerAppFilter, setDealerAppFilter] = useState<'all' | 'pending_review' | 'approved' | 'rejected'>('all')
  const [dealerAppMsg, setDealerAppMsg] = useState<{ text: string; kind: 'info' | 'error' | 'success' } | null>(null)

  // ── Customer Reviews moderation state (Admin) ─────────────────────────────
  const [adminReviews, setAdminReviews] = useState<AdminReviewItem[]>([])
  const [loadingReviews, setLoadingReviews] = useState(false)
  const [reviewReplyInputs, setReviewReplyInputs] = useState<Record<string, string>>({})
  const [editingReplyReviewId, setEditingReplyReviewId] = useState<string | null>(null)
  const [submittingReplyId, setSubmittingReplyId] = useState<string | null>(null)
  const [deletingReviewId, setDeletingReviewId] = useState<string | null>(null)
  const [reviewMsg, setReviewMsg] = useState<{ text: string; kind: 'info' | 'error' | 'success' } | null>(null)
  const [reviewSearch, setReviewSearch] = useState('')
  const [reviewStatusFilter, setReviewStatusFilter] = useState<'all' | 'published' | 'hidden'>('all')
  const [reviewRatingFilter, setReviewRatingFilter] = useState<number | 'all'>('all')

  const isSuperAdmin = Boolean(
    user?.role === 'super_admin' || user?.permissions?.can_manage_users || user?.permissions?.can_manage_team
  )

  const isUserAdmin = Boolean(
    isSuperAdmin || user?.account_type === 'admin'
  )

  const hasInventoryPerm = Boolean(
    isSuperAdmin || (isUserAdmin && (user?.permissions ? Boolean(user.permissions.can_manage_inventory) : true))
  )
  const canBulkEditPrices = Boolean(user?.role === 'super_admin' || user?.role === 'admin')
  const canManageEmailAlerts = Boolean(isSuperAdmin || user?.role === 'super_admin' || user?.role === 'admin')
  const pendingDealerCount = dealerApps.filter(a => a.status === 'pending_review').length
  const unrepliedReviewsCount = adminReviews.filter(
    r => !r.reply && r.status !== 'hidden' && !String(r.id).startsWith('sample-')
  ).length
  const hasOrdersPerm = Boolean(
    !isUserAdmin || isSuperAdmin || (user?.permissions ? Boolean(user.permissions.can_manage_orders) : true)
  )
  const hasKycPerm = Boolean(
    isSuperAdmin || (isUserAdmin && (user?.permissions ? Boolean(user.permissions.can_review_kyc) : true))
  )
  const hasPromotionsPerm = Boolean(
    isSuperAdmin || (isUserAdmin && (user?.permissions ? Boolean(user.permissions.can_manage_promotions) : true))
  )
  const hasReviewsPerm = Boolean(
    isSuperAdmin || (isUserAdmin && (user?.permissions ? Boolean(user.permissions.can_manage_reviews) : true))
  )

  const roleTitle = user?.role_title || (
    user?.role === 'super_admin' ? 'Super Administrator' :
    user?.role === 'admin' ? 'Administrator' :
    user?.role === 'sales_manager' ? 'Sales Manager' :
    user?.role === 'operations_manager' ? 'Operations Manager' :
    (isUserAdmin || user?.account_type === 'admin') ? 'Administrator' :
    user?.account_type === 'dealer' ? 'Wholesale Dealer' : 'Verified Customer'
  )

  // ── Staff & Operations Role Management (Super Admin) ─────────────────────
  const [staffList, setStaffList] = useState<StaffMember[]>([])
  const [loadingStaff, setLoadingStaff] = useState(false)
  const [showCreateStaffForm, setShowCreateStaffForm] = useState(false)
  const [staffSearch, setStaffSearch] = useState('')
  const [staffMsg, setStaffMsg] = useState<{ text: string; kind: 'info' | 'error' | 'success' } | null>(null)
  const [creatingStaffBusy, setCreatingStaffBusy] = useState(false)

  // Form states for inviting staff
  const [newStaffName, setNewStaffName] = useState('')
  const [newStaffEmail, setNewStaffEmail] = useState('')
  const [newStaffRole, setNewStaffRole] = useState<'admin' | 'sales_manager' | 'operations_manager'>('sales_manager')
  const [newStaffRoleTitle, setNewStaffRoleTitle] = useState('Sales Manager')
  const [newStaffPerms, setNewStaffPerms] = useState<StaffPermissions>({
    can_manage_inventory: false,
    can_manage_orders: true,
    can_review_kyc: true,
    can_manage_reviews: true,
    can_delete_reviews: false,
    can_manage_promotions: false,
    can_manage_users: false,
  })

  // Editing staff state
  const [editingStaffId, setEditingStaffId] = useState<string | null>(null)
  const [editRole, setEditRole] = useState<'admin' | 'sales_manager' | 'operations_manager'>('operations_manager')
  const [editRoleTitle, setEditRoleTitle] = useState('')
  const [editIsActive, setEditIsActive] = useState<boolean>(true)
  const [editPerms, setEditPerms] = useState<StaffPermissions>({})
  const [savingEditBusy, setSavingEditBusy] = useState(false)

  const fetchPromotions = useCallback(async () => {
    setLoadingPromotions(true)
    const token = localStorage.getItem('hmd_access_token')
    try {
      const res = await fetch('/api/admin/promotions', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
      if (res.ok) {
        const data = await res.json()
        if (data && Array.isArray(data.promotions)) {
          setPromotions(data.promotions)
          return
        }
      }
      const pubRes = await fetch('/api/promotions')
      if (pubRes.ok) {
        const pubData = await pubRes.json()
        if (pubData && Array.isArray(pubData.promotions)) {
          setPromotions(pubData.promotions)
        }
      }
    } catch {
      // Fallback safe
    } finally {
      setLoadingPromotions(false)
    }
  }, [])

  const handleEditPromo = (item: PromotionOffer) => {
    setEditingPromoId(item.id)
    setPromoName(item.name || '')
    setPromoDesc(item.description || '')
    setPromoMediaType(item.media_type === 'video' ? 'video' : 'image')
    setPromoMediaUrl(item.media_url || '')
    setPromoCtaText(item.cta_text || 'Explore Offer')
    setPromoCtaLink(item.cta_link || '#collection')
    setPromoActive(item.active !== false)
    setPromoMsg(null)
  }

  const handleResetPromoForm = () => {
    setEditingPromoId(null)
    setPromoName('')
    setPromoDesc('')
    setPromoMediaType('image')
    setPromoMediaUrl('')
    setPromoCtaText('Explore Offer')
    setPromoCtaLink('#collection')
    setPromoActive(true)
    setPromoMsg(null)
  }

  const handleSavePromotion = async (e: FormEvent) => {
    e.preventDefault()
    if (!promoName.trim()) {
      setPromoMsg({ text: 'Please enter a name or title for this offer.', kind: 'error' })
      return
    }

    setPromoSaving(true)
    setPromoMsg(null)
    const token = localStorage.getItem('hmd_access_token')
    const payload = {
      name: promoName.trim(),
      description: promoDesc.trim(),
      media_type: promoMediaType,
      media_url: promoMediaUrl.trim(),
      cta_text: promoCtaText.trim() || 'Explore Offer',
      cta_link: promoCtaLink.trim() || '#collection',
      active: promoActive,
    }

    try {
      const url = editingPromoId
        ? `/api/admin/promotions/${editingPromoId}`
        : '/api/admin/promotions'
      const method = editingPromoId ? 'PATCH' : 'POST'

      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(payload),
      })

      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setPromoMsg({ text: data.error || 'Failed to save offer banner.', kind: 'error' })
        return
      }

      setPromoMsg({
        text: editingPromoId ? 'Offer banner updated successfully!' : 'New offer banner published successfully!',
        kind: 'success',
      })
      handleResetPromoForm()
      await fetchPromotions()
    } catch {
      setPromoMsg({ text: 'Network connection failed. Please retry.', kind: 'error' })
    } finally {
      setPromoSaving(false)
    }
  }

  const handleDeletePromotion = async (id: string, name: string) => {
    if (!window.confirm(`Are you sure you want to remove the offer "${name}"?`)) return

    const token = localStorage.getItem('hmd_access_token')
    try {
      const res = await fetch(`/api/admin/promotions/${id}`, {
        method: 'DELETE',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
      if (res.ok) {
        setPromotions(prev => prev.filter(p => p.id !== id))
        if (editingPromoId === id) handleResetPromoForm()
      } else {
        const data = await res.json().catch(() => ({}))
        alert(data.error || 'Failed to delete offer.')
      }
    } catch {
      alert('Network request failed.')
    }
  }

  const fetchDealerApplications = useCallback(async () => {
    setLoadingDealerApps(true)
    const token = localStorage.getItem('hmd_access_token')
    try {
      const res = await fetch('/api/admin/dealer-applications', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
      if (res.ok) {
        const data = await res.json()
        if (Array.isArray(data.items)) {
          setDealerApps(data.items)
        }
      }
    } catch (err) {
      console.warn('Failed to fetch dealer applications:', err)
    } finally {
      setLoadingDealerApps(false)
    }
  }, [])

  const handleUpdateDealerStatus = async (appId: string, nextStatus: 'approved' | 'rejected' | 'pending_review') => {
    setUpdatingDealerAppId(appId)
    const token = localStorage.getItem('hmd_access_token')
    try {
      const res = await fetch(`/api/admin/dealer-applications/${appId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ status: nextStatus }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to update dealer status.')
      setDealerAppMsg({
        text: nextStatus === 'approved'
          ? '✓ Wholesale dealer account approved and activated successfully! The dealer can now sign in and access wholesale trade rates.'
          : `Dealer application status updated to: ${nextStatus}.`,
        kind: nextStatus === 'approved' ? 'success' : 'info',
      })
      setDealerApps(prev => prev.map(a => a.id === appId ? { ...a, status: nextStatus } : a))
      setTimeout(() => setDealerAppMsg(null), 4000)
    } catch (err) {
      setDealerAppMsg({ text: err instanceof Error ? err.message : 'Update failed', kind: 'error' })
    } finally {
      setUpdatingDealerAppId(null)
    }
  }

  const fetchAdminReviews = useCallback(async () => {
    setLoadingReviews(true)
    const token = localStorage.getItem('hmd_access_token')
    try {
      const res = await fetch('/api/admin/reviews', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
      if (res.ok) {
        const data = await res.json()
        if (Array.isArray(data.items)) {
          setAdminReviews(data.items)
          const initialInputs: Record<string, string> = {}
          data.items.forEach((r: AdminReviewItem) => {
            if (r.reply) initialInputs[r.id] = r.reply
          })
          setReviewReplyInputs(initialInputs)
        }
      }
    } catch (err) {
      console.warn('Failed to fetch admin reviews:', err)
    } finally {
      setLoadingReviews(false)
    }
  }, [])

  const handlePostReviewReply = async (reviewId: string) => {
    const text = (reviewReplyInputs[reviewId] || '').trim()
    if (!text) {
      setReviewMsg({ text: 'Please type a reply message before posting.', kind: 'error' })
      return
    }
    setSubmittingReplyId(reviewId)
    setReviewMsg(null)
    const token = localStorage.getItem('hmd_access_token')
    try {
      const res = await fetch('/api/admin/review-replies', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ reviewId, replyText: text }),
      })
      const data = await res.json()
      if (res.ok) {
        setAdminReviews(prev =>
          prev.map(r => (r.id === reviewId ? { ...r, reply: text } : r))
        )
        setEditingReplyReviewId(null)
        setReviewMsg({ text: '✓ Reply posted successfully! It is now visible on the website.', kind: 'success' })
        setTimeout(() => setReviewMsg(null), 4000)
      } else {
        setReviewMsg({ text: data.error || 'Failed to post reply.', kind: 'error' })
      }
    } catch (err) {
      setReviewMsg({ text: err instanceof Error ? err.message : 'Network error posting reply.', kind: 'error' })
    } finally {
      setSubmittingReplyId(null)
    }
  }

  const handleDeleteReview = async (reviewId: string, customerName: string) => {
    if (!window.confirm(`Are you sure you want to permanently delete the review from "${customerName}"? This action cannot be undone.`)) {
      return
    }
    setDeletingReviewId(reviewId)
    setReviewMsg(null)
    const token = localStorage.getItem('hmd_access_token')
    try {
      const res = await fetch(`/api/admin/reviews/${reviewId}`, {
        method: 'DELETE',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
      const data = await res.json()
      if (res.ok) {
        setAdminReviews(prev => prev.filter(r => r.id !== reviewId))
        setReviewMsg({ text: `✓ Review from "${customerName}" has been permanently deleted.`, kind: 'success' })
        setTimeout(() => setReviewMsg(null), 4000)
      } else {
        setReviewMsg({ text: data.error || 'Failed to delete review.', kind: 'error' })
      }
    } catch (err) {
      setReviewMsg({ text: err instanceof Error ? err.message : 'Network error deleting review.', kind: 'error' })
    } finally {
      setDeletingReviewId(null)
    }
  }

  const handleToggleReviewStatus = async (reviewId: string, currentStatus: string) => {
    const nextStatus = currentStatus === 'published' ? 'hidden' : 'published'
    const token = localStorage.getItem('hmd_access_token')
    try {
      const res = await fetch(`/api/admin/reviews/${reviewId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ status: nextStatus }),
      })
      const data = await res.json()
      if (res.ok) {
        setAdminReviews(prev =>
          prev.map(r => (r.id === reviewId ? { ...r, status: nextStatus } : r))
        )
        setReviewMsg({ text: `✓ Review status updated to "${nextStatus}".`, kind: 'success' })
        setTimeout(() => setReviewMsg(null), 3000)
      } else {
        setReviewMsg({ text: data.error || 'Failed to update review status.', kind: 'error' })
      }
    } catch {
      setReviewMsg({ text: 'Error updating review status.', kind: 'error' })
    }
  }

  const fetchLatestBulkBatch = useCallback(async () => {
    if (!canBulkEditPrices) return
    try {
      const res = await authFetch('/api/admin/diamonds/bulk-batches')
      if (res.ok) {
        const data = await res.json()
        const latest = Array.isArray(data.batches) && data.batches.length > 0 ? data.batches[0] : null
        setLastBulkBatch(latest && !latest.undoneAt ? latest : null)
      }
    } catch {
      // ignore
    }
  }, [canBulkEditPrices])

  const fetchAdminDiamonds = useCallback(async (opts?: string | {
    status?: string
    category?: string
    search?: string
    page?: number
    perPage?: number
  }) => {
    setLoadingAdminDiamonds(true)
    const activeStatus = typeof opts === 'string'
      ? opts
      : (opts?.status !== undefined ? opts.status : diamondFilterStatus)
    const activeCategory = typeof opts === 'object' && opts?.category !== undefined ? opts.category : diamondFilterCategory
    const activeSearch = typeof opts === 'object' && opts?.search !== undefined ? opts.search : debouncedDiamondSearch
    const activePage = typeof opts === 'object' && opts?.page !== undefined ? opts.page : diamondPage
    const activePerPage = typeof opts === 'object' && opts?.perPage !== undefined ? opts.perPage : diamondPerPage

    const params = new URLSearchParams()
    params.set('page', String(activePage))
    params.set('perPage', String(activePerPage))
    if (activeStatus && activeStatus !== 'all') params.set('status', activeStatus)
    if (activeCategory && activeCategory !== 'all') params.set('category', activeCategory)
    if (activeSearch && activeSearch.trim()) params.set('search', activeSearch.trim())

    try {
      const res = await authFetch(`/api/admin/diamonds?${params.toString()}`)
      if (res.ok) {
        const data = await res.json()
        if (data && Array.isArray(data.items)) {
          setAdminDiamonds(sanitizeAdminDiamonds<AdminDiamond>(data.items))
          setDiamondTotalCount(typeof data.totalCount === 'number' ? data.totalCount : data.items.length)
          setDiamondTotalPages(typeof data.totalPages === 'number' ? data.totalPages : 1)
          if (typeof data.page === 'number') setDiamondPage(data.page)
        }
      }
    } catch (err) {
      console.warn('Failed to fetch admin diamonds:', err)
    } finally {
      setLoadingAdminDiamonds(false)
    }
  }, [diamondFilterStatus, diamondFilterCategory, debouncedDiamondSearch, diamondPage, diamondPerPage])

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedDiamondSearch(diamondSearch)
      setDiamondPage(1)
    }, 220)
    return () => clearTimeout(t)
  }, [diamondSearch])

  useEffect(() => {
    if (user && (mode === 'admin' || activeTab === 'tools') && hasInventoryPerm) {
      fetchAdminDiamonds()
    }
  }, [user, mode, activeTab, hasInventoryPerm, diamondFilterStatus, diamondFilterCategory, debouncedDiamondSearch, diamondPage, diamondPerPage, fetchAdminDiamonds])

  // ── Staff & Operations Handlers (Super Admin) ───────────────────────────
  const fetchStaff = useCallback(async () => {
    setLoadingStaff(true)
    const token = localStorage.getItem('hmd_access_token')
    try {
      const res = await fetch('/api/admin/users', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
      if (res.ok) {
        const data = await res.json()
        const list = Array.isArray(data.users) ? data.users : (Array.isArray(data.staff) ? data.staff : [])
        setStaffList(list)
      } else {
        const fbRes = await fetch('/api/admin/staff', {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        })
        if (fbRes.ok) {
          const fbData = await fbRes.json()
          const list = Array.isArray(fbData.users) ? fbData.users : (Array.isArray(fbData.staff) ? fbData.staff : [])
          setStaffList(list)
        }
      }
    } catch (err) {
      console.warn('Failed to fetch staff accounts:', err)
    } finally {
      setLoadingStaff(false)
    }
  }, [])

  const handleSelectRole = (role: 'admin' | 'sales_manager' | 'operations_manager') => {
    setNewStaffRole(role)
    if (role === 'admin') {
      setNewStaffRoleTitle('Administrator')
      setNewStaffPerms({
        can_manage_inventory: true,
        can_manage_orders: true,
        can_review_kyc: true,
        can_manage_reviews: true,
        can_delete_reviews: true,
        can_manage_promotions: true,
        can_manage_users: false,
      })
    } else if (role === 'sales_manager') {
      setNewStaffRoleTitle('Sales Manager')
      setNewStaffPerms({
        can_manage_inventory: false,
        can_manage_orders: true,
        can_review_kyc: true,
        can_manage_reviews: false,
        can_delete_reviews: false,
        can_manage_promotions: false,
        can_manage_users: false,
      })
    } else if (role === 'operations_manager') {
      setNewStaffRoleTitle('Operations Manager')
      setNewStaffPerms({
        can_manage_inventory: true,
        can_manage_orders: true,
        can_review_kyc: false,
        can_manage_reviews: true,
        can_delete_reviews: false,
        can_manage_promotions: false,
        can_manage_users: false,
      })
    }
  }

  const handleCreateStaff = async (e: FormEvent) => {
    e.preventDefault()
    if (!newStaffName.trim() || newStaffName.trim().length < 2) {
      setStaffMsg({ text: 'Please enter staff full name (at least 2 characters).', kind: 'error' })
      return
    }
    if (!newStaffEmail.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newStaffEmail.trim())) {
      setStaffMsg({ text: 'Please enter a valid email address.', kind: 'error' })
      return
    }

    setCreatingStaffBusy(true)
    setStaffMsg(null)
    const token = localStorage.getItem('hmd_access_token')

    try {
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          fullName: newStaffName.trim(),
          email: newStaffEmail.trim().toLowerCase(),
          role: newStaffRole,
          roleTitle: newStaffRoleTitle.trim() || undefined,
          permissions: newStaffPerms,
        }),
      })
      const data = await res.json()
      if (res.ok) {
        setStaffMsg({ text: `✓ Invitation dispatched to ${newStaffEmail}. They will receive an email to securely set their password.`, kind: 'success' })
        setNewStaffName('')
        setNewStaffEmail('')
        setShowCreateStaffForm(false)
        fetchStaff()
      } else {
        setStaffMsg({ text: data.error || 'Failed to dispatch staff invitation.', kind: 'error' })
      }
    } catch {
      setStaffMsg({ text: 'Network request failed. Could not invite staff member.', kind: 'error' })
    } finally {
      setCreatingStaffBusy(false)
    }
  }

  const handleStartEditStaff = (staff: StaffMember) => {
    setEditingStaffId(staff.id)
    const allowedRoles = ['admin', 'sales_manager', 'operations_manager']
    const currentRole = staff.role && allowedRoles.includes(staff.role) ? staff.role as 'admin' | 'sales_manager' | 'operations_manager' : 'operations_manager'
    setEditRole(currentRole)
    setEditRoleTitle(staff.role_title || '')
    setEditIsActive(staff.is_active !== false)
    setEditPerms({ ...staff.permissions })
    setStaffMsg(null)
  }

  const handleSaveEditStaff = async (staffId: string) => {
    setSavingEditBusy(true)
    const token = localStorage.getItem('hmd_access_token')
    try {
      const res = await fetch(`/api/admin/users/${staffId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          role: editRole,
          roleTitle: editRoleTitle,
          is_active: editIsActive,
          permissions: editPerms,
        }),
      })
      const data = await res.json()
      if (res.ok) {
        setStaffMsg({ text: '✓ Staff permissions and account status updated successfully.', kind: 'success' })
        setEditingStaffId(null)
        fetchStaff()
      } else {
        setStaffMsg({ text: data.error || 'Failed to update permissions.', kind: 'error' })
      }
    } catch {
      setStaffMsg({ text: 'Network request error while updating permissions.', kind: 'error' })
    } finally {
      setSavingEditBusy(false)
    }
  }

  const handleToggleStaffActive = async (staff: StaffMember) => {
    const isActivating = staff.is_active === false
    const actionWord = isActivating ? 'activate' : 'deactivate'
    if (!window.confirm(`Are you sure you want to ${actionWord} the account for ${staff.full_name} (${staff.email})?`)) {
      return
    }
    const token = localStorage.getItem('hmd_access_token')
    try {
      const res = await fetch(`/api/admin/users/${staff.id}`, {
        method: isActivating ? 'PATCH' : 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        ...(isActivating ? { body: JSON.stringify({ is_active: true }) } : {}),
      })
      const data = await res.json()
      if (res.ok) {
        setStaffMsg({ text: `✓ Staff account for ${staff.full_name} ${isActivating ? 'activated' : 'deactivated'}.`, kind: 'success' })
        fetchStaff()
      } else {
        setStaffMsg({ text: data.error || `Failed to ${actionWord} account.`, kind: 'error' })
      }
    } catch {
      setStaffMsg({ text: `Network request error while ${actionWord}ing account.`, kind: 'error' })
    }
  }

  const handleUpdateDiamond = async (diamondId: string, updates: Partial<AdminDiamond>) => {
    if (!diamondId || typeof diamondId !== 'string') {
      alert('Cannot update diamond: Missing diamond identifier.')
      return
    }
    const token = localStorage.getItem('hmd_access_token')
    try {
      const res = await fetch(`/api/admin/diamonds/${encodeURIComponent(diamondId)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(updates),
      })
      if (res.ok) {
        setSavedDiamondId(diamondId)
        setTimeout(() => setSavedDiamondId(null), 2500)
        setAdminDiamonds(prev =>
          prev.map(d => {
            if (d.id !== diamondId) return d
            const priceChanged =
              (updates.customerPrice !== undefined && updates.customerPrice !== d.customerPrice) ||
              (updates.dealerPrice !== undefined && updates.dealerPrice !== d.dealerPrice) ||
              (updates.customerDiscountPrice !== undefined && updates.customerDiscountPrice !== d.customerDiscountPrice) ||
              (updates.dealerDiscountPrice !== undefined && updates.dealerDiscountPrice !== d.dealerDiscountPrice)
            const statusChanged = updates.status !== undefined && updates.status !== d.status
            return {
              ...d,
              ...updates,
              priceLocked: priceChanged ? true : d.priceLocked,
              statusLocked: statusChanged ? true : d.statusLocked,
            }
          })
        )
        // Clear draft edits for this row on save
        setDiamondDrafts(prev => {
          const next = { ...prev }
          delete next[diamondId]
          return next
        })
      } else {
        const data = await res.json().catch(() => ({}))
        alert(data.error || 'Failed to update diamond.')
      }
    } catch (err) {
      console.warn('Failed to update diamond:', err)
    }
  }

  const handleDeleteDiamond = async (diamondId: string, sku: string) => {
    if (!window.confirm(`Are you sure you want to permanently delete diamond ${sku}?\nIt will be permanently removed from the database and memory.`)) {
      return
    }
    const token = localStorage.getItem('hmd_access_token')
    try {
      const res = await fetch(`/api/admin/diamonds/${encodeURIComponent(diamondId)}?permanent=true`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      })
      if (res.ok) {
        setInventoryActionMsg({
          text: `✓ Diamond ${sku} permanently deleted.`,
          kind: 'info',
        })
        setTimeout(() => setInventoryActionMsg(null), 5000)
        fetchAdminDiamonds()
      } else {
        const data = await res.json().catch(() => ({}))
        setInventoryActionMsg({ text: data.error || 'Failed to delete diamond.', kind: 'error' })
      }
    } catch (err) {
      console.warn('Delete diamond failed:', err)
      setInventoryActionMsg({ text: 'Network error deleting diamond.', kind: 'error' })
    }
  }

  const pageSelectableIds = useMemo(() => {
    return adminDiamonds
      .filter((d) => !d.deletedAt && Boolean(String(d.id || d.sku || '').trim()))
      .map((d) => String(d.id || d.sku || '').trim())
  }, [adminDiamonds])

  const isRowSelected = useCallback((key: string) => {
    if (!key) return false
    if (selectionMode === 'all_matching') {
      return !excludedDiamondIds.has(key)
    }
    return selectedDiamondIds.has(key)
  }, [selectionMode, selectedDiamondIds, excludedDiamondIds])

  const allPageSelected =
    pageSelectableIds.length > 0 &&
    pageSelectableIds.every((key) => isRowSelected(key))

  const somePageSelected = pageSelectableIds.some((key) => isRowSelected(key))

  const selectedCount = useMemo(() => {
    if (selectionMode === 'all_matching') {
      return Math.max(0, diamondTotalCount - excludedDiamondIds.size)
    }
    return selectedDiamondIds.size
  }, [selectionMode, diamondTotalCount, excludedDiamondIds, selectedDiamondIds])

  useEffect(() => {
    if (selectAllCheckboxRef.current) {
      selectAllCheckboxRef.current.indeterminate = somePageSelected && !allPageSelected
    }
  }, [somePageSelected, allPageSelected])

  const clearSelection = useCallback(() => {
    setSelectionMode('ids')
    setSelectedDiamondIds(new Set())
    setExcludedDiamondIds(new Set())
  }, [])

  const handleToggleSelectDiamond = (key: string) => {
    if (!key) return
    if (selectionMode === 'all_matching') {
      setExcludedDiamondIds((prev) => {
        const next = new Set(prev)
        if (next.has(key)) next.delete(key)
        else next.add(key)
        return next
      })
      return
    }
    setSelectedDiamondIds((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const handleToggleSelectAllPage = () => {
    if (selectionMode === 'all_matching') {
      clearSelection()
      return
    }
    setSelectedDiamondIds((prev) => {
      const next = new Set(prev)
      if (allPageSelected) {
        for (const key of pageSelectableIds) next.delete(key)
      } else {
        for (const key of pageSelectableIds) next.add(key)
      }
      return next
    })
  }

  const handleSelectAllMatchingFilter = () => {
    setSelectionMode('all_matching')
    setSelectedDiamondIds(new Set())
    setExcludedDiamondIds(new Set())
  }

  const buildSelectionPayload = () => {
    if (selectionMode === 'all_matching') {
      return {
        mode: 'filter' as const,
        filter: {
          search: debouncedDiamondSearch,
          category: diamondFilterCategory,
          status: diamondFilterStatus,
        },
        excludedIds: Array.from(excludedDiamondIds),
      }
    }
    return {
      mode: 'ids' as const,
      ids: Array.from(selectedDiamondIds),
    }
  }

  const handleOpenBulkModal = (action: BulkActionType) => {
    if (selectedCount > 5000) {
      setInventoryActionMsg({
        text: `Action blocked: selection of ${selectedCount.toLocaleString()} diamonds exceeds the maximum allowed batch size of 5,000 rows. Please narrow your search or filters.`,
        kind: 'error',
      })
      setTimeout(() => setInventoryActionMsg(null), 6500)
      return
    }
    const defaultOp =
      action === 'bulk_price_update' ? 'increase_percent' :
      action === 'bulk_discount_update' ? 'set_percent' :
      action === 'bulk_status_update' ? 'hidden' :
      action
    setBulkModal({
      action,
      step: action === 'bulk_soft_delete' || action === 'bulk_unlock' ? 'configure' : 'configure',
      target: 'customer',
      operation: defaultOp,
      value: '',
      roundToNearestDollar: false,
      confirmation: '',
      preview: null,
      loadingPreview: false,
      applying: false,
      error: null,
    })
  }

  const handleRunBulkPreview = async () => {
    if (!bulkModal) return
    if (selectedCount > 5000) {
      setBulkModal(prev => prev ? {
        ...prev,
        error: `Action blocked: selection of ${selectedCount.toLocaleString()} diamonds exceeds the maximum allowed batch size of 5,000 rows. Please narrow your search or filters.`,
      } : null)
      return
    }
    setBulkModal(prev => prev ? { ...prev, loadingPreview: true, error: null } : null)
    try {
      const res = await authFetch('/api/admin/diamonds/bulk-preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: bulkModal.action,
          target: bulkModal.target,
          operation: bulkModal.operation,
          value: bulkModal.value,
          roundToNearestDollar: bulkModal.roundToNearestDollar,
          selection: buildSelectionPayload(),
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setBulkModal(prev => prev ? { ...prev, loadingPreview: false, error: data.error || 'Preview failed.' } : null)
        return
      }
      setBulkModal(prev => prev ? {
        ...prev,
        step: 'preview',
        preview: data as BulkPreviewResult,
        loadingPreview: false,
        error: null,
      } : null)
    } catch {
      setBulkModal(prev => prev ? { ...prev, loadingPreview: false, error: 'Network error computing preview.' } : null)
    }
  }

  const handleConfirmBulkApply = async () => {
    if (!bulkModal) return
    if (selectedCount > 5000) {
      setBulkModal(prev => prev ? {
        ...prev,
        applying: false,
        error: `Action blocked: selection of ${selectedCount.toLocaleString()} diamonds exceeds the maximum allowed batch size of 5,000 rows.`,
      } : null)
      return
    }
    setBulkModal(prev => prev ? { ...prev, applying: true, error: null } : null)
    const isDelete = bulkModal.action === 'bulk_delete' || bulkModal.action === 'bulk_soft_delete'
    const endpoint = isDelete ? '/api/admin/diamonds/bulk-delete' : '/api/admin/diamonds/bulk-apply'
    try {
      const res = await authFetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: bulkModal.action,
          target: bulkModal.target,
          operation: bulkModal.operation,
          value: bulkModal.value,
          roundToNearestDollar: bulkModal.roundToNearestDollar,
          confirmation: isDelete ? bulkModal.confirmation : undefined,
          selection: buildSelectionPayload(),
          previewToken: bulkModal.preview?.previewToken,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        const isConflict = res.status === 409 || data.dataChanged
        setBulkModal(prev => prev ? {
          ...prev,
          step: isConflict ? 'configure' : prev.step,
          applying: false,
          error: isConflict
            ? (data.error || 'Data changed since preview. Please generate a fresh preview before applying.')
            : (data.error || 'Bulk operation failed.')
        } : null)
        return
      }
      setInventoryActionMsg({
        text: `✓ ${data.message || (isDelete ? `${bulkModal.preview?.affectedCount || 0} diamond(s) permanently deleted.` : 'Bulk action completed.')}${data.warningCount > 0 ? ` (${data.warningCount} price warning(s) flagged).` : ''}`,
        kind: isDelete ? 'info' : 'success',
      })
      setTimeout(() => setInventoryActionMsg(null), 6500)
      if (data.batchId) {
        setLastBulkBatch({
          id: data.batchId,
          action: bulkModal.action,
          summary: data.summary || data.message,
          affectedCount: data.affectedCount ?? 0,
          createdAt: data.createdAt || new Date().toISOString(),
          undoneAt: null,
        })
      }
      setBulkModal(null)
      clearSelection()
      fetchAdminDiamonds()
    } catch {
      setBulkModal(prev => prev ? { ...prev, applying: false, error: 'Network error applying bulk action.' } : null)
    }
  }

  const handleUndoLastBulkBatch = async () => {
    if (!lastBulkBatch || undoBusy) return
    if (!window.confirm(`Undo the last bulk action?\n"${lastBulkBatch.summary}"\nThis restores exact previous values only if none of those rows changed afterwards.`)) {
      return
    }
    setUndoBusy(true)
    try {
      const res = await authFetch('/api/admin/diamonds/bulk-undo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ batchId: lastBulkBatch.id }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok) {
        setInventoryActionMsg({
          text: `↩ ${data.message || `Restored ${data.restoredCount} diamond(s).`}`,
          kind: 'success',
        })
        setTimeout(() => setInventoryActionMsg(null), 6000)
        setLastBulkBatch(null)
        clearSelection()
        fetchAdminDiamonds()
      } else {
        setInventoryActionMsg({ text: data.error || 'Undo blocked.', kind: 'error' })
      }
    } catch {
      setInventoryActionMsg({ text: 'Network error attempting undo.', kind: 'error' })
    } finally {
      setUndoBusy(false)
    }
  }

  const handleUnlockSingleDiamond = async (diamondId: string, sku: string) => {
    setUnlockingDiamondId(diamondId)
    try {
      const res = await authFetch(`/api/admin/diamonds/${encodeURIComponent(diamondId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ unlockPricing: true }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok) {
        setInventoryActionMsg({
          text: `🔓 Resumed Flomiz pricing/status sync for ${sku}.`,
          kind: 'success',
        })
        setTimeout(() => setInventoryActionMsg(null), 4500)
        fetchAdminDiamonds()
      } else {
        setInventoryActionMsg({ text: data.error || 'Unable to unlock Flomiz pricing.', kind: 'error' })
      }
    } catch {
      setInventoryActionMsg({ text: 'Network error resuming Flomiz pricing.', kind: 'error' })
    } finally {
      setUnlockingDiamondId(null)
    }
  }

  const handleRestoreDiamond = async (diamondId: string, sku?: string) => {
    setRestoringDiamondId(diamondId)
    const token = localStorage.getItem('hmd_access_token')
    try {
      const res = await fetch(`/api/admin/diamonds/${encodeURIComponent(diamondId)}/restore`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      })
      if (res.ok) {
        setInventoryActionMsg({
          text: `✓ Diamond ${sku || diamondId} restored to active inventory.`,
          kind: 'success',
        })
        setTimeout(() => setInventoryActionMsg(null), 5000)
        fetchAdminDiamonds()
      } else {
        const data = await res.json().catch(() => ({}))
        setInventoryActionMsg({ text: data.error || 'Failed to restore diamond.', kind: 'error' })
      }
    } catch (err) {
      console.warn('Restore diamond failed:', err)
      setInventoryActionMsg({ text: 'Network error restoring diamond.', kind: 'error' })
    } finally {
      setRestoringDiamondId(null)
    }
  }

  const fetchDiamondMediaList = async (diamondId: string) => {
    setLoadingMediaList(true)
    setMediaManagerMsg(null)
    try {
      const res = await fetch(`/api/diamonds/${encodeURIComponent(diamondId)}/media`)
      if (res.ok) {
        const data = await res.json()
        const items: DiamondMediaItem[] = Array.isArray(data.items) ? data.items : []
        setDiamondMediaList(items)
        const drafts: Record<string, string> = {}
        items.forEach(m => {
          drafts[m.id] = m.alt_text || ''
        })
        setMediaAltDraft(drafts)
      } else {
        setMediaManagerMsg({ text: 'Unable to load media items.', kind: 'error' })
      }
    } catch {
      setMediaManagerMsg({ text: 'Unable to load media items.', kind: 'error' })
    } finally {
      setLoadingMediaList(false)
    }
  }

  const handleOpenMediaModal = (diamond: AdminDiamond) => {
    setMediaModalDiamond(diamond)
    fetchDiamondMediaList(diamond.id || diamond.sku)
  }

  const handleCloseMediaModal = () => {
    setMediaModalDiamond(null)
    setDiamondMediaList([])
    setMediaManagerMsg(null)
  }

  const handleUploadMediaFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file || !mediaModalDiamond) return

    const fileName = file.name
    const extMatch = fileName.match(/\.([a-zA-Z0-9]+)$/)
    const ext = extMatch ? extMatch[1].toLowerCase() : ''
    const isImage = ['jpg', 'jpeg', 'png', 'webp'].includes(ext)
    const isVideo = ['mp4', 'webm'].includes(ext)

    if (!isImage && !isVideo) {
      setMediaManagerMsg({
        text: `Disallowed file format ".${ext}". Only JPG, PNG, WEBP (images) and MP4, WEBM (videos) are allowed.`,
        kind: 'error',
      })
      e.target.value = ''
      return
    }

    const type: 'image' | 'video' = isImage ? 'image' : 'video'
    const maxBytes = isImage ? 5 * 1024 * 1024 : 50 * 1024 * 1024
    if (file.size > maxBytes) {
      setMediaManagerMsg({
        text: `File exceeds maximum allowed size (${isImage ? '5 MB for images' : '50 MB for videos'}).`,
        kind: 'error',
      })
      e.target.value = ''
      return
    }

    const currentImages = diamondMediaList.filter(m => m.type === 'image').length
    const currentVideos = diamondMediaList.filter(m => m.type === 'video').length
    if (isImage && currentImages >= 10) {
      setMediaManagerMsg({ text: 'Maximum limit of 10 photos reached for this diamond.', kind: 'error' })
      e.target.value = ''
      return
    }
    if (isVideo && currentVideos >= 3) {
      setMediaManagerMsg({ text: 'Maximum limit of 3 videos reached for this diamond.', kind: 'error' })
      e.target.value = ''
      return
    }

    setUploadingMedia(true)
    setMediaManagerMsg(null)
    const token = localStorage.getItem('hmd_access_token')
    const diamondId = mediaModalDiamond.id || mediaModalDiamond.sku

    try {
      const initRes = await fetch(`/api/admin/diamonds/${encodeURIComponent(diamondId)}/media/upload-url`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          type,
          fileName: file.name,
          fileSize: file.size,
        }),
      })
      const initData = await initRes.json()
      if (!initRes.ok) {
        throw new Error(initData.error || 'Failed to initialize media upload.')
      }

      // Read first 32 bytes for magic bytes validation
      const slice = file.slice(0, 32)
      const headerBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => {
          const result = reader.result as string
          const b64 = result.includes(',') ? result.split(',')[1] : result
          resolve(b64)
        }
        reader.onerror = reject
        reader.readAsDataURL(slice)
      })

      // Direct upload
      const uploadHeaders: Record<string, string> = {
        'Content-Type': file.type || (isImage ? 'image/jpeg' : 'video/mp4'),
      }
      if (initData.token) uploadHeaders['Authorization'] = `Bearer ${initData.token}`

      await fetch(initData.uploadUrl, {
        method: 'PUT',
        headers: uploadHeaders,
        body: file,
      }).catch(err => {
        console.warn('Storage upload note:', err)
      })

      // Confirm upload with server
      const confirmRes = await fetch(`/api/admin/diamonds/${encodeURIComponent(diamondId)}/media/confirm`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          storagePath: initData.storagePath,
          type,
          altText: file.name.replace(/\.[^/.]+$/, ''),
          headerBase64,
          isPrimary: diamondMediaList.length === 0,
        }),
      })
      const confirmData = await confirmRes.json()
      if (!confirmRes.ok) {
        throw new Error(confirmData.error || 'Server rejected uploaded media.')
      }

      setMediaManagerMsg({ text: 'Media uploaded and verified successfully!', kind: 'success' })
      await fetchDiamondMediaList(diamondId)
      fetchAdminDiamonds()
    } catch (err) {
      setMediaManagerMsg({
        text: err instanceof Error ? err.message : 'Upload failed.',
        kind: 'error',
      })
    } finally {
      setUploadingMedia(false)
      e.target.value = ''
    }
  }

  const handleSetPrimaryMedia = async (mediaId: string) => {
    if (!mediaModalDiamond) return
    const token = localStorage.getItem('hmd_access_token')
    const diamondId = mediaModalDiamond.id || mediaModalDiamond.sku
    try {
      const res = await fetch(`/api/admin/diamonds/${encodeURIComponent(diamondId)}/media/${encodeURIComponent(mediaId)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ isPrimary: true }),
      })
      if (res.ok) {
        setDiamondMediaList(prev => prev.map(m => ({ ...m, is_primary: m.id === mediaId })))
        fetchAdminDiamonds()
      }
    } catch (err) {
      console.warn('Set primary failed:', err)
    }
  }

  const handleSaveMediaAlt = async (mediaId: string) => {
    if (!mediaModalDiamond) return
    const token = localStorage.getItem('hmd_access_token')
    const diamondId = mediaModalDiamond.id || mediaModalDiamond.sku
    const altText = mediaAltDraft[mediaId] ?? ''
    try {
      const res = await fetch(`/api/admin/diamonds/${encodeURIComponent(diamondId)}/media/${encodeURIComponent(mediaId)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ altText }),
      })
      if (res.ok) {
        setDiamondMediaList(prev => prev.map(m => m.id === mediaId ? { ...m, alt_text: altText } : m))
        setMediaManagerMsg({ text: 'Caption saved.', kind: 'success' })
        setTimeout(() => setMediaManagerMsg(null), 2500)
      }
    } catch (err) {
      console.warn('Save alt text failed:', err)
    }
  }

  const handleReorderMedia = async (mediaId: string, direction: 'up' | 'down') => {
    if (!mediaModalDiamond) return
    const idx = diamondMediaList.findIndex(m => m.id === mediaId)
    if (idx < 0) return
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1
    if (targetIdx < 0 || targetIdx >= diamondMediaList.length) return

    const itemA = diamondMediaList[idx]
    const itemB = diamondMediaList[targetIdx]
    const token = localStorage.getItem('hmd_access_token')
    const diamondId = mediaModalDiamond.id || mediaModalDiamond.sku

    const orderA = itemB.sort_order ?? targetIdx
    const orderB = itemA.sort_order ?? idx

    try {
      await Promise.all([
        fetch(`/api/admin/diamonds/${encodeURIComponent(diamondId)}/media/${encodeURIComponent(itemA.id)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ sortOrder: orderA }),
        }),
        fetch(`/api/admin/diamonds/${encodeURIComponent(diamondId)}/media/${encodeURIComponent(itemB.id)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ sortOrder: orderB }),
        }),
      ])
      await fetchDiamondMediaList(diamondId)
    } catch (err) {
      console.warn('Reorder failed:', err)
    }
  }

  const handleDeleteMediaItem = async (mediaId: string) => {
    if (!mediaModalDiamond) return
    if (!window.confirm('Are you sure you want to delete this media item? It will be removed from storage.')) return
    const token = localStorage.getItem('hmd_access_token')
    const diamondId = mediaModalDiamond.id || mediaModalDiamond.sku
    try {
      const res = await fetch(`/api/admin/diamonds/${encodeURIComponent(diamondId)}/media/${encodeURIComponent(mediaId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      })
      if (res.ok) {
        setDiamondMediaList(prev => prev.filter(m => m.id !== mediaId))
        setMediaManagerMsg({ text: 'Media deleted.', kind: 'success' })
        setTimeout(() => setMediaManagerMsg(null), 2500)
        fetchAdminDiamonds()
      } else {
        const data = await res.json().catch(() => ({}))
        alert(data.error || 'Failed to delete media.')
      }
    } catch (err) {
      console.warn('Delete media failed:', err)
    }
  }

  const handleBatchPublish = async () => {
    const token = localStorage.getItem('hmd_access_token')
    try {
      const res = await fetch('/api/admin/diamonds/batch-publish', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({}),
      })
      if (res.ok) {
        fetchAdminDiamonds()
      }
    } catch (err) {
      console.warn('Failed to batch publish:', err)
    }
  }

  const handleSyncFlomizStaging = async (options?: { confirm_high_removal?: boolean }) => {
    setSyncingFlomiz(true)
    setFlomizSyncMsg({ text: 'Syncing diamonds from Flomiz API to Staging…', kind: 'info' })
    const token = localStorage.getItem('hmd_access_token')
    try {
      const res = await fetch('/api/admin/diamonds/sync-flomiz', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: options ? JSON.stringify(options) : undefined,
      })
      const data = await res.json()
      if (res.ok) {
        setFlomizSyncMsg({ text: data.message || 'Successfully fetched diamonds to Staging.', kind: 'success' })
        setFlomizAbortReport(null)
        fetchAdminDiamonds()
      } else {
        if (data.aborted && data.requiresConfirmation) {
          setFlomizAbortReport({
            activeFlomizCount: data.activeFlomizCount ?? 0,
            missingCount: data.missingCount ?? 0,
            missingPercent: data.missingPercent ?? 0,
            missingSkusPreview: data.missingSkusPreview ?? [],
            error: data.error || 'Flomiz sync aborted by safety valve.',
          })
          setFlomizSyncMsg({ text: data.error || 'Flomiz sync aborted by safety valve.', kind: 'error' })
        } else {
          setFlomizSyncMsg({ text: data.error || 'Flomiz sync failed.', kind: 'error' })
        }
      }
    } catch (err) {
      setFlomizSyncMsg({ text: err instanceof Error ? err.message : 'Sync request failed.', kind: 'error' })
    } finally {
      setSyncingFlomiz(false)
    }
  }

  const handleTestFlomizConnection = async () => {
    setTestingFlomiz(true)
    setFlomizTestResult(null)
    const token = localStorage.getItem('hmd_access_token')

    let cleanBaseUrl = flomizBaseUrlInput.trim()
    if (/^https?:\/\/www\.billing\.flomiz\.com/i.test(cleanBaseUrl)) {
      cleanBaseUrl = cleanBaseUrl.replace(/www\./i, '')
      setFlomizBaseUrlInput(cleanBaseUrl)
    } else if (/^www\.billing\.flomiz\.com/i.test(cleanBaseUrl)) {
      cleanBaseUrl = 'https://billing.flomiz.com'
      setFlomizBaseUrlInput(cleanBaseUrl)
    } else if (!/^https?:\/\//i.test(cleanBaseUrl) && cleanBaseUrl) {
      cleanBaseUrl = `https://${cleanBaseUrl}`
      setFlomizBaseUrlInput(cleanBaseUrl)
    }

    try {
      const res = await fetch('/api/admin/flomiz/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          baseUrl: cleanBaseUrl,
          apiKey: flomizApiKeyInput.trim(),
        }),
      })
      const data = await res.json().catch(() => ({}))
      const isSuccess = Boolean(data.success && res.ok)
      const msg = data.message || data.error || (res.ok ? 'Connection successful!' : `Server returned error (${res.status})`)
      setFlomizTestResult({
        success: isSuccess,
        code: data.code || res.status,
        message: msg,
        error: data.error,
        endpoint: data.endpoint,
      })
    } catch (err) {
      setFlomizTestResult({
        success: false,
        code: 500,
        message: err instanceof Error ? err.message : 'Failed to connect to gateway test endpoint.',
      })
    } finally {
      setTestingFlomiz(false)
    }
  }

  const handleSaveFlomizConfig = async () => {
    const token = localStorage.getItem('hmd_access_token')
    let cleanBaseUrl = flomizBaseUrlInput.trim()
    if (/^https?:\/\/www\.billing\.flomiz\.com/i.test(cleanBaseUrl)) {
      cleanBaseUrl = cleanBaseUrl.replace(/www\./i, '')
      setFlomizBaseUrlInput(cleanBaseUrl)
    } else if (/^www\.billing\.flomiz\.com/i.test(cleanBaseUrl)) {
      cleanBaseUrl = 'https://billing.flomiz.com'
      setFlomizBaseUrlInput(cleanBaseUrl)
    } else if (!/^https?:\/\//i.test(cleanBaseUrl) && cleanBaseUrl) {
      cleanBaseUrl = `https://${cleanBaseUrl}`
      setFlomizBaseUrlInput(cleanBaseUrl)
    }

    try {
      const res = await fetch('/api/admin/flomiz/config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          baseUrl: cleanBaseUrl,
          apiKey: flomizApiKeyInput.trim(),
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok) {
        setFlomizTestResult({ success: true, message: 'Gateway settings saved! Click "Test Connection" to test.' })
      } else {
        setFlomizTestResult({
          success: false,
          code: res.status,
          message: data.message || data.error || 'Failed to save configuration.',
        })
      }
    } catch {
      setFlomizTestResult({ success: false, code: 500, message: 'Unable to save gateway settings.' })
    }
  }

  const handleTogglePromoActive = async (item: PromotionOffer) => {
    const nextActive = !item.active
    const token = localStorage.getItem('hmd_access_token')
    try {
      const res = await fetch(`/api/admin/promotions/${item.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ active: nextActive }),
      })
      if (res.ok) {
        setPromotions(prev =>
          prev.map(p => (p.id === item.id ? { ...p, active: nextActive } : p))
        )
      }
    } catch {
      // Safe ignore
    }
  }

  const updateUserSession = useCallback((profile: UserProfile | null) => {
    setUser(profile)
    if (profile) {
      setEditName(profile.full_name || '')
      setEditPhone(profile.phone || '')
      setEditAddress(profile.address || '')
      setEditGender(profile.gender || 'prefer_not_to_say')
      setCheckoutAddress(prev => prev || profile.address || '')
      setCheckoutPhone(prev => prev || profile.phone || '')
    }
    if (onUserChange) onUserChange(profile)
  }, [onUserChange])

  // Save cart to localStorage
  const updateCart = (newCart: CartItem[]) => {
    setCart(newCart)
    localStorage.setItem('hmd_cart', JSON.stringify(newCart))
    window.dispatchEvent(new Event('storage'))
  }

  const updateItemQuantity = (sku: string, delta: number) => {
    const newCart = cart.map(item => {
      if (item.sku !== sku) return item
      const currentQty = item.quantity || 1
      const maxStock = typeof item.stockQuantity === 'number' && item.stockQuantity > 0
        ? Math.min(100, item.stockQuantity)
        : 100
      const nextQty = Math.max(1, Math.min(maxStock, currentQty + delta))
      return { ...item, quantity: nextQty }
    })
    updateCart(newCart)
  }

  const setItemCustomPrice = (sku: string, price: number | null) => {
    const newCart = cart.map(item => {
      if (item.sku !== sku) return item
      const validPrice = price != null && !isNaN(price) && price > 0 ? Math.round(price) : null
      return {
        ...item,
        customQuotePrice: validPrice,
        isCustomQuote: validPrice != null,
      }
    })
    updateCart(newCart)
  }

  const removeFromCart = (sku: string) => {
    updateCart(cart.filter(c => c.sku !== sku))
  }

  const loadCatalog = () => {
    const token = localStorage.getItem('hmd_access_token')
    const headers: Record<string, string> = {}
    if (token) headers['Authorization'] = `Bearer ${token}`

    fetch('/api/inventory', { headers })
      .then(res => res.json())
      .then(data => {
        if (Array.isArray(data.items)) {
          setCatalogItems(data.items)
        }
      })
      .catch(err => {
        console.warn('Failed to load catalog:', err)
      })
  }

  // Synchronize cart with latest catalog prices and discounts so existing cart items auto-update
  useEffect(() => {
    if (catalogItems.length === 0 || cart.length === 0) return
    let changed = false
    const syncedCart = cart.map(item => {
      const match = catalogItems.find(c => c.sku === item.sku)
      if (!match) return item
      const isApprovedDealer = user?.account_type === 'dealer' && user?.dealer_status === 'approved'
      const listPrice = isApprovedDealer
        ? Number(match.dealerPrice || match.wholesalePrice || match.listPrice || match.price || 0)
        : Number(match.listPrice || match.customerPrice || match.price || 0)
      const discountPrice = match.discountPrice != null && Number(match.discountPrice) > 0 ? Number(match.discountPrice) : null
      const effectivePrice = (discountPrice != null && discountPrice < listPrice)
        ? discountPrice
        : Number(match.price || listPrice)
      const discountPercent = match.discountPercent != null
        ? Number(match.discountPercent)
        : (listPrice > effectivePrice ? Math.round(((listPrice - effectivePrice) / listPrice) * 100) : null)

      const matchStockQty = typeof match.stockQuantity === 'number' ? match.stockQuantity : undefined

      if (
        item.price !== effectivePrice ||
        item.listPrice !== listPrice ||
        item.discountPrice !== discountPrice ||
        item.discountPercent !== discountPercent ||
        (matchStockQty !== undefined && item.stockQuantity !== matchStockQty)
      ) {
        changed = true
        return {
          ...item,
          price: effectivePrice,
          listPrice: listPrice > effectivePrice ? listPrice : effectivePrice,
          discountPrice: discountPrice,
          discountPercent: discountPercent,
          ...(matchStockQty !== undefined ? { stockQuantity: matchStockQty } : {}),
        }
      }
      return item
    })
    if (changed) {
      updateCart(syncedCart)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalogItems])

  const loadOrders = () => {
    setLoadingOrders(true)
    const token = localStorage.getItem('hmd_access_token')
    fetch('/api/user/orders', {
      headers: { Authorization: `Bearer ${token || ''}` },
    })
      .then(res => res.json())
      .then(data => {
        const combined = [...(data.quotes || []), ...(data.orders || [])]
        setOrders(combined)
      })
      .catch(err => {
        console.warn('Failed to load orders:', err)
      })
      .finally(() => setLoadingOrders(false))
  }

  const loadAdminQuotes = useCallback(() => {
    setLoadingAdminQuotes(true)
    authFetch('/api/admin/quotes')
      .then(res => res.json())
      .then(data => {
        if (Array.isArray(data.items)) {
          setAdminQuotes(data.items)
          setAdminQuotesUnread(Number(data.unreadCount) || 0)
        }
      })
      .catch(err => {
        console.warn('Failed to load admin quotes:', err)
      })
      .finally(() => setLoadingAdminQuotes(false))
  }, [])

  async function handleAdminUpdateQuoteStatus(quoteId: string, newStatus: string, adminNote?: string, counterPrice?: number) {
    setAdminQuoteActionBusy(quoteId)
    setAdminQuoteMsg(null)
    try {
      const res = await authFetch(`/api/admin/quotes/${encodeURIComponent(quoteId)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          status: newStatus,
          adminNote: adminNote || undefined,
          counterPrice: counterPrice != null && !isNaN(Number(counterPrice)) ? Number(counterPrice) : undefined,
        }),
      })
      const isJson = res.headers.get('content-type')?.includes('application/json')
      const data = isJson ? await res.json().catch(() => ({})) : {}
      if (!res.ok) throw new Error(data.error || 'Failed to update quote status.')

      setAdminQuoteMsg({
        text: data.message || `Quote status updated to ${formatOrderStatus(newStatus)}.`,
        kind: 'success',
      })
      if (activeCounterQuoteId === quoteId) {
        setActiveCounterQuoteId(null)
        setCounterPriceInput('')
        setCounterNoteInput('')
      }
      loadAdminQuotes()
    } catch (err) {
      setAdminQuoteMsg({
        text: err instanceof Error ? err.message : 'Error updating quote status.',
        kind: 'error',
      })
    } finally {
      setAdminQuoteActionBusy(null)
    }
  }

  const loadAdminInquiries = useCallback(() => {
    setLoadingAdminInquiries(true)
    authFetch('/api/admin/inquiries')
      .then(res => res.json())
      .then(data => {
        if (Array.isArray(data.items)) {
          setAdminInquiries(data.items)
          setAdminInquiriesUnread(Number(data.unreadCount) || 0)
        }
      })
      .catch(err => {
        console.warn('Failed to load admin inquiries:', err)
      })
      .finally(() => setLoadingAdminInquiries(false))
  }, [])

  async function handleSendAdminReply(inquiryId: string) {
    if (!adminReplyText.trim()) {
      setAdminInquiryMsg({ text: 'Please enter a reply message.', kind: 'error' })
      return
    }
    setAdminReplySubmitting(true)
    setAdminInquiryMsg(null)
    try {
      const res = await authFetch(`/api/admin/inquiries/${encodeURIComponent(inquiryId)}/reply`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ reply: adminReplyText.trim(), status: 'replied' }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setAdminInquiryMsg({ text: data.error || 'Failed to submit reply.', kind: 'error' })
        setAdminReplySubmitting(false)
        return
      }
      setAdminInquiryMsg({ text: 'Reply sent successfully and customer notified via email.', kind: 'success' })
      setReplyingInquiryId(null)
      setAdminReplyText('')
      loadAdminInquiries()
    } catch {
      setAdminInquiryMsg({ text: 'Network connection issue while submitting reply.', kind: 'error' })
    } finally {
      setAdminReplySubmitting(false)
    }
  }

  async function handleUpdateInquiryStatus(inquiryId: string, newStatus: string) {
    try {
      const res = await authFetch(`/api/admin/inquiries/${encodeURIComponent(inquiryId)}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ status: newStatus }),
      })
      if (res.ok) {
        loadAdminInquiries()
      }
    } catch {
      // ignore
    }
  }

  const loadAdminEmailConfig = useCallback(() => {
    authFetch('/api/admin/email/status')
      .then(res => (res.ok ? res.json() : null))
      .then(data => {
        if (!data || typeof data.configured !== 'boolean') return
        setEmailConfigStatus(data)
        if (data.notificationEmail) setEmailNotifTarget(data.notificationEmail)
        if (data.fromEmail) setEmailFromInput(data.fromEmail)
        if (data.activeProvider && data.activeProvider !== 'none') {
          setEmailProviderInput(data.activeProvider)
        } else if (data.providerPref && ['auto', 'brevo', 'resend', 'sendgrid', 'smtp'].includes(data.providerPref)) {
          setEmailProviderInput(data.providerPref === 'auto' ? 'brevo' : data.providerPref)
        }
        if (data.smtpHost) setEmailSmtpHostInput(data.smtpHost)
        if (data.smtpPort) setEmailSmtpPortInput(String(data.smtpPort))
        if (data.smtpUser) setEmailSmtpUserInput(data.smtpUser)
        setEmailSmtpSecureInput(Boolean(data.smtpSecure))
      })
      .catch(() => {})
  }, [])

  async function handleSaveAdminEmailConfig(e: FormEvent) {
    e.preventDefault()
    setSavingEmailConfig(true)
    setEmailConfigMsg(null)
    const portNum = Number(emailSmtpPortInput) || 587
    const payload: Record<string, unknown> = {
      provider: emailProviderInput,
      notificationEmail: emailNotifTarget.trim() || 'sales@heymandiamond.com',
      fromEmail: emailFromInput.trim() || 'sales@heymandiamond.com',
      smtpHost: emailSmtpHostInput.trim(),
      smtpPort: portNum,
      smtpUser: emailSmtpUserInput.trim(),
      smtpSecure: portNum === 465 ? true : emailSmtpSecureInput,
    }
    if (emailBrevoKeyInput.trim()) payload.brevoApiKey = emailBrevoKeyInput.trim()
    if (emailResendKeyInput.trim()) payload.resendApiKey = emailResendKeyInput.trim()
    if (emailSendgridKeyInput.trim()) payload.sendgridApiKey = emailSendgridKeyInput.trim()
    if (emailSmtpPassInput.trim()) payload.smtpPass = emailSmtpPassInput.trim()

    try {
      const res = await authFetch('/api/admin/email/config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        const msg = res.status === 401
          ? 'Your login session expired. Please click "Sign Out" (top right), sign back in, and click Save Email Settings again.'
          : (data.error || 'Failed to save email settings.')
        setEmailConfigMsg({ text: msg, kind: 'error' })
        return
      }
      setEmailBrevoKeyInput('')
      setEmailResendKeyInput('')
      setEmailSendgridKeyInput('')
      setEmailSmtpPassInput('')
      setEmailConfigMsg({
        text: data.message || 'Email notification settings saved.',
        kind: data.configured ? 'success' : 'info',
      })
      loadAdminEmailConfig()
    } catch {
      setEmailConfigMsg({ text: 'Network error while saving email settings.', kind: 'error' })
    } finally {
      setSavingEmailConfig(false)
    }
  }

  async function handleSendTestEmail() {
    setTestingEmailConfig(true)
    setEmailConfigMsg(null)
    try {
      const res = await authFetch('/api/admin/email/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.sent) {
        const msg = res.status === 401
          ? 'Your login session expired. Please click "Sign Out" (top right), sign back in, and try again.'
          : (data.error || 'Failed to send test email. Please check your credentials and click Save Settings first.')
        setEmailConfigMsg({
          text: msg,
          kind: 'error',
        })
        return
      }
      setEmailConfigMsg({
        text: data.message || `Test email sent to ${data.recipient || emailNotifTarget}!`,
        kind: 'success',
      })
    } catch {
      setEmailConfigMsg({ text: 'Network error while sending test email.', kind: 'error' })
    } finally {
      setTestingEmailConfig(false)
    }
  }

  const isTabAllowed = useCallback((tab: AccountTab): boolean => {
    if (!isUserAdmin) return true
    if (tab === 'orders') return true
    if (tab === 'admin-orders') return hasOrdersPerm
    if (tab === 'admin-inquiries') return hasOrdersPerm || hasInventoryPerm || isUserAdmin
    if (tab === 'tools') return hasInventoryPerm
    if (tab === 'dealers') return hasKycPerm
    if (tab === 'offers') return hasPromotionsPerm
    if (tab === 'reviews') return hasReviewsPerm
    if (tab === 'team') return isSuperAdmin
    return true
  }, [isUserAdmin, hasOrdersPerm, hasInventoryPerm, hasKycPerm, hasPromotionsPerm, hasReviewsPerm, isSuperAdmin])

  const effectiveTab = isTabAllowed(activeTab) ? activeTab : 'overview'

  const switchTab = (tab: AccountTab) => {
    const targetTab = isTabAllowed(tab) ? tab : 'overview'
    setActiveTab(targetTab)
    if (targetTab === 'cart' && cart.length > 0) {
      setSubmittedQuoteSummary(null)
      if (catalogItems.length === 0) {
        loadCatalog()
      }
    }
    if (targetTab === 'orders') {
      loadOrders()
    }
    if (targetTab === 'admin-orders') {
      loadAdminQuotes()
    }
    if (targetTab === 'admin-inquiries') {
      loadAdminInquiries()
    }
    if (targetTab === 'offers') {
      fetchPromotions()
    }
    if (targetTab === 'tools') {
      fetchAdminDiamonds()
    }
    if (targetTab === 'dealers') {
      fetchDealerApplications()
    }
    if (targetTab === 'reviews') {
      fetchAdminReviews()
    }
    if (targetTab === 'team') {
      fetchStaff()
    }
  }

  // Load profile if token is present but user state is empty (e.g. after OAuth redirect)
  useEffect(() => {
    const token = localStorage.getItem('hmd_access_token')
    if (token && !user) {
      let intent: 'signin' | 'signup' = 'signin'
      let accountType: 'customer' | 'dealer' = 'customer'
      try {
        const savedIntent = sessionStorage.getItem('hmd_social_intent')
        if (savedIntent === 'signup' || savedIntent === 'signin') {
          intent = savedIntent
        }
        const savedAccountType = sessionStorage.getItem('hmd_social_account_type')
        if (savedAccountType === 'dealer' || savedAccountType === 'customer') {
          accountType = savedAccountType
        }
      } catch {
        // ignore sessionStorage unavailable
      }

      const hashStatus = parseAuthStatusFromHash(window.location.hash)
      if (hashStatus.intent) {
        intent = hashStatus.intent
      } else if (window.location.hash.includes('signup') || window.location.search.includes('intent=signup')) {
        intent = 'signup'
      }

      if (hashStatus.accountType) {
        accountType = hashStatus.accountType
      } else if (window.location.hash.includes('signup-dealer') || window.location.search.includes('account_type=dealer')) {
        accountType = 'dealer'
      }

      fetch('/api/auth/oauth-callback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessToken: token, intent, accountType }),
      })
        .then(res => res.json())
        .then(oauthData => {
          try {
            sessionStorage.removeItem('hmd_social_intent')
            sessionStorage.removeItem('hmd_social_account_type')
          } catch {
            // ignore sessionStorage unavailable
          }

          if (oauthData?.notRegistered) {
            localStorage.removeItem('hmd_access_token')
            localStorage.removeItem('hmd_refresh_token')
            localStorage.removeItem('hmd_user')
            localStorage.removeItem('hmd_cart')
            sessionStorage.removeItem('hmd_guest_cart_active')
            updateUserSession(null)
            setStatus({
              text: 'This account is not registered on our website. Please sign up first.',
              kind: 'error',
            })
            setNeedsSignupPrompt(true)
            setNeedsSigninPrompt(false)
            window.location.hash = '#signin'
            return
          }

          if (oauthData?.alreadyRegistered) {
            localStorage.removeItem('hmd_access_token')
            localStorage.removeItem('hmd_refresh_token')
            localStorage.removeItem('hmd_user')
            localStorage.removeItem('hmd_cart')
            sessionStorage.removeItem('hmd_guest_cart_active')
            updateUserSession(null)
            setStatus({
              text: 'This account is already registered. Please sign in instead.',
              kind: 'error',
            })
            setNeedsSigninPrompt(true)
            setNeedsSignupPrompt(false)
            window.location.hash = '#signup-customer'
            return
          }

          if (oauthData?.isNew) {
            setStatus({
              text: oauthData.message || 'Your account has been created successfully! Welcome to Hey Man Diamond.',
              kind: 'success',
            })
          } else {
            setStatus({
              text: 'Signed in successfully.',
              kind: 'success',
            })
          }

          return fetch('/api/user/profile', {
            headers: { Authorization: `Bearer ${token}` },
          })
            .then(res => res.json())
            .then(data => {
              if (data?.email) {
                const profile: UserProfile = {
                  email: data.email,
                  full_name: data.full_name || data.email.split('@')[0],
                  phone: data.phone || '',
                  address: data.address || '',
                  gender: data.gender || 'prefer_not_to_say',
                  account_type: data.account_type || 'customer',
                  dealer_status: data.dealer_status || 'not_applied',
                  avatar_url: data.avatar_url || null,
                  permissions: data.permissions,
                  role_title: data.role_title,
                }
                localStorage.setItem('hmd_user', JSON.stringify(profile))
                updateUserSession(profile)
                window.location.hash = (profile.account_type === 'admin') ? '#admin' : '#account'
              }
            })
        })
        .catch(err => {
          console.warn('OAuth callback verification error:', err)
        })
    }
  }, [user, updateUserSession])

  // Synchronize recovery token if URL hash changes
  useEffect(() => {
    const handleHash = () => {
      const authStatus = parseAuthStatusFromHash()
      if (authStatus.accessToken) {
        setRecoveryToken(authStatus.accessToken)
      }
    }
    window.addEventListener('hashchange', handleHash)
    return () => window.removeEventListener('hashchange', handleHash)
  }, [])

  // Auto-fetch admin data asynchronously when administrator is logged in
  useEffect(() => {
    let ignore = false
    const token = localStorage.getItem('hmd_access_token')
    if (user && (mode === 'admin' || isUserAdmin)) {
      fetchLatestBulkBatch()
      if (hasOrdersPerm) loadAdminQuotes()
      loadAdminInquiries()
      if (canManageEmailAlerts) loadAdminEmailConfig()

      fetch('/api/admin/dealer-applications', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
        .then(res => res.json())
        .then(data => {
          if (!ignore && Array.isArray(data?.items)) {
            setDealerApps(data.items)
          }
        })
        .catch(() => {})

      fetch('/api/admin/reviews', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
        .then(res => res.json())
        .then(data => {
          if (!ignore && Array.isArray(data?.items)) {
            setAdminReviews(data.items)
            const initialInputs: Record<string, string> = {}
            data.items.forEach((r: AdminReviewItem) => {
              if (r.reply) initialInputs[r.id] = r.reply
            })
            setReviewReplyInputs(initialInputs)
          }
        })
        .catch(() => {})

      if (isSuperAdmin) {
        fetch('/api/admin/staff', {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        })
          .then(res => res.json())
          .then(data => {
            if (!ignore && data?.staff && Array.isArray(data.staff)) {
              setStaffList(data.staff)
            }
          })
          .catch(() => {})
      }
    }
    return () => {
      ignore = true
    }
  }, [user, mode, isUserAdmin, isSuperAdmin, hasOrdersPerm, canManageEmailAlerts, fetchLatestBulkBatch, loadAdminQuotes, loadAdminInquiries, loadAdminEmailConfig])

  useEffect(() => {
    if (!bulkModal) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !bulkModal.applying) {
        setBulkModal(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [bulkModal])

  // Redirect non-staff users away from admin mode
  useEffect(() => {
    if (user && mode === 'admin' && !isUserAdmin) {
      window.location.hash = '#account'
    }
  }, [user, mode, isUserAdmin])


  // Synchronize active tab when requested from cart flyout or header
  useEffect(() => {
    const handleSwitchTab = () => {
      const savedTab = localStorage.getItem('hmd_active_tab') as AccountTab | null
      if (savedTab && ['overview', 'cart', 'profile', 'orders', 'tools', 'dealers', 'promotions', 'offers', 'reviews', 'team'].includes(savedTab)) {
        localStorage.removeItem('hmd_active_tab')
        setActiveTab(savedTab)
      }
    }
    window.addEventListener('hmd-switch-tab', handleSwitchTab)
    window.addEventListener('hashchange', handleSwitchTab)
    return () => {
      window.removeEventListener('hmd-switch-tab', handleSwitchTab)
      window.removeEventListener('hashchange', handleSwitchTab)
    }
  }, [])

  // Load profile from server when entering profile tab
  useEffect(() => {
    if (user && effectiveTab === 'profile') {
      const token = localStorage.getItem('hmd_access_token')
      if (token) {
        fetch('/api/user/profile', {
          headers: { Authorization: `Bearer ${token}` },
        })
          .then(res => res.json())
          .then(data => {
            if (data?.email) {
              setEditName(data.full_name || '')
              setEditPhone(data.phone || '')
              setEditAddress(data.address || '')
              setEditGender(data.gender || 'prefer_not_to_say')
            }
          })
          .catch(() => {})
      }
    }
  }, [user, effectiveTab])

  // ── Google reCAPTCHA v2 Runtime Config Fallback ───────────────────────────
  useEffect(() => {
    if (user || recaptchaSiteKey) return
    let active = true
    fetch('/api/auth/config')
      .then(res => (res.ok ? res.json() : null))
      .then(data => {
        if (!active || !data) return
        const key = typeof data.recaptchaSiteKey === 'string' ? data.recaptchaSiteKey.trim() : ''
        if (key) setRecaptchaSiteKey(key)
      })
      .catch(() => {
        // ignore network error; backend enforces CAPTCHA if configured
      })
    return () => {
      active = false
    }
  }, [user, recaptchaSiteKey])

  // ── Google reCAPTCHA v2 Lifecycle ─────────────────────────────────────────
  useEffect(() => {
    if (user || !recaptchaSiteKey) return

    let active = true
    let timer: ReturnType<typeof setInterval> | null = null
    let stopTimer: ReturnType<typeof setTimeout> | null = null

    const getGrecaptcha = () =>
      (window as unknown as {
        grecaptcha?: {
          ready?: (cb: () => void) => void
          render?: (el: HTMLElement, opts: unknown) => number
          reset?: (id: number) => void
        }
      }).grecaptcha

    const tryRender = () => {
      if (!active || !recaptchaContainerRef.current) return false
      const grecaptcha = getGrecaptcha()
      if (grecaptcha && typeof grecaptcha.render === 'function') {
        if (recaptchaContainerRef.current.children.length === 0) {
          try {
            recaptchaWidgetIdRef.current = grecaptcha.render(recaptchaContainerRef.current, {
              sitekey: recaptchaSiteKey,
              callback: (token: string) => {
                if (active) setCaptchaToken(token)
              },
              'expired-callback': () => {
                if (active) setCaptchaToken('')
              },
              'error-callback': () => {
                if (active) setCaptchaToken('')
              },
            })
          } catch {
            // Container already has widget rendered or DOM unavailable
          }
        }
        return true
      }
      return false
    }

    const attemptMount = () => {
      if (!active) return true
      const grecaptcha = getGrecaptcha()
      if (!grecaptcha) return false
      if (typeof grecaptcha.render === 'function') {
        return tryRender()
      }
      if (typeof grecaptcha.ready === 'function') {
        grecaptcha.ready(() => {
          tryRender()
        })
        return true
      }
      return false
    }

    if (!attemptMount()) {
      timer = setInterval(() => {
        if (attemptMount() && timer) {
          clearInterval(timer)
          timer = null
        }
      }, 100)

      stopTimer = setTimeout(() => {
        if (timer) {
          clearInterval(timer)
          timer = null
        }
      }, 15000)
    }

    return () => {
      active = false
      if (timer) clearInterval(timer)
      if (stopTimer) clearTimeout(stopTimer)
    }
  }, [user, signup, mode, recaptchaSiteKey])

  // Reset reCAPTCHA on route or form tab change
  useEffect(() => {
    setCaptchaToken('')
    const grecaptcha = (window as unknown as { grecaptcha?: { reset: (id: number) => void } }).grecaptcha
    if (recaptchaWidgetIdRef.current !== null && grecaptcha && typeof grecaptcha.reset === 'function') {
      try {
        grecaptcha.reset(recaptchaWidgetIdRef.current)
      } catch {
        // ignore widget unmounted
      }
    }
  }, [signup, mode])

  // ── client-side validation for signup ─────────────────────────────────────
  function validate(): string | null {
    if (signup) {
      if (!fullName.trim() || fullName.trim().length < 2)
        return 'Please enter your full name (at least 2 characters).'
      if (!address.trim() || address.trim().length < 5)
        return 'Please enter a valid address.'
      if (!phone.trim() || phone.trim().length < 6)
        return 'Please enter a valid phone number.'
      if (dealer && (!companyName.trim() || companyName.trim().length < 2))
        return 'Please enter your company name.'
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))
      return 'Please enter a valid email address.'
    if (password.length < 8)
      return 'Password must be at least 8 characters long.'
    if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/\d/.test(password))
      return 'Password must contain uppercase letters, lowercase letters, and numbers.'
    if (recaptchaSiteKey && !captchaToken)
      return 'Please verify that you are human by checking the CAPTCHA box.'
    return null
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setStatus({ text: '', kind: 'info' })

    const validationError = validate()
    if (validationError) {
      setStatus({ text: validationError, kind: 'error' })
      return
    }

    setBusy(true)
    try {
      const endpoint = signup ? '/api/auth/signup' : '/api/auth/signin'
      const body = signup
        ? { fullName: fullName.trim(), address: address.trim(), phone: phone.trim(), email: email.trim(), gender, password, companyName: companyName.trim(), accountType: dealer ? 'dealer' : 'customer', captchaToken }
        : { email: email.trim(), password, captchaToken }

      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const isJson = response.headers.get('content-type')?.includes('application/json')
      const data = isJson ? await response.json().catch(() => ({})) : {}
      if (!response.ok) {
        if (!isJson) {
          throw new Error('The server is currently deploying or restarting. Please try again in a few moments.')
        }
        if (data.code === 'already_registered' || response.status === 409) {
          setNeedsSigninPrompt(true)
          setNeedsSignupPrompt(false)
          throw new Error('This account is already registered. Please sign in instead.')
        }
        throw new Error(data.error || 'Something went wrong. Please try again.')
      }

      if (!signup && data.accessToken) {
        localStorage.setItem('hmd_access_token', data.accessToken)
        localStorage.setItem('hmd_refresh_token', data.refreshToken || '')
        const profile: UserProfile = data.user || { email: email.trim(), full_name: email.split('@')[0], account_type: 'customer' }
        localStorage.setItem('hmd_user', JSON.stringify(profile))
        updateUserSession(profile)
        const msg = profile?.account_type === 'admin'
          ? 'Signed in as Administrator. Welcome to the Admin Control Center.'
          : (profile?.account_type === 'dealer' && profile?.dealer_status !== 'approved')
          ? 'Signed in. Your dealer access is still awaiting administrator approval.'
          : 'You are signed in successfully.'
        setStatus({ text: msg, kind: 'success' })
        window.location.hash = (mode === 'admin' || profile?.account_type === 'admin') ? '#admin' : '#account'
      } else {
        setStatus({ text: data.message || 'Request received.', kind: 'success' })
        setCanResend(true)
      }
    } catch (error) {
      if (recaptchaWidgetIdRef.current !== null) {
        const grecaptcha = (window as unknown as { grecaptcha?: { reset: (id: number) => void } }).grecaptcha
        if (grecaptcha && typeof grecaptcha.reset === 'function') {
          try {
            grecaptcha.reset(recaptchaWidgetIdRef.current)
          } catch {
            // ignore widget unmounted
          }
        }
      }
      setCaptchaToken('')
      setStatus({ text: error instanceof Error ? error.message : 'Something went wrong.', kind: 'error' })
    } finally {
      setBusy(false)
    }
  }

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault()
    setProfileSaving(true)
    setProfileMsg(null)

    try {
      const token = localStorage.getItem('hmd_access_token') || ''
      const res = await fetch('/api/user/profile', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          fullName: editName.trim(),
          phone: editPhone.trim(),
          address: editAddress.trim(),
          gender: editGender,
        }),
      })

      const isJson = res.headers.get('content-type')?.includes('application/json')
      const data = isJson ? await res.json().catch(() => ({})) : {}
      if (!res.ok) throw new Error(data.error || 'Failed to update profile.')

      const updated: UserProfile = {
        ...(user || { email: '' }),
        full_name: editName.trim(),
        phone: editPhone.trim(),
        address: editAddress.trim(),
        gender: editGender,
      }
      localStorage.setItem('hmd_user', JSON.stringify(updated))
      updateUserSession(updated)
      setProfileMsg({ text: 'Your account profile and shipping details have been saved.', kind: 'success' })
    } catch (err) {
      setProfileMsg({ text: err instanceof Error ? err.message : 'Error updating profile.', kind: 'error' })
    } finally {
      setProfileSaving(false)
    }
  }

  async function handleCheckoutCart() {
    if (cart.length === 0) return
    setSubmittingCart(true)
    setCartMsg(null)

    try {
      const token = localStorage.getItem('hmd_access_token')
      const hasAnyCustom = cart.some(item => Boolean(item.isCustomQuote && item.customQuotePrice && item.customQuotePrice > 0))
      const itemPayloads = cart.map(item => {
        const hasCustom = Boolean(item.isCustomQuote && item.customQuotePrice && item.customQuotePrice > 0)
        const offerPrice = hasCustom ? Number(item.customQuotePrice) : Number(item.price)
        const catalogPrice = Number(item.listPrice || item.customerPrice || item.price || offerPrice)
        return {
          sku: item.sku,
          flomiz_sku: item.sku,
          name: `${item.shape} ${item.carat}ct ${item.color} ${item.clarity} (${item.lab})`,
          shape: item.shape,
          carat: item.carat,
          color: item.color,
          clarity: item.clarity,
          cut: item.cut,
          lab: item.lab,
          certificateNumber: item.certificateNumber,
          catalogPrice,
          price: catalogPrice,
          requestedPrice: offerPrice,
          isCustomQuote: hasCustom,
          customQuotePrice: hasCustom ? offerPrice : null,
          quantity: Math.max(1, Math.min(100, item.quantity || 1)),
        }
      })

      const finalPhone = checkoutPhone.trim() || user?.phone || ''
      const finalAddress = checkoutAddress.trim() || user?.address || ''

      const res = await fetch('/api/quotes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token || ''}`,
        },
        body: JSON.stringify({
          name: user?.full_name || user?.email || 'Valued Customer',
          phone: finalPhone,
          shippingAddress: finalAddress,
          deliveryPreference,
          message: orderNotes.trim(),
          items: itemPayloads,
        }),
      })

      const isJson = res.headers.get('content-type')?.includes('application/json')
      const data = isJson ? await res.json().catch(() => ({})) : {}
      if (!res.ok) throw new Error(data.error || 'Failed to submit quote request.')

      const totalStones = cart.reduce((s, i) => s + (i.quantity || 1), 0)
      const quoteTotal = Number(data.estimatedTotal) || (hasAnyCustom ? cartCustomTotal : cartTotal)

      updateCart([])
      setSubmittedQuoteSummary({
        quoteNumber: data.quoteNumber || 'Received',
        quoteId: data.quoteId,
        estimatedTotal: quoteTotal,
        itemsCount: totalStones,
        deliveryPreference,
        shippingAddress: finalAddress,
        hasCustomOffer: Boolean(data.hasCustomOffer || hasAnyCustom),
      })
      setCartMsg(null)
      loadOrders()
      if (isUserAdmin && hasOrdersPerm) {
        loadAdminQuotes()
      }
    } catch (err) {
      setCartMsg({ text: err instanceof Error ? err.message : 'Could not submit cart order.', kind: 'error' })
    } finally {
      setSubmittingCart(false)
    }
  }

  async function resendConfirmation() {
    if (!email.trim()) {
      setStatus({ text: 'Please enter your email address before resending.', kind: 'error' })
      return
    }
    setResendBusy(true)
    setStatus({ text: '', kind: 'info' })
    try {
      const response = await fetch('/api/auth/resend-confirmation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim() }),
      })
      const isJson = response.headers.get('content-type')?.includes('application/json')
      const data = isJson ? await response.json().catch(() => ({})) : {}
      if (!response.ok) throw new Error(data.error || 'Unable to request a new confirmation email.')
      setStatus({ text: data.message || 'If confirmation is still required, a new email has been requested.', kind: 'success' })
    } catch (error) {
      setStatus({ text: error instanceof Error ? error.message : 'Unable to request a new confirmation email.', kind: 'error' })
    } finally {
      setResendBusy(false)
    }
  }

  async function handleSocialLogin(provider: 'Google' | 'Apple') {
    const intent = signup ? 'signup' : 'signin'
    const accountType = dealer ? 'dealer' : 'customer'

    // 1. If user entered an email, pre-check registration status
    if (email.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setBusy(true)
      setStatus({ text: `Checking account registration for ${email.trim()}…`, kind: 'info' })
      try {
        const checkRes = await fetch(`/api/auth/check-registered?email=${encodeURIComponent(email.trim().toLowerCase())}`)
        if (checkRes.ok) {
          const checkData = await checkRes.json()
          if (!signup && !checkData.registered) {
            setBusy(false)
            setStatus({
              text: 'This account is not registered on our website. Please sign up first.',
              kind: 'error',
            })
            setNeedsSignupPrompt(true)
            setNeedsSigninPrompt(false)
            return
          }
          if (signup && checkData.registered) {
            setBusy(false)
            setStatus({
              text: 'This account is already registered. Please sign in instead.',
              kind: 'error',
            })
            setNeedsSigninPrompt(true)
            setNeedsSignupPrompt(false)
            return
          }
        }
      } catch {
        // Fall back to standard OAuth
      }
    }

    try {
      sessionStorage.setItem('hmd_social_intent', intent)
      sessionStorage.setItem('hmd_social_account_type', accountType)
    } catch {
      // Ignore private mode sessionStorage restrictions
    }

    setBusy(true)
    setStatus({ text: `Connecting to ${provider}…`, kind: 'info' })
    try {
      const res = await fetch(`/api/auth/oauth?provider=${provider.toLowerCase()}&intent=${intent}&account_type=${accountType}`)
      const data = await res.json()
      if (data.enabled && data.url) {
        window.location.href = data.url
      } else {
        setStatus({
          text: data.message || `${provider} single sign-on is prepared. Once ${provider} credentials are enabled in Supabase Auth, you can sign in with 1 click.`,
          kind: 'info',
        })
      }
    } catch {
      setStatus({
        text: `Unable to initialize ${provider} sign-in right now. Please sign in with your email and password below.`,
        kind: 'error',
      })
    } finally {
      setBusy(false)
    }
  }

  async function handleForgotPasswordSubmit(e: FormEvent) {
    e.preventDefault()
    setStatus({ text: '', kind: 'info' })
    const trimmedEmail = email.trim()
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setStatus({ text: 'Please enter a valid email address.', kind: 'error' })
      return
    }
    setBusy(true)
    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: trimmedEmail }),
      })
      const isJson = res.headers.get('content-type')?.includes('application/json')
      const data = isJson ? await res.json().catch(() => ({})) : {}
      if (!res.ok) {
        throw new Error(data.error || 'Failed to send reset link. Please try again.')
      }
      setStatus({
        text: data.message || 'If this email has an account, a password reset link has been sent.',
        kind: 'success',
      })
      setForgotSubmitted(true)
    } catch (err) {
      setStatus({ text: err instanceof Error ? err.message : 'Unable to request password reset.', kind: 'error' })
    } finally {
      setBusy(false)
    }
  }

  async function handleResetPasswordSubmit(e: FormEvent) {
    e.preventDefault()
    setStatus({ text: '', kind: 'info' })
    const token = recoveryToken || parseAuthStatusFromHash().accessToken || ''
    if (!token) {
      setStatus({
        text: 'Your password reset link is invalid or has expired. Please request a new password reset link.',
        kind: 'error',
      })
      return
    }
    if (newPassword.length < 8) {
      setStatus({ text: 'Password must be at least 8 characters long.', kind: 'error' })
      return
    }
    if (!/[A-Z]/.test(newPassword) || !/[a-z]/.test(newPassword) || !/\d/.test(newPassword)) {
      setStatus({ text: 'Password must contain uppercase letters, lowercase letters, and numbers.', kind: 'error' })
      return
    }
    if (newPassword !== confirmPassword) {
      setStatus({ text: 'Passwords do not match. Please verify and try again.', kind: 'error' })
      return
    }
    setBusy(true)
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ accessToken: token, password: newPassword }),
      })
      const isJson = res.headers.get('content-type')?.includes('application/json')
      const data = isJson ? await res.json().catch(() => ({})) : {}
      if (!res.ok) {
        throw new Error(data.error || 'Failed to update password. Your reset link may have expired.')
      }
      setStatus({
        text: data.message || 'Your password has been successfully updated! You can now sign in with your new password.',
        kind: 'success',
      })
      setResetSubmitted(true)
    } catch (err) {
      setStatus({ text: err instanceof Error ? err.message : 'Unable to update password.', kind: 'error' })
    } finally {
      setBusy(false)
    }
  }

  function handleFileSelected(e: ChangeEvent<HTMLInputElement>) {
    if (e.target.files && e.target.files[0]) {
      setUploadFile(e.target.files[0])
      setUploadStatus(null)
    }
  }

  async function handleInventoryUpload() {
    if (!uploadFile) {
      setUploadStatus({ text: 'Please choose a CSV or Excel spreadsheet file first.', kind: 'error' })
      return
    }

    setUploadBusy(true)
    setUploadStatus({ text: 'Processing spreadsheet…', kind: 'info' })

    try {
      const text = await uploadFile.text()
      const res = await authFetch('/api/admin/inventory/upload', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          fileContent: text,
          mode: uploadMode,
          defaultCategory: uploadCategory,
        }),
      })

      const isJson = res.headers.get('content-type')?.includes('application/json')
      const data = isJson ? await res.json().catch(() => ({})) : {}
      if (!res.ok) {
        if (res.status === 401) {
          throw new Error('Your administrator session has expired. Please sign in again.')
        }
        throw new Error(data.error || 'Failed to upload diamond inventory.')
      }

      setUploadStatus({
        text: `Success: ${data.message || `Imported ${data.importedCount} diamonds.`}`,
        kind: 'success',
      })
      setUploadFile(null)
      if (fileInputRef.current) fileInputRef.current.value = ''
      // Refresh catalogs
      fetchAdminDiamonds()
      setCatalogItems([])
    } catch (err) {
      setUploadStatus({
        text: err instanceof Error ? err.message : 'Spreadsheet upload failed.',
        kind: 'error',
      })
    } finally {
      setUploadBusy(false)
    }
  }

  const statusClass = `auth-status auth-status--${status.kind}`
  const cartListTotal = cart.reduce((sum, item) => {
    const list = (item.listPrice && item.listPrice > item.price) ? item.listPrice : item.price
    return sum + (list * (item.quantity || 1))
  }, 0)
  const cartTotal = cart.reduce((sum, item) => sum + (item.price * (item.quantity || 1)), 0)
  const cartTotalDiscount = Math.max(0, cartListTotal - cartTotal)
  const cartTotalDiscountPercent = cartListTotal > 0 && cartTotalDiscount > 0
    ? Math.round((cartTotalDiscount / cartListTotal) * 100)
    : 0
  const hasAnyCustomOffer = cart.some(item => Boolean(item.isCustomQuote && item.customQuotePrice && item.customQuotePrice > 0))
  const cartCustomTotal = cart.reduce((sum, item) => {
    const p = (item.isCustomQuote && item.customQuotePrice && item.customQuotePrice > 0)
      ? Number(item.customQuotePrice)
      : item.price
    return sum + (p * (item.quantity || 1))
  }, 0)

  const renderEmailAlertBanner = () => {
    if (!isUserAdmin || !canManageEmailAlerts) return null
    const isConfigured = Boolean(emailConfigStatus?.configured)
    const targetAddr = emailConfigStatus?.notificationEmail || emailNotifTarget || 'sales@heymandiamond.com'
    const activeProv = emailConfigStatus?.activeProvider && emailConfigStatus.activeProvider !== 'none'
      ? emailConfigStatus.activeProvider.toUpperCase()
      : null

    return (
      <div className="admin-email-alert-wrap">
        <div className={`admin-email-alert-bar ${isConfigured ? 'admin-email-alert-bar--active' : 'admin-email-alert-bar--unconfigured'}`}>
          <div className="admin-email-alert-info">
            <span aria-hidden="true">{isConfigured ? '📧' : '⚠️'}</span>
            {isConfigured ? (
              <span>
                <strong>Email Alerts Active:</strong> Orders, Diamond Inquiries, Wholesale Inquiries &amp; Reviews send to{' '}
                <strong>{targetAddr}</strong> {activeProv ? `(${activeProv})` : ''}
              </span>
            ) : (
              <span>
                <strong>Connect Email Delivery ({targetAddr}):</strong> Admin Panel alerts are live. Add your email API key or SMTP credentials to receive instant inbox notifications.
              </span>
            )}
          </div>
          <div className="admin-email-alert-actions">
            {isConfigured && (
              <button
                type="button"
                className="admin-email-mini-btn"
                onClick={handleSendTestEmail}
                disabled={testingEmailConfig}
              >
                {testingEmailConfig ? 'Sending…' : '📨 Send Test Email'}
              </button>
            )}
            <button
              type="button"
              className={`admin-email-mini-btn ${!isConfigured ? 'admin-email-mini-btn--primary' : ''}`}
              aria-expanded={showEmailConfigPanel}
              onClick={() => {
                setShowEmailConfigPanel(prev => !prev)
                setEmailConfigMsg(null)
              }}
            >
              {showEmailConfigPanel ? '✕ Close Settings' : isConfigured ? '⚙️ Email Settings' : '⚙️ Setup Email Alerts'}
            </button>
          </div>
        </div>

        {emailConfigMsg && !showEmailConfigPanel && (
          <p className={`auth-status auth-status--${emailConfigMsg.kind}`} role="status" aria-live="polite" style={{ marginTop: '8px' }}>
            {emailConfigMsg.text}
          </p>
        )}

        {showEmailConfigPanel && (
          <form className="admin-email-config-panel" onSubmit={handleSaveAdminEmailConfig} aria-label="Email notification delivery settings">
            <h4>Email Notification Settings — {targetAddr}</h4>
            <p className="admin-email-config-hint">
              Automatically emails <strong>{targetAddr}</strong> for every Website Order, Diamond Inquiry, Wholesale &amp; Trade Inquiry, and Customer Review.
              {' '}<strong>Render Cloud note:</strong> Brevo or Resend (HTTPS port 443) is recommended because Render blocks raw SMTP ports 465/587 on free tiers. Set the same key in Render Environment Variables to keep it permanent across deploys.
            </p>

            {emailConfigMsg && (
              <p className={`auth-status auth-status--${emailConfigMsg.kind}`} role="status" aria-live="polite" style={{ marginBottom: '14px' }}>
                {emailConfigMsg.text}
              </p>
            )}

            <div className="admin-email-config-grid">
              <div className="admin-email-field">
                <label htmlFor="admin-email-provider">Email Delivery Provider</label>
                <select
                  id="admin-email-provider"
                  name="provider"
                  value={emailProviderInput}
                  onChange={e => setEmailProviderInput(e.target.value as 'auto' | 'brevo' | 'resend' | 'sendgrid' | 'smtp')}
                >
                  <option value="brevo">Brevo HTTPS API (Recommended — Free 300/day)</option>
                  <option value="resend">Resend HTTPS API (Port 443)</option>
                  <option value="sendgrid">SendGrid HTTPS API (Port 443)</option>
                  <option value="smtp">Direct SMTP (Microsoft 365 / Gmail / Port 2525)</option>
                  <option value="auto">Auto-Detect Configured Provider</option>
                </select>
              </div>

              <div className="admin-email-field">
                <label htmlFor="admin-notif-email">Alert Recipient Email</label>
                <input
                  id="admin-notif-email"
                  name="notificationEmail"
                  type="email"
                  required
                  autoComplete="email"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={emailNotifTarget}
                  onChange={e => setEmailNotifTarget(e.target.value)}
                />
              </div>

              <div className="admin-email-field">
                <label htmlFor="admin-from-email">Verified Sender (&ldquo;From&rdquo;) Email</label>
                <input
                  id="admin-from-email"
                  name="fromEmail"
                  type="email"
                  required
                  autoComplete="email"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={emailFromInput}
                  onChange={e => setEmailFromInput(e.target.value)}
                />
              </div>

              {(emailProviderInput === 'brevo' || emailProviderInput === 'auto') && (
                <div className="admin-email-field">
                  <label htmlFor="admin-brevo-key">
                    Brevo API Key {emailConfigStatus?.hasBrevoKey ? '(✓ Key saved)' : ''}
                  </label>
                  <input
                    id="admin-brevo-key"
                    name="brevoApiKey"
                    type="password"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder={emailConfigStatus?.hasBrevoKey ? '•••••••• (leave blank to keep existing)' : 'xkeysib-...'}
                    value={emailBrevoKeyInput}
                    onChange={e => setEmailBrevoKeyInput(e.target.value)}
                  />
                </div>
              )}

              {(emailProviderInput === 'resend' || emailProviderInput === 'auto') && (
                <div className="admin-email-field">
                  <label htmlFor="admin-resend-key">
                    Resend API Key {emailConfigStatus?.hasResendKey ? '(✓ Key saved)' : ''}
                  </label>
                  <input
                    id="admin-resend-key"
                    name="resendApiKey"
                    type="password"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder={emailConfigStatus?.hasResendKey ? '•••••••• (leave blank to keep existing)' : 're_...'}
                    value={emailResendKeyInput}
                    onChange={e => setEmailResendKeyInput(e.target.value)}
                  />
                </div>
              )}

              {emailProviderInput === 'sendgrid' && (
                <div className="admin-email-field">
                  <label htmlFor="admin-sendgrid-key">
                    SendGrid API Key {emailConfigStatus?.hasSendgridKey ? '(✓ Key saved)' : ''}
                  </label>
                  <input
                    id="admin-sendgrid-key"
                    name="sendgridApiKey"
                    type="password"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder={emailConfigStatus?.hasSendgridKey ? '•••••••• (leave blank to keep existing)' : 'SG....'}
                    value={emailSendgridKeyInput}
                    onChange={e => setEmailSendgridKeyInput(e.target.value)}
                  />
                </div>
              )}

              {emailProviderInput === 'smtp' && (
                <>
                  <div className="admin-email-field">
                    <label htmlFor="admin-smtp-host">SMTP Host</label>
                    <input
                      id="admin-smtp-host"
                      name="smtpHost"
                      type="text"
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      placeholder="smtp.office365.com or smtp.gmail.com"
                      value={emailSmtpHostInput}
                      onChange={e => setEmailSmtpHostInput(e.target.value)}
                    />
                  </div>
                  <div className="admin-email-field">
                    <label htmlFor="admin-smtp-port">SMTP Port</label>
                    <input
                      id="admin-smtp-port"
                      name="smtpPort"
                      type="text"
                      inputMode="numeric"
                      placeholder="587, 465, or 2525"
                      value={emailSmtpPortInput}
                      onChange={e => {
                        const val = e.target.value
                        setEmailSmtpPortInput(val)
                        if (val.trim() === '465') setEmailSmtpSecureInput(true)
                        else if (val.trim() === '587' || val.trim() === '2525') setEmailSmtpSecureInput(false)
                      }}
                    />
                  </div>
                  <div className="admin-email-field">
                    <label htmlFor="admin-smtp-user">SMTP Username</label>
                    <input
                      id="admin-smtp-user"
                      name="smtpUser"
                      type="text"
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      placeholder="sales@heymandiamond.com"
                      value={emailSmtpUserInput}
                      onChange={e => setEmailSmtpUserInput(e.target.value)}
                    />
                  </div>
                  <div className="admin-email-field">
                    <label htmlFor="admin-smtp-pass">
                      SMTP Password / App Password {emailConfigStatus?.hasSmtpPass ? '(✓ Saved)' : ''}
                    </label>
                    <input
                      id="admin-smtp-pass"
                      name="smtpPass"
                      type="password"
                      autoComplete="new-password"
                      placeholder={emailConfigStatus?.hasSmtpPass ? '•••••••• (leave blank to keep existing)' : 'App password'}
                      value={emailSmtpPassInput}
                      onChange={e => setEmailSmtpPassInput(e.target.value)}
                    />
                  </div>
                </>
              )}
            </div>

            {emailProviderInput === 'smtp' && (
              <div className="admin-email-checkbox-row">
                <input
                  id="admin-smtp-secure"
                  name="smtpSecure"
                  type="checkbox"
                  checked={emailSmtpSecureInput}
                  onChange={e => setEmailSmtpSecureInput(e.target.checked)}
                />
                <label htmlFor="admin-smtp-secure">Use Implicit SSL/TLS (enable for Port 465; leave unchecked for STARTTLS on Port 587/2525)</label>
              </div>
            )}

            <div className="admin-email-form-actions">
              <button type="submit" className="button-primary" disabled={savingEmailConfig}>
                {savingEmailConfig ? 'Saving…' : 'Save Email Settings'}
              </button>
              <button
                type="button"
                className="button-secondary"
                onClick={handleSendTestEmail}
                disabled={testingEmailConfig || savingEmailConfig}
              >
                {testingEmailConfig ? 'Sending Test…' : `📨 Send Test Email to ${emailNotifTarget || 'sales@heymandiamond.com'}`}
              </button>
            </div>
          </form>
        )}
      </div>
    )
  }

  // ── Account Dashboard View (Rendered when signed in and not in password recovery) ──
  if (user && !isForgotPassword && !isResetPassword) {
    return (
      <main className="auth-page auth-page--dashboard">
        <header className="auth-header auth-header--dashboard">
          <a href="#home">
            <img src="/heyman-diamond-logo.png" alt="Hey Man Diamond LLC" />
          </a>
          <a href="#home">← Back to website</a>
        </header>

        <section className="auth-card account-dashboard">
          <span className="auth-eyebrow">
            {isUserAdmin || user.account_type === 'admin'
              ? `HEY MAN DIAMOND LLC · SECURE ${roleTitle.toUpperCase()} CONTROL CENTER`
              : 'HEY MAN DIAMOND LLC · SECURE CUSTOMER PORTAL'}
          </span>
          <h1>Welcome, {user.full_name || user.email.split('@')[0]}!</h1>
          <p className="account-subtitle">
            Signed in as <strong>{user.email}</strong>
          </p>

          <div className="account-badge-container">
            <span className={`account-badge account-badge--${isUserAdmin || user.account_type === 'admin' ? (user.role || 'admin') : (user.account_type || 'customer')}`}>
              {isUserAdmin || user.account_type === 'admin'
                ? `🛡️ ${roleTitle}`
                : user.account_type === 'dealer'
                ? 'Wholesale Dealer'
                : 'Verified Customer'}
            </span>
            {user.account_type === 'dealer' && !isUserAdmin && (
              <span className={`account-badge account-badge--status-${user.dealer_status || 'pending'}`}>
                {user.dealer_status === 'approved' ? 'Approved & Active' : 'Pending Review'}
              </span>
            )}
          </div>

          {/* ── Account Navigation Tabs ── */}
          <nav className="account-tabs-bar" aria-label="Account navigation">
            <button
              type="button"
              className={`account-tab-btn ${effectiveTab === 'overview' ? 'account-tab-btn--active' : ''}`}
              onClick={() => switchTab('overview')}
            >
              Overview
            </button>
            <button
              type="button"
              className={`account-tab-btn ${effectiveTab === 'cart' ? 'account-tab-btn--active' : ''}`}
              onClick={() => switchTab('cart')}
            >
              🛒 Cart & Shortlist ({cart.reduce((s, i) => s + i.quantity, 0)})
            </button>
            <button
              type="button"
              className={`account-tab-btn ${effectiveTab === 'profile' ? 'account-tab-btn--active' : ''}`}
              onClick={() => switchTab('profile')}
            >
              👤 Edit Profile & Address
            </button>
            {!isUserAdmin && (
              <button
                type="button"
                className={`account-tab-btn ${effectiveTab === 'orders' ? 'account-tab-btn--active' : ''}`}
                onClick={() => switchTab('orders')}
              >
                📋 Orders & Transactions
              </button>
            )}
            {isUserAdmin && hasOrdersPerm && (
              <button
                type="button"
                className={`account-tab-btn ${effectiveTab === 'admin-orders' ? 'account-tab-btn--active' : ''}`}
                onClick={() => switchTab('admin-orders')}
              >
                📦 Orders from Website {adminQuotesUnread > 0 ? `(${adminQuotesUnread})` : ''}
              </button>
            )}
            {isUserAdmin && (
              <button
                type="button"
                className={`account-tab-btn ${effectiveTab === 'admin-inquiries' ? 'account-tab-btn--active' : ''}`}
                onClick={() => switchTab('admin-inquiries')}
              >
                💎 Diamond Inquiries {adminInquiriesUnread > 0 ? `(${adminInquiriesUnread})` : ''}
              </button>
            )}
            {isUserAdmin && (
              <button
                type="button"
                className={`account-tab-btn ${effectiveTab === 'orders' ? 'account-tab-btn--active' : ''}`}
                onClick={() => switchTab('orders')}
              >
                📋 My Personal Orders
              </button>
            )}
            {hasInventoryPerm && (
              <button
                type="button"
                className={`account-tab-btn ${effectiveTab === 'tools' ? 'account-tab-btn--active' : ''}`}
                onClick={() => switchTab('tools')}
              >
                ⚙️ Diamond Inventory & Pricing
              </button>
            )}
            {hasKycPerm && (
              <button
                type="button"
                className={`account-tab-btn ${effectiveTab === 'dealers' ? 'account-tab-btn--active' : ''}`}
                onClick={() => switchTab('dealers')}
              >
                🏢 Dealer Approvals {dealerApps.filter(a => a.status === 'pending_review').length > 0 ? `(${dealerApps.filter(a => a.status === 'pending_review').length})` : ''}
              </button>
            )}
            {hasPromotionsPerm && (
              <button
                type="button"
                className={`account-tab-btn ${effectiveTab === 'offers' ? 'account-tab-btn--active' : ''}`}
                onClick={() => switchTab('offers')}
              >
                ✨ Offers & Schemes Banner
              </button>
            )}
            {hasReviewsPerm && (
              <button
                type="button"
                className={`account-tab-btn ${effectiveTab === 'reviews' ? 'account-tab-btn--active' : ''}`}
                onClick={() => switchTab('reviews')}
              >
                ⭐ Reviews &amp; Replies {unrepliedReviewsCount > 0 ? `(${unrepliedReviewsCount} new)` : adminReviews.length > 0 ? `(${adminReviews.length})` : ''}
              </button>
            )}
            {isSuperAdmin && (
              <button
                type="button"
                className={`account-tab-btn ${effectiveTab === 'team' ? 'account-tab-btn--active' : ''}`}
                onClick={() => switchTab('team')}
              >
                👥 Users & Access {staffList.length > 0 ? `(${staffList.length})` : ''}
              </button>
            )}
          </nav>

          {/* ── TAB 1: OVERVIEW ── */}
          {effectiveTab === 'overview' && (
            <div className="tab-content tab-content--overview">
              {status.text && (
                <p className={statusClass} role="status" aria-live="polite">
                  {status.text}
                </p>
              )}

              {renderEmailAlertBanner()}

              <div className="account-cards-grid">
                {isUserAdmin && hasOrdersPerm && (
                  <button
                    type="button"
                    className="account-card-item account-card-item--admin-highlight"
                    onClick={() => switchTab('admin-orders')}
                  >
                    {adminQuotesUnread > 0 && (
                      <span className="account-card-badge">
                        {adminQuotesUnread} <span className="visually-hidden">pending</span>
                      </span>
                    )}
                    <span className="account-card-logo" aria-hidden="true">📦</span>
                    <h3>Orders &amp; Price Quotes from Website</h3>
                  </button>
                )}

                {isUserAdmin && (
                  <button
                    type="button"
                    className="account-card-item account-card-item--admin-highlight"
                    onClick={() => switchTab('admin-inquiries')}
                  >
                    {adminInquiriesUnread > 0 && (
                      <span className="account-card-badge">
                        {adminInquiriesUnread} <span className="visually-hidden">pending</span>
                      </span>
                    )}
                    <span className="account-card-logo" aria-hidden="true">
                      <CustomerInquiriesLogo size={56} />
                    </span>
                    <h3>Diamond Customer Inquiries</h3>
                  </button>
                )}

                {hasInventoryPerm && (
                  <button
                    type="button"
                    className="account-card-item account-card-item--admin-highlight"
                    onClick={() => switchTab('tools')}
                  >
                    <span className="account-card-logo" aria-hidden="true">
                      <InventoryPricingLogo size={56} />
                    </span>
                    <h3>Diamond Inventory &amp; Dual-Price Manager</h3>
                  </button>
                )}

                {hasKycPerm && (
                  <button
                    type="button"
                    className="account-card-item account-card-item--admin-highlight"
                    onClick={() => switchTab('dealers')}
                  >
                    {pendingDealerCount > 0 && (
                      <span className="account-card-badge">
                        {pendingDealerCount} <span className="visually-hidden">pending</span>
                      </span>
                    )}
                    <span className="account-card-logo" aria-hidden="true">🏢</span>
                    <h3>Dealer Account Approvals</h3>
                  </button>
                )}

                {hasReviewsPerm && (
                  <button
                    type="button"
                    className="account-card-item account-card-item--admin-highlight"
                    onClick={() => switchTab('reviews')}
                  >
                    {unrepliedReviewsCount > 0 && (
                      <span className="account-card-badge">
                        {unrepliedReviewsCount} <span className="visually-hidden">awaiting reply</span>
                      </span>
                    )}
                    <span className="account-card-logo" aria-hidden="true">
                      <CustomerReviewsLogo size={56} />
                    </span>
                    <h3>Customer Reviews &amp; Feedback Manager</h3>
                  </button>
                )}

                {hasPromotionsPerm && (
                  <button
                    type="button"
                    className="account-card-item"
                    onClick={() => switchTab('offers')}
                  >
                    <span className="account-card-logo" aria-hidden="true">✨</span>
                    <h3>Front Page Offers &amp; Schemes</h3>
                  </button>
                )}

                {isSuperAdmin && (
                  <button
                    type="button"
                    className="account-card-item account-card-item--admin-highlight"
                    onClick={() => switchTab('team')}
                  >
                    <span className="account-card-logo" aria-hidden="true">👥</span>
                    <h3>Users &amp; Access Control</h3>
                  </button>
                )}

                <button
                  type="button"
                  className="account-card-item"
                  onClick={() => switchTab('cart')}
                >
                  <span className="account-card-logo" aria-hidden="true">🛒</span>
                  <h3>Cart &amp; Shortlist</h3>
                </button>

                <button
                  type="button"
                  className="account-card-item"
                  onClick={() => switchTab('profile')}
                >
                  <span className="account-card-logo" aria-hidden="true">👤</span>
                  <h3>My Profile &amp; Details</h3>
                </button>

                <button
                  type="button"
                  className="account-card-item"
                  onClick={() => switchTab('orders')}
                >
                  <span className="account-card-logo" aria-hidden="true">📋</span>
                  <h3>Past Quotes &amp; Orders</h3>
                </button>
              </div>
            </div>
          )}

          {/* ── TAB 2: CART & SHORTLIST ── */}
          {effectiveTab === 'cart' && (
            <div className="tab-content tab-content--cart">
              <h2>Your Diamond Cart & Shortlist</h2>

              {cartMsg && (
                <p className={`auth-status auth-status--${cartMsg.kind}`} style={{ margin: '14px 0' }}>
                  {cartMsg.text}
                </p>
              )}

              {submittedQuoteSummary ? (
                <div className="quote-success-card">
                  <div className="quote-success-badge" aria-hidden="true">✓</div>
                  <h3>
                    {submittedQuoteSummary.hasCustomOffer
                      ? 'Quote Request & Custom Price Offer Submitted'
                      : 'Quote Request Received & Under Review'}
                  </h3>
                  <div className="quote-success-ref">
                    Reference: <strong>Q-{submittedQuoteSummary.quoteNumber}</strong>
                  </div>
                  <p className="quote-success-desc">
                    {submittedQuoteSummary.hasCustomOffer
                      ? 'Thank you for submitting your custom price quote request to Hey Man Diamond LLC. Your proposed pricing has been flagged for priority review by our Sales Concierge team. We will review live vault availability and your target rate, and update your order status in your dashboard.'
                      : 'Thank you for submitting your diamond order request to Hey Man Diamond LLC. Our sales concierge team will verify live stone vault availability, finalize tailored dealer/retail pricing, and contact you directly with an official invoice and payment link.'}
                  </p>

                  <div className="quote-success-details-grid">
                    <div className="quote-detail-item">
                      <span className="quote-detail-label">Stones Requested</span>
                      <span className="quote-detail-val">{submittedQuoteSummary.itemsCount} {submittedQuoteSummary.itemsCount === 1 ? 'stone' : 'stones'}</span>
                    </div>
                    <div className="quote-detail-item">
                      <span className="quote-detail-label">{submittedQuoteSummary.hasCustomOffer ? 'Proposed Offer Total' : 'Estimated Total'}</span>
                      <span className="quote-detail-val">${submittedQuoteSummary.estimatedTotal.toLocaleString()}</span>
                    </div>
                    <div className="quote-detail-item">
                      <span className="quote-detail-label">Fulfillment Method</span>
                      <span className="quote-detail-val">{submittedQuoteSummary.deliveryPreference}</span>
                    </div>
                    {submittedQuoteSummary.shippingAddress && (
                      <div className="quote-detail-item quote-detail-item--full">
                        <span className="quote-detail-label">Delivery Address</span>
                        <span className="quote-detail-val">{submittedQuoteSummary.shippingAddress}</span>
                      </div>
                    )}
                  </div>

                  <div className="quote-success-actions">
                    <button
                      type="button"
                      className="button-primary"
                      onClick={() => {
                        setSubmittedQuoteSummary(null)
                        switchTab('orders')
                      }}
                    >
                      View in My Orders History →
                    </button>
                    <a
                      className="button-secondary"
                      href="#collection"
                      onClick={() => setSubmittedQuoteSummary(null)}
                    >
                      Continue Browsing Diamonds
                    </a>
                  </div>
                </div>
              ) : cart.length === 0 ? (
                <div className="empty-cart-view">
                  <p>Your cart is currently empty.</p>
                  <a className="button-primary" href="#collection">
                    Explore Diamond Products
                  </a>
                </div>
              ) : (
                <div className="cart-table-wrap">
                  <table className="cart-table">
                    <thead>
                      <tr>
                        <th>Stone / Spec</th>
                        <th>Lab Report</th>
                        <th>Price</th>
                        <th>Qty</th>
                        <th>Total</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {cart.map(item => {
                        const isCustom = Boolean(item.isCustomQuote && item.customQuotePrice && item.customQuotePrice > 0)
                        const isDiscounted = Boolean(item.listPrice && item.listPrice > item.price)
                        const discountPct = item.discountPercent ?? (isDiscounted && item.listPrice ? Math.round(((item.listPrice - item.price) / item.listPrice) * 100) : null)
                        const catalogUnitPrice = item.price
                        const effectiveUnitPrice = isCustom ? item.customQuotePrice! : item.price
                        const lineListTotal = (item.listPrice && item.listPrice > item.price ? item.listPrice : item.price) * (item.quantity || 1)
                        const linePayableTotal = effectiveUnitPrice * (item.quantity || 1)
                        const lineSavings = lineListTotal - (catalogUnitPrice * (item.quantity || 1))

                        return (
                          <tr key={item.sku}>
                            <td>
                              <strong>{item.shape} {item.carat} ct</strong>
                              <div style={{ fontSize: '11px', color: '#77746b' }}>
                                Color {item.color} · Clarity {item.clarity} · Cut {item.cut}
                              </div>
                              <div style={{ fontSize: '10px', color: '#999' }}>
                                SKU: {item.sku}
                                {typeof item.stockQuantity === 'number' && (
                                  <span style={{ marginLeft: '8px', color: item.stockQuantity > 0 ? '#2e6930' : '#b33939', fontWeight: 600 }}>
                                    · {item.stockQuantity > 0 ? `${item.stockQuantity} in stock` : 'Out of Stock'}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td>
                              <span className="lab-tag">{item.lab}</span>
                              <div style={{ fontSize: '11px' }}>{item.certificateNumber}</div>
                            </td>
                            <td>
                              {isCustom ? (
                                <div className="cart-price-cell">
                                  <span className="cart-custom-quote-badge">⚡ Custom Offer</span>
                                  <strong className="cart-price-custom">${effectiveUnitPrice.toLocaleString()}</strong>
                                  <span className="cart-price-catalog-sub">Catalog: ${catalogUnitPrice.toLocaleString()}</span>
                                </div>
                              ) : isDiscounted ? (
                                <div className="cart-price-cell">
                                  <span className="cart-price-struck">${item.listPrice!.toLocaleString()}</span>
                                  <span className="cart-price-discounted">${item.price.toLocaleString()}</span>
                                  {discountPct && (
                                    <span className="cart-discount-badge">{discountPct}% OFF</span>
                                  )}
                                </div>
                              ) : (
                                <span>${item.price.toLocaleString()}</span>
                              )}

                              <div className="cart-custom-quote-row">
                                {editingCustomQuoteSkus[item.sku] || isCustom ? (
                                  <div className="cart-custom-quote-box">
                                    <label htmlFor={`quote-input-${item.sku}`} className="cart-custom-quote-label">
                                      Quote Own Price ($):
                                    </label>
                                    <div className="cart-custom-quote-input-group">
                                      <span className="cart-input-prefix">$</span>
                                      <input
                                        id={`quote-input-${item.sku}`}
                                        type="number"
                                        min="1"
                                        max="1000000"
                                        step="1"
                                        placeholder={String(catalogUnitPrice)}
                                        value={item.customQuotePrice ?? ''}
                                        onChange={e => {
                                          const val = e.target.value === '' ? null : Number(e.target.value)
                                          setItemCustomPrice(item.sku, val)
                                        }}
                                        className="cart-custom-price-input"
                                      />
                                      {isCustom && (
                                        <button
                                          type="button"
                                          className="cart-custom-price-reset"
                                          onClick={() => {
                                            setItemCustomPrice(item.sku, null)
                                            setEditingCustomQuoteSkus(prev => ({ ...prev, [item.sku]: false }))
                                          }}
                                          title="Reset to Catalog Price"
                                        >
                                          Reset
                                        </button>
                                      )}
                                    </div>
                                    <span className="cart-custom-quote-hint">
                                      Submitted for Sales Manager review
                                    </span>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    className="cart-custom-quote-toggle-btn"
                                    onClick={() => setEditingCustomQuoteSkus(prev => ({ ...prev, [item.sku]: true }))}
                                  >
                                    💬 Quote Own Price
                                  </button>
                                )}
                              </div>
                            </td>
                            <td>
                              <div className="cart-qty-control" aria-label={`Quantity for ${item.shape} ${item.carat}ct`}>
                                <button
                                  type="button"
                                  className="cart-qty-btn cart-qty-btn--minus"
                                  onClick={() => updateItemQuantity(item.sku, -1)}
                                  disabled={item.quantity <= 1}
                                  aria-label="Decrease quantity"
                                >
                                  −
                                </button>
                                <span className="cart-qty-val" aria-live="polite">
                                  {item.quantity}
                                </span>
                                <button
                                  type="button"
                                  className="cart-qty-btn cart-qty-btn--plus"
                                  onClick={() => updateItemQuantity(item.sku, 1)}
                                  disabled={
                                    item.quantity >= (
                                      typeof item.stockQuantity === 'number' && item.stockQuantity > 0
                                        ? Math.min(100, item.stockQuantity)
                                        : 100
                                    )
                                  }
                                  aria-label="Increase quantity"
                                >
                                  +
                                </button>
                              </div>
                            </td>
                            <td>
                              {isCustom ? (
                                <div className="cart-line-total-cell">
                                  <strong className="cart-line-total-custom">${linePayableTotal.toLocaleString()}</strong>
                                  <div className="cart-line-custom-sub">Target Offer Total</div>
                                </div>
                              ) : isDiscounted ? (
                                <div className="cart-line-total-cell">
                                  <span className="cart-price-struck">${lineListTotal.toLocaleString()}</span>
                                  <strong className="cart-line-total-discounted">${linePayableTotal.toLocaleString()}</strong>
                                  <div className="cart-line-savings">Save ${lineSavings.toLocaleString()}</div>
                                </div>
                              ) : (
                                <strong>${linePayableTotal.toLocaleString()}</strong>
                              )}
                            </td>
                            <td>
                              <button
                                type="button"
                                className="cart-remove-btn"
                                onClick={() => removeFromCart(item.sku)}
                              >
                                Remove
                              </button>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>

                  <div className="checkout-fulfillment-box">
                    <div className="checkout-fulfillment-header">
                      <h3>📦 Delivery &amp; Fulfillment Preferences</h3>
                      <p>Specify where your diamonds should be delivered and any special concierge requests.</p>
                    </div>

                    <div className="checkout-fulfillment-grid">
                      <div className="fulfillment-field-group">
                        <label htmlFor="checkout-delivery-pref">Fulfillment Preference</label>
                        <select
                          id="checkout-delivery-pref"
                          className="fulfillment-select"
                          value={deliveryPreference}
                          onChange={e => setDeliveryPreference(e.target.value as 'Armored Courier (Insured)' | 'Diamond District Office Pick-Up')}
                        >
                          <option value="Armored Courier (Insured)">Direct Armored Courier (Malca-Amit / Brinks · Fully Insured)</option>
                          <option value="Diamond District Office Pick-Up">Diamond District Office Pick-Up (NYC / Chicago / Los Angeles)</option>
                        </select>
                        <span className="field-hint">
                          {deliveryPreference === 'Armored Courier (Insured)'
                            ? 'Complimentary high-value armored security courier with signature required upon delivery.'
                            : 'Pick up by appointment at our secure Diamond District viewing facilities with valid government photo ID.'}
                        </span>
                      </div>

                      <div className="fulfillment-field-group">
                        <label htmlFor="checkout-phone-input">Contact Phone Number</label>
                        <input
                          id="checkout-phone-input"
                          type="tel"
                          className="fulfillment-input"
                          placeholder="e.g. +1 (312) 555-0199"
                          value={checkoutPhone}
                          onChange={e => setCheckoutPhone(e.target.value)}
                          maxLength={40}
                        />
                        <span className="field-hint">Used strictly for delivery confirmation and courier notifications.</span>
                      </div>

                      <div className="fulfillment-field-group fulfillment-field-group--full">
                        <label htmlFor="checkout-address-input">
                          {deliveryPreference === 'Diamond District Office Pick-Up' ? 'Billing / Registered Address' : 'Destination Shipping Address'}
                        </label>
                        <textarea
                          id="checkout-address-input"
                          className="fulfillment-textarea"
                          rows={2}
                          placeholder="Street Address, Suite / Unit, City, State, ZIP Code"
                          value={checkoutAddress}
                          onChange={e => setCheckoutAddress(e.target.value)}
                          maxLength={500}
                        />
                        <span className="field-hint">Pre-filled from your account profile. Editable per quote order.</span>
                      </div>

                      <div className="fulfillment-field-group fulfillment-field-group--full">
                        <label htmlFor="checkout-order-notes">Special Instructions &amp; Custom Setting Notes (Optional)</label>
                        <textarea
                          id="checkout-order-notes"
                          className="fulfillment-textarea"
                          rows={2}
                          placeholder="e.g. Custom ring setting request, laser inscription verification, matching pair pairing, or urgent delivery date requirement..."
                          value={orderNotes}
                          onChange={e => setOrderNotes(e.target.value)}
                          maxLength={1000}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="cart-summary-box">
                    <h4 className="cart-summary-title">Order Quote Summary</h4>

                    {hasAnyCustomOffer && (
                      <div className="cart-custom-offer-alert">
                        <div className="cart-custom-offer-icon">⚡</div>
                        <div>
                          <strong>Custom Price Offer Active</strong>
                          <p>You have quoted your own target price for one or more diamonds. This order will be submitted directly to our Sales Concierge team for price review and approval.</p>
                        </div>
                      </div>
                    )}

                    {cartTotalDiscount > 0 ? (
                      <>
                        <div className="cart-breakdown-row">
                          <span>Original Retail Value ({cart.reduce((s, i) => s + (i.quantity || 1), 0)} {cart.reduce((s, i) => s + (i.quantity || 1), 0) === 1 ? 'stone' : 'stones'}):</span>
                          <span className="cart-breakdown-struck">${cartListTotal.toLocaleString()}</span>
                        </div>
                        <div className="cart-breakdown-row cart-breakdown-row--savings">
                          <span className="cart-savings-label">
                            🎉 Promotional Discount ({cartTotalDiscountPercent}% OFF):
                          </span>
                          <strong className="cart-savings-amount">
                            -${cartTotalDiscount.toLocaleString()}
                          </strong>
                        </div>
                      </>
                    ) : (
                      <div className="cart-breakdown-row">
                        <span>Catalog Subtotal ({cart.reduce((s, i) => s + (i.quantity || 1), 0)} {cart.reduce((s, i) => s + (i.quantity || 1), 0) === 1 ? 'stone' : 'stones'}):</span>
                        <strong>${cartTotal.toLocaleString()}</strong>
                      </div>
                    )}

                    {hasAnyCustomOffer && (
                      <div className="cart-breakdown-row cart-breakdown-row--custom-offer">
                        <span className="cart-custom-offer-label">⚡ Your Proposed Offer Total:</span>
                        <strong className="cart-custom-offer-total">${cartCustomTotal.toLocaleString()}</strong>
                      </div>
                    )}

                    <div className="cart-breakdown-row">
                      <span>Insured Armored Courier Shipping:</span>
                      <span className="cart-free-tag">Complimentary ($0.00)</span>
                    </div>
                    <div className="cart-breakdown-row">
                      <span>Estimated Sales Tax:</span>
                      <span className="cart-tax-note">Calculated upon Sales Confirmation</span>
                    </div>
                    <div className="cart-total-line">
                      <div className="cart-total-label-wrap">
                        <span>{hasAnyCustomOffer ? 'Customer Proposed Total:' : 'Estimated Total to Pay:'}</span>
                        {hasAnyCustomOffer ? (
                          <small className="cart-total-subtext">Subject to Sales Manager Review &amp; Approval</small>
                        ) : cartTotalDiscount > 0 ? (
                          <small className="cart-total-subtext">You save ${cartTotalDiscount.toLocaleString()} today</small>
                        ) : null}
                      </div>
                      <strong className="cart-grand-total">
                        ${(hasAnyCustomOffer ? cartCustomTotal : cartTotal).toLocaleString()}
                      </strong>
                    </div>
                    <p className="cart-quote-disclaimer">
                      ℹ️ <em>Prices reflect real-time live inventory rates. As per Hey Man Diamond LLC policy, all quote submissions are verified by our Sales Concierge team for live stone availability and final tailored pricing before payment authorization.</em>
                    </p>

                    <button
                      type="button"
                      className="button-primary checkout-btn"
                      onClick={handleCheckoutCart}
                      disabled={submittingCart}
                    >
                      {submittingCart
                        ? 'Submitting Order Request…'
                        : hasAnyCustomOffer
                        ? 'Submit Custom Price Offer for Review'
                        : 'Submit Cart for Order & Quote'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ── TAB 4: EDIT PROFILE & ADDRESS ── */}
          {effectiveTab === 'profile' && (
            <div className="tab-content tab-content--profile">
              <h2>My Profile & Account Settings</h2>

              {profileMsg && (
                <p className={`auth-status auth-status--${profileMsg.kind}`} style={{ margin: '14px 0' }}>
                  {profileMsg.text}
                </p>
              )}

              <form className="profile-form" onSubmit={handleSaveProfile}>
                <label>
                  Email Address (Verified)
                  <input type="email" value={user.email} disabled style={{ background: '#f5f4ef', cursor: 'not-allowed' }} />
                </label>

                <label>
                  Full Name
                  <input
                    value={editName}
                    onChange={e => setEditName(e.target.value)}
                    required
                    maxLength={120}
                    placeholder="Your legal or preferred full name"
                  />
                </label>

                <label>
                  Mobile / Phone Number
                  <input
                    type="tel"
                    value={editPhone}
                    onChange={e => setEditPhone(e.target.value)}
                    maxLength={40}
                    placeholder="+1 (555) 000-0000"
                  />
                </label>

                <label>
                  Shipping & Billing Address
                  <textarea
                    value={editAddress}
                    onChange={e => setEditAddress(e.target.value)}
                    rows={3}
                    maxLength={500}
                    placeholder="Street, Suite/Apt, City, State, ZIP Code"
                  />
                </label>

                <label>
                  Gender
                  <select value={editGender} onChange={e => setEditGender(e.target.value)}>
                    <option value="prefer_not_to_say">Prefer not to say</option>
                    <option value="female">Female</option>
                    <option value="male">Male</option>
                    <option value="non_binary">Non-binary</option>
                  </select>
                </label>

                <button type="submit" className="button-primary save-profile-btn" disabled={profileSaving}>
                  {profileSaving ? 'Saving Changes…' : 'Save Profile Changes'}
                </button>
              </form>
            </div>
          )}

          {/* ── TAB 5: ORDERS & TRANSACTIONS ── */}
          {effectiveTab === 'orders' && (
            <div className="tab-content tab-content--orders">
              <h2>Order &amp; Transaction History</h2>

              {loadingOrders ? (
                <p style={{ padding: '30px', textAlign: 'center', color: '#77746b' }}>Loading your orders…</p>
              ) : orders.length === 0 ? (
                <div className="empty-orders-view">
                  <p>No past orders or quote requests found for this account.</p>
                  <a className="button-primary" href="#collection">
                    Browse Diamond Products
                  </a>
                </div>
              ) : (
                <div className="orders-table-wrap">
                  <table className="orders-table">
                    <thead>
                      <tr>
                        <th>Order / Quote #</th>
                        <th>Date</th>
                        <th>Status</th>
                        <th>Stones</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {orders.map(order => {
                        const isExpanded = expandedOrderId === order.id
                        const quoteNumDisplay = order.quote_number ? `Q-${order.quote_number}` : (order.order_number ? `ORD-${order.order_number}` : order.id.slice(0, 8))
                        return (
                          <Fragment key={order.id}>
                            <tr className={isExpanded ? 'order-row--expanded' : ''}>
                              <td><strong>{quoteNumDisplay}</strong></td>
                              <td>{new Date(order.created_at).toLocaleDateString()}</td>
                              <td>
                                <span className={`status-pill status-pill--${order.status}`}>
                                  {formatOrderStatus(order.status)}
                                </span>
                              </td>
                              <td>{order.quote_request_items?.length || 1} stone(s)</td>
                              <td>
                                <button
                                  type="button"
                                  className="order-toggle-btn"
                                  onClick={() => setExpandedOrderId(prev => prev === order.id ? null : order.id)}
                                  aria-expanded={isExpanded}
                                >
                                  {isExpanded ? 'Hide Details ▴' : 'View Details ▾'}
                                </button>
                              </td>
                            </tr>
                            {isExpanded && (
                              <tr className="order-details-drawer-row">
                                <td colSpan={5}>
                                  <div className="order-details-drawer">
                                    <div className="order-details-header">
                                      <h4>Stones &amp; Quote Specification Breakdown</h4>
                                    </div>

                                    {order.customer_message && (
                                      <div className="order-drawer-notes">
                                        <strong>Fulfillment Details &amp; Notes:</strong>
                                        <pre className="order-notes-text">{order.customer_message}</pre>
                                      </div>
                                    )}

                                    {order.quote_request_items && order.quote_request_items.length > 0 ? (
                                      <table className="order-items-table">
                                        <thead>
                                          <tr>
                                            <th>SKU</th>
                                            <th>Diamond / Spec</th>
                                            <th>Unit Price</th>
                                            <th>Qty</th>
                                            <th>Line Total</th>
                                          </tr>
                                        </thead>
                                        <tbody>
                                          {order.quote_request_items.map((item, idx) => {
                                            const snap = item.product_snapshot
                                            const catalogPrice = snap?.catalog_unit_price || item.current_unit_price || snap?.price || 0
                                            const requestedPrice = item.requested_unit_price || snap?.customer_requested_price || catalogPrice
                                            const hasCustom = Boolean(snap?.is_custom_offer || (requestedPrice && catalogPrice && Math.abs(requestedPrice - catalogPrice) > 0.01))
                                            const unitPrice = hasCustom ? requestedPrice : (catalogPrice || requestedPrice)
                                            const qty = item.quantity || 1
                                            return (
                                              <tr key={item.id || `${item.flomiz_sku}-${idx}`}>
                                                <td><code>{item.flomiz_sku}</code></td>
                                                <td>
                                                  <strong>
                                                    {snap?.shape && snap?.carat
                                                      ? `${snap.shape} ${snap.carat}ct Diamond`
                                                      : item.product_name}
                                                  </strong>
                                                  {snap && (
                                                    <div className="order-item-specs">
                                                      Color: {snap.color || '—'} · Clarity: {snap.clarity || '—'} · Cut: {snap.cut || '—'}
                                                      {snap.certificateNumber ? ` · Cert #${snap.certificateNumber}` : ''}
                                                    </div>
                                                  )}
                                                </td>
                                                <td>
                                                  {hasCustom ? (
                                                    <div>
                                                      <span className="order-price-struck">${catalogPrice.toLocaleString()}</span>
                                                      <strong className="order-price-offered">${requestedPrice.toLocaleString()}</strong>
                                                      <div className="order-custom-tag">Your Quoted Offer</div>
                                                    </div>
                                                  ) : (
                                                    <span>${unitPrice.toLocaleString()}</span>
                                                  )}
                                                </td>
                                                <td>{qty}</td>
                                                <td><strong>${(unitPrice * qty).toLocaleString()}</strong></td>
                                              </tr>
                                            )
                                          })}
                                        </tbody>
                                        <tfoot>
                                          <tr>
                                            <td colSpan={4} style={{ textAlign: 'right', fontWeight: 600 }}>Total Value:</td>
                                            <td>
                                              <strong>
                                                ${order.quote_request_items.reduce((sum, it) => {
                                                  const snap = it.product_snapshot
                                                  const p = it.requested_unit_price || snap?.customer_requested_price || it.current_unit_price || snap?.price || 0
                                                  return sum + (p * (it.quantity || 1))
                                                }, 0).toLocaleString()}
                                              </strong>
                                            </td>
                                          </tr>
                                        </tfoot>
                                      </table>
                                    ) : (
                                      <p className="no-items-text">Item breakdown details were not recorded for this transaction.</p>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* ── TAB: ORDERS FROM WEBSITE (STAFF / ADMIN ONLY) ── */}
          {effectiveTab === 'admin-orders' && hasOrdersPerm && (
            <div className="tab-content tab-content--admin-orders">
              <div className="admin-orders-header">
                <div>
                  <h2>📦 Orders &amp; Price Quotes from Website</h2>
                </div>
                <button
                  type="button"
                  className="button-secondary admin-refresh-btn"
                  onClick={loadAdminQuotes}
                  disabled={loadingAdminQuotes}
                >
                  {loadingAdminQuotes ? 'Refreshing…' : '↻ Refresh Orders'}
                </button>
              </div>

              {renderEmailAlertBanner()}

              {adminQuoteMsg && (
                <p className={`auth-status auth-status--${adminQuoteMsg.kind}`} style={{ margin: '14px 0' }}>
                  {adminQuoteMsg.text}
                </p>
              )}

              {/* Controls bar: Search & Status Filters */}
              <div className="admin-orders-controls">
                <div className="admin-orders-search-wrap">
                  <span className="admin-search-icon" aria-hidden="true">🔍</span>
                  <input
                    type="text"
                    className="admin-orders-search-input"
                    placeholder="Search by quote #, customer name, email, phone, or SKU…"
                    value={adminQuotesSearch}
                    onChange={e => setAdminQuotesSearch(e.target.value)}
                  />
                  {adminQuotesSearch && (
                    <button
                      type="button"
                      className="admin-search-clear-btn"
                      onClick={() => setAdminQuotesSearch('')}
                      aria-label="Clear search"
                    >
                      ✕
                    </button>
                  )}
                </div>

                <div className="admin-orders-filter-pills" role="tablist" aria-label="Filter orders">
                  {[
                    { key: 'all', label: 'All Orders', count: adminQuotes.length },
                    { key: 'under_review', label: '⚡ Pending Review', count: adminQuotes.filter(q => q.status === 'under_review' || q.status === 'new').length },
                    { key: 'accepted', label: '✓ Price Approved', count: adminQuotes.filter(q => q.status === 'accepted').length },
                    { key: 'counter_offered', label: '💬 Counter-Offered', count: adminQuotes.filter(q => q.status === 'counter_offered').length },
                    { key: 'converted_to_order', label: '📦 In Fulfillment', count: adminQuotes.filter(q => q.status === 'converted_to_order').length },
                    { key: 'closed', label: '🎉 Completed Orders', count: adminQuotes.filter(q => q.status === 'closed' || q.status === 'completed').length },
                    { key: 'declined', label: '✕ Declined', count: adminQuotes.filter(q => q.status === 'declined').length },
                  ].map(f => (
                    <button
                      key={f.key}
                      type="button"
                      className={`admin-filter-pill ${adminQuotesFilter === f.key ? 'admin-filter-pill--active' : ''}`}
                      onClick={() => setAdminQuotesFilter(f.key)}
                    >
                      {f.label} <span className="admin-filter-count">({f.count})</span>
                    </button>
                  ))}
                </div>
              </div>

              {loadingAdminQuotes ? (
                <p style={{ padding: '40px', textAlign: 'center', color: '#77746b' }}>Loading orders from website…</p>
              ) : adminQuotes.length === 0 ? (
                <div className="empty-orders-view">
                  <p>No orders or price quote requests have been submitted from the website yet.</p>
                </div>
              ) : (
                (() => {
                  const filtered = adminQuotes.filter(q => {
                    if (adminQuotesFilter === 'under_review' && q.status !== 'under_review' && q.status !== 'new') return false
                    if (adminQuotesFilter === 'closed' && q.status !== 'closed' && q.status !== 'completed') return false
                    if (adminQuotesFilter !== 'all' && adminQuotesFilter !== 'under_review' && adminQuotesFilter !== 'closed' && q.status !== adminQuotesFilter) return false

                    if (adminQuotesSearch.trim()) {
                      const term = adminQuotesSearch.trim().toLowerCase()
                      const qNum = String(q.quote_number || q.order_number || q.id || '').toLowerCase()
                      const name = String(q.customer_name || '').toLowerCase()
                      const email = String(q.customer_email || '').toLowerCase()
                      const msg = String(q.customer_message || '').toLowerCase()
                      const itemMatch = q.quote_request_items?.some(it => {
                        const snap = it.product_snapshot
                        const submittedSnap = (snap?.submitted_snapshot || {}) as Record<string, unknown>
                        const sku = String(
                          it.flomiz_sku ||
                          snap?.sku ||
                          snap?.flomiz_sku ||
                          submittedSnap.flomiz_sku ||
                          submittedSnap.sku ||
                          ''
                        ).toLowerCase()
                        const pName = String(it.product_name || '').toLowerCase()
                        return sku.includes(term) || pName.includes(term)
                      })
                      if (!qNum.includes(term) && !name.includes(term) && !email.includes(term) && !msg.includes(term) && !itemMatch) {
                        return false
                      }
                    }
                    return true
                  })

                  if (filtered.length === 0) {
                    return (
                      <div className="empty-orders-view">
                        <p>No orders match the selected filter or search keyword.</p>
                        <button type="button" className="button-secondary" onClick={() => { setAdminQuotesFilter('all'); setAdminQuotesSearch('') }}>
                          Reset Filters
                        </button>
                      </div>
                    )
                  }

                  return (
                    <div className="admin-orders-table-wrap">
                      <table className="admin-orders-table">
                        <thead>
                          <tr>
                            <th style={{ width: '90px' }}>Order #</th>
                            <th style={{ width: '130px' }}>Date</th>
                            <th>Customer</th>
                            <th>Diamond Items &amp; SKU</th>
                            <th style={{ textAlign: 'right', width: '110px' }}>Catalog Total</th>
                            <th style={{ textAlign: 'right', width: '125px' }}>Target Total</th>
                            <th style={{ textAlign: 'center', width: '130px' }}>Status</th>
                            <th style={{ textAlign: 'center', width: '95px' }}>Details</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filtered.map(order => {
                            const items = order.quote_request_items || []
                            let catalogTotal = 0
                            let requestedTotal = 0
                            let hasCustomOffer = order.status === 'under_review'

                            const resolvedItems = items.map(it => {
                              const snap = it.product_snapshot
                              const submittedSnap = (snap?.submitted_snapshot || {}) as Record<string, unknown>
                              const sku = String(
                                it.flomiz_sku ||
                                snap?.sku ||
                                snap?.flomiz_sku ||
                                submittedSnap.flomiz_sku ||
                                submittedSnap.sku ||
                                '—'
                              )

                              const catPriceNum = Number(
                                snap?.catalog_unit_price ??
                                snap?.price ??
                                it.current_unit_price ??
                                submittedSnap.catalogPrice ??
                                submittedSnap.price ??
                                submittedSnap.listPrice ??
                                0
                              )

                              const reqPriceNum = Number(
                                it.requested_unit_price ??
                                snap?.customer_requested_price ??
                                submittedSnap.requestedPrice ??
                                catPriceNum
                              )

                              const catPrice = catPriceNum > 0 ? catPriceNum : reqPriceNum
                              const reqPrice = reqPriceNum > 0 ? reqPriceNum : catPrice
                              const qty = Math.max(1, it.quantity || 1)

                              if (snap?.is_custom_offer || (reqPrice > 0 && catPrice > 0 && Math.abs(reqPrice - catPrice) > 0.01)) {
                                hasCustomOffer = true
                              }

                              catalogTotal += catPrice * qty
                              requestedTotal += reqPrice * qty

                              return {
                                ...it,
                                resolvedSku: sku,
                                resolvedCatPrice: catPrice,
                                resolvedReqPrice: reqPrice,
                                resolvedQty: qty,
                                isCustomItem: Boolean(snap?.is_custom_offer || (reqPrice && catPrice && Math.abs(reqPrice - catPrice) > 0.01)),
                                snap,
                              }
                            })

                            const isExpanded = expandedAdminOrderId === order.id
                            const isBusy = adminQuoteActionBusy === order.id
                            const isCounterOpen = activeCounterQuoteId === order.id
                            const quoteRef = order.quote_number ? `Q-${order.quote_number}` : (order.order_number ? `ORD-${order.order_number}` : order.id.slice(0, 8))

                            return (
                              <Fragment key={order.id}>
                                <tr
                                  className={`admin-order-row ${isExpanded ? 'admin-order-row--expanded' : ''} ${hasCustomOffer ? 'admin-order-row--custom-offer' : ''}`}
                                  onClick={() => setExpandedAdminOrderId(isExpanded ? null : order.id)}
                                  tabIndex={0}
                                  role="button"
                                  aria-expanded={isExpanded}
                                  onKeyDown={e => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                      e.preventDefault()
                                      setExpandedAdminOrderId(isExpanded ? null : order.id)
                                    }
                                  }}
                                >
                                  <td className="admin-order-cell-ref">
                                    <span className="admin-order-table-num">{quoteRef}</span>
                                  </td>
                                  <td className="admin-order-cell-date">
                                    <time title={new Date(order.created_at).toLocaleString()}>
                                      {new Date(order.created_at).toLocaleDateString(undefined, {
                                        month: 'short',
                                        day: 'numeric',
                                        year: 'numeric',
                                      })}
                                    </time>
                                    <div className="admin-order-cell-time">
                                      {new Date(order.created_at).toLocaleTimeString(undefined, {
                                        hour: '2-digit',
                                        minute: '2-digit',
                                      })}
                                    </div>
                                  </td>
                                  <td className="admin-order-cell-customer">
                                    <strong className="admin-order-cell-name">{order.customer_name || 'Website Customer'}</strong>
                                    <span className="admin-order-cell-email">{order.customer_email}</span>
                                  </td>
                                  <td className="admin-order-cell-items">
                                    {resolvedItems.length === 0 ? (
                                      <span className="admin-order-no-items">No items recorded</span>
                                    ) : (
                                      <div className="admin-order-items-snippet">
                                        {resolvedItems.map((it, idx) => (
                                          <div key={idx} className="admin-order-snippet-line">
                                            <code className="admin-order-snippet-sku">{it.resolvedSku}</code>
                                            <span className="admin-order-snippet-desc">
                                              {it.snap?.shape && it.snap?.carat
                                                ? `${it.snap.shape} ${it.snap.carat}ct ${it.snap.color || ''} ${it.snap.clarity || ''}`.trim()
                                                : it.product_name}
                                            </span>
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                  </td>
                                  <td className="admin-order-cell-catalog" style={{ textAlign: 'right' }}>
                                    ${catalogTotal.toLocaleString()}
                                  </td>
                                  <td className="admin-order-cell-target" style={{ textAlign: 'right' }}>
                                    <strong className={hasCustomOffer ? 'admin-target-custom' : ''}>
                                      ${requestedTotal.toLocaleString()}
                                    </strong>
                                    {hasCustomOffer && (
                                      <div>
                                        <span className="admin-custom-chip">⚡ Custom Offer</span>
                                      </div>
                                    )}
                                  </td>
                                  <td className="admin-order-cell-status" style={{ textAlign: 'center' }}>
                                    <span className={`status-pill status-pill--${order.status}`}>
                                      {formatOrderStatus(order.status)}
                                    </span>
                                  </td>
                                  <td className="admin-order-cell-toggle" style={{ textAlign: 'center' }}>
                                    <button
                                      type="button"
                                      className={`admin-order-toggle-btn ${isExpanded ? 'admin-order-toggle-btn--active' : ''}`}
                                      onClick={e => {
                                        e.stopPropagation()
                                        setExpandedAdminOrderId(isExpanded ? null : order.id)
                                      }}
                                      aria-label={isExpanded ? 'Collapse order details' : 'Expand order details'}
                                    >
                                      {isExpanded ? '▲ Hide' : '▼ Details'}
                                    </button>
                                  </td>
                                </tr>

                                {/* EXPANDED DETAILS ACCORDION ROW */}
                                {isExpanded && (
                                  <tr className="admin-order-expanded-tr">
                                    <td colSpan={8} className="admin-order-expanded-td">
                                      <div className="admin-order-expanded-card" onClick={e => e.stopPropagation()}>
                                        {/* Highlight alert if custom offer */}
                                        {hasCustomOffer && (
                                          <div className="admin-order-custom-alert">
                                            <span className="admin-order-custom-icon" aria-hidden="true">⚡</span>
                                            <div>
                                              <strong>Customer Quoted Own Target Price: ${requestedTotal.toLocaleString()}</strong>
                                              <p>Catalog price is ${catalogTotal.toLocaleString()}. Action required: Sales Manager can approve this quoted price, submit a counter-offer, or decline.</p>
                                            </div>
                                          </div>
                                        )}

                                        {/* Customer & Fulfillment Info Box */}
                                        <div className="admin-order-info-box">
                                          <div className="admin-order-info-col">
                                            <span className="admin-order-info-label">Customer Contact</span>
                                            <strong className="admin-order-info-val">{order.customer_name || 'Website Customer'}</strong>
                                            <span className="admin-order-info-sub">{order.customer_email}</span>
                                          </div>

                                          <div className="admin-order-info-col admin-order-info-col--wide">
                                            <span className="admin-order-info-label">Fulfillment &amp; Instructions</span>
                                            {order.customer_message ? (
                                              <pre className="admin-order-notes-pre">{order.customer_message}</pre>
                                            ) : (
                                              <p style={{ margin: 0, fontSize: '12px', color: '#888', fontStyle: 'italic' }}>
                                                No special courier instructions provided for this order.
                                              </p>
                                            )}
                                          </div>
                                        </div>

                                        {/* Diamond Stones Table */}
                                        {resolvedItems.length > 0 ? (
                                          <div className="admin-order-items-wrap">
                                            <table className="admin-order-items-table">
                                              <thead>
                                                <tr>
                                                  <th>SKU</th>
                                                  <th>Diamond Specification</th>
                                                  <th>Catalog Price</th>
                                                  <th>Customer Target Price</th>
                                                  <th>Qty</th>
                                                  <th>Line Total</th>
                                                </tr>
                                              </thead>
                                              <tbody>
                                                {resolvedItems.map((it, idx) => {
                                                  const snap = it.snap
                                                  const catPrice = it.resolvedCatPrice
                                                  const reqPrice = it.resolvedReqPrice
                                                  const isCustomItem = it.isCustomItem
                                                  const qty = it.resolvedQty

                                                  return (
                                                    <tr key={it.id || `${it.resolvedSku}-${idx}`}>
                                                      <td><code>{it.resolvedSku}</code></td>
                                                      <td>
                                                        <strong>
                                                          {snap?.shape && snap?.carat
                                                            ? `${snap.shape} ${snap.carat}ct Diamond`
                                                            : it.product_name}
                                                        </strong>
                                                        <div className="admin-item-specs-sub">
                                                          Color: {snap?.color || '—'} · Clarity: {snap?.clarity || '—'} · Cut: {snap?.cut || '—'}
                                                          {snap?.certificateNumber ? ` · Cert #${snap.certificateNumber}` : ''}
                                                          {snap?.lab ? ` (${snap.lab})` : ''}
                                                        </div>
                                                      </td>
                                                      <td>${catPrice.toLocaleString()}</td>
                                                      <td>
                                                        {isCustomItem ? (
                                                          <div className="admin-item-offer-price">
                                                            <span className="admin-price-struck">${catPrice.toLocaleString()}</span>
                                                            <strong className="admin-price-offered">${reqPrice.toLocaleString()}</strong>
                                                            <span className="admin-custom-badge">⚡ Custom Offer</span>
                                                          </div>
                                                        ) : (
                                                          <span>${reqPrice.toLocaleString()}</span>
                                                        )}
                                                      </td>
                                                      <td>{qty}</td>
                                                      <td><strong>${(reqPrice * qty).toLocaleString()}</strong></td>
                                                    </tr>
                                                  )
                                                })}
                                              </tbody>
                                            </table>
                                          </div>
                                        ) : null}

                                        {/* Totals & Financial Summary */}
                                        <div className="admin-order-totals-bar">
                                          <div className="admin-totals-col">
                                            <span className="admin-totals-label">Catalog Total:</span>
                                            <span className="admin-totals-val">${catalogTotal.toLocaleString()}</span>
                                          </div>
                                          <div className="admin-totals-col admin-totals-col--highlight">
                                            <span className="admin-totals-label">{hasCustomOffer ? 'Customer Quoted Total:' : 'Order Total:'}</span>
                                            <strong className="admin-totals-val">${requestedTotal.toLocaleString()}</strong>
                                          </div>
                                          {hasCustomOffer && (
                                            <div className="admin-totals-col">
                                              <span className="admin-totals-label">Variance:</span>
                                              <span className={`admin-totals-diff ${requestedTotal < catalogTotal ? 'admin-totals-diff--neg' : ''}`}>
                                                {requestedTotal < catalogTotal ? `-$${(catalogTotal - requestedTotal).toLocaleString()}` : `+$${(requestedTotal - catalogTotal).toLocaleString()}`}
                                              </span>
                                            </div>
                                          )}
                                        </div>

                                        {/* Counter-Offer Inline Form */}
                                        {isCounterOpen && (
                                          <div className="admin-counter-offer-box">
                                            <h4>💬 Submit Counter-Offer to Customer</h4>
                                            <p>Provide a revised price for the order and an optional message to the customer.</p>
                                            <div className="admin-counter-inputs-grid">
                                              <div className="admin-counter-field">
                                                <label htmlFor={`counter-price-${order.id}`}>Counter-Offer Total Price ($)</label>
                                                <div className="admin-counter-input-wrap">
                                                  <span>$</span>
                                                  <input
                                                    id={`counter-price-${order.id}`}
                                                    type="number"
                                                    min="1"
                                                    step="1"
                                                    placeholder={String(Math.round((catalogTotal + requestedTotal) / 2))}
                                                    value={counterPriceInput}
                                                    onChange={e => setCounterPriceInput(e.target.value)}
                                                  />
                                                </div>
                                              </div>
                                              <div className="admin-counter-field admin-counter-field--wide">
                                                <label htmlFor={`counter-note-${order.id}`}>Sales Manager Note for Customer</label>
                                                <input
                                                  id={`counter-note-${order.id}`}
                                                  type="text"
                                                  placeholder="e.g. We can offer this stone at $610 for wire transfer payment."
                                                  value={counterNoteInput}
                                                  onChange={e => setCounterNoteInput(e.target.value)}
                                                  maxLength={300}
                                                />
                                              </div>
                                            </div>
                                            <div className="admin-counter-actions">
                                              <button
                                                type="button"
                                                className="button-primary"
                                                disabled={isBusy}
                                                onClick={() => handleAdminUpdateQuoteStatus(
                                                  order.id,
                                                  'counter_offered',
                                                  counterNoteInput.trim() || `Counter-offer proposed at $${Number(counterPriceInput || requestedTotal).toLocaleString()}`,
                                                  Number(counterPriceInput) || requestedTotal
                                                )}
                                              >
                                                {isBusy ? 'Submitting…' : 'Send Counter-Offer'}
                                              </button>
                                              <button
                                                type="button"
                                                className="button-secondary"
                                                disabled={isBusy}
                                                onClick={() => {
                                                  setActiveCounterQuoteId(null)
                                                  setCounterPriceInput('')
                                                  setCounterNoteInput('')
                                                }}
                                              >
                                                Cancel
                                              </button>
                                            </div>
                                          </div>
                                        )}

                                        {/* Sales Manager Action Toolbar */}
                                        <footer className="admin-order-actions-bar">
                                          {order.status !== 'accepted' && (
                                            <button
                                              type="button"
                                              className="admin-action-btn admin-action-btn--approve"
                                              disabled={isBusy}
                                              onClick={() => handleAdminUpdateQuoteStatus(
                                                order.id,
                                                'accepted',
                                                hasCustomOffer
                                                  ? `Custom quoted price of $${requestedTotal.toLocaleString()} approved by Sales Manager.`
                                                  : 'Order quote verified and approved by Sales Manager.'
                                              )}
                                            >
                                              ✓ Approve Quote Price
                                            </button>
                                          )}

                                          <button
                                            type="button"
                                            className="admin-action-btn admin-action-btn--counter"
                                            disabled={isBusy}
                                            onClick={() => {
                                              if (isCounterOpen) {
                                                setActiveCounterQuoteId(null)
                                              } else {
                                                setActiveCounterQuoteId(order.id)
                                                setCounterPriceInput(String(Math.round((catalogTotal + requestedTotal) / 2)))
                                                setCounterNoteInput('')
                                              }
                                            }}
                                          >
                                            {isCounterOpen ? 'Close Counter Form' : '💬 Counter-Offer'}
                                          </button>

                                          {order.status !== 'converted_to_order' && order.status !== 'closed' && (
                                            <button
                                              type="button"
                                              className="admin-action-btn admin-action-btn--fulfill"
                                              disabled={isBusy}
                                              onClick={() => handleAdminUpdateQuoteStatus(
                                                order.id,
                                                'converted_to_order',
                                                'Quote confirmed and moved into fulfillment with armored courier dispatch.'
                                              )}
                                            >
                                              📦 Mark In Fulfillment
                                            </button>
                                          )}

                                          {order.status !== 'declined' && order.status !== 'closed' && (
                                            <button
                                              type="button"
                                              className="admin-action-btn admin-action-btn--decline"
                                              disabled={isBusy}
                                              onClick={() => handleAdminUpdateQuoteStatus(
                                                order.id,
                                                'declined',
                                                'Quote request declined by Sales Manager.'
                                              )}
                                            >
                                              ✕ Decline Quote
                                            </button>
                                          )}

                                          {order.status === 'converted_to_order' && (
                                            <button
                                              type="button"
                                              className="admin-action-btn admin-action-btn--approve"
                                              disabled={isBusy}
                                              onClick={() => handleAdminUpdateQuoteStatus(
                                                order.id,
                                                'closed',
                                                'Order successfully completed and delivered.'
                                              )}
                                            >
                                              ✓ Mark Order Completed
                                            </button>
                                          )}
                                        </footer>
                                      </div>
                                    </td>
                                  </tr>
                                )}
                              </Fragment>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                  )
                })()
              )}
            </div>
          )}

          {/* ── TAB: DIAMOND INQUIRIES (STAFF / ADMIN ONLY) ── */}
          {effectiveTab === 'admin-inquiries' && isUserAdmin && (
            <div className="tab-content tab-content--admin-orders">
              <div className="admin-orders-header">
                <div>
                  <h2 style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <CustomerInquiriesLogo size={28} />
                    <span>Diamond Customer Inquiries</span>
                  </h2>
                </div>
                <button
                  type="button"
                  className="button-secondary admin-refresh-btn"
                  onClick={loadAdminInquiries}
                  disabled={loadingAdminInquiries}
                >
                  {loadingAdminInquiries ? 'Refreshing…' : '↻ Refresh Inquiries'}
                </button>
              </div>

              {renderEmailAlertBanner()}

              {adminInquiryMsg && (
                <p className={`auth-status auth-status--${adminInquiryMsg.kind}`} style={{ margin: '14px 0' }}>
                  {adminInquiryMsg.text}
                </p>
              )}

              {/* Controls bar: Search & Status Filters */}
              <div className="admin-orders-controls">
                <div className="admin-orders-search-wrap">
                  <span className="admin-search-icon" aria-hidden="true">🔍</span>
                  <input
                    type="text"
                    className="admin-orders-search-input"
                    placeholder="Search by inquiry #, customer name, email, phone, or SKU…"
                    value={adminInquirySearch}
                    onChange={e => setAdminInquirySearch(e.target.value)}
                  />
                  {adminInquirySearch && (
                    <button
                      type="button"
                      className="admin-search-clear-btn"
                      onClick={() => setAdminInquirySearch('')}
                      aria-label="Clear search"
                    >
                      ✕
                    </button>
                  )}
                </div>

                <div className="admin-orders-filter-pills" role="tablist" aria-label="Filter inquiries">
                  {[
                    { key: 'all', label: 'All Inquiries', count: adminInquiries.length },
                    { key: 'new', label: '⚡ New / Pending', count: adminInquiries.filter(i => i.status === 'new' || i.status === 'in_progress').length },
                    { key: 'wholesale', label: '🏢 Wholesale & Trade', count: adminInquiries.filter(i => i.diamond_sku === 'WHOLESALE-INQUIRY' || i.diamond_details?.inquiryType === 'wholesale').length },
                    { key: 'replied', label: '💬 Replied', count: adminInquiries.filter(i => i.status === 'replied').length },
                    { key: 'closed', label: '✕ Closed', count: adminInquiries.filter(i => i.status === 'closed').length },
                  ].map(f => (
                    <button
                      key={f.key}
                      type="button"
                      className={`admin-filter-pill ${adminInquiryFilter === f.key ? 'admin-filter-pill--active' : ''}`}
                      onClick={() => setAdminInquiryFilter(f.key)}
                    >
                      {f.label} <span className="admin-filter-count">({f.count})</span>
                    </button>
                  ))}
                </div>
              </div>

              {loadingAdminInquiries ? (
                <p style={{ padding: '40px', textAlign: 'center', color: '#77746b' }}>Loading customer diamond inquiries…</p>
              ) : adminInquiries.length === 0 ? (
                <div className="empty-orders-view">
                  <p>No customer diamond inquiries submitted yet.</p>
                </div>
              ) : (
                (() => {
                  const filtered = adminInquiries.filter(item => {
                    const isWholesaleItem = item.diamond_sku === 'WHOLESALE-INQUIRY' || item.diamond_details?.inquiryType === 'wholesale'
                    if (adminInquiryFilter === 'wholesale' && !isWholesaleItem) return false
                    if (adminInquiryFilter === 'new' && item.status !== 'new' && item.status !== 'in_progress') return false
                    if (adminInquiryFilter !== 'all' && adminInquiryFilter !== 'new' && adminInquiryFilter !== 'wholesale' && item.status !== adminInquiryFilter) return false

                    if (adminInquirySearch.trim()) {
                      const term = adminInquirySearch.trim().toLowerCase()
                      const inSku = (item.diamond_sku || '').toLowerCase().includes(term)
                      const inName = (item.customer_name || '').toLowerCase().includes(term)
                      const inEmail = (item.customer_email || '').toLowerCase().includes(term)
                      const inPhone = (item.customer_phone || '').toLowerCase().includes(term)
                      const inCompany = (item.diamond_details?.companyName || '').toLowerCase().includes(term)
                      const inRemarks = (item.remarks || '').toLowerCase().includes(term)
                      const inNum = String(item.inquiry_number || '').includes(term)
                      if (!inSku && !inName && !inEmail && !inPhone && !inCompany && !inRemarks && !inNum) return false
                    }
                    return true
                  })

                  if (filtered.length === 0) {
                    return (
                      <div className="empty-orders-view">
                        <p>No inquiries match the current filter or search criteria.</p>
                      </div>
                    )
                  }

                  return (
                    <div className="admin-orders-table-wrap">
                      <table className="admin-orders-table">
                        <thead>
                          <tr>
                            <th style={{ width: '100px' }}>Inquiry #</th>
                            <th style={{ width: '130px' }}>Date</th>
                            <th>Customer</th>
                            <th>Diamond Specs</th>
                            <th style={{ minWidth: '220px' }}>Customer Remarks</th>
                            <th style={{ width: '110px' }}>Status</th>
                            <th style={{ minWidth: '200px' }}>Specialist Reply / Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filtered.map(inq => {
                            const isReplying = replyingInquiryId === inq.id
                            return (
                              <Fragment key={inq.id}>
                                <tr className="admin-order-row">
                                  <td>
                                    <strong style={{ color: '#8c6b32' }}>#INQ-{inq.inquiry_number || inq.id.slice(0, 6)}</strong>
                                  </td>
                                  <td style={{ fontSize: '12px', color: '#68645a' }}>
                                    {new Date(inq.created_at).toLocaleDateString()}<br />
                                    <small>{new Date(inq.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small>
                                  </td>
                                  <td>
                                    <div style={{ fontWeight: 600, color: '#1c1b17' }}>{inq.customer_name}</div>
                                    <div style={{ fontSize: '12px', color: '#545045' }}>
                                      <a href={`mailto:${inq.customer_email}`} style={{ color: 'inherit' }}>{inq.customer_email}</a>
                                    </div>
                                    {inq.customer_phone && (
                                      <div style={{ fontSize: '11.5px', color: '#7a7566' }}>📞 {inq.customer_phone}</div>
                                    )}
                                  </td>
                                  <td>
                                    {(inq.diamond_sku === 'WHOLESALE-INQUIRY' || inq.diamond_details?.inquiryType === 'wholesale') ? (
                                      <>
                                        <span className="admin-wholesale-inquiry-badge">🏢 Wholesale &amp; Trade Inquiry</span>
                                        {inq.diamond_details?.companyName && (
                                          <div style={{ fontSize: '12px', fontWeight: 600, color: '#3b372c', marginTop: '4px' }}>
                                            Company: {inq.diamond_details.companyName}
                                          </div>
                                        )}
                                      </>
                                    ) : (
                                      <>
                                        <div style={{ fontWeight: 700, color: '#1f1e1a' }}>SKU: {inq.diamond_sku}</div>
                                        <div style={{ fontSize: '12px', color: '#4a463a' }}>
                                          {inq.diamond_shape ? `${inq.diamond_shape} ` : ''}
                                          {inq.diamond_carat ? `${inq.diamond_carat}ct ` : ''}
                                        </div>
                                        <div style={{ fontSize: '11.5px', color: '#757062' }}>
                                          {inq.diamond_color ? `Color: ${inq.diamond_color} · ` : ''}
                                          {inq.diamond_clarity ? `Clarity: ${inq.diamond_clarity}` : ''}
                                        </div>
                                        {inq.diamond_price && (
                                          <div style={{ fontSize: '12px', fontWeight: 600, color: '#0f5132' }}>
                                            ${Number(inq.diamond_price).toLocaleString()}
                                          </div>
                                        )}
                                      </>
                                    )}
                                  </td>
                                  <td>
                                    <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: '12.5px', background: '#fbf9f4', border: '1px solid #ebe4d5', borderRadius: '6px', padding: '8px 10px' }}>
                                      {inq.remarks}
                                    </div>
                                  </td>
                                  <td>
                                    {inq.status === 'new' && (
                                      <span className="admin-status-badge admin-status-badge--new">⚡ New</span>
                                    )}
                                    {inq.status === 'in_progress' && (
                                      <span className="admin-status-badge admin-status-badge--under_review">In Progress</span>
                                    )}
                                    {inq.status === 'replied' && (
                                      <span className="admin-status-badge admin-status-badge--accepted">✓ Replied</span>
                                    )}
                                    {inq.status === 'closed' && (
                                      <span className="admin-status-badge admin-status-badge--closed">Closed</span>
                                    )}
                                  </td>
                                  <td>
                                    {inq.admin_reply && (
                                      <div style={{ fontSize: '11.5px', background: '#edf7ed', border: '1px solid #c8e6c9', borderRadius: '6px', padding: '6px 8px', marginBottom: '8px' }}>
                                        <div style={{ fontWeight: 600, color: '#1b5e20' }}>
                                          💬 {inq.replied_by || 'Specialist'}:
                                        </div>
                                        <div style={{ color: '#2e7d32', fontStyle: 'italic', marginTop: '2px' }}>
                                          "{inq.admin_reply}"
                                        </div>
                                      </div>
                                    )}

                                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                                      <button
                                        type="button"
                                        className="button-primary"
                                        style={{ padding: '4px 10px', fontSize: '12px' }}
                                        onClick={() => {
                                          if (isReplying) {
                                            setReplyingInquiryId(null)
                                          } else {
                                            setReplyingInquiryId(inq.id)
                                            setAdminReplyText(inq.admin_reply || '')
                                            setAdminInquiryMsg(null)
                                          }
                                        }}
                                      >
                                        {inq.admin_reply ? '✏️ Edit Reply' : '✉️ Reply'}
                                      </button>
                                      {inq.status !== 'closed' ? (
                                        <button
                                          type="button"
                                          className="button-secondary"
                                          style={{ padding: '4px 8px', fontSize: '12px' }}
                                          onClick={() => handleUpdateInquiryStatus(inq.id, 'closed')}
                                        >
                                          Close
                                        </button>
                                      ) : (
                                        <button
                                          type="button"
                                          className="button-secondary"
                                          style={{ padding: '4px 8px', fontSize: '12px' }}
                                          onClick={() => handleUpdateInquiryStatus(inq.id, 'new')}
                                        >
                                          Reopen
                                        </button>
                                      )}
                                    </div>
                                  </td>
                                </tr>

                                {isReplying && (
                                  <tr className="admin-reply-row">
                                    <td colSpan={7} style={{ background: '#fdfbf7', padding: '16px 20px', borderBottom: '2px solid #e2dac9' }}>
                                      <div style={{ maxWidth: '640px' }}>
                                        <label style={{ display: 'block', fontWeight: 600, fontSize: '13px', marginBottom: '6px', color: '#1c1b17' }}>
                                          Reply to {inq.customer_name} ({inq.customer_email}) regarding {inq.diamond_sku}:
                                        </label>
                                        <textarea
                                          style={{ width: '100%', minHeight: '80px', padding: '10px 12px', border: '1px solid #c9bea7', borderRadius: '6px', fontSize: '13px', fontFamily: 'inherit', boxSizing: 'border-box' }}
                                          value={adminReplyText}
                                          onChange={e => setAdminReplyText(e.target.value)}
                                          placeholder="Type your response to the customer. When submitted, an email notification will be sent to the customer..."
                                          maxLength={3000}
                                        />
                                        <div style={{ display: 'flex', gap: '8px', marginTop: '10px' }}>
                                          <button
                                            type="button"
                                            className="button-primary"
                                            style={{ padding: '6px 14px', fontSize: '13px' }}
                                            onClick={() => handleSendAdminReply(inq.id)}
                                            disabled={adminReplySubmitting}
                                          >
                                            {adminReplySubmitting ? 'Sending Reply…' : '✉️ Submit Reply & Send Email'}
                                          </button>
                                          <button
                                            type="button"
                                            className="button-secondary"
                                            style={{ padding: '6px 12px', fontSize: '13px' }}
                                            onClick={() => setReplyingInquiryId(null)}
                                            disabled={adminReplySubmitting}
                                          >
                                            Cancel
                                          </button>
                                        </div>
                                      </div>
                                    </td>
                                  </tr>
                                )}
                              </Fragment>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                  )
                })()
              )}
            </div>
          )}

          {/* ── TAB 6: INVENTORY TOOLS (STAFF / ADMIN ONLY) ── */}
          {effectiveTab === 'tools' && hasInventoryPerm && (
            <div className="tab-content tab-content--tools">
              <div className="account-inventory-box" style={{ margin: 0 }}>
                <div className="inventory-box-header">
                  <h3>📦 Wholesale &amp; Inventory Management</h3>
                </div>

                <div className="inventory-options-grid">
                  <div className="inventory-option-card">
                    <span className="option-tag">Option 1 · Automated API</span>
                    <h4>Supplier API Integration</h4>

                    {/* Flomiz Gateway Configuration & Live Test */}
                    <div style={{ background: '#fcfaf6', border: '1px solid #e5ded2', borderRadius: '8px', padding: '14px', margin: '14px 0' }}>
                      <div style={{ fontSize: '12px', fontWeight: 700, color: '#7a652e', marginBottom: '8px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <span>⚙️ Flomiz Gateway Settings</span>
                        <span style={{ fontSize: '11px', color: '#777' }}>Pull API (v1.0)</span>
                      </div>

                      <label style={{ display: 'block', fontSize: '11.5px', color: '#555', marginBottom: '4px' }}>
                        Flomiz Instance Base URL:
                        <input
                          type="text"
                          value={flomizBaseUrlInput}
                          onChange={e => setFlomizBaseUrlInput(e.target.value)}
                          placeholder="https://diamond.flomiz.com"
                          style={{ width: '100%', padding: '7px 10px', fontSize: '12px', border: '1px solid #ccc', borderRadius: '4px', marginTop: '3px', background: '#fff' }}
                        />
                      </label>
                      <div style={{ display: 'flex', gap: '6px', marginTop: '4px', flexWrap: 'wrap', alignItems: 'center' }}>
                        <span style={{ fontSize: '10.5px', color: '#777' }}>Quick presets:</span>
                        <button
                          type="button"
                          onClick={() => setFlomizBaseUrlInput('https://diamond.flomiz.com')}
                          style={{ fontSize: '10px', padding: '2px 7px', border: '1px solid #ccc', borderRadius: '3px', background: flomizBaseUrlInput === 'https://diamond.flomiz.com' ? '#f0ede6' : '#fff', cursor: 'pointer' }}
                        >
                          diamond.flomiz.com (Stock API)
                        </button>
                        <button
                          type="button"
                          onClick={() => setFlomizBaseUrlInput('https://billing.flomiz.com')}
                          style={{ fontSize: '10px', padding: '2px 7px', border: '1px solid #ccc', borderRadius: '3px', background: flomizBaseUrlInput === 'https://billing.flomiz.com' ? '#f0ede6' : '#fff', cursor: 'pointer' }}
                        >
                          billing.flomiz.com
                        </button>
                      </div>

                      <label style={{ display: 'block', fontSize: '11.5px', color: '#555', marginTop: '8px', marginBottom: '4px' }}>
                        Flomiz API Key (x-api-key):
                        <input
                          type="password"
                          value={flomizApiKeyInput}
                          onChange={e => setFlomizApiKeyInput(e.target.value)}
                          placeholder="sk_live_..."
                          style={{ width: '100%', padding: '7px 10px', fontSize: '12px', border: '1px solid #ccc', borderRadius: '4px', marginTop: '3px', background: '#fff' }}
                        />
                      </label>

                      <div style={{ fontSize: '11px', color: '#6e695d', margin: '8px 0', background: '#f8f6f2', padding: '7px 10px', borderRadius: '4px', borderLeft: '3px solid #c9bda5', lineHeight: '1.4' }}>
                        ℹ️ <strong>Flomiz API Requirements:</strong> Per Flomiz guidelines, each API key is restricted to an <strong>Origin Allowlist</strong>. Flomiz must whitelist your website domain (<em>heymandiamond.com</em>) or server outbound IP before external requests succeed.
                      </div>

                      <div style={{ display: 'flex', gap: '8px', marginTop: '10px' }}>
                        <button
                          type="button"
                          onClick={handleSaveFlomizConfig}
                          style={{ flex: 1, padding: '7px 10px', fontSize: '11.5px', fontWeight: 600, background: '#1c1b17', color: '#fff', border: 'none', borderRadius: '4px', cursor: 'pointer' }}
                        >
                          Save Config
                        </button>
                        <button
                          type="button"
                          onClick={handleTestFlomizConnection}
                          disabled={testingFlomiz}
                          style={{ flex: 1, padding: '7px 10px', fontSize: '11.5px', fontWeight: 600, background: '#eadecb', color: '#2b271d', border: '1px solid #c9bda5', borderRadius: '4px', cursor: 'pointer' }}
                        >
                          {testingFlomiz ? 'Testing…' : '🔌 Test Connection'}
                        </button>
                      </div>

                      {flomizTestResult && (
                        <div style={{
                          marginTop: '10px',
                          padding: '10px 12px',
                          fontSize: '11.5px',
                          lineHeight: '1.5',
                          borderRadius: '6px',
                          background: flomizTestResult.success ? '#e9f7ee' : '#fcf0ed',
                          color: flomizTestResult.success ? '#15652e' : '#a12b1d',
                          border: `1px solid ${flomizTestResult.success ? '#b4e2c3' : '#f5c5bd'}`,
                        }}>
                          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
                            <span style={{ fontSize: '14px', fontWeight: 'bold' }}>{flomizTestResult.success ? '✓' : '✕'}</span>
                            <div style={{ flex: 1 }}>
                              <strong style={{ display: 'block', marginBottom: '2px' }}>
                                {flomizTestResult.success ? '✓ Connection Successful' : `HTTP Error ${flomizTestResult.code || ''}`}
                              </strong>
                              <div>{flomizTestResult.message || flomizTestResult.error || 'Connection attempt failed.'}</div>
                              {flomizTestResult.endpoint && (
                                <div style={{ fontSize: '10.5px', color: '#666', marginTop: '4px', wordBreak: 'break-all' }}>
                                  Target: <code>{flomizTestResult.endpoint}</code>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    {isUserAdmin && (
                      <div>
                        <button
                          type="button"
                          className="sync-api-btn"
                          onClick={() => handleSyncFlomizStaging()}
                          disabled={syncingFlomiz}
                        >
                          {syncingFlomiz ? 'Fetching from Flomiz API…' : '🔄 Sync from Flomiz API to Staging'}
                        </button>
                        {flomizSyncMsg && (
                          <p className={`auth-status auth-status--${flomizSyncMsg.kind}`} style={{ marginTop: '10px' }}>
                            {flomizSyncMsg.text}
                          </p>
                        )}
                        {flomizAbortReport && (
                          <div className="bulk-alert-box bulk-alert-box--error" style={{ marginTop: '12px', textAlign: 'left' }}>
                            <strong>⚠️ Flomiz Sync Aborted by Safety Valve:</strong>
                            <p style={{ margin: '6px 0' }}>{flomizAbortReport.error}</p>
                            {flomizAbortReport.missingSkusPreview?.length > 0 && (
                              <p style={{ margin: '4px 0', fontSize: '12px' }}>
                                <strong>Missing SKUs sample:</strong> {flomizAbortReport.missingSkusPreview.join(', ')}
                                {flomizAbortReport.missingCount > 20 ? '…' : ''}
                              </p>
                            )}
                            {canBulkEditPrices ? (
                              <div style={{ marginTop: '10px', display: 'flex', gap: '8px' }}>
                                <button
                                  type="button"
                                  className="bulk-delete-selected-btn"
                                  style={{ padding: '6px 12px', fontSize: '12px' }}
                                  onClick={() => handleSyncFlomizStaging({ confirm_high_removal: true })}
                                  disabled={syncingFlomiz}
                                >
                                  {syncingFlomiz ? 'Overriding Sync…' : `Confirm & Hide ${flomizAbortReport.missingCount} Missing Stones`}
                                </button>
                                <button
                                  type="button"
                                  className="button-secondary"
                                  style={{ padding: '6px 12px', fontSize: '12px' }}
                                  onClick={() => setFlomizAbortReport(null)}
                                  disabled={syncingFlomiz}
                                >
                                  Dismiss
                                </button>
                              </div>
                            ) : (
                              <p style={{ color: '#b91c1c', fontSize: '12px', marginTop: '6px' }}>
                                Super Admin or Admin authorization required to override this removal threshold.
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="inventory-option-card">
                    <span className="option-tag">Option 2 · Bulk File</span>
                    <h4>Excel / CSV Upload Portal</h4>
                    <a href="/api/inventory/template" download="heyman_diamond_template.csv" className="template-download-link">
                      ⬇ Download Standard CSV Template
                    </a>

                    <div className="upload-category-selector">
                      <label htmlFor="upload-cat-select">Upload As Category:</label>
                      <select
                        id="upload-cat-select"
                        value={uploadCategory}
                        onChange={(e) => setUploadCategory(e.target.value)}
                      >
                        <option value="all">All Categories (From Spreadsheet Category Column)</option>
                        <option value="Round Melee Diamonds">Round Melee Diamonds (Melees / Sieves)</option>
                        <option value="Loose Fancy Diamonds">Loose Fancy Diamonds (Fancy Shapes)</option>
                        <option value="Solitaire Non-Certified Diamonds">Solitaire Non-Certified Diamonds (Pink, Yellow, Blue, Green &amp; White)</option>
                        <option value="Matched Pairs">Matched Pairs (Earring &amp; Layout Pairs)</option>
                        <option value="Certified Diamonds">Certified Diamonds (Solitaires)</option>
                      </select>
                    </div>

                    <div className="upload-category-selector" style={{ marginTop: '0', marginBottom: '16px' }}>
                      <label htmlFor="upload-mode-select">Duplicate / Existing Inventory Handling:</label>
                      <select
                        id="upload-mode-select"
                        value={uploadMode}
                        onChange={(e) => setUploadMode(e.target.value as 'overwrite' | 'skip_duplicate')}
                      >
                        <option value="overwrite">Overwrite Inventory</option>
                        <option value="skip_duplicate">Skip Duplicate</option>
                      </select>
                      {uploadMode === 'overwrite' && (
                        <div className="upload-overwrite-warning" role="alert">
                          ⚠️ <strong>Warning:</strong> Overwrite mode deletes all active diamonds (in the selected target category) before importing. This <strong>wipes manual price changes &amp; locks</strong> and <strong>un-hides hidden stones</strong>. Use &quot;Skip Duplicate&quot; to preserve existing manual edits.
                        </div>
                      )}
                    </div>

                    <div className="upload-dropzone">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".csv,.tsv,text/csv,application/vnd.ms-excel"
                        onChange={handleFileSelected}
                        disabled={uploadBusy}
                        id="diamond-csv-file"
                      />
                      {uploadFile && <span className="selected-filename">📄 {uploadFile.name} ({(uploadFile.size / 1024).toFixed(1)} KB)</span>}

                      <button
                        type="button"
                        className="button-primary upload-btn"
                        onClick={handleInventoryUpload}
                        disabled={uploadBusy || !uploadFile}
                      >
                        {uploadBusy ? 'Uploading &amp; Validating…' : 'Upload Spreadsheet'}
                      </button>
                    </div>

                    {uploadStatus && (
                      <p className={`auth-status auth-status--${uploadStatus.kind}`} style={{ marginTop: '12px' }}>
                        {uploadStatus.text}
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {/* ── LIVE DIAMOND INVENTORY & DUAL-PRICE MANAGER TABLE ── */}
              {isUserAdmin && (
                <div className="diamonds-manager-wrap">
                  <div className="diamonds-manager-header">
                    <div>
                      <h3 style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <InventoryPricingLogo size={28} />
                        <span>Diamond Inventory &amp; Dual-Price Manager</span>
                      </h3>
                    </div>

                    <div className="diamonds-header-actions">
                      {lastBulkBatch && !lastBulkBatch.undoneAt && canBulkEditPrices && (
                        <button
                          type="button"
                          className="bulk-undo-btn"
                          onClick={handleUndoLastBulkBatch}
                          disabled={undoBusy || loadingAdminDiamonds}
                          title={`Undo: ${lastBulkBatch.summary}`}
                        >
                          {undoBusy ? 'Undoing…' : '↩ Undo Last Bulk Action'}
                        </button>
                      )}
                      <button
                        type="button"
                        className="sync-api-btn"
                        onClick={() => fetchAdminDiamonds()}
                        disabled={loadingAdminDiamonds}
                      >
                        {loadingAdminDiamonds ? 'Refreshing…' : '🔄 Refresh List'}
                      </button>
                    </div>
                  </div>

                  {/* Staging Alert Banner for API Diamonds */}
                  {adminDiamonds.some((d) => d.status === 'pending_review') && (
                    <div className="diamonds-staging-alert">
                      <div className="staging-alert-text">
                        <strong>
                          ⏳ {adminDiamonds.filter((d) => d.status === 'pending_review').length} Diamonds Awaiting Review (Staged) on This Page
                        </strong>
                        <p>
                          Fetched via API. Review their category, Customer Price, and Dealer Price below before publishing to the live website.
                        </p>
                      </div>
                      <button type="button" className="batch-publish-btn" onClick={handleBatchPublish}>
                        🚀 Publish All Staged Diamonds
                      </button>
                    </div>
                  )}

                  {inventoryActionMsg && (
                    <p className={`auth-status auth-status--${inventoryActionMsg.kind}`} style={{ margin: '14px 0' }}>
                      {inventoryActionMsg.text}
                    </p>
                  )}

                  {/* Filter & Search Toolbar */}
                  <div className="diamonds-toolbar">
                    <input
                      type="text"
                      className="diamonds-search-input"
                      placeholder="🔍 Search SKU, Cert #, Shape, or Category…"
                      aria-label="Search diamonds by SKU, Certificate Number, Shape, or Category"
                      value={diamondSearch}
                      onChange={(e) => {
                        setDiamondSearch(e.target.value)
                        clearSelection()
                      }}
                    />

                    <select
                      className="diamonds-filter-select"
                      value={diamondFilterCategory}
                      onChange={(e) => {
                        setDiamondFilterCategory(e.target.value)
                        setDiamondPage(1)
                        clearSelection()
                      }}
                      aria-label="Filter diamonds by category"
                    >
                      <option value="all">All Categories</option>
                      <option value="Certified Diamonds">Certified Diamonds</option>
                      <option value="Round Melee Diamonds">Round Melee Diamonds</option>
                      <option value="Loose Fancy Diamonds">Loose Fancy Diamonds</option>
                      <option value="Solitaire Non-Certified Diamonds">Solitaire Non-Certified Diamonds</option>
                      <option value="Matched Pairs">Matched Pairs</option>
                    </select>

                    <select
                      className="diamonds-filter-select"
                      value={diamondFilterStatus}
                      onChange={(e) => {
                        const newStatus = e.target.value
                        setDiamondFilterStatus(newStatus)
                        setDiamondPage(1)
                        clearSelection()
                      }}
                      aria-label="Filter diamonds by status"
                    >
                      <option value="all">All Statuses</option>
                      <option value="published">Published (Live on Website)</option>
                      <option value="pending_review">Pending Review (Staged)</option>
                      <option value="hidden">Hidden</option>
                      <option value="deleted">Deleted Stones</option>
                    </select>

                    <select
                      className="diamonds-filter-select diamonds-perpage-select"
                      value={diamondPerPage}
                      onChange={(e) => {
                        setDiamondPerPage(Number(e.target.value) || 25)
                        setDiamondPage(1)
                      }}
                      aria-label="Diamonds per page"
                    >
                      <option value={25}>25 per page</option>
                      <option value={50}>50 per page</option>
                      <option value={100}>100 per page</option>
                    </select>
                  </div>

                  {/* Sticky Bulk Selection & Actions Bar */}
                  {selectedCount > 0 && diamondFilterStatus !== 'deleted' && (
                    <div className="diamonds-bulk-bar" role="region" aria-label="Bulk inventory actions">
                      <span className="diamonds-bulk-count">
                        <strong>{selectedCount.toLocaleString()}</strong> selected
                        {selectionMode === 'all_matching' ? ' (all matching filter)' : ''}
                      </span>
                      <div className="diamonds-bulk-actions">
                        {canBulkEditPrices && (
                          <>
                            <button
                              type="button"
                              className="bulk-action-btn"
                              onClick={() => handleOpenBulkModal('bulk_price_update')}
                            >
                              💲 Bulk Edit Prices
                            </button>
                            <button
                              type="button"
                              className="bulk-action-btn"
                              onClick={() => handleOpenBulkModal('bulk_discount_update')}
                            >
                              🏷 Bulk Discounts
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          className="bulk-action-btn"
                          onClick={() => handleOpenBulkModal('bulk_status_update')}
                        >
                          👁 Hide / Show
                        </button>
                        {canBulkEditPrices && (
                          <>
                            <button
                              type="button"
                              className="bulk-action-btn"
                              onClick={() => handleOpenBulkModal('bulk_unlock')}
                            >
                              🔓 Unlock Selected
                            </button>
                            <button
                              type="button"
                              className="bulk-delete-selected-btn"
                              onClick={() => handleOpenBulkModal('bulk_delete')}
                            >
                              🗑 Delete ({selectedCount.toLocaleString()})
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          className="bulk-clear-selection-btn"
                          onClick={clearSelection}
                        >
                          Clear selection
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Gmail-Style Cross-Page Filter Selection Banner */}
                  {diamondFilterStatus !== 'deleted' && allPageSelected && diamondTotalCount > pageSelectableIds.length && (
                    <div className="diamonds-gmail-banner" role="status">
                      {selectionMode === 'ids' ? (
                        <>
                          <span>
                            All <strong>{pageSelectableIds.length}</strong> diamonds on this page are selected.{' '}
                          </span>
                          <button
                            type="button"
                            className="gmail-select-all-link"
                            onClick={handleSelectAllMatchingFilter}
                          >
                            Select all {diamondTotalCount.toLocaleString()} diamonds matching the current search and filters
                          </button>
                        </>
                      ) : (
                        <>
                          <span>
                            All <strong>{selectedCount.toLocaleString()}</strong> diamonds matching the current search and filters are selected.{' '}
                          </span>
                          <button
                            type="button"
                            className="gmail-select-all-link"
                            onClick={clearSelection}
                          >
                            Clear selection
                          </button>
                        </>
                      )}
                    </div>
                  )}

                  {/* Diamonds Table */}
                  <div className="diamonds-table-wrap">
                    <table className="diamonds-table">
                      <thead>
                        <tr>
                          <th>
                            <div className="diamond-select-header">
                              {diamondFilterStatus !== 'deleted' && pageSelectableIds.length > 0 && (
                                <input
                                  ref={selectAllCheckboxRef}
                                  type="checkbox"
                                  className="diamond-select-checkbox"
                                  checked={allPageSelected}
                                  onChange={handleToggleSelectAllPage}
                                  aria-label="Select all diamonds on this page"
                                  title={allPageSelected ? 'Deselect all diamonds on this page' : 'Select all diamonds on this page'}
                                />
                              )}
                              <span>Diamond / SKU</span>
                            </div>
                          </th>
                          <th>Specs</th>
                          <th>Category</th>
                          <th>Customer Price (List / Disc $ / %)</th>
                          <th>Dealer Price (List / Disc $ / %)</th>
                          <th>Status</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {adminDiamonds.length === 0 ? (
                          <tr>
                            <td colSpan={7} style={{ textAlign: 'center', padding: '28px 16px', color: '#7b7669' }}>
                              No diamonds match the current filter.
                            </td>
                          </tr>
                        ) : (
                        adminDiamonds.map((d) => {
                            const dId = String(d.id || '').trim()
                            const selectionKey = String(d.id || d.sku || '').trim()
                            const isSelected = isRowSelected(selectionKey)
                            const hasInvalidId = !dId
                            const draft = dId ? diamondDrafts[dId] : undefined
                            const rowCategory = draft?.category !== undefined ? draft.category : d.category
                            const rowStockQuantity = draft?.stockQuantity !== undefined ? draft.stockQuantity : (d.stockQuantity ?? 1)
                            const rowStockQuantityInput = draft?.stockQuantityInput !== undefined ? draft.stockQuantityInput : String(d.stockQuantity ?? 1)
                            const rowCustomerPrice = draft?.customerPrice !== undefined ? draft.customerPrice : (d.customerPrice ?? 0)
                            const rowCustomerPriceInput = draft?.customerPriceInput !== undefined ? draft.customerPriceInput : String(d.customerPrice ?? 0)
                            const rowCustomerDiscPrice = draft?.customerDiscountPrice !== undefined ? draft.customerDiscountPrice : (d.customerDiscountPrice ?? null)
                            const rowCustomerDiscPriceInput = draft?.customerDiscountPriceInput !== undefined ? draft.customerDiscountPriceInput : (d.customerDiscountPrice != null ? String(d.customerDiscountPrice) : '')
                            const rowCustomerDiscPercent = draft?.customerDiscountPercent !== undefined ? draft.customerDiscountPercent : (d.customerDiscountPercent ?? null)
                            const rowCustomerDiscPercentInput = draft?.customerDiscountPercentInput !== undefined ? draft.customerDiscountPercentInput : (d.customerDiscountPercent != null ? String(d.customerDiscountPercent) : '')
                            const rowCustomerDiscError = draft?.customerDiscountError !== undefined ? draft.customerDiscountError : validateRowDiscount(rowCustomerPrice, rowCustomerDiscPrice, rowCustomerDiscPercent)

                            const rowDealerPrice = draft?.dealerPrice !== undefined ? draft.dealerPrice : (d.dealerPrice ?? 0)
                            const rowDealerPriceInput = draft?.dealerPriceInput !== undefined ? draft.dealerPriceInput : String(d.dealerPrice ?? 0)
                            const rowDealerDiscPrice = draft?.dealerDiscountPrice !== undefined ? draft.dealerDiscountPrice : (d.dealerDiscountPrice ?? null)
                            const rowDealerDiscPriceInput = draft?.dealerDiscountPriceInput !== undefined ? draft.dealerDiscountPriceInput : (d.dealerDiscountPrice != null ? String(d.dealerDiscountPrice) : '')
                            const rowDealerDiscPercent = draft?.dealerDiscountPercent !== undefined ? draft.dealerDiscountPercent : (d.dealerDiscountPercent ?? null)
                            const rowDealerDiscPercentInput = draft?.dealerDiscountPercentInput !== undefined ? draft.dealerDiscountPercentInput : (d.dealerDiscountPercent != null ? String(d.dealerDiscountPercent) : '')
                            const rowDealerDiscError = draft?.dealerDiscountError !== undefined ? draft.dealerDiscountError : validateRowDiscount(rowDealerPrice, rowDealerDiscPrice, rowDealerDiscPercent)

                            const isDirty = Boolean(draft?.isDirty)
                            const isSaved = Boolean(dId && savedDiamondId === dId)

                            const updateRowDraft = (updates: Partial<DiamondRowDraft>) => {
                              if (!dId) return
                              setDiamondDrafts((prev) => ({
                                ...prev,
                                [dId]: {
                                  category: rowCategory,
                                  stockQuantity: rowStockQuantity,
                                  stockQuantityInput: rowStockQuantityInput,
                                  customerPrice: rowCustomerPrice,
                                  customerPriceInput: rowCustomerPriceInput,
                                  customerDiscountPrice: rowCustomerDiscPrice,
                                  customerDiscountPriceInput: rowCustomerDiscPriceInput,
                                  customerDiscountPercent: rowCustomerDiscPercent,
                                  customerDiscountPercentInput: rowCustomerDiscPercentInput,
                                  customerDiscountError: rowCustomerDiscError,
                                  dealerPrice: rowDealerPrice,
                                  dealerPriceInput: rowDealerPriceInput,
                                  dealerDiscountPrice: rowDealerDiscPrice,
                                  dealerDiscountPriceInput: rowDealerDiscPriceInput,
                                  dealerDiscountPercent: rowDealerDiscPercent,
                                  dealerDiscountPercentInput: rowDealerDiscPercentInput,
                                  dealerDiscountError: rowDealerDiscError,
                                  ...(prev[dId] || {}),
                                  ...updates,
                                  isDirty: true,
                                },
                              }))
                            }

                            const handleAudienceFieldChange = (
                              audience: 'customer' | 'dealer',
                              field: 'list' | 'discPrice' | 'discPercent',
                              rawValue: string
                            ) => {
                              const next = computeAudiencePricingDraft(
                                field,
                                rawValue,
                                audience === 'customer' ? rowCustomerPrice : rowDealerPrice,
                                audience === 'customer' ? rowCustomerDiscPriceInput : rowDealerDiscPriceInput,
                                audience === 'customer' ? rowCustomerDiscPercentInput : rowDealerDiscPercentInput
                              )
                              if (audience === 'customer') {
                                updateRowDraft({
                                  customerPrice: next.listPrice,
                                  ...(next.listPriceInput !== undefined ? { customerPriceInput: next.listPriceInput } : {}),
                                  customerDiscountPrice: next.discountPrice,
                                  customerDiscountPriceInput: next.discountPriceInput,
                                  customerDiscountPercent: next.discountPercent,
                                  customerDiscountPercentInput: next.discountPercentInput,
                                  customerDiscountError: next.error,
                                })
                              } else {
                                updateRowDraft({
                                  dealerPrice: next.listPrice,
                                  ...(next.listPriceInput !== undefined ? { dealerPriceInput: next.listPriceInput } : {}),
                                  dealerDiscountPrice: next.discountPrice,
                                  dealerDiscountPriceInput: next.discountPriceInput,
                                  dealerDiscountPercent: next.discountPercent,
                                  dealerDiscountPercentInput: next.discountPercentInput,
                                  dealerDiscountError: next.error,
                                })
                              }
                            }

                            const saveRowChanges = (nextStatus: AdminDiamond['status']) => {
                              if (rowCustomerDiscError || rowDealerDiscError) {
                                alert(rowCustomerDiscError || rowDealerDiscError)
                                return
                              }
                              handleUpdateDiamond(dId, {
                                category: rowCategory,
                                stockQuantity: Math.max(0, Math.floor(Number(rowStockQuantity) || 0)),
                                customerPrice: rowCustomerPrice,
                                customerDiscountPrice: rowCustomerDiscPrice,
                                customerDiscountPercent: rowCustomerDiscPercent,
                                dealerPrice: rowDealerPrice,
                                dealerDiscountPrice: rowDealerDiscPrice,
                                dealerDiscountPercent: rowDealerDiscPercent,
                                status: nextStatus,
                              })
                            }

                            const revertRowDraft = () => {
                              if (!dId) return
                              setDiamondDrafts((prev) => {
                                const next = { ...prev }
                                delete next[dId]
                                return next
                              })
                            }

                            const isDeleted = Boolean(d.deletedAt)
                            const isFieldDisabled = isDeleted || hasInvalidId

                            return (
                              <tr
                                key={dId || d.sku}
                                className={`${isDirty ? 'diamond-row--dirty' : ''} ${isDeleted ? 'diamond-row--deleted' : ''} ${isSelected ? 'diamond-row--selected' : ''}`.trim()}
                              >
                                <td className="diamond-sku-cell">
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                    {!isDeleted && selectionKey ? (
                                      <input
                                        type="checkbox"
                                        className="diamond-select-checkbox"
                                        checked={isSelected}
                                        onChange={() => handleToggleSelectDiamond(selectionKey)}
                                        aria-label={`Select diamond ${d.sku}`}
                                      />
                                    ) : null}
                                    <img
                                      src={getDiamondMedia(d).imageUrl}
                                      alt=""
                                      style={{ width: '44px', height: '44px', objectFit: 'contain', borderRadius: '6px', border: '1px solid #e2ddd3', background: '#fdfbf7', flexShrink: 0 }}
                                      onError={(e) => {
                                        e.currentTarget.onerror = null
                                        e.currentTarget.src = '/diamond-placeholder.svg'
                                      }}
                                    />
                                    <div>
                                      <strong>{d.sku}</strong>
                                      <div><small>{d.lab ? `${d.lab} ${d.certificateNumber || ''}` : 'Non-Certified'}</small></div>
                                      <div style={{ display: 'flex', gap: '5px', marginTop: '3px', alignItems: 'center' }}>
                                        <span
                                          className={`diamond-source-tag diamond-source-tag--${
                                            d.source === 'flomiz_api' ? 'api' : 'excel'
                                          }`}
                                        >
                                          {d.source === 'flomiz_api' ? 'API' : 'Excel'}
                                        </span>
                                        {d.videoUrl && (
                                          <span style={{ fontSize: '9px', fontWeight: 700, background: '#1c1b17', color: '#f7df99', padding: '1px 5px', borderRadius: '3px' }}>
                                            ▶ 360°
                                          </span>
                                        )}
                                        {d.priceLocked && (
                                          <span className="diamond-lock-badge" title="Manual price locked against Flomiz sync">
                                            🔒 Manual price
                                          </span>
                                        )}
                                        {hasInvalidId && (
                                          <span style={{ fontSize: '9px', fontWeight: 700, background: '#fee2e2', color: '#b91c1c', padding: '1px 5px', borderRadius: '3px' }} title="Missing unique ID - editing disabled">
                                            ⚠️ ID Missing
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  </div>
                                </td>

                                <td>
                                  <div>
                                    <strong>
                                      {d.carat}ct {d.shape}
                                    </strong>
                                  </div>
                                  <small style={{ color: '#6d6a60' }}>
                                    {d.color} · {d.clarity} {d.cut ? `· ${d.cut}` : ''}
                                  </small>
                                  <div className="diamond-stock-edit-row">
                                    <label htmlFor={`stock-qty-${dId || d.sku}`} className="diamond-stock-label">
                                      Stock Qty:
                                    </label>
                                    <input
                                      id={`stock-qty-${dId || d.sku}`}
                                      type="number"
                                      min={0}
                                      max={1000000}
                                      step={1}
                                      className="diamond-stock-input"
                                      aria-label={`Stock quantity for ${d.sku}`}
                                      disabled={isFieldDisabled}
                                      value={rowStockQuantityInput}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Escape') revertRowDraft()
                                      }}
                                      onChange={(e) => {
                                        const raw = e.target.value
                                        const parsed = raw === '' ? 0 : Math.max(0, Math.floor(Number(raw) || 0))
                                        updateRowDraft({
                                          stockQuantityInput: raw,
                                          stockQuantity: parsed,
                                        })
                                      }}
                                    />
                                  </div>
                                </td>

                                <td>
                                  <select
                                    className="diamond-cat-select"
                                    value={rowCategory}
                                    disabled={isFieldDisabled}
                                    onChange={(e) => updateRowDraft({ category: e.target.value })}
                                  >
                                    <option value="Certified Diamonds">Certified Diamonds</option>
                                    <option value="Round Melee Diamonds">Round Melee Diamonds</option>
                                    <option value="Loose Fancy Diamonds">Loose Fancy Diamonds</option>
                                    <option value="Solitaire Non-Certified Diamonds">Solitaire Non-Certified Diamonds</option>
                                    <option value="Matched Pairs">Matched Pairs</option>
                                  </select>
                                </td>

                                <td>
                                  <div className="diamond-pricing-cell">
                                    {/* All 3 inputs in a single horizontal row */}
                                    <div className="diamond-pricing-row">
                                      <div className="diamond-price-field-wrap diamond-price-field-wrap--list" title="Customer List Price ($)">
                                        <span className="diamond-field-affix">$</span>
                                        <input
                                          type="number"
                                          className="diamond-price-field-input"
                                          placeholder="List $"
                                          aria-label="Customer list price"
                                          disabled={isFieldDisabled}
                                          value={rowCustomerPriceInput}
                                          onKeyDown={(e) => {
                                            if (e.key === 'Escape') revertRowDraft()
                                          }}
                                          onChange={(e) => handleAudienceFieldChange('customer', 'list', e.target.value)}
                                        />
                                      </div>

                                      <div
                                        className={`diamond-price-field-wrap diamond-price-field-wrap--disc ${
                                          rowCustomerDiscError ? 'diamond-price-field-wrap--error' : ''
                                        }`}
                                        title="Customer Discounted Price ($)"
                                      >
                                        <span className="diamond-field-affix">$</span>
                                        <input
                                          type="number"
                                          className="diamond-price-field-input"
                                          placeholder="Disc $"
                                          aria-label="Customer discount price"
                                          disabled={isFieldDisabled}
                                          value={rowCustomerDiscPriceInput}
                                          onKeyDown={(e) => {
                                            if (e.key === 'Escape') revertRowDraft()
                                          }}
                                          onChange={(e) => handleAudienceFieldChange('customer', 'discPrice', e.target.value)}
                                        />
                                      </div>

                                      <div
                                        className={`diamond-price-field-wrap diamond-price-field-wrap--pct ${
                                          rowCustomerDiscError ? 'diamond-price-field-wrap--error' : ''
                                        }`}
                                        title="Customer Discount Percent (%)"
                                      >
                                        <span className="diamond-field-affix">%</span>
                                        <input
                                          type="number"
                                          className="diamond-price-field-input"
                                          placeholder="%"
                                          aria-label="Customer discount percent"
                                          disabled={isFieldDisabled}
                                          value={rowCustomerDiscPercentInput}
                                          onKeyDown={(e) => {
                                            if (e.key === 'Escape') revertRowDraft()
                                          }}
                                          onChange={(e) => handleAudienceFieldChange('customer', 'discPercent', e.target.value)}
                                        />
                                      </div>
                                    </div>

                                    {/* Preview row */}
                                    <div className="diamond-disc-preview-row">
                                      {rowCustomerDiscError ? (
                                        <span className="diamond-disc-preview diamond-disc-preview--error">
                                          {rowCustomerDiscError}
                                        </span>
                                      ) : rowCustomerDiscPrice && rowCustomerDiscPercent && rowCustomerPrice > rowCustomerDiscPrice ? (
                                        <span className="diamond-disc-preview">
                                          Customer sees: ${rowCustomerPrice.toLocaleString()} → ${rowCustomerDiscPrice.toLocaleString()} ({Math.round(rowCustomerDiscPercent)}% OFF)
                                        </span>
                                      ) : (
                                        <span className="diamond-disc-preview diamond-disc-preview--none">
                                          No discount applied
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </td>

                                <td>
                                  <div className="diamond-pricing-cell">
                                    {/* All 3 inputs in a single horizontal row */}
                                    <div className="diamond-pricing-row">
                                      <div className="diamond-price-field-wrap diamond-price-field-wrap--list" title="Wholesale List Price ($)">
                                        <span className="diamond-field-affix">$</span>
                                        <input
                                          type="number"
                                          className="diamond-price-field-input"
                                          placeholder="List $"
                                          aria-label="Dealer list price"
                                          disabled={isFieldDisabled}
                                          value={rowDealerPriceInput}
                                          onKeyDown={(e) => {
                                            if (e.key === 'Escape') revertRowDraft()
                                          }}
                                          onChange={(e) => handleAudienceFieldChange('dealer', 'list', e.target.value)}
                                        />
                                      </div>

                                      <div
                                        className={`diamond-price-field-wrap diamond-price-field-wrap--disc ${
                                          rowDealerDiscError ? 'diamond-price-field-wrap--error' : ''
                                        }`}
                                        title="Dealer Discount Price ($)">
                                        <span className="diamond-field-affix">$</span>
                                        <input
                                          type="number"
                                          className="diamond-price-field-input"
                                          placeholder="Disc $"
                                          aria-label="Dealer discount price"
                                          disabled={isFieldDisabled}
                                          value={rowDealerDiscPriceInput}
                                          onKeyDown={(e) => {
                                            if (e.key === 'Escape') revertRowDraft()
                                          }}
                                          onChange={(e) => handleAudienceFieldChange('dealer', 'discPrice', e.target.value)}
                                        />
                                      </div>

                                      <div
                                        className={`diamond-price-field-wrap diamond-price-field-wrap--pct ${
                                          rowDealerDiscError ? 'diamond-price-field-wrap--error' : ''
                                        }`}
                                        title="Dealer Discount Percent (%)">
                                        <span className="diamond-field-affix">%</span>
                                        <input
                                          type="number"
                                          className="diamond-price-field-input"
                                          placeholder="%"
                                          aria-label="Dealer discount percent"
                                          disabled={isFieldDisabled}
                                          value={rowDealerDiscPercentInput}
                                          onKeyDown={(e) => {
                                            if (e.key === 'Escape') revertRowDraft()
                                          }}
                                          onChange={(e) => handleAudienceFieldChange('dealer', 'discPercent', e.target.value)}
                                        />
                                      </div>
                                    </div>

                                    {/* Preview row */}
                                    <div className="diamond-disc-preview-row">
                                      {rowDealerDiscError ? (
                                        <span className="diamond-disc-preview diamond-disc-preview--error">
                                          {rowDealerDiscError}
                                        </span>
                                      ) : rowDealerDiscPrice && rowDealerDiscPercent && rowDealerPrice > rowDealerDiscPrice ? (
                                        <span className="diamond-disc-preview">
                                          Dealer sees: ${rowDealerPrice.toLocaleString()} → ${rowDealerDiscPrice.toLocaleString()} ({Math.round(rowDealerDiscPercent)}% OFF)
                                        </span>
                                      ) : (
                                        <span className="diamond-disc-preview diamond-disc-preview--none">
                                          No discount applied
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </td>

                                <td>
                                  {d.deletedAt ? (
                                    <span className="diamond-status-pill diamond-status-pill--deleted">
                                      Deleted
                                    </span>
                                  ) : (
                                    <span className={`diamond-status-pill diamond-status-pill--${d.status}`}>
                                      {d.status === 'published'
                                        ? 'Published'
                                        : d.status === 'pending_review'
                                        ? 'Staged'
                                        : 'Hidden'}
                                    </span>
                                  )}
                                </td>

                                <td>
                                  <div className="diamond-row-actions">
                                    {d.deletedAt ? (
                                      <>
                                        <button
                                          type="button"
                                          className="diamond-restore-btn"
                                          disabled={restoringDiamondId === dId}
                                          onClick={() => handleRestoreDiamond(dId, d.sku)}
                                          title={`Restore diamond ${d.sku} to active inventory`}
                                        >
                                          {restoringDiamondId === dId ? 'Restoring…' : '♻ Restore'}
                                        </button>

                                        <button
                                          type="button"
                                          className="diamond-media-btn"
                                          onClick={() => handleOpenMediaModal(d)}
                                          title={`View photos and videos for diamond ${d.sku}`}
                                        >
                                          📷 Media
                                        </button>
                                      </>
                                    ) : (
                                      <>
                                        <button
                                          type="button"
                                          className={`diamond-save-btn ${isSaved ? 'diamond-save-btn--success' : ''} ${isDirty ? 'diamond-save-btn--dirty' : ''}`}
                                          disabled={hasInvalidId}
                                          onClick={() => saveRowChanges(d.status)}
                                          title={hasInvalidId ? 'Cannot save: Missing diamond ID' : isDirty ? 'Save changes to this diamond' : 'Save'}
                                        >
                                          {isSaved ? 'Saved ✓' : isDirty ? 'Save *' : 'Save'}
                                        </button>

                                        {isDirty && (
                                          <button
                                            type="button"
                                            className="diamond-revert-btn"
                                            onClick={revertRowDraft}
                                            title="Discard unsaved edits (or press Esc)"
                                          >
                                            ↺
                                          </button>
                                        )}

                                        <button
                                          type="button"
                                          className="diamond-status-btn"
                                          disabled={hasInvalidId}
                                          onClick={() => {
                                            const nextStatus =
                                              d.status === 'published' ? 'hidden' : 'published'
                                            saveRowChanges(nextStatus)
                                          }}
                                          title={d.status === 'published' ? 'Hide from store' : 'Publish live'}
                                        >
                                          {d.status === 'published' ? 'Hide' : 'Publish'}
                                        </button>

                                        <button
                                          type="button"
                                          className="diamond-media-btn"
                                          onClick={() => handleOpenMediaModal(d)}
                                          title={`Manage photos and videos for diamond ${d.sku}`}
                                        >
                                          📷 Media
                                        </button>

                                        <button
                                          type="button"
                                          className="diamond-delete-btn"
                                          onClick={() => handleDeleteDiamond(dId, d.sku)}
                                          title={`Delete diamond ${d.sku}`}
                                        >
                                          🗑 Delete
                                        </button>

                                        {canBulkEditPrices && (d.priceLocked || d.statusLocked) && (
                                          <button
                                            type="button"
                                            className="diamond-unlock-btn"
                                            disabled={unlockingDiamondId === dId || hasInvalidId}
                                            onClick={() => handleUnlockSingleDiamond(dId, d.sku)}
                                            title="Clear manual price/status locks and resume Flomiz pricing on next sync"
                                          >
                                            {unlockingDiamondId === dId ? 'Unlocking…' : '🔓 Resume Flomiz pricing'}
                                          </button>
                                        )}
                                      </>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            )
                          })
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Admin Table Pagination */}
                  <div className="diamonds-pagination-bar" role="navigation" aria-label="Admin inventory pages">
                    <span className="diamonds-pagination-info">
                      Showing {adminDiamonds.length === 0 ? 0 : (diamondPage - 1) * diamondPerPage + 1}–{(diamondPage - 1) * diamondPerPage + adminDiamonds.length} of {diamondTotalCount.toLocaleString()} diamonds
                    </span>
                    <div className="diamonds-pagination-controls">
                      <button
                        type="button"
                        className="diamonds-page-btn"
                        disabled={diamondPage <= 1 || loadingAdminDiamonds}
                        onClick={() => setDiamondPage(p => Math.max(1, p - 1))}
                      >
                        ← Previous
                      </button>
                      <span className="diamonds-page-indicator">
                        Page {diamondPage} of {diamondTotalPages}
                      </span>
                      <button
                        type="button"
                        className="diamonds-page-btn"
                        disabled={diamondPage >= diamondTotalPages || loadingAdminDiamonds}
                        onClick={() => setDiamondPage(p => Math.min(diamondTotalPages, p + 1))}
                      >
                        Next →
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* ── Preview-First Bulk Action Modal ── */}
              {bulkModal && (
                <div
                  className="diamond-media-modal-backdrop"
                  onClick={() => !bulkModal.applying && setBulkModal(null)}
                  role="dialog"
                  aria-modal="true"
                  aria-label="Bulk Inventory Action"
                >
                  <div className="bulk-action-modal-card" onClick={(e) => e.stopPropagation()}>
                    <div className="diamond-media-manager-header">
                      <div>
                        <h3>
                          {bulkModal.action === 'bulk_price_update' && '💲 Bulk Price Update'}
                          {bulkModal.action === 'bulk_discount_update' && '🏷 Bulk Discount Update'}
                          {bulkModal.action === 'bulk_status_update' && '👁 Bulk Hide / Show'}
                          {(bulkModal.action === 'bulk_delete' || bulkModal.action === 'bulk_soft_delete') && '🗑 Bulk Permanent Delete Inventory'}
                          {bulkModal.action === 'bulk_unlock' && '🔓 Unlock Selected (Resume Flomiz Sync)'}
                        </h3>
                        <p>
                          Applying to <strong>{selectedCount.toLocaleString()}</strong> selected diamond{selectedCount === 1 ? '' : 's'}
                          {selectionMode === 'all_matching' ? ' matching current search & filters' : ''}.
                        </p>
                      </div>
                      <button
                        type="button"
                        className="diamond-media-modal-close"
                        onClick={() => !bulkModal.applying && setBulkModal(null)}
                        aria-label="Close bulk modal"
                      >
                        ✕
                      </button>
                    </div>

                    {bulkModal.error && (
                      <p className="auth-status auth-status--error" style={{ marginBottom: '14px' }}>
                        {bulkModal.error}
                      </p>
                    )}

                    {selectedCount > 5000 && (
                      <div className="bulk-alert-box bulk-alert-box--error" style={{ marginBottom: '14px' }}>
                        <strong>Action Blocked:</strong> You have selected <strong>{selectedCount.toLocaleString()}</strong> diamonds.
                        The maximum allowed batch size is 5,000 diamonds. Please close this dialog and narrow your search or filters.
                      </div>
                    )}

                    {bulkModal.step === 'configure' && (
                      <div className="bulk-modal-form">
                        {bulkModal.action === 'bulk_price_update' && (
                          <>
                            <div className="bulk-form-row">
                              <label>
                                Which price to update:
                                <select
                                  value={bulkModal.operation === 'customer_from_dealer_percent' ? 'customer' : bulkModal.target}
                                  disabled={bulkModal.operation === 'customer_from_dealer_percent'}
                                  onChange={(e) => setBulkModal(prev => prev ? { ...prev, target: e.target.value as 'customer' | 'dealer' | 'both' } : null)}
                                >
                                  <option value="customer">Customer Price Only</option>
                                  <option value="dealer">Dealer Price Only</option>
                                  <option value="both">Both Customer &amp; Dealer Prices</option>
                                </select>
                              </label>

                              <label>
                                Operation:
                                <select
                                  value={bulkModal.operation}
                                  onChange={(e) => {
                                    const op = e.target.value
                                    setBulkModal(prev => prev ? {
                                      ...prev,
                                      operation: op,
                                      target: op === 'customer_from_dealer_percent' ? 'customer' : prev.target,
                                    } : null)
                                  }}
                                >
                                  <option value="increase_percent">Increase by %</option>
                                  <option value="decrease_percent">Decrease by %</option>
                                  <option value="add_amount">Add $</option>
                                  <option value="subtract_amount">Subtract $</option>
                                  <option value="set_exact">Set exact $</option>
                                  <option value="customer_from_dealer_percent">Set Customer = Dealer price + X%</option>
                                </select>
                              </label>
                            </div>

                            <div className="bulk-form-row">
                              <label>
                                {['increase_percent', 'decrease_percent', 'customer_from_dealer_percent'].includes(bulkModal.operation)
                                  ? 'Percentage (%):'
                                  : 'Amount ($):'}
                                <input
                                  type="number"
                                  step="0.01"
                                  placeholder={['increase_percent', 'decrease_percent', 'customer_from_dealer_percent'].includes(bulkModal.operation) ? 'e.g. 15' : 'e.g. 100.00'}
                                  value={bulkModal.value}
                                  onChange={(e) => setBulkModal(prev => prev ? { ...prev, value: e.target.value } : null)}
                                />
                              </label>
                            </div>

                            <label className="bulk-checkbox-label">
                              <input
                                type="checkbox"
                                checked={bulkModal.roundToNearestDollar}
                                onChange={(e) => setBulkModal(prev => prev ? { ...prev, roundToNearestDollar: e.target.checked } : null)}
                              />
                              <span>Round calculated prices to nearest $1 (default is exact cents)</span>
                            </label>
                            <p className="bulk-helper-note">
                              Diamonds with an existing discount will keep their Discount % and automatically recalculate Disc $. All changes run in one atomic transaction and lock prices from Flomiz overwrite.
                            </p>
                          </>
                        )}

                        {bulkModal.action === 'bulk_discount_update' && (
                          <>
                            <div className="bulk-form-row">
                              <label>
                                Apply discount to:
                                <select
                                  value={bulkModal.target}
                                  onChange={(e) => setBulkModal(prev => prev ? { ...prev, target: e.target.value as 'customer' | 'dealer' | 'both' } : null)}
                                >
                                  <option value="customer">Customer Discount Only</option>
                                  <option value="dealer">Dealer Discount Only</option>
                                  <option value="both">Both Customer &amp; Dealer Discounts</option>
                                </select>
                              </label>

                              <label>
                                Discount action:
                                <select
                                  value={bulkModal.operation}
                                  onChange={(e) => setBulkModal(prev => prev ? { ...prev, operation: e.target.value } : null)}
                                >
                                  <option value="set_percent">Set Discount % (e.g. 15% OFF)</option>
                                  <option value="set_amount">Set Discounted Sale Price ($)</option>
                                  <option value="remove">Remove Discount (No discount applied)</option>
                                </select>
                              </label>
                            </div>

                            {bulkModal.operation !== 'remove' && (
                              <>
                                <div className="bulk-form-row">
                                  <label>
                                    {bulkModal.operation === 'set_percent' ? 'Discount Percentage (%):' : 'Sale Price ($):'}
                                    <input
                                      type="number"
                                      step="0.01"
                                      placeholder={bulkModal.operation === 'set_percent' ? 'e.g. 20' : 'e.g. 1200'}
                                      value={bulkModal.value}
                                      onChange={(e) => setBulkModal(prev => prev ? { ...prev, value: e.target.value } : null)}
                                    />
                                  </label>
                                </div>
                                <label className="bulk-checkbox-label">
                                  <input
                                    type="checkbox"
                                    checked={bulkModal.roundToNearestDollar}
                                    onChange={(e) => setBulkModal(prev => prev ? { ...prev, roundToNearestDollar: e.target.checked } : null)}
                                  />
                                  <span>Round discounted price to nearest $1</span>
                                </label>
                              </>
                            )}
                          </>
                        )}

                        {bulkModal.action === 'bulk_status_update' && (
                          <div className="bulk-form-row">
                            <label>
                              New visibility status:
                              <select
                                value={bulkModal.operation}
                                onChange={(e) => setBulkModal(prev => prev ? { ...prev, operation: e.target.value } : null)}
                              >
                                <option value="hidden">Hide from Storefront (Hidden)</option>
                                <option value="published">Show on Storefront (Published)</option>
                              </select>
                            </label>
                          </div>
                        )}

                        {bulkModal.action === 'bulk_unlock' && (
                          <p className="bulk-helper-note">
                            Unlocking clears <strong>Manual price</strong> and <strong>Status lock</strong> flags on selected diamonds so the next Flomiz sync updates their prices and staging status automatically. Existing prices are not changed until you sync.
                          </p>
                        )}

                        {(bulkModal.action === 'bulk_delete' || bulkModal.action === 'bulk_soft_delete') && (
                          <div className="bulk-delete-explainer">
                            <strong>Permanent Deletion</strong>
                            <p>
                              Selected diamonds will be permanently deleted from the database and memory. Storage will be reclaimed immediately. Associated media will be removed.
                            </p>
                          </div>
                        )}

                        <div className="bulk-modal-footer">
                          <button
                            type="button"
                            className="button-secondary"
                            onClick={() => setBulkModal(null)}
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            className="button-primary"
                            onClick={handleRunBulkPreview}
                            disabled={bulkModal.loadingPreview || selectedCount > 5000}
                          >
                            {bulkModal.loadingPreview ? 'Calculating Preview…' : 'Preview Changes →'}
                          </button>
                        </div>
                      </div>
                    )}

                    {bulkModal.step === 'preview' && bulkModal.preview && (
                      <div className="bulk-modal-preview">
                        <div className="bulk-preview-summary">
                          <span>
                            <strong>{bulkModal.preview.affectedCount.toLocaleString()}</strong> row{bulkModal.preview.affectedCount === 1 ? '' : 's'} affected
                          </span>
                          {bulkModal.preview.skippedCount > 0 && (
                            <span className="bulk-badge-muted">{bulkModal.preview.skippedCount} skipped</span>
                          )}
                          {bulkModal.preview.warningCount > 0 && (
                            <span className="bulk-badge-warn">⚠️ {bulkModal.preview.warningCount} below dealer price</span>
                          )}
                          {bulkModal.preview.errorCount > 0 && (
                            <span className="bulk-badge-error">✕ {bulkModal.preview.errorCount} validation error(s)</span>
                          )}
                        </div>

                        {bulkModal.preview.errorCount > 0 && (
                          <div className="bulk-alert-box bulk-alert-box--error">
                            <strong>Blocked: Fix or narrow selection — {bulkModal.preview.errorCount} row(s) failed validation (no rows will change):</strong>
                            <ul>
                              {bulkModal.preview.errors.map((err, i) => (
                                <li key={`${err.sku}-${i}`}><strong>{err.sku}:</strong> {err.reason}</li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {bulkModal.preview.warningCount > 0 && (
                          <div className="bulk-alert-box bulk-alert-box--warn">
                            <strong>Margin Warning (Non-Blocking):</strong> Customer price falls below Dealer price on {bulkModal.preview.warningCount} diamond(s). Review before confirming:
                            <ul>
                              {bulkModal.preview.warnings.slice(0, 5).map((w, i) => (
                                <li key={`${w.sku}-${i}`}><strong>{w.sku}:</strong> {w.message}</li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {bulkModal.preview.skippedCount > 0 && (
                          <div className="bulk-alert-box bulk-alert-box--muted">
                            <strong>Skipped ({bulkModal.preview.skippedCount}):</strong>{' '}
                            {bulkModal.preview.skipped.map(s => `${s.sku} (${s.reason})`).join('; ')}
                          </div>
                        )}

                        {bulkModal.preview.previewRows.length > 0 && (
                          <div className="bulk-preview-table-wrap">
                            <p style={{ fontSize: '11.5px', color: '#6d6a60', margin: '0 0 6px' }}>
                              Showing first {bulkModal.preview.previewRows.length} of {bulkModal.preview.affectedCount.toLocaleString()} affected rows (computed by server integer-cents engine):
                            </p>
                            <table className="bulk-preview-table">
                              <thead>
                                <tr>
                                  <th>SKU</th>
                                  <th>Customer List (Old → New)</th>
                                  <th>Customer Sale (Old → New)</th>
                                  <th>Dealer List (Old → New)</th>
                                  <th>Dealer Sale (Old → New)</th>
                                  <th>Status</th>
                                </tr>
                              </thead>
                              <tbody>
                                {bulkModal.preview.previewRows.map((r) => (
                                  <tr key={r.id || r.sku} className={r.warning ? 'bulk-preview-row--warn' : ''}>
                                    <td><strong>{r.sku}</strong></td>
                                    <td>
                                      ${r.oldCustomerListPrice.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} →{' '}
                                      <strong>${r.newCustomerListPrice.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
                                    </td>
                                    <td>
                                      ${r.oldCustomerSalePrice.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} →{' '}
                                      <strong>${r.newCustomerSalePrice.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
                                      {r.newCustomerDiscountPercent ? ` (${r.newCustomerDiscountPercent}% off)` : ''}
                                    </td>
                                    <td>
                                      ${r.oldDealerListPrice.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} →{' '}
                                      <strong>${r.newDealerListPrice.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
                                    </td>
                                    <td>
                                      ${r.oldDealerSalePrice.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} →{' '}
                                      <strong>${r.newDealerSalePrice.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
                                      {r.newDealerDiscountPercent ? ` (${r.newDealerDiscountPercent}% off)` : ''}
                                    </td>
                                    <td>{r.oldStatus} → {r.newStatus}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}

                        {(bulkModal.action === 'bulk_delete' || bulkModal.action === 'bulk_soft_delete') && bulkModal.preview.canApply && (
                          <div className="bulk-delete-confirm-box">
                            <label>
                              To confirm permanently deleting <strong>{bulkModal.preview.affectedCount}</strong> diamond(s), type{' '}
                              <code>DELETE</code> or <code>{bulkModal.preview.affectedCount}</code> below:
                              <input
                                type="text"
                                placeholder={`Type DELETE or ${bulkModal.preview.affectedCount}`}
                                value={bulkModal.confirmation}
                                onChange={(e) => setBulkModal(prev => prev ? { ...prev, confirmation: e.target.value } : null)}
                                autoFocus
                              />
                            </label>
                          </div>
                        )}

                        <div className="bulk-modal-footer">
                          <button
                            type="button"
                            className="button-secondary"
                            onClick={() => setBulkModal(prev => prev ? { ...prev, step: 'configure', error: null } : null)}
                            disabled={bulkModal.applying}
                          >
                            ← Back
                          </button>
                          <button
                            type="button"
                            className={(bulkModal.action === 'bulk_delete' || bulkModal.action === 'bulk_soft_delete') ? 'bulk-delete-selected-btn' : 'button-primary'}
                            onClick={handleConfirmBulkApply}
                            disabled={
                              bulkModal.applying ||
                              !bulkModal.preview.canApply ||
                              selectedCount > 5000 ||
                              ((bulkModal.action === 'bulk_delete' || bulkModal.action === 'bulk_soft_delete') &&
                                bulkModal.confirmation.trim() !== 'DELETE' &&
                                bulkModal.confirmation.trim() !== String(bulkModal.preview.affectedCount))
                            }
                          >
                            {bulkModal.applying
                              ? ((bulkModal.action === 'bulk_delete' || bulkModal.action === 'bulk_soft_delete')
                                  ? 'Permanently Deleting…'
                                  : 'Updating Inventory…')
                              : (bulkModal.action === 'bulk_delete' || bulkModal.action === 'bulk_soft_delete')
                              ? `Confirm Permanent Delete (${bulkModal.preview.affectedCount})`
                              : `Confirm & Apply (${bulkModal.preview.affectedCount})`}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* ── Diamond Media Gallery Manager Modal ── */}
              {mediaModalDiamond && (
                <div
                  className="diamond-media-modal-backdrop"
                  onClick={handleCloseMediaModal}
                  role="dialog"
                  aria-modal="true"
                  aria-label="Media Manager"
                >
                  <div className="diamond-media-manager-card" onClick={(e) => e.stopPropagation()}>
                    <div className="diamond-media-manager-header">
                      <div>
                        <h3>📷 Media Gallery Manager</h3>
                        <p>
                          Diamond SKU: <strong>{mediaModalDiamond.sku}</strong> · {mediaModalDiamond.carat}ct {mediaModalDiamond.shape} ({mediaModalDiamond.color} {mediaModalDiamond.clarity})
                        </p>
                      </div>
                      <button
                        type="button"
                        className="diamond-media-modal-close"
                        onClick={handleCloseMediaModal}
                        aria-label="Close"
                      >
                        ✕
                      </button>
                    </div>

                    {mediaManagerMsg && (
                      <div className={`diamond-media-alert diamond-media-alert--${mediaManagerMsg.kind}`}>
                        {mediaManagerMsg.text}
                      </div>
                    )}

                    {/* Upload Section */}
                    <div className="diamond-media-upload-section">
                      <h4>Upload Image or Video</h4>
                      <p className="diamond-media-upload-hint">
                        Allowed formats: <strong>JPEG, PNG, WEBP</strong> (max 5 MB, up to 10 photos) and <strong>MP4, WEBM</strong> (max 50 MB, up to 3 360° videos). SVGs and scripts are strictly rejected.
                      </p>
                      <div className="diamond-media-upload-actions">
                        <label className={`diamond-media-upload-label ${uploadingMedia ? 'diamond-media-upload-label--busy' : ''}`}>
                          <input
                            type="file"
                            accept=".jpg,.jpeg,.png,.webp,.mp4,.webm"
                            onChange={handleUploadMediaFile}
                            disabled={uploadingMedia}
                            style={{ display: 'none' }}
                          />
                          {uploadingMedia ? '⏳ Uploading & Verifying…' : '＋ Choose File to Upload'}
                        </label>
                        <span className="diamond-media-counts-badge">
                          Photos: {diamondMediaList.filter(m => m.type === 'image').length}/10 · Videos: {diamondMediaList.filter(m => m.type === 'video').length}/3
                        </span>
                      </div>
                    </div>

                    {/* Media Items Grid */}
                    <div className="diamond-media-list-section">
                      <h4>Gallery Items ({diamondMediaList.length})</h4>
                      {loadingMediaList ? (
                        <p className="diamond-media-loading">Loading media items…</p>
                      ) : diamondMediaList.length === 0 ? (
                        <div className="diamond-media-empty">
                          <p>No extra media items attached yet for this stone.</p>
                          <small>Upload high-resolution photos or 360° rotation videos above to showcase this diamond.</small>
                        </div>
                      ) : (
                        <div className="diamond-media-grid">
                          {diamondMediaList.map((item, index) => (
                            <div
                              key={item.id}
                              className={`diamond-media-card ${item.is_primary ? 'diamond-media-card--primary' : ''}`}
                            >
                              <div className="diamond-media-card-preview">
                                {item.type === 'video' ? (
                                  <video src={item.public_url} controls playsInline preload="metadata" />
                                ) : (
                                  <img src={item.public_url} alt={item.alt_text || ''} loading="lazy" />
                                )}
                                <span className={`diamond-media-type-tag diamond-media-type-tag--${item.type}`}>
                                  {item.type === 'video' ? '▶ Video' : '📷 Photo'}
                                </span>
                                {item.is_primary && (
                                  <span className="diamond-media-primary-badge">★ Primary</span>
                                )}
                              </div>

                              <div className="diamond-media-card-body">
                                <div className="diamond-media-alt-wrap">
                                  <label>Alt Text / Caption:</label>
                                  <div className="diamond-media-alt-input-row">
                                    <input
                                      type="text"
                                      placeholder="e.g. Table reflection, 360 rotation"
                                      value={mediaAltDraft[item.id] ?? (item.alt_text || '')}
                                      onChange={(e) =>
                                        setMediaAltDraft(prev => ({ ...prev, [item.id]: e.target.value }))
                                      }
                                    />
                                    <button
                                      type="button"
                                      className="diamond-media-alt-save-btn"
                                      onClick={() => handleSaveMediaAlt(item.id)}
                                      title="Save Alt Text"
                                    >
                                      ✓
                                    </button>
                                  </div>
                                </div>

                                <div className="diamond-media-card-actions">
                                  <div className="diamond-media-reorder-group">
                                    <button
                                      type="button"
                                      disabled={index === 0}
                                      onClick={() => handleReorderMedia(item.id, 'up')}
                                      title="Move Up"
                                      className="diamond-media-arrow-btn"
                                    >
                                      ▲
                                    </button>
                                    <button
                                      type="button"
                                      disabled={index === diamondMediaList.length - 1}
                                      onClick={() => handleReorderMedia(item.id, 'down')}
                                      title="Move Down"
                                      className="diamond-media-arrow-btn"
                                    >
                                      ▼
                                    </button>
                                  </div>

                                  {!item.is_primary && (
                                    <button
                                      type="button"
                                      className="diamond-media-set-primary-btn"
                                      onClick={() => handleSetPrimaryMedia(item.id)}
                                    >
                                      Set Primary
                                    </button>
                                  )}

                                  <button
                                    type="button"
                                    className="diamond-media-delete-btn"
                                    onClick={() => handleDeleteMediaItem(item.id)}
                                    title="Delete this media"
                                  >
                                    🗑
                                  </button>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ── TAB 7: OFFERS & SCHEMES BANNER (STAFF / ADMIN ONLY) ── */}
          {effectiveTab === 'offers' && hasPromotionsPerm && (
            <div className="tab-content tab-content--offers">
              <div className="offers-manager-box">
                <div className="offers-manager-header">
                  <h3>✨ Liquid Glass Offers & Schemes Manager</h3>
                </div>

                {/* Offer Editor Form */}
                <form className="offers-form-card" onSubmit={handleSavePromotion}>
                  <h4>{editingPromoId ? '✏️ Edit Offer or Scheme' : '➕ Add New Offer or Scheme Banner'}</h4>

                  <div className="offers-form-grid">
                    <div className="full-span">
                      <label className="offers-field-label" htmlFor="promo-name">Offer / Scheme Name *</label>
                      <input
                        id="promo-name"
                        type="text"
                        className="offers-input"
                        placeholder="e.g. Holiday Diamond Celebration, Trade Volume Privilege Scheme"
                        value={promoName}
                        onChange={(e) => setPromoName(e.target.value)}
                        required
                      />
                    </div>

                    <div className="full-span">
                      <label className="offers-field-label" htmlFor="promo-desc">Offer Description / Subtext</label>
                      <textarea
                        id="promo-desc"
                        rows={2}
                        className="offers-textarea"
                        placeholder="e.g. Exclusive wholesale incentive on certified lab-grown solitaires above 2.0 carats. Direct from Surat & New York vaults."
                        value={promoDesc}
                        onChange={(e) => setPromoDesc(e.target.value)}
                      />
                    </div>

                    <div>
                      <label className="offers-field-label">Media Type</label>
                      <div className="offers-type-toggle">
                        <button
                          type="button"
                          className={`offers-type-btn ${promoMediaType === 'image' ? 'offers-type-btn--active' : ''}`}
                          onClick={() => setPromoMediaType('image')}
                        >
                          📷 Image Banner
                        </button>
                        <button
                          type="button"
                          className={`offers-type-btn ${promoMediaType === 'video' ? 'offers-type-btn--active' : ''}`}
                          onClick={() => setPromoMediaType('video')}
                        >
                          🎬 Video Banner (.mp4, .webm)
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="offers-field-label" htmlFor="promo-url">
                        {promoMediaType === 'video' ? 'Video File URL (.mp4 / .webm)' : 'Banner Image URL'}
                      </label>
                      <input
                        id="promo-url"
                        type="url"
                        className="offers-input"
                        placeholder={promoMediaType === 'video' ? 'https://example.com/diamonds-reel.mp4' : 'https://images.unsplash.com/...'}
                        value={promoMediaUrl}
                        onChange={(e) => setPromoMediaUrl(e.target.value)}
                      />
                    </div>

                    <div>
                      <label className="offers-field-label" htmlFor="promo-cta-text">Button Text</label>
                      <input
                        id="promo-cta-text"
                        type="text"
                        className="offers-input"
                        placeholder="e.g. Explore Certified Stones"
                        value={promoCtaText}
                        onChange={(e) => setPromoCtaText(e.target.value)}
                      />
                    </div>

                    <div>
                      <label className="offers-field-label" htmlFor="promo-cta-link">Button Link (Anchor or URL)</label>
                      <input
                        id="promo-cta-link"
                        type="text"
                        className="offers-input"
                        placeholder="#collection, #signup-dealer, #contact, etc."
                        value={promoCtaLink}
                        onChange={(e) => setPromoCtaLink(e.target.value)}
                      />
                    </div>

                    <div className="full-span">
                      <label className="offers-checkbox-label">
                        <input
                          type="checkbox"
                          checked={promoActive}
                          onChange={(e) => setPromoActive(e.target.checked)}
                        />
                        <span>Active · Show this offer on website front page</span>
                      </label>
                    </div>

                    {/* Preview box if URL provided */}
                    {promoMediaUrl && (
                      <div className="full-span">
                        <label className="offers-field-label">Banner Preview</label>
                        <div className="offers-preview-banner">
                          {promoMediaType === 'video' ? (
                            <video src={promoMediaUrl} autoPlay loop muted playsInline />
                          ) : (
                            <img src={promoMediaUrl} alt="Preview" onError={(e) => (e.currentTarget.style.display = 'none')} />
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {promoMsg && (
                    <p className={`auth-status auth-status--${promoMsg.kind}`} style={{ marginTop: '16px' }}>
                      {promoMsg.text}
                    </p>
                  )}

                  <div className="offers-form-actions">
                    <button
                      type="submit"
                      className="button-primary"
                      disabled={promoSaving}
                    >
                      {promoSaving ? 'Saving…' : (editingPromoId ? 'Update Offer / Scheme' : 'Publish Offer / Scheme')}
                    </button>
                    {editingPromoId && (
                      <button
                        type="button"
                        className="button-secondary"
                        onClick={handleResetPromoForm}
                      >
                        Cancel Edit
                      </button>
                    )}
                  </div>
                </form>

                {/* List of Existing Offers */}
                <div className="offers-list-container">
                  <div className="offers-list-header">
                    <h4>Current Offers & Schemes ({promotions.length})</h4>
                    {loadingPromotions && <small style={{ color: '#888' }}>Refreshing…</small>}
                  </div>

                  {promotions.length === 0 ? (
                    <p style={{ color: '#777', fontSize: '13px' }}>No promotional offers created yet. Use the form above to add your first offer or scheme.</p>
                  ) : (
                    <div className="offers-items-grid">
                      {promotions.map((item) => (
                        <div key={item.id} className="offer-item-card">
                          <div className="offer-card-media">
                            {item.media_type === 'video' && item.media_url ? (
                              <video src={item.media_url} muted />
                            ) : (
                              <img
                                src={item.media_url || 'https://images.unsplash.com/photo-1605100804763-247f67b3557e?auto=format&fit=crop&w=600&q=80'}
                                alt={item.name}
                              />
                            )}
                            <span className="offer-card-type-badge">
                              {item.media_type === 'video' ? '🎬 Video' : '📷 Image'}
                            </span>
                            <span className={`offer-card-status-badge ${item.active ? 'offer-card-status-badge--active' : 'offer-card-status-badge--inactive'}`}>
                              {item.active ? '● Live on Front' : '○ Inactive'}
                            </span>
                          </div>

                          <div className="offer-card-body">
                            <h5 className="offer-card-title">{item.name}</h5>
                            {item.description && <p className="offer-card-desc">{item.description}</p>}
                            <div className="offer-card-cta-preview">
                              Button: <strong>{item.cta_text || 'Explore Offer'}</strong> → {item.cta_link || '#collection'}
                            </div>

                            <div className="offer-card-actions">
                              <button
                                type="button"
                                className="offer-btn-sm"
                                onClick={() => handleTogglePromoActive(item)}
                              >
                                {item.active ? 'Hide from Front' : 'Publish Live'}
                              </button>
                              <button
                                type="button"
                                className="offer-btn-sm"
                                onClick={() => handleEditPromo(item)}
                              >
                                ✏️ Edit
                              </button>
                              <button
                                type="button"
                                className="offer-btn-sm offer-btn-sm--danger"
                                onClick={() => handleDeletePromotion(item.id, item.name)}
                              >
                                🗑️ Delete
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ── TAB 8: DEALER APPROVALS (ADMIN) ── */}
          {effectiveTab === 'dealers' && hasKycPerm && (
            <div className="tab-content tab-content--dealers">
              <div className="dealers-manager-box">
                <div className="dealers-manager-header">
                  <div>
                    <h3>🏢 Wholesale Dealer Applications &amp; KYC Approvals</h3>
                  </div>
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    <select
                      className="diamonds-filter-select"
                      value={dealerAppFilter}
                      onChange={(e) => setDealerAppFilter(e.target.value as 'all' | 'pending_review' | 'approved' | 'rejected')}
                      aria-label="Filter dealer applications by status"
                      style={{ padding: '8px 12px', fontSize: '13px' }}
                    >
                      <option value="all">All Applications ({dealerApps.length})</option>
                      <option value="pending_review">Pending Review ({dealerApps.filter(a => a.status === 'pending_review').length})</option>
                      <option value="approved">Approved ({dealerApps.filter(a => a.status === 'approved').length})</option>
                      <option value="rejected">Rejected ({dealerApps.filter(a => a.status === 'rejected').length})</option>
                    </select>

                    <button
                      type="button"
                      className="sync-api-btn"
                      onClick={fetchDealerApplications}
                      disabled={loadingDealerApps}
                    >
                      {loadingDealerApps ? 'Refreshing…' : '🔄 Refresh Applications'}
                    </button>
                  </div>
                </div>

                {dealerAppMsg && (
                  <p className={`auth-status auth-status--${dealerAppMsg.kind}`} style={{ margin: '14px 0' }}>
                    {dealerAppMsg.text}
                  </p>
                )}

                {loadingDealerApps ? (
                  <p style={{ padding: '30px', textAlign: 'center', color: '#77746b' }}>Loading dealer applications…</p>
                ) : dealerApps.length === 0 ? (
                  <div className="dealers-empty-box" style={{ padding: '30px', textAlign: 'center', color: '#77746b' }}>
                    <p>No dealer applications received yet.</p>
                  </div>
                ) : (
                  <div className="dealers-table-wrap">
                    <table className="dealers-table">
                      <thead>
                        <tr>
                          <th>Business Name &amp; Address</th>
                          <th>Primary Contact</th>
                          <th>Email Address</th>
                          <th>Phone</th>
                          <th>Submitted</th>
                          <th>Status</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {dealerApps
                          .filter((app) => (dealerAppFilter === 'all' ? true : app.status === dealerAppFilter))
                          .map((app) => {
                            const addr = typeof app.business_address === 'string'
                              ? app.business_address
                              : (app.business_address?.address || '')
                            const isUpdating = updatingDealerAppId === app.id

                            return (
                              <tr key={app.id}>
                                <td>
                                  <strong>{app.registered_business_name || 'N/A'}</strong>
                                  {addr && (
                                    <div style={{ fontSize: '11px', color: '#77746b', marginTop: '2px' }}>
                                      📍 {addr}
                                    </div>
                                  )}
                                </td>
                                <td>{app.primary_contact || 'N/A'}</td>
                                <td><a href={`mailto:${app.primary_email}`}>{app.primary_email}</a></td>
                                <td>{app.business_phone || 'N/A'}</td>
                                <td>{app.submitted_at ? new Date(app.submitted_at).toLocaleDateString() : 'Recent'}</td>
                                <td>
                                  <span className={`dealer-app-badge dealer-app-badge--${app.status}`}>
                                    {app.status === 'approved' ? '✓ Approved' : app.status === 'rejected' ? '✕ Rejected' : '⏳ Pending'}
                                  </span>
                                </td>
                                <td>
                                  <div className="dealer-action-btns">
                                    {app.status !== 'approved' && (
                                      <button
                                        type="button"
                                        className="approve-dealer-btn"
                                        disabled={isUpdating}
                                        onClick={() => handleUpdateDealerStatus(app.id, 'approved')}
                                        title="Approve dealer and activate wholesale pricing"
                                      >
                                        {isUpdating ? 'Updating…' : '✓ Approve'}
                                      </button>
                                    )}
                                    {app.status !== 'rejected' && (
                                      <button
                                        type="button"
                                        className="reject-dealer-btn"
                                        disabled={isUpdating}
                                        onClick={() => handleUpdateDealerStatus(app.id, 'rejected')}
                                        title="Reject dealer application"
                                      >
                                        {isUpdating ? 'Updating…' : '✕ Reject'}
                                      </button>
                                    )}
                                    {app.status !== 'pending_review' && (
                                      <button
                                        type="button"
                                        disabled={isUpdating}
                                        onClick={() => handleUpdateDealerStatus(app.id, 'pending_review')}
                                        title="Re-open application back to pending review"
                                        style={{
                                          background: '#f4f3ef',
                                          border: '1px solid #d4cbb8',
                                          color: '#6b6455',
                                          borderRadius: '5px',
                                          padding: '0 8px',
                                          height: '32px',
                                          fontSize: '11.5px',
                                          fontWeight: 600,
                                          cursor: isUpdating ? 'not-allowed' : 'pointer',
                                          opacity: isUpdating ? 0.6 : 1,
                                        }}
                                      >
                                        ↺ Reset
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            )
                          })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ── TAB 9: CUSTOMER REVIEWS & REPLIES (ADMIN) ── */}
          {effectiveTab === 'reviews' && hasReviewsPerm && (
            <div className="tab-content tab-content--reviews">
              <div className="reviews-manager-box">
                <div className="reviews-manager-header">
                  <div>
                    <h3 style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <CustomerReviewsLogo size={28} />
                      <span>Customer Reviews &amp; Feedback Moderation</span>
                    </h3>
                  </div>
                  <button
                    type="button"
                    className="sync-api-btn"
                    onClick={fetchAdminReviews}
                    disabled={loadingReviews}
                  >
                    {loadingReviews ? 'Refreshing…' : '🔄 Refresh Reviews'}
                  </button>
                </div>

                {renderEmailAlertBanner()}

                {reviewMsg && (
                  <p className={`auth-status auth-status--${reviewMsg.kind}`} style={{ margin: '14px 0' }}>
                    {reviewMsg.text}
                  </p>
                )}

                {/* Quick KPI Stats Row */}
                <div className="reviews-stats-row">
                  <div className="reviews-stat-card">
                    <span>Total Reviews</span>
                    <strong>{adminReviews.length}</strong>
                  </div>
                  <div className="reviews-stat-card">
                    <span>Average Rating</span>
                    <strong>
                      {adminReviews.length > 0
                        ? (adminReviews.reduce((sum, r) => sum + (r.rating || 5), 0) / adminReviews.length).toFixed(1)
                        : '5.0'} ★
                    </strong>
                  </div>
                  <div className="reviews-stat-card">
                    <span>Replied</span>
                    <strong style={{ color: '#137333' }}>
                      {adminReviews.filter(r => Boolean(r.reply)).length}
                    </strong>
                  </div>
                  <div className="reviews-stat-card">
                    <span>Awaiting Reply</span>
                    <strong style={{ color: adminReviews.filter(r => !r.reply).length > 0 ? '#b06000' : '#777' }}>
                      {adminReviews.filter(r => !r.reply).length}
                    </strong>
                  </div>
                </div>

                {/* Search & Filters Bar */}
                <div className="reviews-filter-bar">
                  <input
                    type="text"
                    className="reviews-search-input"
                    placeholder="Search by customer name, email, or remarks…"
                    value={reviewSearch}
                    onChange={e => setReviewSearch(e.target.value)}
                  />
                  <select
                    className="reviews-select-filter"
                    value={reviewStatusFilter}
                    onChange={e => setReviewStatusFilter(e.target.value as 'all' | 'published' | 'hidden')}
                  >
                    <option value="all">All Statuses</option>
                    <option value="published">Published Only</option>
                    <option value="hidden">Hidden Only</option>
                  </select>
                  <select
                    className="reviews-select-filter"
                    value={reviewRatingFilter}
                    onChange={e => setReviewRatingFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))}
                  >
                    <option value="all">All Star Ratings</option>
                    <option value="5">5 Stars ★★★★★</option>
                    <option value="4">4 Stars ★★★★</option>
                    <option value="3">3 Stars ★★★</option>
                    <option value="2">2 Stars ★★</option>
                    <option value="1">1 Star ★</option>
                  </select>
                  {(reviewSearch || reviewStatusFilter !== 'all' || reviewRatingFilter !== 'all') && (
                    <button
                      type="button"
                      className="reject-dealer-btn"
                      onClick={() => {
                        setReviewSearch('')
                        setReviewStatusFilter('all')
                        setReviewRatingFilter('all')
                      }}
                      style={{ padding: '6px 12px' }}
                    >
                      Clear Filters
                    </button>
                  )}
                </div>

                {/* Reviews List */}
                {loadingReviews ? (
                  <p style={{ padding: '30px', textAlign: 'center', color: '#77746b' }}>Loading customer reviews…</p>
                ) : adminReviews.length === 0 ? (
                  <div style={{ padding: '30px', textAlign: 'center', color: '#77746b' }}>
                    <p>No customer reviews found.</p>
                  </div>
                ) : (
                  <div className="admin-reviews-list">
                    {adminReviews
                      .filter(r => {
                        if (reviewStatusFilter !== 'all' && (r.status || 'published') !== reviewStatusFilter) return false
                        if (reviewRatingFilter !== 'all' && r.rating !== reviewRatingFilter) return false
                        if (reviewSearch.trim()) {
                          const q = reviewSearch.toLowerCase().trim()
                          const inName = (r.customer_name || '').toLowerCase().includes(q)
                          const inEmail = (r.customer_email || '').toLowerCase().includes(q)
                          const inRemarks = (r.remarks || '').toLowerCase().includes(q)
                          const inReply = (r.reply || '').toLowerCase().includes(q)
                          if (!inName && !inEmail && !inRemarks && !inReply) return false
                        }
                        return true
                      })
                      .map(review => {
                        const hasReply = Boolean(review.reply)
                        const currentInput = reviewReplyInputs[review.id] ?? (review.reply || '')

                        return (
                          <article key={review.id} className="admin-review-card">
                            <div className="admin-review-card-top">
                              <div className="admin-review-author-info">
                                <span className="admin-review-stars" aria-label={`${review.rating} stars`}>
                                  {'★'.repeat(review.rating || 5)}
                                </span>
                                <span className="admin-review-author-name">{review.customer_name}</span>
                                {review.customer_email && (
                                  <a href={`mailto:${review.customer_email}`} className="admin-review-email">
                                    ({review.customer_email})
                                  </a>
                                )}
                                <span className="admin-review-date">
                                  {review.submitted_at ? new Date(review.submitted_at).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : 'Recent'}
                                </span>
                              </div>

                              <div>
                                <span className={`admin-review-badge admin-review-badge--${review.status === 'hidden' ? 'hidden' : 'published'}`}>
                                  {review.status === 'hidden' ? '✕ Hidden' : '✓ Published'}
                                </span>
                              </div>
                            </div>

                            <p className="admin-review-quote">
                              “{review.remarks}”
                            </p>

                            {/* Existing Reply Display */}
                            {hasReply && editingReplyReviewId !== review.id && (
                              <div className="admin-review-reply-display">
                                <div className="admin-review-reply-header">
                                  <span className="admin-review-reply-title">
                                    🏢 Hey Man Diamond LLC (Official Reply):
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingReplyReviewId(review.id)
                                      setReviewReplyInputs(prev => ({ ...prev, [review.id]: review.reply || '' }))
                                    }}
                                    style={{ background: 'none', border: 'none', color: '#a58a50', fontSize: '12px', fontWeight: 600, cursor: 'pointer', padding: 0 }}
                                  >
                                    ✏️ Edit Reply
                                  </button>
                                </div>
                                <p className="admin-review-reply-body">{review.reply}</p>
                              </div>
                            )}

                            {/* Reply Editor (if no reply or editing) */}
                            {(!hasReply || editingReplyReviewId === review.id) && (
                              <div className="admin-review-reply-editor">
                                <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#555248', marginBottom: '6px' }}>
                                  {hasReply ? 'Edit Official Reply as Hey Man Diamond LLC:' : '💬 Reply to this Review as Hey Man Diamond LLC:'}
                                </label>
                                <textarea
                                  className="admin-review-reply-textarea"
                                  value={currentInput}
                                  onChange={e => setReviewReplyInputs(prev => ({ ...prev, [review.id]: e.target.value }))}
                                  placeholder="Thank you for choosing Hey Man Diamond LLC! We appreciate your trust and look forward to working with you again..."
                                />
                                <div className="admin-review-reply-actions">
                                  <button
                                    type="button"
                                    className="admin-btn-reply"
                                    disabled={submittingReplyId === review.id}
                                    onClick={() => handlePostReviewReply(review.id)}
                                  >
                                    {submittingReplyId === review.id ? 'Publishing Reply…' : '✓ Publish Reply to Website'}
                                  </button>
                                  {hasReply && (
                                    <button
                                      type="button"
                                      className="admin-btn-toggle-status"
                                      onClick={() => setEditingReplyReviewId(null)}
                                    >
                                      Cancel
                                    </button>
                                  )}
                                </div>
                              </div>
                            )}

                            {/* Footer Actions: Moderation & Delete */}
                            <div className="admin-review-footer-bar">
                              <div className="admin-review-footer-left">
                                {!hasReply && editingReplyReviewId !== review.id && (
                                  <button
                                    type="button"
                                    className="admin-btn-reply"
                                    onClick={() => setEditingReplyReviewId(review.id)}
                                  >
                                    💬 Write Reply
                                  </button>
                                )}
                                {Boolean(isSuperAdmin || (user?.permissions?.can_delete_reviews ?? true)) && (
                                  <button
                                    type="button"
                                    className="admin-btn-toggle-status"
                                    onClick={() => handleToggleReviewStatus(review.id, review.status || 'published')}
                                  >
                                    {review.status === 'hidden' ? '👁️ Unhide (Publish)' : '👁️ Hide from Public'}
                                  </button>
                                )}
                              </div>

                              {Boolean(isSuperAdmin || (user?.permissions?.can_delete_reviews ?? true)) && (
                                <div>
                                  <button
                                    type="button"
                                    className="admin-btn-delete-review"
                                    disabled={deletingReviewId === review.id}
                                    onClick={() => handleDeleteReview(review.id, review.customer_name)}
                                  >
                                    {deletingReviewId === review.id ? 'Deleting…' : '🗑️ Delete Review'}
                                  </button>
                                </div>
                              )}
                            </div>
                          </article>
                        )
                      })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ── TAB 10: USERS & ACCESS CONTROL (SUPER ADMIN) ── */}
          {effectiveTab === 'team' && isSuperAdmin && (
            <div className="tab-content tab-content--team">
              <div className="staff-header-bar">
                <div>
                  <h2>👥 Users &amp; Access Control</h2>
                </div>
                <div className="staff-header-actions">
                  <button
                    type="button"
                    className="button-primary"
                    onClick={() => {
                      setShowCreateStaffForm(!showCreateStaffForm)
                      setStaffMsg(null)
                    }}
                  >
                    {showCreateStaffForm ? '✕ Close Form' : '+ Invite User'}
                  </button>
                  <button
                    type="button"
                    className="button-secondary"
                    onClick={fetchStaff}
                    disabled={loadingStaff}
                  >
                    {loadingStaff ? 'Refreshing…' : '🔄 Refresh Directory'}
                  </button>
                </div>
              </div>

              {staffMsg && (
                <div className={`admin-alert admin-alert--${staffMsg.kind === 'error' ? 'error' : 'success'}`} role="alert">
                  <span>{staffMsg.text}</span>
                  <button
                    type="button"
                    onClick={() => setStaffMsg(null)}
                    style={{ background: 'transparent', border: 'none', cursor: 'pointer', fontWeight: 'bold', marginLeft: 'auto', color: 'inherit' }}
                    aria-label="Dismiss notice"
                  >
                    ✕
                  </button>
                </div>
              )}

              {/* Invite User Form Collapsible */}
              {showCreateStaffForm && (
                <div className="staff-create-card">
                  <div className="staff-create-card-header">
                    <h3>Invite Team Member</h3>
                    <p>
                      An invitation email will be sent via Supabase. The user can securely set their own password via the email link.
                    </p>
                  </div>

                  <form onSubmit={handleCreateStaff} className="staff-create-form">
                    <div className="staff-form-grid">
                      <div className="staff-form-group">
                        <label className="staff-form-label">Full Name *</label>
                        <input
                          type="text"
                          required
                          value={newStaffName}
                          onChange={e => setNewStaffName(e.target.value)}
                          placeholder="e.g. Rahul Sharma"
                          className="staff-input-text"
                        />
                      </div>

                      <div className="staff-form-group">
                        <label className="staff-form-label">Work Email Address (Sign-In) *</label>
                        <input
                          type="email"
                          required
                          value={newStaffEmail}
                          onChange={e => setNewStaffEmail(e.target.value)}
                          placeholder="user@heymandiamond.com"
                          className="staff-input-text"
                        />
                      </div>

                      <div className="staff-form-group">
                        <label className="staff-form-label">Role *</label>
                        <select
                          className="staff-input-text"
                          value={newStaffRole}
                          onChange={e => handleSelectRole(e.target.value as 'admin' | 'sales_manager' | 'operations_manager')}
                        >
                          <option value="sales_manager">Sales Manager</option>
                          <option value="operations_manager">Operations Manager</option>
                          <option value="admin">Administrator</option>
                        </select>
                      </div>

                      <div className="staff-form-group">
                        <label className="staff-form-label">Custom Designation / Role Title</label>
                        <input
                          type="text"
                          value={newStaffRoleTitle}
                          onChange={e => setNewStaffRoleTitle(e.target.value)}
                          placeholder="e.g. Senior Wholesale Sales Representative"
                          className="staff-input-text"
                        />
                      </div>
                    </div>

                    {/* Permissions Checkbox Grid */}
                    <div className="staff-perms-section">
                      <h4 className="staff-perms-title">Assigned Module Permissions</h4>
                      <p className="staff-perms-subtitle">
                        Pre-filled based on selected role, customize as needed:
                      </p>

                      <div className="staff-perms-grid">
                        <label className={`staff-perm-checkbox-card ${newStaffPerms.can_manage_inventory ? 'staff-perm-checkbox-card--active' : ''}`}>
                          <input
                            type="checkbox"
                            checked={Boolean(newStaffPerms.can_manage_inventory)}
                            onChange={e => {
                              setNewStaffPerms(prev => ({ ...prev, can_manage_inventory: e.target.checked }))
                            }}
                          />
                          <span className={`staff-perm-tickbox ${newStaffPerms.can_manage_inventory ? 'staff-perm-tickbox--checked' : ''}`} aria-hidden="true">
                            {newStaffPerms.can_manage_inventory && (
                              <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
                                <polyline points="20 6 9 17 4 12" />
                              </svg>
                            )}
                          </span>
                          <div className="staff-perm-card-content">
                            <strong><span className="staff-perm-card-icon">💎</span>Diamond Inventory &amp; Pricing</strong>
                            <p>Sync Flomiz staged API diamonds, configure customer &amp; dealer markups, upload Excel sheets.</p>
                          </div>
                        </label>

                        <label className={`staff-perm-checkbox-card ${newStaffPerms.can_manage_orders ? 'staff-perm-checkbox-card--active' : ''}`}>
                          <input
                            type="checkbox"
                            checked={Boolean(newStaffPerms.can_manage_orders)}
                            onChange={e => {
                              setNewStaffPerms(prev => ({ ...prev, can_manage_orders: e.target.checked }))
                            }}
                          />
                          <span className={`staff-perm-tickbox ${newStaffPerms.can_manage_orders ? 'staff-perm-tickbox--checked' : ''}`} aria-hidden="true">
                            {newStaffPerms.can_manage_orders && (
                              <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
                                <polyline points="20 6 9 17 4 12" />
                              </svg>
                            )}
                          </span>
                          <div className="staff-perm-card-content">
                            <strong><span className="staff-perm-card-icon">📦</span>Orders from Website &amp; Quote Approvals</strong>
                            <p>View orders submitted from website, review customer custom price offers, approve or decline quotes, and issue counter-offers.</p>
                          </div>
                        </label>

                        <label className={`staff-perm-checkbox-card ${newStaffPerms.can_review_kyc ? 'staff-perm-checkbox-card--active' : ''}`}>
                          <input
                            type="checkbox"
                            checked={Boolean(newStaffPerms.can_review_kyc)}
                            onChange={e => {
                              setNewStaffPerms(prev => ({ ...prev, can_review_kyc: e.target.checked }))
                            }}
                          />
                          <span className={`staff-perm-tickbox ${newStaffPerms.can_review_kyc ? 'staff-perm-tickbox--checked' : ''}`} aria-hidden="true">
                            {newStaffPerms.can_review_kyc && (
                              <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
                                <polyline points="20 6 9 17 4 12" />
                              </svg>
                            )}
                          </span>
                          <div className="staff-perm-card-content">
                            <strong><span className="staff-perm-card-icon">🏢</span>Dealer Account Approvals</strong>
                            <p>Review wholesale registration forms, verify resale tax certificates, and approve B2B discounts.</p>
                          </div>
                        </label>

                        <label className={`staff-perm-checkbox-card ${newStaffPerms.can_manage_reviews && newStaffPerms.can_delete_reviews ? 'staff-perm-checkbox-card--active' : ''}`}>
                          <input
                            type="checkbox"
                            checked={Boolean(newStaffPerms.can_manage_reviews && newStaffPerms.can_delete_reviews)}
                            onChange={() => {
                              const active = Boolean(newStaffPerms.can_manage_reviews && newStaffPerms.can_delete_reviews)
                              if (active) {
                                setNewStaffPerms(prev => ({ ...prev, can_manage_reviews: false, can_delete_reviews: false }))
                              } else {
                                setNewStaffPerms(prev => ({ ...prev, can_manage_reviews: true, can_delete_reviews: true }))
                              }
                            }}
                          />
                          <span className={`staff-perm-tickbox ${newStaffPerms.can_manage_reviews && newStaffPerms.can_delete_reviews ? 'staff-perm-tickbox--checked' : ''}`} aria-hidden="true">
                            {Boolean(newStaffPerms.can_manage_reviews && newStaffPerms.can_delete_reviews) && (
                              <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
                                <polyline points="20 6 9 17 4 12" />
                              </svg>
                            )}
                          </span>
                          <div className="staff-perm-card-content">
                            <strong><span className="staff-perm-card-icon">🛡️</span>Reviews: Reply &amp; Delete (Full)</strong>
                            <p>User can read client testimonials, post official replies as Hey Man Diamond LLC, and delete or hide reviews.</p>
                          </div>
                        </label>

                        <label className={`staff-perm-checkbox-card ${newStaffPerms.can_manage_reviews && !newStaffPerms.can_delete_reviews ? 'staff-perm-checkbox-card--active' : ''}`}>
                          <input
                            type="checkbox"
                            checked={Boolean(newStaffPerms.can_manage_reviews && !newStaffPerms.can_delete_reviews)}
                            onChange={() => {
                              const active = Boolean(newStaffPerms.can_manage_reviews && !newStaffPerms.can_delete_reviews)
                              if (active) {
                                setNewStaffPerms(prev => ({ ...prev, can_manage_reviews: false, can_delete_reviews: false }))
                              } else {
                                setNewStaffPerms(prev => ({ ...prev, can_manage_reviews: true, can_delete_reviews: false }))
                              }
                            }}
                          />
                          <span className={`staff-perm-tickbox ${newStaffPerms.can_manage_reviews && !newStaffPerms.can_delete_reviews ? 'staff-perm-tickbox--checked' : ''}`} aria-hidden="true">
                            {Boolean(newStaffPerms.can_manage_reviews && !newStaffPerms.can_delete_reviews) && (
                              <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
                                <polyline points="20 6 9 17 4 12" />
                              </svg>
                            )}
                          </span>
                          <div className="staff-perm-card-content">
                            <strong><span className="staff-perm-card-icon">💬</span>Reviews: Reply Only</strong>
                            <p>User can only reply to customer reviews as Hey Man Diamond LLC, but cannot delete or hide reviews.</p>
                          </div>
                        </label>

                        <label className={`staff-perm-checkbox-card ${newStaffPerms.can_manage_promotions ? 'staff-perm-checkbox-card--active' : ''}`}>
                          <input
                            type="checkbox"
                            checked={Boolean(newStaffPerms.can_manage_promotions)}
                            onChange={e => {
                              setNewStaffPerms(prev => ({ ...prev, can_manage_promotions: e.target.checked }))
                            }}
                          />
                          <span className={`staff-perm-tickbox ${newStaffPerms.can_manage_promotions ? 'staff-perm-tickbox--checked' : ''}`} aria-hidden="true">
                            {newStaffPerms.can_manage_promotions && (
                              <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
                                <polyline points="20 6 9 17 4 12" />
                              </svg>
                            )}
                          </span>
                          <div className="staff-perm-card-content">
                            <strong><span className="staff-perm-card-icon">✨</span>Front Page Offers &amp; Schemes</strong>
                            <p>Manage liquid glass promotional banners, video/image slider carousels, and promotional sales.</p>
                          </div>
                        </label>
                      </div>
                    </div>

                    <div className="staff-form-actions">
                      <button
                        type="submit"
                        className="button-primary"
                        disabled={creatingStaffBusy}
                      >
                        {creatingStaffBusy ? 'Sending Invitation…' : '✉️ Send Invitation via Email'}
                      </button>
                      <button
                        type="button"
                        className="button-secondary"
                        onClick={() => setShowCreateStaffForm(false)}
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {/* Staff Directory List */}
              <div className="staff-directory-wrap">
                <div className="staff-directory-header">
                  <div>
                    <h3>Authorized Staff Accounts</h3>
                    <p>Overview of all active and inactive operational accounts ({staffList.length} total):</p>
                  </div>
                  <div className="staff-search-box">
                    <input
                      type="text"
                      value={staffSearch}
                      onChange={e => setStaffSearch(e.target.value)}
                      placeholder="Search by name, email, or role…"
                      className="staff-input-text staff-input-text--search"
                    />
                  </div>
                </div>

                {loadingStaff && (
                  <p style={{ padding: '24px', textAlign: 'center', color: '#888' }}>
                    Loading staff directory…
                  </p>
                )}

                <div className="staff-cards-list">
                  {staffList
                    .filter(staff => {
                      if (!staffSearch.trim()) return true
                      const q = staffSearch.toLowerCase()
                      return (
                        (staff.full_name && staff.full_name.toLowerCase().includes(q)) ||
                        (staff.email && staff.email.toLowerCase().includes(q)) ||
                        (staff.role_title && staff.role_title.toLowerCase().includes(q)) ||
                        (staff.role && staff.role.toLowerCase().includes(q))
                      )
                    })
                    .map(staff => {
                      const isEditing = editingStaffId === staff.id
                      const isSuper = staff.role === 'super_admin'
                      const isSelf = Boolean(
                        (user.id && staff.id === user.id) ||
                        (staff.email && user.email && staff.email.toLowerCase() === user.email.toLowerCase())
                      )
                      const isActive = staff.is_active !== false

                      const displayRole = staff.role === 'super_admin' ? 'Super Administrator'
                        : staff.role === 'admin' ? 'Administrator'
                        : staff.role === 'sales_manager' ? 'Sales Manager'
                        : staff.role === 'operations_manager' ? 'Operations Manager'
                        : (staff.role_title || 'Staff Member')

                      return (
                        <div key={staff.id} className={`staff-member-card ${!isActive ? 'staff-member-card--inactive' : ''}`}>
                          <div className="staff-member-main">
                            <div className="staff-avatar">
                              {staff.full_name ? staff.full_name.charAt(0).toUpperCase() : '👤'}
                            </div>

                            <div className="staff-member-info">
                              <div className="staff-name-row">
                                <h4 className="staff-member-name">{staff.full_name || 'Staff Member'}</h4>
                                {isSelf && (
                                  <span className="staff-badge staff-badge--self">You</span>
                                )}
                                <span className={`staff-badge ${isSuper ? 'staff-badge--super' : 'staff-badge--role'}`}>
                                  {isSuper ? '🛡️ Super Administrator' : displayRole}
                                </span>
                                <span className={`staff-badge ${isActive ? 'staff-badge--active' : 'staff-badge--inactive'}`}>
                                  {isActive ? '✓ Active' : '✕ Inactive'}
                                </span>
                              </div>
                              <div className="staff-meta-row">
                                <span className="staff-member-email">✉️ {staff.email}</span>
                                {staff.role_title && staff.role_title !== displayRole && (
                                  <span className="staff-member-title">💼 {staff.role_title}</span>
                                )}
                                {staff.created_at && (
                                  <span className="staff-member-date">📅 Added {new Date(staff.created_at).toLocaleDateString()}</span>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Inline Edit Panel */}
                          {isEditing ? (
                            <div className="staff-inline-edit-panel">
                              <div className="staff-form-grid">
                                <div className="staff-form-group">
                                  <label className="staff-form-label">Role</label>
                                  <select
                                    className="staff-input-text"
                                    value={editRole}
                                    onChange={e => {
                                      const newRole = e.target.value as 'admin' | 'sales_manager' | 'operations_manager'
                                      setEditRole(newRole)
                                      if (newRole === 'admin') {
                                        setEditPerms({ can_manage_inventory: true, can_manage_orders: true, can_review_kyc: true, can_manage_reviews: true, can_delete_reviews: true, can_manage_promotions: true, can_manage_users: false })
                                      } else if (newRole === 'sales_manager') {
                                        setEditPerms({ can_manage_inventory: false, can_manage_orders: true, can_review_kyc: true, can_manage_reviews: true, can_delete_reviews: false, can_manage_promotions: false, can_manage_users: false })
                                      } else if (newRole === 'operations_manager') {
                                        setEditPerms({ can_manage_inventory: true, can_manage_orders: true, can_review_kyc: false, can_manage_reviews: false, can_delete_reviews: false, can_manage_promotions: false, can_manage_users: false })
                                      }
                                    }}
                                  >
                                    <option value="sales_manager">Sales Manager</option>
                                    <option value="operations_manager">Operations Manager</option>
                                    <option value="admin">Administrator</option>
                                  </select>
                                </div>

                                <div className="staff-form-group">
                                  <label className="staff-form-label">Custom Designation / Role Title</label>
                                  <input
                                    type="text"
                                    value={editRoleTitle}
                                    onChange={e => setEditRoleTitle(e.target.value)}
                                    className="staff-input-text"
                                  />
                                </div>

                                <div className="staff-form-group">
                                  <label className="staff-form-label">Account Status</label>
                                  <select
                                    className="staff-input-text"
                                    value={editIsActive ? 'active' : 'inactive'}
                                    onChange={e => setEditIsActive(e.target.value === 'active')}
                                  >
                                    <option value="active">Active</option>
                                    <option value="inactive">Inactive</option>
                                  </select>
                                </div>
                              </div>

                              <div className="staff-inline-perms-select">
                                <label className="staff-form-label">Update Module Permissions:</label>
                                <div className="staff-inline-perms-grid">
                                  <label className={`staff-inline-checkbox ${editPerms.can_manage_inventory ? 'staff-inline-checkbox--active' : ''}`}>
                                    <input
                                      type="checkbox"
                                      checked={Boolean(editPerms.can_manage_inventory)}
                                      onChange={e => setEditPerms(p => ({ ...p, can_manage_inventory: e.target.checked }))}
                                    />
                                    <span className={`staff-perm-tickbox ${editPerms.can_manage_inventory ? 'staff-perm-tickbox--checked' : ''}`} aria-hidden="true">
                                      {editPerms.can_manage_inventory && (
                                        <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
                                          <polyline points="20 6 9 17 4 12" />
                                        </svg>
                                      )}
                                    </span>
                                    <span>💎 Diamond Inventory &amp; Pricing</span>
                                  </label>
                                  <label className={`staff-inline-checkbox ${editPerms.can_manage_orders ? 'staff-inline-checkbox--active' : ''}`}>
                                    <input
                                      type="checkbox"
                                      checked={Boolean(editPerms.can_manage_orders)}
                                      onChange={e => setEditPerms(p => ({ ...p, can_manage_orders: e.target.checked }))}
                                    />
                                    <span className={`staff-perm-tickbox ${editPerms.can_manage_orders ? 'staff-perm-tickbox--checked' : ''}`} aria-hidden="true">
                                      {editPerms.can_manage_orders && (
                                        <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
                                          <polyline points="20 6 9 17 4 12" />
                                        </svg>
                                      )}
                                    </span>
                                    <span>📦 Orders from Website &amp; Quote Approvals</span>
                                  </label>
                                  <label className={`staff-inline-checkbox ${editPerms.can_review_kyc ? 'staff-inline-checkbox--active' : ''}`}>
                                    <input
                                      type="checkbox"
                                      checked={Boolean(editPerms.can_review_kyc)}
                                      onChange={e => setEditPerms(p => ({ ...p, can_review_kyc: e.target.checked }))}
                                    />
                                    <span className={`staff-perm-tickbox ${editPerms.can_review_kyc ? 'staff-perm-tickbox--checked' : ''}`} aria-hidden="true">
                                      {editPerms.can_review_kyc && (
                                        <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
                                          <polyline points="20 6 9 17 4 12" />
                                        </svg>
                                      )}
                                    </span>
                                    <span>🏢 Dealer KYC Approvals</span>
                                  </label>
                                  <label className={`staff-inline-checkbox ${editPerms.can_manage_reviews && editPerms.can_delete_reviews ? 'staff-inline-checkbox--active' : ''}`}>
                                    <input
                                      type="checkbox"
                                      checked={Boolean(editPerms.can_manage_reviews && editPerms.can_delete_reviews)}
                                      onChange={() => {
                                        const active = Boolean(editPerms.can_manage_reviews && editPerms.can_delete_reviews)
                                        if (active) {
                                          setEditPerms(p => ({ ...p, can_manage_reviews: false, can_delete_reviews: false }))
                                        } else {
                                          setEditPerms(p => ({ ...p, can_manage_reviews: true, can_delete_reviews: true }))
                                        }
                                      }}
                                    />
                                    <span className={`staff-perm-tickbox ${editPerms.can_manage_reviews && editPerms.can_delete_reviews ? 'staff-perm-tickbox--checked' : ''}`} aria-hidden="true">
                                      {Boolean(editPerms.can_manage_reviews && editPerms.can_delete_reviews) && (
                                        <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
                                          <polyline points="20 6 9 17 4 12" />
                                        </svg>
                                      )}
                                    </span>
                                    <span>🛡️ Reviews: Reply &amp; Delete (Full)</span>
                                  </label>
                                  <label className={`staff-inline-checkbox ${editPerms.can_manage_reviews && !editPerms.can_delete_reviews ? 'staff-inline-checkbox--active' : ''}`}>
                                    <input
                                      type="checkbox"
                                      checked={Boolean(editPerms.can_manage_reviews && !editPerms.can_delete_reviews)}
                                      onChange={() => {
                                        const active = Boolean(editPerms.can_manage_reviews && !editPerms.can_delete_reviews)
                                        if (active) {
                                          setEditPerms(p => ({ ...p, can_manage_reviews: false, can_delete_reviews: false }))
                                        } else {
                                          setEditPerms(p => ({ ...p, can_manage_reviews: true, can_delete_reviews: false }))
                                        }
                                      }}
                                    />
                                    <span className={`staff-perm-tickbox ${editPerms.can_manage_reviews && !editPerms.can_delete_reviews ? 'staff-perm-tickbox--checked' : ''}`} aria-hidden="true">
                                      {Boolean(editPerms.can_manage_reviews && !editPerms.can_delete_reviews) && (
                                        <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
                                          <polyline points="20 6 9 17 4 12" />
                                        </svg>
                                      )}
                                    </span>
                                    <span>💬 Reviews: Reply Only</span>
                                  </label>
                                  <label className={`staff-inline-checkbox ${editPerms.can_manage_promotions ? 'staff-inline-checkbox--active' : ''}`}>
                                    <input
                                      type="checkbox"
                                      checked={Boolean(editPerms.can_manage_promotions)}
                                      onChange={e => setEditPerms(p => ({ ...p, can_manage_promotions: e.target.checked }))}
                                    />
                                    <span className={`staff-perm-tickbox ${editPerms.can_manage_promotions ? 'staff-perm-tickbox--checked' : ''}`} aria-hidden="true">
                                      {editPerms.can_manage_promotions && (
                                        <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
                                          <polyline points="20 6 9 17 4 12" />
                                        </svg>
                                      )}
                                    </span>
                                    <span>✨ Front Page Offers</span>
                                  </label>
                                </div>
                              </div>

                              <div className="staff-inline-edit-actions">
                                <button
                                  type="button"
                                  className="button-primary"
                                  disabled={savingEditBusy}
                                  onClick={() => handleSaveEditStaff(staff.id)}
                                >
                                  {savingEditBusy ? 'Saving Changes…' : '✓ Save Changes'}
                                </button>
                                <button
                                  type="button"
                                  className="button-secondary"
                                  onClick={() => setEditingStaffId(null)}
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          ) : (
                            /* Granted Permissions Pills */
                            <div className="staff-granted-perms-row">
                              <span className="staff-granted-label">Granted Permissions:</span>
                              <div className="staff-perms-pills">
                                {isSuper ? (
                                  <span className="staff-perm-pill staff-perm-pill--admin">🛡️ Full System Super Admin Access</span>
                                ) : (
                                  <>
                                    {staff.permissions?.can_manage_inventory && (
                                      <span className="staff-perm-pill">💎 Diamond Inventory</span>
                                    )}
                                    {staff.permissions?.can_manage_orders && (
                                      <span className="staff-perm-pill">📦 Orders from Website &amp; Quotes</span>
                                    )}
                                    {staff.permissions?.can_review_kyc && (
                                      <span className="staff-perm-pill">🏢 Dealer KYC</span>
                                    )}
                                    {staff.permissions?.can_manage_reviews && (
                                      staff.permissions?.can_delete_reviews ? (
                                        <span className="staff-perm-pill">🛡️ Reviews (Reply &amp; Delete)</span>
                                      ) : (
                                        <span className="staff-perm-pill">💬 Reviews (Reply Only)</span>
                                      )
                                    )}
                                    {staff.permissions?.can_manage_promotions && (
                                      <span className="staff-perm-pill">✨ Offers &amp; Schemes</span>
                                    )}
                                    {!staff.permissions?.can_manage_inventory &&
                                     !staff.permissions?.can_manage_orders &&
                                     !staff.permissions?.can_review_kyc &&
                                     !staff.permissions?.can_manage_reviews &&
                                     !staff.permissions?.can_manage_promotions && (
                                      <span className="staff-perm-pill staff-perm-pill--empty">None assigned</span>
                                    )}
                                  </>
                                )}
                              </div>
                            </div>
                          )}

                          <div className="staff-card-actions">
                            {!isEditing && (
                              <button
                                type="button"
                                className="button-secondary"
                                disabled={isSelf || isSuper}
                                title={isSelf ? 'You cannot edit your own permissions or role' : isSuper ? 'Super admin permissions are managed via database' : undefined}
                                onClick={() => handleStartEditStaff(staff)}
                              >
                                ✏️ Edit Access &amp; Role
                              </button>
                            )}

                            {!isSuper && (
                              <button
                                type="button"
                                className={isActive ? 'admin-btn-delete-review' : 'button-secondary'}
                                disabled={isSelf}
                                title={isSelf ? 'You cannot deactivate your own account' : undefined}
                                onClick={() => handleToggleStaffActive(staff)}
                              >
                                {isActive ? '🚫 Deactivate Account' : '✓ Activate Account'}
                              </button>
                            )}
                          </div>
                        </div>
                      )
                    })}
                </div>
              </div>
            </div>
          )}

          {/* ── Footer Actions ── */}
          <div className="account-footer-actions">
            <a href="#home" className="button-primary">Return to Shop</a>
            <button
              type="button"
              className="auth-signout-btn"
              onClick={() => {
                localStorage.removeItem('hmd_access_token')
                localStorage.removeItem('hmd_refresh_token')
                localStorage.removeItem('hmd_user')
                localStorage.removeItem('hmd_cart')
                localStorage.removeItem('hmd_active_tab')
                sessionStorage.removeItem('hmd_guest_cart_active')
                updateUserSession(null)
                setCart([])
                window.dispatchEvent(new Event('storage'))
                setStatus({ text: '', kind: 'info' })
                window.location.hash = '#home'
              }}
            >
              Sign Out
            </button>
          </div>
        </section>
      </main>
    )
  }

  // ── Forgot Password View ──────────────────────────────────────────────────
  if (isForgotPassword) {
    return (
      <main className="auth-page">
        <header className="auth-header">
          <a href="#home">
            <img src="/heyman-diamond-logo.png" alt="Hey Man Diamond LLC" />
          </a>
          <a href="#home">← Back to website</a>
        </header>

        <section className="auth-card">
          <span className="auth-eyebrow">HEY MAN DIAMOND LLC · SECURE ACCOUNT ASSISTANCE</span>
          <h1>Reset Your Password</h1>
          <p>
            Enter the email address registered with your Hey Man Diamond account.
            We will send you a secure link to reset your password.
          </p>

          {forgotSubmitted ? (
            <div className="auth-recovery-success">
              <div className="auth-status auth-status--success" role="status">
                {status.text || 'A password reset link has been dispatched.'}
              </div>
              <p style={{ marginTop: '16px', color: '#555', fontSize: '14px', lineHeight: '1.5' }}>
                Please check your inbox (and spam folder) for the reset link and follow the instructions to choose a new password.
              </p>
              <div style={{ marginTop: '24px' }}>
                <a
                  href="#signin"
                  className="button-primary"
                  style={{ display: 'inline-block', width: '100%', textAlign: 'center', boxSizing: 'border-box' }}
                >
                  Return to Sign In
                </a>
              </div>
            </div>
          ) : (
            <form onSubmit={handleForgotPasswordSubmit} noValidate>
              <label>
                Email address
                <input
                  type="email"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  autoComplete="email"
                  required
                  maxLength={254}
                  placeholder="you@example.com"
                />
              </label>

              <button type="submit" disabled={busy}>
                {busy ? 'Sending Reset Link…' : 'Send Password Reset Link'}
              </button>

              {status.text && (
                <p className={statusClass} role="status" aria-live="polite">
                  {status.text}
                </p>
              )}

              <p className="auth-switch" style={{ marginTop: '20px' }}>
                Remember your password? <a href="#signin">Back to Sign In</a>
              </p>
            </form>
          )}

          <p className="auth-footnote">
            For security, password reset links expire after a short period. If you do not receive an email, check your spam folder or verify your registered email address.
          </p>
        </section>
      </main>
    )
  }

  // ── Reset Password View ───────────────────────────────────────────────────
  if (isResetPassword) {
    return (
      <main className="auth-page">
        <header className="auth-header">
          <a href="#home">
            <img src="/heyman-diamond-logo.png" alt="Hey Man Diamond LLC" />
          </a>
          <a href="#home">← Back to website</a>
        </header>

        <section className="auth-card">
          <span className="auth-eyebrow">HEY MAN DIAMOND LLC · SET NEW PASSWORD</span>
          <h1>Create New Password</h1>
          <p>
            Please enter your new secure password below (at least 8 characters with uppercase, lowercase, and numbers).
          </p>

          {resetSubmitted ? (
            <div className="auth-recovery-success">
              <div className="auth-status auth-status--success" role="status">
                {status.text || 'Your password has been successfully updated.'}
              </div>
              <div style={{ marginTop: '24px' }}>
                <a
                  href="#signin"
                  className="button-primary"
                  style={{ display: 'inline-block', width: '100%', textAlign: 'center', boxSizing: 'border-box' }}
                >
                  Sign In With New Password
                </a>
              </div>
            </div>
          ) : (
            <form onSubmit={handleResetPasswordSubmit} noValidate>
              <div className="auth-field-group">
                <label htmlFor="reset-new-password">
                  New Password <span style={{ fontWeight: 400, opacity: 0.7 }}>(min. 8 characters)</span>
                </label>
                <div style={{ position: 'relative' }}>
                  <input
                    id="reset-new-password"
                    type={showNewPassword ? 'text' : 'password'}
                    value={newPassword}
                    onChange={e => setNewPassword(e.target.value)}
                    autoComplete="new-password"
                    minLength={8}
                    required
                    maxLength={128}
                    placeholder="••••••••••"
                    style={{ paddingRight: '48px' }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword(v => !v)}
                    aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                    style={{
                      position: 'absolute',
                      right: '12px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      border: 'none',
                      background: 'none',
                      cursor: 'pointer',
                      fontSize: '13px',
                      color: '#77746b',
                      padding: '4px',
                    }}
                  >
                    {showNewPassword ? '🙈' : '👁'}
                  </button>
                </div>
              </div>

              <div className="auth-field-group">
                <label htmlFor="reset-confirm-password">
                  Confirm New Password
                </label>
                <div style={{ position: 'relative' }}>
                  <input
                    id="reset-confirm-password"
                    type={showConfirmPassword ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={e => setConfirmPassword(e.target.value)}
                    autoComplete="new-password"
                    minLength={8}
                    required
                    maxLength={128}
                    placeholder="••••••••••"
                    style={{ paddingRight: '48px' }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword(v => !v)}
                    aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                    style={{
                      position: 'absolute',
                      right: '12px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      border: 'none',
                      background: 'none',
                      cursor: 'pointer',
                      fontSize: '13px',
                      color: '#77746b',
                      padding: '4px',
                    }}
                  >
                    {showConfirmPassword ? '🙈' : '👁'}
                  </button>
                </div>
              </div>

              <button type="submit" disabled={busy}>
                {busy ? 'Updating Password…' : 'Update Password'}
              </button>

              {status.text && (
                <p className={statusClass} role="status" aria-live="polite">
                  {status.text}
                </p>
              )}

              <p className="auth-switch" style={{ marginTop: '20px' }}>
                <a href="#signin">Back to Sign In</a>
              </p>
            </form>
          )}

          <p className="auth-footnote">
            Passwords must contain uppercase, lowercase, and numeric characters to ensure strict account protection.
          </p>
        </section>
      </main>
    )
  }

  // ── Standard Sign In / Sign Up Form View ─────────────────────────────────
  const isAdminLogin = mode === 'admin'
  return (
    <main className="auth-page">
      <header className="auth-header">
        <a href="#home">
          <img src="/heyman-diamond-logo.png" alt="Hey Man Diamond LLC" />
        </a>
        <a href="#home">← Back to website</a>
      </header>

      <section className="auth-card">
        <span className="auth-eyebrow">
          {isAdminLogin
            ? 'HEY MAN DIAMOND LLC · STAFF & ADMINISTRATOR ACCESS'
            : 'HEY MAN DIAMOND LLC · SECURE ACCOUNT'}
        </span>
        <h1>
          {isAdminLogin
            ? 'Staff & Administrator Sign In'
            : signup
            ? (dealer ? 'Dealer account request' : 'Create your account')
            : 'Welcome back'}
        </h1>
        <p>
          {isAdminLogin
            ? 'Sign in with your authorized company credentials to access diamond inventory and administrative controls.'
            : signup
            ? (dealer
              ? 'Create your dealer account with basic business details. Access will be activated after admin approval.'
              : 'Create an account to make your diamond experience more personal.')
            : 'Sign in with the email and password you registered with.'}
        </p>

        {cart.length > 0 && !isAdminLogin && (
          <div className="unauth-cart-notice" role="status">
            <span className="unauth-cart-icon" aria-hidden="true">💎</span>
            <div className="unauth-cart-content">
              <strong>You have {cart.reduce((s, i) => s + (i.quantity || 1), 0)} diamond{cart.reduce((s, i) => s + (i.quantity || 1), 0) === 1 ? '' : 's'} saved in your cart (${cartTotal.toLocaleString()}).</strong>
              <p>Sign in or create an account to submit your quote request and secure your diamond selection.</p>
            </div>
          </div>
        )}

        {/* ── Social Login Buttons ── */}
        <div className="social-auth-container">
          <button
            type="button"
            className="social-auth-btn social-auth-google"
            onClick={() => handleSocialLogin('Google')}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
              <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
            </svg>
            <span>{signup ? 'Sign up with Google' : 'Sign in with Google'}</span>
          </button>

          <button
            type="button"
            className="social-auth-btn social-auth-apple"
            onClick={() => handleSocialLogin('Apple')}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M15.97 6.37c.62-.75 1.04-1.8 0.92-2.85-.9.04-1.98.6-2.62 1.35-.57.65-1.07 1.72-.94 2.74 1 .08 2.02-.49 2.64-1.24z" />
            </svg>
            <span>{signup ? 'Sign up with Apple' : 'Sign in with Apple'}</span>
          </button>
        </div>

        <div className="auth-divider">
          <span>or continue with email</span>
        </div>

        <form onSubmit={submit} noValidate>
          {signup && (
            <>
              <label>
                Full name
                <input
                  value={fullName}
                  onChange={e => setFullName(e.target.value)}
                  autoComplete="name"
                  required
                  maxLength={120}
                  placeholder="Your full name"
                />
              </label>
              <label>
                Address
                <input
                  value={address}
                  onChange={e => setAddress(e.target.value)}
                  autoComplete="street-address"
                  required
                  maxLength={500}
                  placeholder="Your shipping / billing address"
                />
              </label>
              <label>
                Mobile number
                <input
                  value={phone}
                  onChange={e => setPhone(e.target.value)}
                  type="tel"
                  autoComplete="tel"
                  required
                  maxLength={40}
                  placeholder="+1 (555) 000-0000"
                />
              </label>
              <label>
                Gender
                <select value={gender} onChange={e => setGender(e.target.value)}>
                  <option value="prefer_not_to_say">Prefer not to say</option>
                  <option value="female">Female</option>
                  <option value="male">Male</option>
                  <option value="non_binary">Non-binary</option>
                </select>
              </label>
              {dealer && (
                <label>
                  Company name
                  <input
                    value={companyName}
                    onChange={e => setCompanyName(e.target.value)}
                    autoComplete="organization"
                    required
                    maxLength={160}
                    placeholder="Your registered business name"
                  />
                </label>
              )}
            </>
          )}

          <label>
            Email address
            <input
              type="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              autoComplete="email"
              required
              maxLength={254}
              placeholder="you@example.com"
            />
          </label>

          <div className="auth-field-group">
            <label htmlFor="auth-main-password">
              Password {signup && <span style={{ fontWeight: 400, opacity: 0.7 }}>(min. 8 characters)</span>}
            </label>
            <div style={{ position: 'relative' }}>
              <input
                id="auth-main-password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={e => setPassword(e.target.value)}
                autoComplete={signup ? 'new-password' : 'current-password'}
                minLength={8}
                required
                maxLength={128}
                placeholder="••••••••••"
                style={{ paddingRight: '48px' }}
              />
              <button
                type="button"
                onClick={() => setShowPassword(v => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                style={{
                  position: 'absolute',
                  right: '12px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  border: 'none',
                  background: 'none',
                  cursor: 'pointer',
                  fontSize: '13px',
                  color: '#77746b',
                  padding: '4px',
                }}
              >
                {showPassword ? '🙈' : '👁'}
              </button>
            </div>
          </div>

          {!signup && !isAdminLogin && (
            <div className="auth-forgot-row">
              <a href="#forgot-password" className="auth-forgot-link">
                Forgot password?
              </a>
            </div>
          )}

          {recaptchaSiteKey && (
            <div className="recaptcha-wrapper">
              <div ref={recaptchaContainerRef} />
            </div>
          )}

          <button type="submit" disabled={busy}>
            {busy ? 'Please wait…' : signup ? 'Create account' : 'Sign in'}
          </button>
        </form>

        {status.text && (
          <p className={statusClass} role="status" aria-live="polite">
            {status.text}
          </p>
        )}

        {needsSignupPrompt && (
          <div style={{ marginTop: '12px', textAlign: 'center' }}>
            <button
              type="button"
              className="btn-primary"
              style={{
                width: '100%',
                padding: '12px 20px',
                backgroundColor: 'var(--color-navy, #0f1f1a)',
                color: '#ffffff',
                border: 'none',
                borderRadius: '6px',
                fontWeight: 600,
                cursor: 'pointer',
                fontSize: '0.95rem',
              }}
              onClick={() => {
                setNeedsSignupPrompt(false)
                setNeedsSigninPrompt(false)
                setStatus({ text: '', kind: 'info' })
                window.location.hash = '#signup-customer'
              }}
            >
              Sign Up for an Account →
            </button>
          </div>
        )}

        {needsSigninPrompt && (
          <div style={{ marginTop: '12px', textAlign: 'center' }}>
            <button
              type="button"
              className="btn-primary"
              style={{
                width: '100%',
                padding: '12px 20px',
                backgroundColor: 'var(--color-navy, #0f1f1a)',
                color: '#ffffff',
                border: 'none',
                borderRadius: '6px',
                fontWeight: 600,
                cursor: 'pointer',
                fontSize: '0.95rem',
              }}
              onClick={() => {
                setNeedsSigninPrompt(false)
                setNeedsSignupPrompt(false)
                setStatus({ text: '', kind: 'info' })
                window.location.hash = '#signin'
              }}
            >
              Sign In to Your Account →
            </button>
          </div>
        )}

        {canResend && (
          <button
            type="button"
            className="auth-resend"
            onClick={resendConfirmation}
            disabled={resendBusy || !email.trim()}
          >
            {resendBusy ? 'Requesting…' : 'Resend confirmation email'}
          </button>
        )}

        {signup
          ? <p className="auth-switch">Already registered? <a href="#signin">Sign in</a></p>
          : <p className="auth-switch">New here? <a href="#signup-customer">Customer signup</a> · <a href="#signup-dealer">Dealer signup</a></p>
        }

        <p className="auth-footnote">
          Passwords are securely handled by Supabase authentication. Dealer accounts remain
          restricted until an administrator approves the application.
        </p>
      </section>
    </main>
  )
}
