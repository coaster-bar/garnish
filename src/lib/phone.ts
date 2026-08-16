// US phone parsing, deliberately generous about what it accepts.
//
// The first version of checkout required exactly ten digits, which silently
// rejected "+1 203 321 5503" and "1 (203) 321-5503" — both eleven digits, both
// what a person or an autofill routinely produces. Because the failure only
// disabled the submit button, pressing it did nothing and said nothing, which
// is indistinguishable from the page being broken.

/** Returns E.164 (+1XXXXXXXXXX), or null if it can't be read as a US number. */
export function normalizeUsPhone(input: string): string | null {
  const digits = input.replace(/\D/g, '')

  // Strip a leading country code if present.
  const national = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits

  if (national.length !== 10) return null
  // Area codes and exchange codes never start with 0 or 1.
  if (national[0] === '0' || national[0] === '1') return null
  if (national[3] === '0' || national[3] === '1') return null

  return `+1${national}`
}
