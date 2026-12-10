import { forwardRef, useImperativeHandle, useState } from 'react'
import { Elements, ExpressCheckoutElement, PaymentElement, useElements, useStripe } from '@stripe/react-stripe-js'
import type {
  Appearance,
  StripeElementsOptions,
  StripeExpressCheckoutElementClickEvent,
  StripeExpressCheckoutElementConfirmEvent,
  StripeExpressCheckoutElementOptions,
  StripePaymentElementOptions,
} from '@stripe/stripe-js'
import { CardError, getStripe } from '../lib/payments'

// Card entry backed by Stripe's Payment Element. The card number goes from
// this iframe straight to Stripe; what comes back is a PaymentMethod id, and
// that id is the only thing handed to our backend (as payment_method_token),
// exactly like the stub it replaces. The backend confirms the SetupIntent that
// saves it (app/adapters/payments/stripe_provider.py save_card).
//
// Mounted only when VITE_STRIPE_PUBLISHABLE_KEY is set — see stripeEnabled.
//
// Apple Pay / Google Pay sit above the card form (Express Checkout Element)
// and produce the same thing: a PaymentMethod id of type `card`, saved to the
// patron's platform customer and cloned onto each bar's account per order,
// exactly like a typed card. Stripe only shows a wallet button where it can
// work: HTTPS (localhost counts for Google Pay), a registered payment method
// domain, and a wallet with a card in it. Elsewhere the row stays empty and
// the card form is all the patron sees.
//
// Link is off in both elements. Patrons already sign in with a verified phone,
// so Link's own email + SMS code is a second login for the same person, and
// it would put the phone in the card's billing details, which a direct charge
// copies onto the bar's account.

export type StripeCardFieldHandle = {
  /** Validate the field and exchange it for a PaymentMethod id. Throws CardError. */
  tokenize: () => Promise<string>
}

export type StripeWalletHandlers = {
  /**
   * Runs when a wallet button is tapped, before the sheet opens. Return false
   * to keep it closed — e.g. the consent box isn't ticked yet. Must be
   * synchronous: Stripe needs an answer within a second of the tap.
   */
  beforeOpen: () => boolean
  /**
   * The wallet produced a PaymentMethod id. Do with it whatever the card
   * form's submit does with tokenize()'s result; errors are the caller's to
   * show, exactly as for a typed card.
   */
  onToken: (token: string) => Promise<void>
}

// Colours mirror the :root tokens in styles/global.css. The Payment Element
// lives in an iframe and can't read our CSS variables, so they're restated.
const appearance: Appearance = {
  theme: 'night',
  variables: {
    colorPrimary: '#f77f00',
    colorBackground: '#0d3f5c',
    colorText: '#eae2b7',
    colorTextSecondary: '#8fa9ba',
    colorDanger: '#e05959',
    borderRadius: '14px',
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  },
  rules: {
    '.Input': { border: '1px solid #1a5075', boxShadow: 'none' },
  },
}

// Deferred-intent mode: no SetupIntent exists yet when the field renders.
// The patron may not even be signed in — checkout collects the card before
// the one-time code — so the server creates and confirms the SetupIntent
// later, against the right customer.
const options: StripeElementsOptions = {
  mode: 'setup',
  currency: 'usd',
  paymentMethodCreation: 'manual',
  appearance,
}

const paymentElementOptions: StripePaymentElementOptions = {
  layout: 'tabs',
  // Wallets live in the Express Checkout row above, not as tabs here.
  wallets: { applePay: 'never', googlePay: 'never', link: 'never' },
}

const expressOptions: StripeExpressCheckoutElementOptions = {
  paymentMethods: {
    applePay: 'auto',
    googlePay: 'auto',
    link: 'never',
    paypal: 'never',
    amazonPay: 'never',
    klarna: 'never',
  },
  buttonHeight: 48,
  buttonType: { applePay: 'plain', googlePay: 'plain' },
  buttonTheme: { applePay: 'white', googlePay: 'white' },
}

type InnerProps = { wallet?: StripeWalletHandlers }

const Inner = forwardRef<StripeCardFieldHandle, InnerProps>(function Inner({ wallet }, ref) {
  const stripe = useStripe()
  const elements = useElements()
  const [walletShown, setWalletShown] = useState(false)

  useImperativeHandle(
    ref,
    () => ({
      async tokenize() {
        if (!stripe || !elements) throw new CardError('Card entry is still loading — try again in a moment.')
        const submitted = await elements.submit()
        if (submitted.error) throw new CardError(submitted.error.message ?? 'Check your card details.')
        const { error, paymentMethod } = await stripe.createPaymentMethod({ elements })
        if (error) throw new CardError(error.message ?? 'That card could not be used.')
        return paymentMethod.id
      },
    }),
    [stripe, elements],
  )

  function onWalletClick(event: StripeExpressCheckoutElementClickEvent) {
    if (wallet?.beforeOpen()) event.resolve()
    else event.reject()
  }

  async function onWalletConfirm(event: StripeExpressCheckoutElementConfirmEvent) {
    if (!stripe || !elements || !wallet) return
    const submitted = await elements.submit()
    if (submitted.error) {
      event.paymentFailed({ reason: 'fail', message: submitted.error.message })
      return
    }
    const { error, paymentMethod } = await stripe.createPaymentMethod({ elements })
    if (error) {
      event.paymentFailed({ reason: 'fail', message: error.message })
      return
    }
    // The sheet has done its part. Saving the card and placing the order are
    // the same server calls as for a typed card, and report their own errors.
    await wallet.onToken(paymentMethod.id)
  }

  return (
    <>
      {wallet && (
        <>
          <ExpressCheckoutElement
            options={expressOptions}
            onReady={(event) => setWalletShown(Boolean(event.availablePaymentMethods))}
            onClick={onWalletClick}
            onConfirm={onWalletConfirm}
          />
          {walletShown && <p className="stripe-wallet-divider">or pay with card</p>}
        </>
      )}
      <PaymentElement options={paymentElementOptions} />
    </>
  )
})

type StripeCardFieldProps = {
  /** Show Apple Pay / Google Pay above the card form. */
  wallet?: StripeWalletHandlers
}

export const StripeCardField = forwardRef<StripeCardFieldHandle, StripeCardFieldProps>(function StripeCardField(
  { wallet },
  ref,
) {
  return (
    <div className="stripe-card-field">
      <Elements stripe={getStripe()} options={options}>
        <Inner ref={ref} wallet={wallet} />
      </Elements>
    </div>
  )
})
