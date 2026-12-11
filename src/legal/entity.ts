/**
 * The facts the legal pages quote. Filled in by hand, once; every page reads
 * them from here so the three documents can't disagree with each other.
 *
 * An empty value renders as a visible "[… — TBD]" marker rather than a blank,
 * so an unfinished page can't pass for a finished one. Don't deploy the pages
 * (PRE-02) until none remain.
 */
export const LEGAL_ENTITY = {
  // Exactly as on the Articles of Organization, e.g. "Coaster Labs LLC".
  legalName: '',
  // A monitored inbox for privacy and support requests.
  contactEmail: '',
  // Postal address for notices. Can be a registered agent's.
  mailingAddress: '',
  // The date these versions take effect, e.g. "January 5, 2027".
  effectiveDate: '',
} as const

export type LegalEntityKey = keyof typeof LEGAL_ENTITY

const LABELS: Record<LegalEntityKey, string> = {
  legalName: 'LEGAL NAME',
  contactEmail: 'CONTACT EMAIL',
  mailingAddress: 'MAILING ADDRESS',
  effectiveDate: 'EFFECTIVE DATE',
}

/** Replace {{legalName}}-style tokens; missing values become loud markers. */
export function fillEntity(source: string): string {
  return source.replace(/\{\{(\w+)\}\}/g, (match, key: string) => {
    if (!(key in LEGAL_ENTITY)) return match
    const value = LEGAL_ENTITY[key as LegalEntityKey]
    return value || `[${LABELS[key as LegalEntityKey]} — TBD]`
  })
}

export const LEGAL_ENTITY_COMPLETE = Object.values(LEGAL_ENTITY).every(Boolean)
