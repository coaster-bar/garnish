// Age from a date of birth, and what to say when it doesn't pass.
//
// The API takes an ISO "YYYY-MM-DD" string. Parsing that with
// `new Date(value)` treats it as UTC midnight, which in a US timezone is the
// previous day — so someone born on the 1st reads as the 31st, and anyone
// whose birthday is today reads as a day short. Splitting the string and
// building a local date avoids the whole class of problem, and this is an age
// gate, so being a day wrong is not cosmetic.

export type DobProblem = { message: string } | null

function parseIsoDateLocal(value: string): Date | null {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!match) return null
  const [, y, m, d] = match
  const date = new Date(Number(y), Number(m) - 1, Number(d))
  // Rejects impossible dates that the constructor would silently roll over,
  // e.g. 2001-02-30 becoming March 2nd.
  if (date.getFullYear() !== Number(y) || date.getMonth() !== Number(m) - 1 || date.getDate() !== Number(d)) {
    return null
  }
  return date
}

/** Completed years between `dob` and `on`. */
export function ageOn(dob: string, on: Date = new Date()): number | null {
  const born = parseIsoDateLocal(dob)
  if (!born) return null

  let age = on.getFullYear() - born.getFullYear()
  const monthDelta = on.getMonth() - born.getMonth()
  // Not yet had this year's birthday.
  if (monthDelta < 0 || (monthDelta === 0 && on.getDate() < born.getDate())) age -= 1
  return age
}

/**
 * Why this date of birth isn't acceptable, or null if it is.
 *
 * Kept separate from the age gate itself so the messages can differ: a typo
 * and being under age are different situations and deserve different wording.
 */
export function dobProblem(dob: string, minimumAge: number, on: Date = new Date()): DobProblem {
  if (!dob) return { message: 'Enter your date of birth.' }

  const born = parseIsoDateLocal(dob)
  if (!born) return { message: 'That date doesn’t look right.' }
  if (born > on) return { message: 'That date is in the future.' }

  const age = ageOn(dob, on)!
  if (age > 120) return { message: 'Check the year.' }
  if (age < minimumAge) return { message: `You must be ${minimumAge} or older to order here.` }

  return null
}

// ── Typed date of birth ──────────────────────────────────────────────────────
//
// The checkout takes a birthday as one typed field, MM / DD / YYYY, rather
// than the browser's date picker. A picker opens on today's month, so a
// thirty-year-old pages back through decades to reach their birthday; typing
// eight digits they know by heart is faster for everyone, and on a phone it
// brings up the number pad.

const DOB_SEPARATOR = ' / '

/**
 * Format a date-of-birth field as the patron types, inserting the slashes.
 *
 * Takes the previous value for the same reason formatExpiryInput does: the
 * hard case is deletion. Backspacing "03 / " hands back "03 /", and a
 * formatter that only looks forward puts the separator straight back, so the
 * field looks frozen. While deleting we never add a trailing separator.
 *
 * A leading month digit above 1, or a leading day digit above 3, can only be
 * zero-padded, so "3" becomes "03 / " without waiting for a second digit.
 */
export function formatDobInput(next: string, previous: string): string {
  const deleting = next.length < previous.length
  let digits = next.replace(/\D/g, '')

  // A whole date arriving at once, from autofill or a paste, may be ISO
  // ("1994-03-15") or unpadded ("3/15/1994"). Stripping to digits would
  // scramble either, so put those in MMDDYYYY order first.
  const iso = next.match(/^\s*(\d{4})-(\d{1,2})-(\d{1,2})\s*$/)
  const loose = next.match(/^\s*(\d{1,2})\D+(\d{1,2})\D+(\d{4})\s*$/)
  if (iso) digits = iso[2].padStart(2, '0') + iso[3].padStart(2, '0') + iso[1]
  else if (loose) digits = loose[1].padStart(2, '0') + loose[2].padStart(2, '0') + loose[3]
  else if (!deleting) {
    if (digits.length === 1 && digits >= '2') digits = `0${digits}`
    else if (digits.length === 3 && digits[2] >= '4') digits = `${digits.slice(0, 2)}0${digits[2]}`
  }
  digits = digits.slice(0, 8)

  let out = digits.slice(0, 2)
  if (digits.length > 2 || (digits.length === 2 && !deleting)) out += DOB_SEPARATOR + digits.slice(2, 4)
  if (digits.length > 4 || (digits.length === 4 && !deleting)) out += DOB_SEPARATOR + digits.slice(4)
  return out
}

/**
 * The ISO "YYYY-MM-DD" the API takes, from what the field shows.
 *
 * '' for an empty field and null for a part-typed one, so validation can tell
 * "you haven't entered it" from "you haven't finished it". The ISO string may
 * still be an impossible date (02 / 30); dobProblem() catches that.
 */
export function dobInputToIso(text: string): string | null {
  const digits = text.replace(/\D/g, '')
  if (!digits) return ''
  if (digits.length < 8) return null
  return `${digits.slice(4, 8)}-${digits.slice(0, 2)}-${digits.slice(2, 4)}`
}

/** "03 / 15 / 1994" from "1994-03-15", for filling the field from an ISO date. */
export function isoToDobInput(iso: string): string {
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  return match ? [match[2], match[3], match[1]].join(DOB_SEPARATOR) : ''
}

/**
 * "March 15, 1994", or null if the date isn't real.
 *
 * Read back under the field so a month and day typed the wrong way round
 * (common for anyone used to DD/MM) is caught by the patron, not the bar.
 */
export function formatDobLong(iso: string): string | null {
  const born = parseIsoDateLocal(iso)
  return born
    ? born.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
    : null
}
