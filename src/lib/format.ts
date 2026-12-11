import { formatStoredPhone } from './phone'

/** A stored E.164 number for display, e.g. "+1 (203) 321-5503". */
export function formatPhone(phone: string): string {
  return formatStoredPhone(phone)
}
