/**
 * The text-message disclosure, shown wherever a patron enters their number
 * (sign-in and checkout). Carriers' toll-free / 10DLC review checks this exact
 * copy against the program (BACKLOG PRE-03): who sends, what kind of messages,
 * frequency, rates, STOP/HELP, and links to the terms and privacy policy.
 * Keep it in step with src/legal/sms.md.
 *
 * Plain <a> rather than router links on purpose: a new tab, so reading the
 * terms never costs the patron the checkout form they're halfway through.
 */
export function SmsConsent() {
  return (
    <p className="sms-consent">
      By entering your number, you agree to receive texts from Coaster with sign-in codes and
      updates on your orders. Message frequency varies. Message and data rates may apply. Reply
      STOP to opt out, HELP for help. See our{' '}
      <a href="/sms" target="_blank" rel="noopener">
        Text Messaging Terms
      </a>
      ,{' '}
      <a href="/terms" target="_blank" rel="noopener">
        Terms
      </a>{' '}
      and{' '}
      <a href="/privacy" target="_blank" rel="noopener">
        Privacy Policy
      </a>
      .
    </p>
  )
}
