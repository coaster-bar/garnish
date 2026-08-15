export function formatPhone(phone: string): string {
  const d = phone.replace(/\D/g, '')
  if (d.length !== 10) return phone
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`
}
