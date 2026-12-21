'use strict';

const {
  CapabilityNotSupportedError,
  ProviderNotImplementedError
} = require('../errors/PaymentErrors');

/**
 * Separate capability interface for marketplace split payments,
 * restaurant/seller settlements, and platform commission routing.
 *
 * Not all payment gateways support native split settlements (e.g., Razorpay Route,
 * Cashfree Easy Split, Stripe Connect do; standard PG accounts may not).
 * Adapters that support settlements should implement these methods explicitly.
 */
class SettlementCapability {
  constructor(providerName) {
    this.providerName = String(providerName || '').trim().toLowerCase();
  }

  async createLinkedAccount(_sellerDetails) {
    throw new ProviderNotImplementedError(this.providerName, 'settlement.createLinkedAccount');
  }

  async calculateSplit({ amountMinor, commissionPercent = 0, commissionFlatMinor = 0 }) {
    const gross = Number(amountMinor);
    const pctFee = Math.round((gross * Number(commissionPercent || 0)) / 100);
    const flatFee = Math.round(Number(commissionFlatMinor || 0));
    const platformCommissionMinor = Math.min(gross, Math.max(0, pctFee + flatFee));
    const sellerNetMinor = Math.max(0, gross - platformCommissionMinor);
    return {
      grossAmountMinor: gross,
      platformCommissionMinor,
      sellerNetMinor
    };
  }

  async transferToSeller(_params) {
    throw new ProviderNotImplementedError(this.providerName, 'settlement.transferToSeller');
  }

  async getSettlementStatus(_params) {
    throw new ProviderNotImplementedError(this.providerName, 'settlement.getSettlementStatus');
  }

  static assertSupported(provider) {
    if (!provider || !provider.capabilities?.settlements) {
      throw new CapabilityNotSupportedError(provider?.providerName || 'unknown', 'settlements');
    }
  }
}

module.exports = { SettlementCapability };
