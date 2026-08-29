import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'

/**
 * The code-entry screen: what you're entering, how far in you are, and the
 * keypad. One component rather than three, because the three parts have to
 * agree about layout — on a mounted tablet in landscape the prompt and dots
 * sit beside the pad, and that arrangement is impossible to express when the
 * caller assembles the pieces itself.
 *
 * Sized for the bar tablet first. That screen is at arm's length, is tapped
 * with wet hands, and is the only one of the three surfaces where the keypad
 * is the entire job — the patron's phone gets the same component at phone
 * proportions, which is what the narrow default is.
 */

// null is the hole at bottom-left. The pad is 3x4 with nothing under the 7,
// so the 0 stays centered and backspace lands under the 9 — the corner a
// right thumb reaches without crossing the pad.
const KEYS: (string | null)[] = ['1', '2', '3', '4', '5', '6', '7', '8', '9', null, '0', 'backspace']

// How long a key stays lit after a physical keypress. Long enough to see,
// short enough not to lag someone typing a six-digit code quickly.
const KEY_FLASH_MS = 120

export function PinEntry({
  length,
  filled,
  error,
  onDigit,
  onBackspace,
  lead,
  footer,
  label = 'Enter code',
}: {
  length: number
  filled: number
  /** `true` marks the dots without a message; a string also says what went wrong. */
  error?: boolean | string | null
  onDigit: (digit: string) => void
  onBackspace: () => void
  /** Prompt above the dots — who is logging in, which number was texted. */
  lead?: ReactNode
  /** Escape hatches under the entry: "Not you?", "Resend code". */
  footer?: ReactNode
  label?: string
}) {
  // Which key is lit. Driven by pointer events rather than CSS :active
  // because iOS Safari does not reliably apply :active to a button that has
  // no other touch handling, and body sets -webkit-tap-highlight-color to
  // transparent — so without this a tap on the pad gives no feedback at all.
  const [pressed, setPressed] = useState<string | null>(null)
  const flashTimer = useRef<number | undefined>(undefined)

  function flash(key: string) {
    setPressed(key)
    window.clearTimeout(flashTimer.current)
    flashTimer.current = window.setTimeout(() => setPressed(null), KEY_FLASH_MS)
  }

  useEffect(() => () => window.clearTimeout(flashTimer.current), [])

  // A hardware keyboard is not what the tablet has, but the console screens
  // get opened on a laptop and typing the code there should just work.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const target = e.target as HTMLElement | null
      // Never swallow keys meant for a field — the "wrong number?" editor on
      // the patron screen puts a real text input on the same route.
      if (target) {
        const tag = target.tagName
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) return
      }
      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault()
        flash(e.key)
        onDigit(e.key)
      } else if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault()
        flash('backspace')
        onBackspace()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onDigit, onBackspace])

  const message = typeof error === 'string' ? error : null

  return (
    <div className="pin-entry">
      <div className="pin-entry-lead">
        {lead}
        <div className={`pin-dots ${error ? 'pin-error' : ''}`}>
          {Array.from({ length }).map((_, i) => (
            <span key={i} className={`pin-dot ${i < filled ? 'filled' : ''}`} />
          ))}
        </div>
        {/* Always in the layout, empty or not. A message that appears out of
            nowhere shoves the keypad down under the thumb already moving
            toward it, and the retry is the worst moment to move the target. */}
        <p className="pin-message" role="alert">
          {message}
        </p>
        <span className="visually-hidden" role="status" aria-live="polite">
          {filled} of {length} digits entered
        </span>
      </div>

      <div className="pin-pad" role="group" aria-label={label}>
        {KEYS.map((key, idx) =>
          key === null ? (
            <span key={idx} aria-hidden="true" />
          ) : (
            <button
              key={idx}
              type="button"
              className={`pin-key ${pressed === key ? 'is-pressed' : ''} ${
                key === 'backspace' ? 'pin-key-backspace' : ''
              }`}
              aria-label={key === 'backspace' ? 'Delete' : key}
              onPointerDown={() => setPressed(key)}
              onPointerUp={() => setPressed(null)}
              onPointerCancel={() => setPressed(null)}
              onPointerLeave={() => setPressed(null)}
              onClick={() => (key === 'backspace' ? onBackspace() : onDigit(key))}
            >
              <span aria-hidden="true">{key === 'backspace' ? '⌫' : key}</span>
            </button>
          ),
        )}
      </div>

      {footer && <div className="pin-entry-footer">{footer}</div>}
    </div>
  )
}
