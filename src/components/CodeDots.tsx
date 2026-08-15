export function CodeDots({ length, filled, error }: { length: number; filled: number; error?: boolean }) {
  return (
    <div className={`pin-dots ${error ? 'pin-error' : ''}`}>
      {Array.from({ length }).map((_, i) => (
        <span key={i} className={`pin-dot ${i < filled ? 'filled' : ''}`} />
      ))}
    </div>
  )
}
