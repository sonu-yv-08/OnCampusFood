'use strict';

const { PaymentProvider } = require('../interfaces/PaymentProvider');

/**
 * Paytm Payment Gateway adapter scaffold.
 * Official docs: https://business.paytm.com/docs/
 * Status: scaffolded — API calls not yet integrated.
 */
class PaytmAdapter extends PaymentProvider {
  constructor(config = {}) {
    super('paytm', config, {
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
    if (!this.config.merchantId) missing.push('PAYTM_MERCHANT_ID');
    if (!this.config.merchantKey) missing.push('PAYTM_MERCHANT_KEY');
    return missing;
  }
}

module.exports = { PaytmAdapter };
