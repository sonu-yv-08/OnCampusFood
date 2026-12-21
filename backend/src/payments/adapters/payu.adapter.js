'use strict';

const { PaymentProvider } = require('../interfaces/PaymentProvider');

/**
 * PayU India adapter scaffold.
 * Official docs: https://docs.payu.in/
 * Status: scaffolded — API calls not yet integrated.
 */
class PayUAdapter extends PaymentProvider {
  constructor(config = {}) {
    super('payu', config, {
      orders: true,
      checkoutInitiation: true,
      verification: true,
      statusRetrieval: true,
      refunds: true,
      webhooks: true,
      reconciliation: true,
      settlements: false,
      splitPayments: false,
      methods: ['upi', 'card', 'netbanking', 'wallet', 'emi']
    });
    this.integrationStatus = 'adapter_scaffold';
  }

  getMissingConfigKeys() {
    const missing = [];
    if (!this.config.merchantKey) missing.push('PAYU_MERCHANT_KEY');
    if (!this.config.merchantSalt) missing.push('PAYU_MERCHANT_SALT');
    return missing;
  }
}

module.exports = { PayUAdapter };
