/**
 * THE customer words for paying online (Brent, 2026-12-13).
 *
 * Customers read "PayPal" as "I need a PayPal account". They don't: PayPal's
 * checkout takes a credit card as a guest. So everything a customer reads says
 * "credit card", card first; "PayPal" appears only on the smaller second button
 * ("Or pay with your PayPal account") and where the terms require it.
 *
 * Currency, strictly: card payments are charged in US DOLLARS. Never say or hint
 * that the card is charged in TT$, or that the US$ is only a display of a TT$ bill.
 * Never mention foreign-transaction fees.
 */
export const PAY_BY_CARD_LABEL = "Pay by credit card";
export const PAYPAL_ACCOUNT_LABEL = "Or pay with your PayPal account";
export const CARD_USD_LINE = "Card payments are charged in US dollars.";
/** The payment-history / receipt label for a payment made online (PayPal checkout or Stripe). */
export const CARD_ONLINE_LABEL = "Card (online)";
/** The discount row on a paid invoice. */
export const CARD_DISCOUNT_LABEL = "Card payment discount";
