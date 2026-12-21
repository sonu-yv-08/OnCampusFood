# OnCampusFood — Universal Multi-Provider Payment Gateway Module

A completely **isolated, plug-and-play payment architecture** inside `backend/src/payments/`. It is **not** connected to existing OnCampusFood orders, users, sellers, or frontend yet, and adds **zero extra npm dependencies**.

> **Status Notice:** All 8 provider adapters are currently **architecture scaffolds** (`integrationStatus: 'adapter_scaffold'`). They strictly validate configuration and throw `ProviderNotImplementedError` rather than simulating fake payments. Do **not** mark any provider as production-ready until its official SDK/API integration and sandbox/live tests are complete.

---

## Architecture Overview

```
Request / Caller
       │
       ▼
 paymentRoutes.js  (standalone Express Router, NOT mounted yet)
       │
       ▼
 PaymentManager.js (orchestration, validation, idempotency, reconciliation)
       │
       ├──► InMemoryTransactionStore.js (pluggable DB interface)
       │
       └──► PaymentProviderFactory.js (env gating, caching, config checks)
                   │
                   ▼
            PaymentProviderRegistry.js (plug-and-play adapter map)
                   │
                   ▼
            adapters/*.adapter.js (extends PaymentProvider + optional SettlementCapability)
```

---

## Folder Structure

```
backend/src/payments/
├── adapters/
│   ├── razorpay.adapter.js      (Route split capability + real HMAC verification helper)
│   ├── cashfree.adapter.js      (Easy Split capability scaffold)
│   ├── phonepe.adapter.js       (Standard PG scaffold)
│   ├── payu.adapter.js          (Standard PG scaffold)
│   ├── stripe.adapter.js        (Connect split capability scaffold)
│   ├── paytm.adapter.js         (Standard PG scaffold)
│   ├── ccavenue.adapter.js      (Standard PG scaffold)
│   └── easebuzz.adapter.js      (Split Payments capability scaffold)
├── config/
│   └── paymentConfig.js         (Env-based activation & credential loader)
├── errors/
│   └── PaymentErrors.js         (Typed error hierarchy)
├── factory/
│   └── PaymentProviderFactory.js
├── interfaces/
│   ├── PaymentProvider.js       (Common abstract contract)
│   └── SettlementCapability.js  (Separate marketplace split/commission interface)
├── registry/
│   └── PaymentProviderRegistry.js
├── routes/
│   └── paymentRoutes.js         (Standalone Express router)
├── services/
│   └── PaymentManager.js
├── store/
│   └── InMemoryTransactionStore.js
├── tests/
│   └── smoke-test.js
├── utils/
│   └── security.js              (Timing-safe HMAC, PCI card-data blocker, validation)
├── index.js                     (Module bootstrap entrypoint)
└── README.md
```

---

## Environment Configuration & Provider Activation

Add only the variables for the provider(s) you want to activate in `backend/.env` (never commit `.env` to git):

```env
PAYMENT_PROVIDER=razorpay
PAYMENT_CURRENCY=INR

# Enable / Disable independently
ENABLE_RAZORPAY=false
ENABLE_CASHFREE=false
ENABLE_PHONEPE=false
ENABLE_PAYU=false
ENABLE_STRIPE=false
ENABLE_PAYTM=false
ENABLE_CCAVENUE=false
ENABLE_EASEBUZZ=false

# Razorpay
RAZORPAY_ENV=sandbox
RAZORPAY_KEY_ID=
RAZORPAY_KEY_SECRET=
RAZORPAY_WEBHOOK_SECRET=

# Cashfree
CASHFREE_ENV=sandbox
CASHFREE_APP_ID=
CASHFREE_SECRET_KEY=
CASHFREE_WEBHOOK_SECRET=
CASHFREE_API_VERSION=2025-01-01

# PhonePe
PHONEPE_ENV=sandbox
PHONEPE_MERCHANT_ID=
PHONEPE_CLIENT_ID=
PHONEPE_CLIENT_SECRET=
PHONEPE_CLIENT_VERSION=1
PHONEPE_SALT_KEY=
PHONEPE_SALT_INDEX=1

# PayU
PAYU_ENV=sandbox
PAYU_MERCHANT_KEY=
PAYU_MERCHANT_SALT=
PAYU_WEBHOOK_SECRET=

# Stripe
STRIPE_ENV=sandbox
STRIPE_SECRET_KEY=
STRIPE_PUBLISHABLE_KEY=
STRIPE_WEBHOOK_SECRET=

# Paytm
PAYTM_ENV=sandbox
PAYTM_MERCHANT_ID=
PAYTM_MERCHANT_KEY=
PAYTM_WEBSITE=DEFAULT

# CCAvenue
CCAVENUE_ENV=sandbox
CCAVENUE_MERCHANT_ID=
CCAVENUE_ACCESS_CODE=
CCAVENUE_WORKING_KEY=

# Easebuzz
EASEBUZZ_ENV=sandbox
EASEBUZZ_KEY=
EASEBUZZ_SALT=
EASEBUZZ_WEBHOOK_SECRET=
```

Multiple providers can be enabled simultaneously (`ENABLE_RAZORPAY=true` and `ENABLE_CASHFREE=true`). Callers can pass `provider` explicitly per request or omit it to use `PAYMENT_PROVIDER`.

---

## Supported Provider Capability Matrix

| Provider | Orders | Refunds | Webhooks | Reconciliation | Marketplace Split Settlements |
|---|---|---|---|---|---|
| Razorpay | Yes | Yes | Yes | Yes | Yes (`Razorpay Route`, opt-in) |
| Cashfree | Yes | Yes | Yes | Yes | Yes (`Easy Split`, opt-in) |
| PhonePe | Yes | Yes | Yes | Yes | No (standard PG) |
| PayU | Yes | Yes | Yes | Yes | No (standard PG) |
| Stripe | Yes | Yes | Yes | Yes | Yes (`Stripe Connect`, opt-in) |
| Paytm | Yes | Yes | Yes | Yes | No (standard PG) |
| CCAvenue | Yes | Yes | Yes | Yes | No (standard PG) |
| Easebuzz | Yes | Yes | Yes | Yes | Yes (`Split Payments`, opt-in) |

---

## How to Add a New Gateway (Without Editing Core Logic)

1. Create `adapters/<gateway>.adapter.js` extending `PaymentProvider`.
2. Declare only officially supported `capabilities` and implement `getMissingConfigKeys()`.
3. Optionally attach `this.settlement = new SettlementCapability('<gateway>')` if the gateway supports split payouts.
4. Implement the lifecycle methods (`createOrder`, `initiatePayment`, `verifyPayment`, `getPaymentStatus`, `processRefund`, `processWebhook`, `reconcileTransaction`) using the official SDK or REST API.
5. Add its env block in `config/paymentConfig.js` and register it with `registry.register('<gateway>', cfg => new GatewayAdapter(cfg))`.

---

## Standalone API Endpoints (When Mounted Later)

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/providers?enabled=true` | List registered/enabled providers & capability status (no secrets) |
| `POST` | `/orders` | Create payment order (supports `Idempotency-Key` header) |
| `POST` | `/:transactionId/initiate` | Initiate provider checkout session |
| `POST` | `/:transactionId/verify` | Verify payment signature on backend |
| `GET` | `/:transactionId/status` | Retrieve transaction & provider status |
| `POST` | `/:transactionId/refund` | Process full or partial refund |
| `POST` | `/:transactionId/reconcile` | Reconcile transaction with provider |
| `GET` | `/transactions` | List transactions (filter by `provider`, `status`, `limit`) |
| `POST` | `/webhooks/:provider` | Receive & deduplicate provider-signed webhooks |

---

## Security Guarantees

- **No secret leakage:** `getPublicInfo()` exposes only boolean `configured` and missing env variable names.
- **No raw card data:** `assertNoRawCardData()` rejects payloads containing `cardNumber`, `pan`, `cvv`, `cvc`, `expiry`, `pin`, or `trackData`.
- **Timing-safe signatures:** `verifyHmacHex()` uses `crypto.timingSafeEqual`.
- **Idempotency:** Duplicate `Idempotency-Key` with identical parameters replays the original transaction; different parameters throw `IdempotencyConflictError` (`409`).
- **Server-computed amounts only:** `amountMinor` must be a positive safe integer in minor currency units (e.g., paise for INR). When integrating with OnCampusFood orders, always calculate it from database prices on the backend.

---

## Webhook Configuration Notes

When mounting `/webhooks/:provider` in production:
1. Mount `express.raw({ type: 'application/json' })` **before** `express.json()` on that route so the raw request body is preserved for HMAC signature verification.
2. Always verify the provider's signature header before updating any transaction state.
3. Deduplication is built in via `store.hasWebhookEvent(provider, eventId)`.

---

## Running Verification Tests

```powershell
cd C:\Users\sonuk\Downloads\hostel-food-delivery
node backend/src/payments/tests/smoke-test.js
```

---

## Future Integration with OnCampusFood

When you are ready to connect this module to OnCampusFood:
1. Install **only** the official SDK(s) for the provider(s) you enable (e.g., `npm install razorpay`).
2. Implement the live API methods in that provider's adapter and verify in sandbox mode.
3. Replace `InMemoryTransactionStore` with an Appwrite/database-backed store implementing the same methods.
4. Mount `payments.router` in `backend/server.js` behind your existing `authenticate` middleware (keeping webhook routes signature-verified via raw body).
5. Compute `amountMinor` strictly from `TABLES.foodItems` prices in `orderRoutes.js` — never from the frontend.
