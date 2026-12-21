'use strict';

const { PaymentProvider } = require('../interfaces/PaymentProvider');

/**
 * PhonePe Payment Gateway adapter scaffold.
 * Official docs: https://developer.phonepe.com/
 * Standard PhonePe PG does not expose universal marketplace split settlements by default.
 * Status: scaffolded — API calls not yet integrated.
 */
class PhonePeAdapter extends PaymentProvider {
  constructor(config = {}) {
    super('phonepe', config, {
      orders: true,
      checkoutInitiation: true,
      verification: true,
      statusRetrieval: true,
      refunds: true,
      webhooks: true,
      reconciliation: true,
      settlements: false,
      splitPayments: false,
      methods: ['upi', 'card', 'netbanking', 'wallet']
    });
    this.integrationStatus = 'adapter_scaffold';
  }

  getMissingConfigKeys() {
    const missing = [];
    if (!this.config.merchantId) missing.push('PHONEPE_MERCHANT_ID');
    if (!this.config.clientId && !this.config.saltKey) missing.push('PHONEPE_CLIENT_ID');
    if (!this.config.clientSecret && !this.config.saltKey) missing.push('PHONEPE_CLIENT_SECRET');
    return missing;
  }
}

module.exports = { PhonePeAdapter };
