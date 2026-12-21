'use strict';

const { PaymentProvider } = require('../interfaces/PaymentProvider');
const { SettlementCapability } = require('../interfaces/SettlementCapability');

/**
 * Easebuzz adapter scaffold.
 * Official docs: https://docs.easebuzz.in/
 * Split settlements capability: Easebuzz Split Payments (requires separate activation).
 * Status: scaffolded — API calls not yet integrated.
 */
class EasebuzzAdapter extends PaymentProvider {
  constructor(config = {}) {
    super('easebuzz', config, {
      orders: true,
      checkoutInitiation: true,
      verification: true,
      statusRetrieval: true,
      refunds: true,
      webhooks: true,
      reconciliation: true,
      settlements: true, // Easebuzz Split Payments
      splitPayments: true,
      methods: ['upi', 'card', 'netbanking', 'wallet']
    });
    this.settlement = new SettlementCapability('easebuzz');
    this.integrationStatus = 'adapter_scaffold';
  }

  getMissingConfigKeys() {
    const missing = [];
    if (!this.config.key) missing.push('EASEBUZZ_KEY');
    if (!this.config.salt) missing.push('EASEBUZZ_SALT');
    return missing;
  }
}

module.exports = { EasebuzzAdapter };
