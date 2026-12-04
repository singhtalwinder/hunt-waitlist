import { compactText, foldText } from './lang/text'

export const EMPLOYMENT_TYPES = ['full_time', 'part_time', 'contract', 'internship', 'temporary'] as const
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number]

/** Maps free-text employment types ("Full-time", "FULL_TIME", "Permanent", "正社員") onto our enum. */
export function normalizeEmploymentType(value: string | null | undefined): EmploymentType | null {
  if (!value) return null
  const v = value.toLowerCase().replace(/[^a-z]/g, '')
  if (/intern|werkstudent|apprentice|trainee|placement/.test(v)) return 'internship'
  if (/parttime|teilzeit/.test(v)) return 'part_time'
  if (/contract|freelance|contractor|consultant/.test(v)) return 'contract'
  if (/temp|fixedterm|seasonal|befristet/.test(v)) return 'temporary'
  if (/fulltime|permanent|regular|vollzeit|cdi|employee/.test(v)) return 'full_time'
  const folded = foldText(value)
  const compact = compactText(folded)
  if (/インターン|実習|インターンシップ|인턴|实习|實習生|pasante|becario|estagiario|praktikant|stagiaire|tirocinio|stajyer|стажировк|ฝึกงาน|متدرب/.test(folded) || /インターン|인턴|实习|實習生|ฝึกงาน|متدرب/.test(compact)) return 'internship'
  if (/パート|アルバイト|非常勤|파트타임|시간제|兼职|兼職|tiempo parcial|meio periodo|teilzeit|temps partiel|part time|yari zamanli|ไม่เต็มเวลา|دوام جزئي/.test(folded) || /パート|アルバイト|파트|兼职|兼職|دوامجزئي/.test(compact)) return 'part_time'
  if (/契約社員|業務委託|フリーランス|계약직|프리랜서|合同工|劳务|劳务派遣|contrato|autonomo|freelance|freiberufl|independant|partita iva|contrato tempor|フリーランス/.test(folded) || /契約社員|業務委託|계약직|合同工|フリーランス/.test(compact)) return 'contract'
  if (/派遣|臨時|临时|기간제|파견|临时工|臨時工|befristet|interim|determinada|ชั่วคราว|مؤقت/.test(folded) || /派遣|期間限定|기간제|파견|临时工|臨時工/.test(compact)) return 'temporary'
  if (/正社員|正規|정규직|全职|全職|tempo integral|tiempo completo|vollzeit|temps plein|tempo indeterminato|kadrolu|พนักงานประจำ|دوام كامل/.test(folded) || /正社員|정규직|全职|全職|دوامكامل/.test(compact)) return 'full_time'
  return null
}
