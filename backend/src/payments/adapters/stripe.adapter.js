'use strict';

const { PaymentProvider } = require('../interfaces/PaymentProvider');
const { SettlementCapability } = require('../interfaces/SettlementCapability');

/**
 * Stripe adapter scaffold.
 * Official docs: https://docs.stripe.com/api
 * Split settlements capability: Stripe Connect (requires separate onboarding/activation).
 * Status: scaffolded — API calls not yet integrated.
 */
class StripeAdapter extends PaymentProvider {
  constructor(config = {}) {
    super('stripe', config, {
      orders: true,
      checkoutInitiation: true,
      verification: true,
      statusRetrieval: true,
      refunds: true,
      webhooks: true,
      reconciliation: true,
      settlements: true, // Stripe Connect
      splitPayments: true,
      methods: ['card', 'upi', 'wallet']
    });
    this.settlement = new SettlementCapability('stripe');
    this.integrationStatus = 'adapter_scaffold';
  }

  getMissingConfigKeys() {
    const missing = [];
    if (!this.config.secretKey) missing.push('STRIPE_SECRET_KEY');
    return missing;
  }
}

module.exports = { StripeAdapter };
