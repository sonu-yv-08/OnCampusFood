'use strict';

const { PaymentProvider } = require('../interfaces/PaymentProvider');
const {
  ProviderNotFoundError,
  ProviderDisabledError,
  PaymentValidationError
} = require('../errors/PaymentErrors');

/**
 * Instantiates and caches provider adapters using the registry and env configuration.
 * Multiple providers can coexist simultaneously.
 */
class PaymentProviderFactory {
  constructor(registry, config) {
    this.registry = registry;
    this.config = config;
    this._instances = new Map();
  }

  resolveProviderName(requestedProvider) {
    const name = String(requestedProvider || this.config.defaultProvider || '')
      .trim()
      .toLowerCase();
    if (!name) {
      throw new PaymentValidationError('No payment provider specified and PAYMENT_PROVIDER is not configured.');
    }
    return name;
  }

  getProviderConfig(providerName) {
    const key = this.resolveProviderName(providerName);
    return this.config.providers?.[key] || { enabled: false, environment: 'sandbox' };
  }

  /**
   * Returns a provider instance even if disabled (for inspection / status listing).
   */
  getAdapterUnsafe(providerName) {
    const key = this.resolveProviderName(providerName);
    if (!this.registry.has(key)) {
      throw new ProviderNotFoundError(key);
    }
    if (this._instances.has(key)) {
      return this._instances.get(key);
    }
    const entry = this.registry.getEntry(key);
    const providerConfig = this.getProviderConfig(key);
    const instance =
      entry instanceof PaymentProvider ? entry : entry(providerConfig);

    if (!(instance instanceof PaymentProvider)) {
      throw new PaymentValidationError(`Registered adapter "${key}" must return a PaymentProvider instance.`);
    }
    this._instances.set(key, instance);
    return instance;
  }

  /**
   * Returns an active, enabled provider adapter. Throws if disabled or unconfigured.
   */
  getProvider(requestedProvider, { requireConfigured = true } = {}) {
    const key = this.resolveProviderName(requestedProvider);
    const providerConfig = this.getProviderConfig(key);
    if (!providerConfig.enabled) {
      throw new ProviderDisabledError(key);
    }
    const adapter = this.getAdapterUnsafe(key);
    if (requireConfigured) {
      adapter.assertConfigured();
    }
    return adapter;
  }

  listAllProviders() {
    return this.registry.listNames().map(name => this.getAdapterUnsafe(name).getPublicInfo());
  }

  listEnabledProviders() {
    return this.listAllProviders().filter(info => info.enabled);
  }

  resetCache() {
    this._instances.clear();
  }
}

module.exports = { PaymentProviderFactory };
