# Daraja M-Pesa Buy Goods billing setup

1. Apply database migrations with `npm run db:migrate` before starting the API.
2. Add the Daraja variables from `.env.example` to the backend `.env`:
   - `DARAJA_ENV=sandbox` for test credentials or `production` for live credentials.
   - Consumer key/secret, shortcode, STK passkey, and your registered Buy Goods till number.
   - `DARAJA_TRANSACTION_TYPE=CustomerBuyGoodsOnline` for an STK push to a Buy Goods till.
   - `DARAJA_CALLBACK_URL=https://<public-api-host>/api/billing/daraja/callback`. Daraja must be able to reach this HTTPS URL; localhost is not reachable by Safaricom.
3. Configure the same callback URL in the Daraja app and use credentials/shortcode/passkey belonging to that environment.
4. For a test payment, initiate from Client Workspace → Wallet & tokens. The user must approve the STK prompt. An initiated prompt is not a payment and credits nothing.
5. The callback is matched to its pending CheckoutRequestID, amount, and paying phone. Only `ResultCode: 0` with a receipt and matching details is credited; callback retries are idempotent.
6. Admins can update token pricing/packages and manage redeem codes under Admin → Billing & rewards.

Never commit Daraja keys, passkeys, production callback credentials, or `.env` files to source control. Use HTTPS and restrict production credentials to authorized operators.
