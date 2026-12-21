'use strict';

const {
  ProviderNotImplementedError,
  ProviderNotConfiguredError
} = require('../errors/PaymentErrors');

/**
 * Common abstract interface for every payment gateway adapter.
 *
 * Each adapter declares only the capabilities officially supported by that gateway
 * and must NEVER simulate real payment processing when unconfigured or unintegrated.
 */
class PaymentProvider {
  constructor(providerName, config = {}, capabilities = {}) {
    if (new.target === PaymentProvider) {
      throw new TypeError('PaymentProvider is an abstract class and cannot be instantiated directly.');
    }
    this.providerName = String(providerName || '').trim().toLowerCase();
    this.config = config || {};
    this.capabilities = Object.freeze({
      orders: Boolean(capabilities.orders),
      checkoutInitiation: Boolean(capabilities.checkoutInitiation),
      verification: Boolean(capabilities.verification),
      statusRetrieval: Boolean(capabilities.statusRetrieval),
      refunds: Boolean(capabilities.refunds),
      webhooks: Boolean(capabilities.webhooks),
      reconciliation: Boolean(capabilities.reconciliation),
      settlements: Boolean(capabilities.settlements),
      splitPayments: Boolean(capabilities.splitPayments),
      methods: Object.freeze(Array.isArray(capabilities.methods) ? [...capabilities.methods] : [])
    });
    this.integrationStatus = 'adapter_scaffold'; // 'adapter_scaffold' | 'integrated'
  }

  /**
   * Override in adapters to return required env variable names that are currently missing.
   * @returns {string[]}
   */
  getMissingConfigKeys() {
    return [];
  }

  isConfigured() {
    return this.getMissingConfigKeys().length === 0;
  }

  assertConfigured() {
    const missing = this.getMissingConfigKeys();
    if (missing.length > 0) {
      throw new ProviderNotConfiguredError(this.providerName, missing);
    }
  }

  getPublicInfo() {
    return {
      provider: this.providerName,
      enabled: Boolean(this.config.enabled),
      configured: this.isConfigured(),
      integrationStatus: this.integrationStatus,
      environment: this.config.environment || 'sandbox',
      capabilities: this.capabilities,
      missingConfigKeys: this.getMissingConfigKeys()
    };
  }

  async createOrder(_params) {
    throw new ProviderNotImplementedError(this.providerName, 'createOrder');
  }

  async initiatePayment(_params) {
    throw new ProviderNotImplementedError(this.providerName, 'initiatePayment');
  }

  async verifyPayment(_params) {
    throw new ProviderNotImplementedError(this.providerName, 'verifyPayment');
  }

  async getPaymentStatus(_params) {
    throw new ProviderNotImplementedError(this.providerName, 'getPaymentStatus');
  }

  async processRefund(_params) {
    throw new ProviderNotImplementedError(this.providerName, 'processRefund');
  }

  async processWebhook(_params) {
    throw new ProviderNotImplementedError(this.providerName, 'processWebhook');
  }

  async reconcileTransaction(_params) {
    throw new ProviderNotImplementedError(this.providerName, 'reconcileTransaction');
  }
}

module.exports = { PaymentProvider };
