import type { ReactNode } from 'react'
import type { RoleFamily } from '@/lib/engine/classify'

type NamedFamily = Exclude<RoleFamily, 'other'>

const WASH = '#FFF1E8'
const INK = '#111111'
const ORANGE = '#FF4500'
const CREAM = '#FFF7ED'
const SHADE = '#2A2A2A'
const TINT = '#FF6A33'

function Spot({ children }: { children: ReactNode }) {
  return (
    <svg width={48} height={48} viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <rect width="48" height="48" rx="14" fill={WASH} />
      {children}
    </svg>
  )
}

function Engineering() {
  return (
    <Spot>
      <rect x="8" y="11" width="32" height="26" rx="6" fill={INK} />
      <rect x="8" y="11" width="32" height="8" rx="6" fill={ORANGE} />
      <rect x="8" y="15" width="32" height="4" fill={ORANGE} />
      <circle cx="13.2" cy="15" r="1.3" fill={CREAM} />
      <circle cx="17.2" cy="15" r="1.3" fill={CREAM} opacity="0.55" />
      <rect x="13" y="23" width="14" height="2.2" rx="1" fill={TINT} />
      <rect x="13" y="28" width="20" height="2.2" rx="1" fill={CREAM} opacity="0.7" />
      <rect x="13" y="33" width="10" height="2.2" rx="1" fill={CREAM} opacity="0.35" />
    </Spot>
  )
}

function Data() {
  return (
    <Spot>
      <rect x="10" y="10" width="28" height="28" rx="7" fill={INK} />
      <rect x="14.5" y="24" width="5" height="8" rx="1.5" fill={CREAM} />
      <rect x="21.5" y="16" width="5" height="16" rx="1.5" fill={ORANGE} />
      <rect x="28.5" y="20" width="5" height="12" rx="1.5" fill={CREAM} opacity="0.7" />
    </Spot>
  )
}

function MlAi() {
  return (
    <Spot>
      <rect x="10" y="10" width="28" height="28" rx="8" fill={INK} />
      <circle cx="18" cy="18" r="2.2" fill={CREAM} />
      <circle cx="30" cy="18" r="2.2" fill={CREAM} />
      <circle cx="18" cy="30" r="2.2" fill={CREAM} />
      <circle cx="30" cy="30" r="2.2" fill={CREAM} />
      <path d="M18 18h12M18 18v12M30 18v12M18 30h12" stroke={SHADE} strokeWidth="2" />
      <circle cx="24" cy="24" r="4.2" fill={ORANGE} />
      <circle cx="24" cy="24" r="1.7" fill={CREAM} />
    </Spot>
  )
}

function Infrastructure() {
  return (
    <Spot>
      <rect x="10" y="11" width="28" height="8" rx="3" fill={INK} />
      <rect x="10" y="20" width="28" height="8" rx="3" fill={ORANGE} />
      <rect x="10" y="29" width="28" height="8" rx="3" fill={INK} />
      <circle cx="15" cy="15" r="1.4" fill={TINT} />
      <circle cx="15" cy="24" r="1.4" fill={CREAM} />
      <circle cx="15" cy="33" r="1.4" fill={TINT} />
      <rect x="20" y="14" width="12" height="2" rx="1" fill={SHADE} />
      <rect x="20" y="23" width="12" height="2" rx="1" fill={CREAM} opacity="0.45" />
      <rect x="20" y="32" width="12" height="2" rx="1" fill={SHADE} />
    </Spot>
  )
}

function Security() {
  return (
    <Spot>
      <path
        d="M24 8.5 36 14.2v10.2c0 8.2-6.4 13.6-12 15.6-5.6-2-12-7.4-12-15.6V14.2L24 8.5Z"
        fill={INK}
      />
      <path
        d="M24 13.2 32.2 17v6.6c0 5.4-4.2 9.2-8.2 10.7-4-1.5-8.2-5.3-8.2-10.7V17L24 13.2Z"
        fill={ORANGE}
      />
      <path d="m20.4 24.2 2.6 2.6 5.2-5.6" stroke={CREAM} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </Spot>
  )
}

function Product() {
  return (
    <Spot>
      <rect x="9" y="18" width="24" height="16" rx="4" fill={INK} />
      <rect x="12" y="14" width="24" height="16" rx="4" fill={SHADE} />
      <rect x="15" y="10" width="24" height="16" rx="4" fill={ORANGE} />
      <rect x="20" y="16" width="14" height="2.2" rx="1" fill={CREAM} />
      <rect x="20" y="20.5" width="9" height="2.2" rx="1" fill={CREAM} opacity="0.5" />
    </Spot>
  )
}

function Design() {
  return (
    <Spot>
      <circle cx="18" cy="28" r="10" fill={INK} />
      <circle cx="30" cy="22" r="9" fill={ORANGE} />
      <circle cx="24" cy="16" r="7" fill={SHADE} />
      <path
        d="M24 9.5c1.4 0 2.4.7 3.1 1.6L24.8 14c-.3-.4-.7-.7-1.3-.7-1 0-1.7.8-1.7 1.8 0 .4.1.7.4 1L19.4 19 19 14.2C19 11.4 21.2 9.5 24 9.5Z"
        fill={TINT}
      />
    </Spot>
  )
}

function Sales() {
  return (
    <Spot>
      <rect x="10" y="10" width="28" height="28" rx="7" fill={INK} />
      <path d="M14 30.5 20 24l5 4 9-12v14.5H14Z" fill={ORANGE} />
      <path d="M14 30.5 20 24l5 4 9-12" stroke={TINT} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="34" cy="16" r="2.2" fill={CREAM} />
    </Spot>
  )
}

function Marketing() {
  return (
    <Spot>
      <path d="M11 19h7l13-8v26L18 29h-7a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2Z" fill={INK} />
      <rect x="8" y="21" width="6" height="6.5" rx="2" fill={ORANGE} />
      <circle cx="36" cy="18.5" r="2.1" fill={TINT} />
      <circle cx="40" cy="24" r="2.7" fill={ORANGE} />
      <circle cx="36" cy="29.5" r="2.1" fill={TINT} />
    </Spot>
  )
}

function Customer() {
  return (
    <Spot>
      <path d="M11 24a13 13 0 0 1 26 0h-4.2a8.8 8.8 0 0 0-17.6 0H11Z" fill={INK} />
      <rect x="8" y="22" width="8" height="11" rx="4" fill={ORANGE} />
      <rect x="32" y="22" width="8" height="11" rx="4" fill={ORANGE} />
      <path d="M16 33c1.5 5 6 7.5 8.5 7.5" stroke={INK} strokeWidth="2.6" strokeLinecap="round" />
      <circle cx="25.5" cy="40.2" r="1.8" fill={TINT} />
    </Spot>
  )
}

function Operations() {
  return (
    <Spot>
      <circle cx="20" cy="21" r="8" fill={INK} />
      <rect x="17.6" y="9.5" width="4.8" height="23" rx="1.2" fill={INK} />
      <rect x="8.5" y="18.6" width="23" height="4.8" rx="1.2" fill={INK} />
      <circle cx="20" cy="21" r="3.2" fill={WASH} />
      <circle cx="31" cy="30" r="6.2" fill={ORANGE} />
      <rect x="29.2" y="21.4" width="3.6" height="17.2" rx="1" fill={ORANGE} />
      <rect x="22.4" y="28.2" width="17.2" height="3.6" rx="1" fill={ORANGE} />
      <circle cx="31" cy="30" r="2.4" fill={WASH} />
    </Spot>
  )
}

function People() {
  return (
    <Spot>
      <circle cx="18" cy="16.5" r="5.6" fill={INK} />
      <path d="M8 37c0-6.8 4.4-11 10-11s10 4.2 10 11H8Z" fill={INK} />
      <circle cx="30.5" cy="16.5" r="5.6" fill={ORANGE} />
      <path d="M21 37c0-6.8 4.2-11 9.5-11S40 30.2 40 37H21Z" fill={ORANGE} />
    </Spot>
  )
}

function Finance() {
  return (
    <Spot>
      <ellipse cx="24" cy="33" rx="11" ry="5.2" fill={SHADE} />
      <ellipse cx="24" cy="28.5" rx="11" ry="5.2" fill={INK} />
      <ellipse cx="24" cy="24" rx="11" ry="5.2" fill={TINT} />
      <ellipse cx="24" cy="19.2" rx="11" ry="5.2" fill={ORANGE} />
      <ellipse cx="24" cy="17.4" rx="7" ry="2.1" fill={CREAM} opacity="0.45" />
    </Spot>
  )
}

function Legal() {
  return (
    <Spot>
      <rect x="22.4" y="13" width="3.2" height="20" rx="1.2" fill={INK} />
      <rect x="11" y="15.2" width="26" height="3.2" rx="1.6" fill={INK} />
      <path d="M14 18.4v3.2M34 18.4v3.2" stroke={INK} strokeWidth="2" strokeLinecap="round" />
      <ellipse cx="14" cy="26.5" rx="6.2" ry="4" fill={ORANGE} />
      <ellipse cx="34" cy="26.5" rx="6.2" ry="4" fill={ORANGE} />
      <ellipse cx="14" cy="25.6" rx="3.4" ry="1.6" fill={CREAM} opacity="0.45" />
      <ellipse cx="34" cy="25.6" rx="3.4" ry="1.6" fill={CREAM} opacity="0.45" />
      <path d="M17.5 36.5h13l-2.2-4.2h-8.6l-2.2 4.2Z" fill={ORANGE} />
    </Spot>
  )
}

function Hardware() {
  return (
    <Spot>
      <rect x="18" y="8" width="3.2" height="5" rx="0.8" fill={SHADE} />
      <rect x="26.8" y="8" width="3.2" height="5" rx="0.8" fill={SHADE} />
      <rect x="18" y="35" width="3.2" height="5" rx="0.8" fill={SHADE} />
      <rect x="26.8" y="35" width="3.2" height="5" rx="0.8" fill={SHADE} />
      <rect x="8" y="18" width="5" height="3.2" rx="0.8" fill={SHADE} />
      <rect x="8" y="26.8" width="5" height="3.2" rx="0.8" fill={SHADE} />
      <rect x="35" y="18" width="5" height="3.2" rx="0.8" fill={SHADE} />
      <rect x="35" y="26.8" width="5" height="3.2" rx="0.8" fill={SHADE} />
      <rect x="13" y="13" width="22" height="22" rx="4" fill={INK} />
      <rect x="18" y="18" width="12" height="12" rx="2.5" fill={ORANGE} />
      <rect x="21.5" y="21.5" width="5" height="5" rx="1" fill={CREAM} />
    </Spot>
  )
}

function Science() {
  return (
    <Spot>
      <rect x="21" y="8" width="6" height="11" rx="1.5" fill={INK} />
      <circle cx="24" cy="30" r="11" fill={INK} />
      <ellipse cx="24" cy="33.5" rx="8.5" ry="6" fill={ORANGE} />
      <circle cx="20" cy="28" r="1.6" fill={CREAM} />
      <circle cx="26.5" cy="31" r="1.1" fill={CREAM} opacity="0.7" />
    </Spot>
  )
}

function Healthcare() {
  return (
    <Spot>
      <circle cx="24" cy="24" r="13" fill={INK} />
      <rect x="21.2" y="14.5" width="5.6" height="19" rx="1.6" fill={CREAM} />
      <rect x="14.5" y="21.2" width="19" height="5.6" rx="1.6" fill={CREAM} />
      <rect x="21.2" y="14.5" width="5.6" height="7" rx="1.6" fill={ORANGE} />
      <rect x="26.4" y="21.2" width="7.1" height="5.6" rx="1.6" fill={ORANGE} />
    </Spot>
  )
}

function SocialServices() {
  return (
    <Spot>
      <path
        d="M24 37.5C11.5 28.8 9.5 18.6 16 13.4c3.6-2.9 7.2-.8 8 2.8.8-3.6 4.4-5.7 8-2.8 6.5 5.2 4.5 15.4-8 24.1Z"
        fill={INK}
      />
      <path
        d="M24 32.2c-8.2-5.8-9.5-12.6-5.2-16 2.4-1.9 4.8-.5 5.2 1.9.4-2.4 2.8-3.8 5.2-1.9 4.3 3.4 3 10.2-5.2 16Z"
        fill={ORANGE}
      />
    </Spot>
  )
}

function Education() {
  return (
    <Spot>
      <path d="M8 20.5 24 12l16 8.5-16 8.5L8 20.5Z" fill={INK} />
      <path d="M14 24v8.5c0 3.4 20 3.4 20 0V24l-10 5.2L14 24Z" fill={SHADE} />
      <rect x="22.4" y="24.5" width="3.2" height="11" rx="1" fill={ORANGE} />
      <circle cx="26.2" cy="36.2" r="2.4" fill={ORANGE} />
    </Spot>
  )
}

function Logistics() {
  return (
    <Spot>
      <rect x="7" y="20" width="22" height="12" rx="2.5" fill={INK} />
      <rect x="27" y="15.5" width="14" height="16.5" rx="2.5" fill={ORANGE} />
      <rect x="30.5" y="18.5" width="7" height="5.5" rx="1.2" fill={CREAM} />
      <circle cx="15" cy="34.5" r="3.6" fill={SHADE} />
      <circle cx="34" cy="34.5" r="3.6" fill={SHADE} />
      <circle cx="15" cy="34.5" r="1.5" fill={CREAM} />
      <circle cx="34" cy="34.5" r="1.5" fill={CREAM} />
    </Spot>
  )
}

function SkilledTrades() {
  return (
    <Spot>
      <rect x="10" y="20" width="28" height="16" rx="4" fill={INK} />
      <path d="M16 20v-3.2c0-1.6 1.3-2.8 2.8-2.8h10.4c1.5 0 2.8 1.2 2.8 2.8V20" fill={SHADE} />
      <rect x="18" y="16.8" width="12" height="3.2" rx="1.4" fill={ORANGE} />
      <rect x="10" y="26" width="28" height="4" fill={ORANGE} />
      <rect x="21" y="27.1" width="6" height="1.8" rx="0.9" fill={CREAM} />
    </Spot>
  )
}

function RetailHospitality() {
  return (
    <Spot>
      <rect x="10" y="18" width="28" height="20" rx="2.5" fill={INK} />
      <path d="M8 18h32l-3.2-7H11.2L8 18Z" fill={ORANGE} />
      <rect x="14" y="23" width="8" height="7" rx="1.2" fill={CREAM} />
      <rect x="26" y="23" width="8" height="7" rx="1.2" fill={CREAM} />
      <rect x="21" y="30" width="6" height="8" fill={SHADE} />
    </Spot>
  )
}

function Media() {
  return (
    <Spot>
      <rect x="10" y="18" width="28" height="18" rx="3" fill={INK} />
      <path d="M10 12h28l-3.5 6H13.5L10 12Z" fill={ORANGE} />
      <rect x="14" y="24" width="11" height="2.4" rx="1" fill={CREAM} />
      <rect x="14" y="29" width="7" height="2.4" rx="1" fill={CREAM} opacity="0.5" />
      <path d="M30 24.5v9l8-4.5-8-4.5Z" fill={TINT} />
    </Spot>
  )
}

/** Mini illustrated spots — Hunt cream tile, ink + orange objects. */
export const ROLE_FAMILY_ICONS = {
  engineering: Engineering,
  data: Data,
  ml_ai: MlAi,
  infrastructure: Infrastructure,
  security: Security,
  product: Product,
  design: Design,
  sales: Sales,
  marketing: Marketing,
  customer: Customer,
  operations: Operations,
  people: People,
  finance: Finance,
  legal: Legal,
  hardware: Hardware,
  science: Science,
  healthcare: Healthcare,
  social_services: SocialServices,
  education: Education,
  logistics: Logistics,
  skilled_trades: SkilledTrades,
  retail_hospitality: RetailHospitality,
  media: Media,
} satisfies Record<NamedFamily, () => ReactNode>
