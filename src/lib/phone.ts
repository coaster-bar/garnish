// Phone numbers: formatting as the patron types, and reading what they typed
// as an E.164 number the API can text.
//
// Deliberately generous about input. The first version of checkout required
// exactly ten digits, which silently rejected "+1 203 321 5503" and
// "1 (203) 321-5503" — both eleven digits, both what a person or an autofill
// routinely produces. Because the failure only disabled the submit button,
// pressing it did nothing and said nothing, which is indistinguishable from
// the page being broken. So: a country code typed or autofilled into the
// field is understood (and switches the country picker), a leading trunk "0"
// is dropped, and formatting never blocks a keystroke.
//
// Countries are a short, explicit list rather than every country in the
// world. Each one is a place we'll send an SMS code to, which costs money and
// is the target of SMS-pumping fraud, and each needs Twilio's geo
// permissions switched on. Add a country here only once it is enabled there.
//
// Only mobile numbers are accepted: the code and the "your drink is ready"
// message are texts, so a landline is a number we can never reach.

export type CountryCode = 'US' | 'CA' | 'MX' | 'GB' | 'IE' | 'FR' | 'DE' | 'ES' | 'IT' | 'NL' | 'AU'

type Country = {
  code: CountryCode
  name: string
  /** Calling code, without the plus. */
  dial: string
  /** How the national number is grouped; each X is one digit. */
  pattern: string
  /** Shortest valid national number; the longest is the pattern's X count. */
  minDigits: number
  /** Which national numbers are mobiles. */
  mobile: RegExp
  /** A national trunk prefix people type at home ("07700…") but E.164 drops. */
  trunk?: string
  /** Shown as the field's placeholder. */
  example: string
}

// North American numbers: the area code and exchange never start with 0 or 1.
// The NANP doesn't separate mobiles from landlines by number, so that is all
// that can be checked.
const NANP = /^[2-9]\d{2}[2-9]\d{6}$/

export const COUNTRIES: Country[] = [
  { code: 'US', name: 'United States', dial: '1', pattern: '(XXX) XXX-XXXX', minDigits: 10, mobile: NANP, example: '(555) 555-5555' },
  { code: 'CA', name: 'Canada', dial: '1', pattern: '(XXX) XXX-XXXX', minDigits: 10, mobile: NANP, example: '(555) 555-5555' },
  { code: 'MX', name: 'Mexico', dial: '52', pattern: 'XX XXXX XXXX', minDigits: 10, mobile: /^\d{10}$/, example: '55 1234 5678' },
  { code: 'GB', name: 'United Kingdom', dial: '44', pattern: 'XXXX XXXXXX', minDigits: 10, mobile: /^7\d{9}$/, trunk: '0', example: '7700 900123' },
  { code: 'IE', name: 'Ireland', dial: '353', pattern: 'XX XXX XXXX', minDigits: 9, mobile: /^8[3-9]\d{7}$/, trunk: '0', example: '85 123 4567' },
  { code: 'FR', name: 'France', dial: '33', pattern: 'X XX XX XX XX', minDigits: 9, mobile: /^[67]\d{8}$/, trunk: '0', example: '6 12 34 56 78' },
  { code: 'DE', name: 'Germany', dial: '49', pattern: 'XXX XXXXXXXX', minDigits: 10, mobile: /^1[5-7]\d{8,9}$/, trunk: '0', example: '151 23456789' },
  { code: 'ES', name: 'Spain', dial: '34', pattern: 'XXX XX XX XX', minDigits: 9, mobile: /^[67]\d{8}$/, example: '612 34 56 78' },
  { code: 'IT', name: 'Italy', dial: '39', pattern: 'XXX XXX XXXX', minDigits: 9, mobile: /^3\d{8,9}$/, example: '312 345 6789' },
  { code: 'NL', name: 'Netherlands', dial: '31', pattern: 'X XXXXXXXX', minDigits: 9, mobile: /^6\d{8}$/, trunk: '0', example: '6 12345678' },
  { code: 'AU', name: 'Australia', dial: '61', pattern: 'XXX XXX XXX', minDigits: 9, mobile: /^4\d{8}$/, trunk: '0', example: '412 345 678' },
]

export const DEFAULT_COUNTRY: CountryCode = 'US'

export function getCountry(code: CountryCode): Country {
  return COUNTRIES.find((c) => c.code === code)!
}

/** A flag from the two-letter code: regional indicator letters, no images. */
export function countryFlag(code: CountryCode): string {
  return String.fromCodePoint(...[...code].map((ch) => 0x1f1a5 + ch.charCodeAt(0)))
}

/** What the phone field holds: the picked country and the number as shown. */
export type PhoneValue = { country: CountryCode; text: string }

export const EMPTY_PHONE: PhoneValue = { country: DEFAULT_COUNTRY, text: '' }

function maxDigits(country: Country): number {
  return country.pattern.split('X').length - 1
}

/**
 * Group digits into the country's pattern.
 *
 * While typing, the separators after the last digit are added straight away,
 * so the third digit of an area code closes the bracket: "(203) ", not "(203"
 * waiting for a fourth. While deleting they are left off. Otherwise
 * backspacing "(203) " gives "(203)", which still has three digits, gets
 * ") " put back, and the caret never moves.
 */
function applyPattern(digits: string, pattern: string, deleting: boolean): string {
  let out = ''
  let i = 0
  for (const ch of pattern) {
    if (ch === 'X') {
      if (i >= digits.length) break
      out += digits[i++]
    } else {
      if (i >= digits.length && deleting) break
      out += ch
    }
  }
  return out
}

/** The national digits in what was typed, trunk and country code removed. */
function nationalDigits(text: string, country: Country): string {
  let digits = text.replace(/\D/g, '')
  // "1 203 321 5503" typed without the plus. No North American area code
  // starts with 1, so a leading 1 is always the country code. Dropped as soon
  // as it's typed, not once there are eleven digits: the field holds ten, so
  // waiting would cut off the last digit instead.
  if (country.dial === '1' && digits.startsWith('1')) digits = digits.slice(1)
  if (country.trunk && digits.startsWith(country.trunk)) digits = digits.slice(country.trunk.length)
  return digits
}

/** Which listed country a "+…" number belongs to, by its calling code. */
function countryForInternational(digits: string, current: CountryCode): Country | null {
  // US and Canada share +1; keep whichever the patron already picked.
  const currentCountry = getCountry(current)
  if (digits.startsWith(currentCountry.dial)) return currentCountry
  const matches = COUNTRIES.filter((c) => digits.startsWith(c.dial))
  // Longest calling code wins, so +353 isn't read as +35-something.
  return matches.sort((a, b) => b.dial.length - a.dial.length)[0] ?? null
}

/**
 * The field's next value after the patron types, pastes or autofills `raw`.
 *
 * A number starting with "+" carries its own country: autofill on a phone
 * fills "+12035551234", and a visitor may paste "+44 7700 900123". Both are
 * moved into the right country with the code taken off, rather than read as a
 * national number with extra digits.
 */
export function formatPhoneInput(raw: string, previous: PhoneValue): PhoneValue {
  let country = getCountry(previous.country)
  let digits: string
  const deleting = raw.length < previous.text.length

  if (raw.trim().startsWith('+')) {
    const all = raw.replace(/\D/g, '')
    // Just the "+" so far, or a code still being typed: leave it be.
    const found = all.length > 0 ? countryForInternational(all, previous.country) : null
    if (!found || all.length <= found.dial.length) return { country: previous.country, text: raw.trim() }
    country = found
    digits = all.slice(found.dial.length)
  } else {
    digits = nationalDigits(raw, country)
  }

  if (!digits) return { country: country.code, text: '' }
  return { country: country.code, text: applyPattern(digits.slice(0, maxDigits(country)), country.pattern, deleting) }
}

/** The patron picked another country: keep the digits, regroup them. */
export function changePhoneCountry(value: PhoneValue, code: CountryCode): PhoneValue {
  return formatPhoneInput(value.text.replace(/\D/g, ''), { country: code, text: '' })
}

/** E.164 ("+12033215503"), or null if it isn't a mobile number we can text. */
export function phoneToE164(value: PhoneValue): string | null {
  if (value.text.trim().startsWith('+')) return null
  const country = getCountry(value.country)
  const digits = nationalDigits(value.text, country)
  if (digits.length < country.minDigits || digits.length > maxDigits(country)) return null
  if (!country.mobile.test(digits)) return null
  return `+${country.dial}${digits}`
}

/** Why the number can't be used, or null if it can. */
export function phoneProblem(value: PhoneValue): string | null {
  if (phoneToE164(value)) return null
  if (!value.text.trim()) return 'Enter your mobile number.'
  if (value.text.trim().startsWith('+')) return 'We can’t text numbers in that country yet.'
  const country = getCountry(value.country)
  if (country.dial === '1') return 'Enter a 10-digit mobile number.'
  return `That doesn’t look like a ${country.name} mobile number.`
}

/** A stored E.164 number back into the field, e.g. to correct a typo. */
export function phoneFromE164(e164: string, preferred: CountryCode = DEFAULT_COUNTRY): PhoneValue {
  return formatPhoneInput(e164, { country: preferred, text: '' })
}

/**
 * A stored E.164 number for display: "+1 (203) 321-5503", "+44 7700 900123".
 * Anything not in the list is shown as stored rather than guessed at.
 */
export function formatStoredPhone(e164: string): string {
  if (!e164.startsWith('+')) return e164
  const value = phoneFromE164(e164)
  if (value.text.startsWith('+')) return e164
  return `+${getCountry(value.country).dial} ${value.text}`
}
