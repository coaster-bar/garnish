import {
  COUNTRIES,
  changePhoneCountry,
  countryFlag,
  formatPhoneInput,
  getCountry,
  type CountryCode,
  type PhoneValue,
} from '../lib/phone'

// A phone number as one box: the country on the left ("🇺🇸 +1"), the number
// on the right, formatted as it's typed — "+1 (203) 321-5503" at a glance.
//
// The country picker is a real <select> laid invisibly over the flag. On a
// phone that opens the system's own list, which is far easier to scroll with
// a thumb than any menu we'd draw, and it comes with keyboard and screen
// reader support for free.

type Props = {
  value: PhoneValue
  onChange: (value: PhoneValue) => void
  onBlur?: () => void
  id?: string
  invalid?: boolean
  autoFocus?: boolean
}

export function PhoneField({ value, onChange, onBlur, id, invalid, autoFocus }: Props) {
  const country = getCountry(value.country)

  return (
    <div className={`phone-field ${invalid ? 'auth-input-invalid' : ''}`}>
      <span className="phone-country">
        <span className="phone-country-flag" aria-hidden="true">
          {countryFlag(country.code)}
        </span>
        <span className="phone-country-dial">+{country.dial}</span>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
        <select
          aria-label="Country"
          value={value.country}
          onChange={(e) => onChange(changePhoneCountry(value, e.target.value as CountryCode))}
        >
          {COUNTRIES.map((c) => (
            <option key={c.code} value={c.code}>
              {countryFlag(c.code)} {c.name} (+{c.dial})
            </option>
          ))}
        </select>
      </span>
      <input
        id={id}
        type="tel"
        inputMode="tel"
        autoComplete="tel"
        aria-label="Mobile number"
        aria-invalid={invalid || undefined}
        placeholder={country.example}
        value={value.text}
        onChange={(e) => onChange(formatPhoneInput(e.target.value, value))}
        onBlur={onBlur}
        autoFocus={autoFocus}
      />
    </div>
  )
}
