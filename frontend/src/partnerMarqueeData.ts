export interface PartnerLogoItem {
  id: string
  name: string
  alt: string
  image: string
}

export const PARTNER_LOGOS: PartnerLogoItem[] = [
  {
    id: 'igi',
    name: 'IGI',
    alt: 'IGI — International Gemological Institute',
    image: '/partners/igi.png',
  },
  {
    id: 'cja',
    name: 'Canadian Jewellers Association',
    alt: 'Canadian Jewellers Association',
    image: '/partners/cja.png',
  },
  {
    id: 'jbt',
    name: 'JBT',
    alt: 'JBT — Jewelers Board of Trade, 24K Peace of Mind',
    image: '/partners/jbt.png',
  },
  {
    id: 'vdb',
    name: 'Virtual Diamond Boutique',
    alt: 'Virtual Diamond Boutique (VDB)',
    image: '/partners/vdb.png',
  },
  {
    id: 'polygon',
    name: 'Polygon',
    alt: 'Polygon — Jewelry Trading Network',
    image: '/partners/polygon.png',
  },
  {
    id: 'gia',
    name: 'GIA',
    alt: 'GIA — Gemological Institute of America',
    image: '/partners/gia.png',
  },
]
