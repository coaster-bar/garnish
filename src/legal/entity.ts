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
  legalName: 'Coaster Labs LLC',
  // A monitored inbox for privacy and support requests.
  contactEmail: 'me@ilyamakovoz.com',
  // Postal address for notices. Can be a registered agent's. Optional: when
  // empty, a line holding only this token is dropped rather than marked TBD.
  mailingAddress: '',
  // The date these versions take effect, e.g. "January 5, 2027".
  effectiveDate: 'December 11, 2026',
} as const

export type LegalEntityKey = keyof typeof LEGAL_ENTITY

const LABELS: Record<LegalEntityKey, string> = {
  legalName: 'LEGAL NAME',
  contactEmail: 'CONTACT EMAIL',
  mailingAddress: 'MAILING ADDRESS',
  effectiveDate: 'EFFECTIVE DATE',
}

/** Replace {{legalName}}-style tokens; missing values become loud markers. */
const OPTIONAL: ReadonlySet<LegalEntityKey> = new Set(['mailingAddress'])

export function fillEntity(source: string): string {
  const withoutEmptyOptional = source
    .split('\n')
    .filter((line) => {
      const only = line.trim().match(/^\{\{(\w+)\}\}$/)
      return !(only && OPTIONAL.has(only[1] as LegalEntityKey) && !LEGAL_ENTITY[only[1] as LegalEntityKey])
    })
    .join('\n')
  return withoutEmptyOptional.replace(/\{\{(\w+)\}\}/g, (match, key: string) => {
    if (!(key in LEGAL_ENTITY)) return match
    const value = LEGAL_ENTITY[key as LegalEntityKey]
    return value || `[${LABELS[key as LegalEntityKey]} — TBD]`
  })
}

export const LEGAL_ENTITY_COMPLETE = (Object.keys(LEGAL_ENTITY) as LegalEntityKey[]).every(
  (k) => OPTIONAL.has(k) || Boolean(LEGAL_ENTITY[k]),
)
