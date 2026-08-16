// Age from a date of birth, and what to say when it doesn't pass.
//
// The date input hands back an ISO "YYYY-MM-DD" string. Parsing that with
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
