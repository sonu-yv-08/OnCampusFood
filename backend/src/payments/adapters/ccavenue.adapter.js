'use strict';

const { PaymentProvider } = require('../interfaces/PaymentProvider');

/**
 * CCAvenue adapter scaffold.
 * Official docs: https://www.ccavenue.com/developer.jsp
 * Status: scaffolded — API calls not yet integrated.
 */
class CCAvenueAdapter extends PaymentProvider {
  constructor(config = {}) {
    super('ccavenue', config, {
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
    if (!this.config.merchantId) missing.push('CCAVENUE_MERCHANT_ID');
    if (!this.config.accessCode) missing.push('CCAVENUE_ACCESS_CODE');
    if (!this.config.workingKey) missing.push('CCAVENUE_WORKING_KEY');
    return missing;
  }
}

module.exports = { CCAvenueAdapter };
