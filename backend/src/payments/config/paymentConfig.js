'use strict';

function parseBool(value, fallback = false) {
  if (typeof value === 'boolean') return value;
  const clean = String(value ?? '').trim().toLowerCase();
  if (!clean) return fallback;
  return clean === 'true' || clean === '1' || clean === 'yes' || clean === 'on';
}

function resolveEnvMode(value) {
  const clean = String(value || '').trim().toLowerCase();
  if (clean === 'production' || clean === 'prod' || clean === 'live') return 'production';
  return 'sandbox';
}

/**
 * Build isolated environment-based configuration for all 8 supported gateways.
 * Credentials are read strictly from process.env and NEVER exposed to the frontend.
 */
function loadPaymentConfig(env = process.env) {
  const defaultProvider = String(env.PAYMENT_PROVIDER || 'razorpay').trim().toLowerCase();

  return Object.freeze({
    defaultProvider,
    currency: String(env.PAYMENT_CURRENCY || 'INR').trim().toUpperCase(),
    providers: Object.freeze({
      razorpay: Object.freeze({
        enabled: parseBool(env.ENABLE_RAZORPAY, false),
        environment: resolveEnvMode(env.RAZORPAY_ENV || env.NODE_ENV),
        keyId: String(env.RAZORPAY_KEY_ID || '').trim(),
        keySecret: String(env.RAZORPAY_KEY_SECRET || '').trim(),
        webhookSecret: String(env.RAZORPAY_WEBHOOK_SECRET || '').trim()
      }),
      cashfree: Object.freeze({
        enabled: parseBool(env.ENABLE_CASHFREE, false),
        environment: resolveEnvMode(env.CASHFREE_ENV || env.NODE_ENV),
        appId: String(env.CASHFREE_APP_ID || '').trim(),
        secretKey: String(env.CASHFREE_SECRET_KEY || '').trim(),
        webhookSecret: String(env.CASHFREE_WEBHOOK_SECRET || '').trim(),
        apiVersion: String(env.CASHFREE_API_VERSION || '2025-01-01').trim()
      }),
      phonepe: Object.freeze({
        enabled: parseBool(env.ENABLE_PHONEPE, false),
        environment: resolveEnvMode(env.PHONEPE_ENV || env.NODE_ENV),
        merchantId: String(env.PHONEPE_MERCHANT_ID || '').trim(),
        clientId: String(env.PHONEPE_CLIENT_ID || '').trim(),
        clientSecret: String(env.PHONEPE_CLIENT_SECRET || '').trim(),
        clientVersion: String(env.PHONEPE_CLIENT_VERSION || '1').trim(),
        saltKey: String(env.PHONEPE_SALT_KEY || '').trim(),
        saltIndex: String(env.PHONEPE_SALT_INDEX || '1').trim()
      }),
      payu: Object.freeze({
        enabled: parseBool(env.ENABLE_PAYU, false),
        environment: resolveEnvMode(env.PAYU_ENV || env.NODE_ENV),
        merchantKey: String(env.PAYU_MERCHANT_KEY || '').trim(),
        merchantSalt: String(env.PAYU_MERCHANT_SALT || '').trim(),
        webhookSecret: String(env.PAYU_WEBHOOK_SECRET || '').trim()
      }),
      stripe: Object.freeze({
        enabled: parseBool(env.ENABLE_STRIPE, false),
        environment: resolveEnvMode(env.STRIPE_ENV || env.NODE_ENV),
        secretKey: String(env.STRIPE_SECRET_KEY || '').trim(),
        publishableKey: String(env.STRIPE_PUBLISHABLE_KEY || '').trim(),
        webhookSecret: String(env.STRIPE_WEBHOOK_SECRET || '').trim()
      }),
      paytm: Object.freeze({
        enabled: parseBool(env.ENABLE_PAYTM, false),
        environment: resolveEnvMode(env.PAYTM_ENV || env.NODE_ENV),
        merchantId: String(env.PAYTM_MERCHANT_ID || '').trim(),
        merchantKey: String(env.PAYTM_MERCHANT_KEY || '').trim(),
        websiteName: String(env.PAYTM_WEBSITE || 'DEFAULT').trim()
      }),
      ccavenue: Object.freeze({
        enabled: parseBool(env.ENABLE_CCAVENUE, false),
        environment: resolveEnvMode(env.CCAVENUE_ENV || env.NODE_ENV),
        merchantId: String(env.CCAVENUE_MERCHANT_ID || '').trim(),
        accessCode: String(env.CCAVENUE_ACCESS_CODE || '').trim(),
        workingKey: String(env.CCAVENUE_WORKING_KEY || '').trim()
      }),
      easebuzz: Object.freeze({
        enabled: parseBool(env.ENABLE_EASEBUZZ, false),
        environment: resolveEnvMode(env.EASEBUZZ_ENV || env.NODE_ENV),
        key: String(env.EASEBUZZ_KEY || '').trim(),
        salt: String(env.EASEBUZZ_SALT || '').trim(),
        webhookSecret: String(env.EASEBUZZ_WEBHOOK_SECRET || '').trim()
      })
    })
  });
}

module.exports = { loadPaymentConfig, parseBool, resolveEnvMode };
