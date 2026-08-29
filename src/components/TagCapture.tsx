import { useEffect, useRef } from 'react'

/**
 * Catches a tag ID from the keyboard-wedge NFC reader — or from someone
 * typing it.
 *
 * The reader is an ACR122U-class puck in HID keyboard mode (ARCHITECTURE.md
 * §137, spec §6): tapping a chip types its tag ID into whatever has focus and
 * then presses Enter. There is no driver, no native app and no Web NFC — the
 * browser cannot tell these keystrokes from a person's, which is exactly why
 * the same field is also the documented manual fallback for a dead reader.
 *
 * Visible, unlike the bind field on the tablet. That one is invisible because
 * a bartender mid-shift is looking at the rail, not the screen; here the
 * operator is sitting down deliberately registering chips, and needs to see
 * what was captured before committing it to a card.
 */
export function TagCapture({
  value,
  onChange,
  onSubmit,
  disabled = false,
  label = 'Tap a chip on the reader',
}: {
  value: string
  onChange: (value: string) => void
  onSubmit?: () => void
  disabled?: boolean
  label?: string
}) {
  const ref = useRef<HTMLInputElement>(null)

  // Reclaim focus, but only from nobody.
  //
  // The tablet's bind field refocuses aggressively because it is the only
  // interactive thing on that screen. This form is not: it has an emoji
  // picker, a code field and a station select, and a handler that yanked
  // focus back on every blur would make those unusable — the operator clicks
  // the picker and the cursor jumps away mid-click. So refocus only when the
  // blur landed on document.body, which is where a stray click or the end of
  // the wedge's own keystroke burst leaves it, and never when the operator
  // has deliberately moved to another control.
  useEffect(() => {
    if (disabled) return
    const input = ref.current
    input?.focus()

    function onFocusOut() {
      // Deferred: at focusout time document.activeElement is still the old
      // node, so what actually received focus is only knowable next tick.
      setTimeout(() => {
        if (document.activeElement === document.body) ref.current?.focus()
      }, 0)
    }
    input?.addEventListener('focusout', onFocusOut)
    return () => input?.removeEventListener('focusout', onFocusOut)
  }, [disabled])

  return (
    <label className="field-label tag-capture">
      <span>{label}</span>
      <input
        ref={ref}
        className="auth-input"
        type="text"
        value={value}
        disabled={disabled}
        // The puck emits a burst of keystrokes; anything the browser does
        // "helpfully" to that text is corruption. A tag ID is not a word.
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        placeholder="…or type the tag ID"
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return
          // The wedge ends its burst with Enter. Swallow it: inside a <form>
          // this would otherwise submit whatever the first button happens to
          // be, which on this screen is not always the one that saves.
          e.preventDefault()
          onSubmit?.()
        }}
      />
    </label>
  )
}
