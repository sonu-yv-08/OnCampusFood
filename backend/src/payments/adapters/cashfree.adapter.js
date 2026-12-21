'use strict';

const { PaymentProvider } = require('../interfaces/PaymentProvider');
const { SettlementCapability } = require('../interfaces/SettlementCapability');

/**
 * Cashfree Payments adapter scaffold.
 * Official docs: https://www.cashfree.com/docs/api-reference/payments/latest
 * Split settlements capability: Cashfree Easy Split (requires separate activation).
 * Status: scaffolded — API calls not yet integrated.
 */
class CashfreeAdapter extends PaymentProvider {
  constructor(config = {}) {
    super('cashfree', config, {
      orders: true,
      checkoutInitiation: true,
      verification: true,
      statusRetrieval: true,
      refunds: true,
      webhooks: true,
      reconciliation: true,
      settlements: true, // Easy Split
      splitPayments: true,
      methods: ['upi', 'card', 'netbanking', 'wallet', 'paylater']
    });
    this.settlement = new SettlementCapability('cashfree');
    this.integrationStatus = 'adapter_scaffold';
  }

  getMissingConfigKeys() {
    const missing = [];
    if (!this.config.appId) missing.push('CASHFREE_APP_ID');
    if (!this.config.secretKey) missing.push('CASHFREE_SECRET_KEY');
    return missing;
  }
}

module.exports = { CashfreeAdapter };
