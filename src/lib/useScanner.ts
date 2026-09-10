import { useEffect, useRef } from 'react'

/**
 * Catches a tag ID from the keyboard-wedge RFID reader without anything
 * being focused.
 *
 * The puck is an HID keyboard (spec §6): tapping a chip types the tag ID and
 * presses Enter. The old approach put an always-focused <input> under those
 * keystrokes, which is what ARCHITECTURE.md §137 describes and what works on
 * the Android browser it was written for. It does not work on the iPad the
 * tablet actually is: WebKit only honours .focus() inside a user-gesture call
 * stack, so an autoFocus on mount and a .focus() in an effect are both
 * ignored — and on the occasions focus did land, the on-screen keyboard took
 * half a landscape screen with it.
 *
 * Keystrokes reach `document` whether or not anything is focused. Listening
 * there needs no focus, cannot lose it, and never summons a keyboard.
 */

// A wedge emits its burst 5–30ms apart; a person types an order of magnitude
// slower. Anything slower than this starts a new buffer rather than extending
// the old one, so a human at the keyboard can never accidentally assemble a
// scan out of unrelated keystrokes.
//
// NOT yet measured against the Ajfwm dual-frequency puck — 60ms is the
// starting point, not a finding. Every scan logs its widest observed gap to
// the console in dev; if real scans come in near this number, raise it. A
// too-low value truncates a tag ID mid-burst, which surfaces as a bind that
// fails on a code one or two characters short.
const MAX_GAP_MS = 60

// Shorter than any real tag ID. Guards against a stray Enter committing the
// one or two characters that happen to be in the buffer.
const MIN_LENGTH = 4

// spec §11 names reader auto-repeat as the top cause of a double-bind: an HID
// puck re-emits the tag ID every poll cycle while a chip rests on it, so a
// card left sitting there scans over and over. The burst timing cannot tell
// those apart — each repeat is a genuine, well-formed scan — so the same ID
// arriving twice inside this window is dropped.
const DUPLICATE_WINDOW_MS = 3000

export function useScanner(
  onScan: (code: string) => void,
  {
    enabled = true,
    onDuplicate,
  }: {
    enabled?: boolean
    /** Called instead of onScan when auto-repeat is suppressed, so a chip left
     *  on the puck reads as "already done" rather than as nothing happening. */
    onDuplicate?: (code: string) => void
  } = {},
) {
  const buffer = useRef('')
  const lastKeyAt = useRef(0)
  const lastScan = useRef({ code: '', at: 0 })
  // Dev-only instrumentation for tuning MAX_GAP_MS against a real reader.
  const widestGap = useRef(0)
  const burstStart = useRef(0)

  // Latched so the listener subscribes once rather than on every render of a
  // screen that repolls its orders on a timer.
  const handlers = useRef({ onScan, onDuplicate })
  handlers.current = { onScan, onDuplicate }

  useEffect(() => {
    if (!enabled) return

    function onKeyDown(e: KeyboardEvent) {
      // A real field wins. The manual-entry fallback and the cancel reason
      // box are both ordinary inputs, and the wedge typing into a focused one
      // is the old behaviour working as intended — not something to intercept.
      const target = e.target as HTMLElement | null
      if (target) {
        const tag = target.tagName
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) return
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return

      const now = performance.now()
      const gap = now - lastKeyAt.current
      if (gap > MAX_GAP_MS) {
        buffer.current = ''
        widestGap.current = 0
        burstStart.current = now
      } else if (gap > widestGap.current) {
        widestGap.current = gap
      }
      lastKeyAt.current = now

      if (e.key === 'Enter') {
        const code = buffer.current.trim().toUpperCase()
        buffer.current = ''
        if (import.meta.env.DEV) {
          console.debug(
            `[scanner] ${code.length} chars in ${Math.round(now - burstStart.current)}ms, ` +
              `widest gap ${Math.round(widestGap.current)}ms (threshold ${MAX_GAP_MS}ms): ${code}`,
          )
        }
        if (code.length < MIN_LENGTH) return

        if (code === lastScan.current.code && now - lastScan.current.at < DUPLICATE_WINDOW_MS) {
          // Deliberately does NOT extend the window. Otherwise a chip resting
          // on the puck keeps pushing the deadline forward and the next
          // genuine scan of that same card is refused however long you wait.
          handlers.current.onDuplicate?.(code)
          return
        }

        lastScan.current = { code, at: now }
        handlers.current.onScan(code)
        return
      }

      // Length 1 keeps the printable characters and drops Shift, Tab, arrows
      // and the rest of the named keys a wedge may emit around its payload.
      if (e.key.length === 1) buffer.current += e.key
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [enabled])
}
