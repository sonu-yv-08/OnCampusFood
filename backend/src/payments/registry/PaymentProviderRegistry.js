'use strict';

const { PaymentProvider } = require('../interfaces/PaymentProvider');
const {
  ProviderNotFoundError,
  PaymentValidationError
} = require('../errors/PaymentErrors');

/**
 * Dynamic registry for payment provider adapters.
 * Allows adding, removing, or replacing gateway adapters without modifying core logic.
 */
class PaymentProviderRegistry {
  constructor() {
    this._adapters = new Map();
  }

  register(providerName, adapterFactoryOrInstance) {
    const key = String(providerName || '').trim().toLowerCase();
    if (!key) {
      throw new PaymentValidationError('Provider name is required to register an adapter.');
    }
    if (
      typeof adapterFactoryOrInstance !== 'function' &&
      !(adapterFactoryOrInstance instanceof PaymentProvider)
    ) {
      throw new PaymentValidationError(
        `Adapter for "${key}" must be a factory function or PaymentProvider subclass instance.`
      );
    }
    this._adapters.set(key, adapterFactoryOrInstance);
    return this;
  }

  unregister(providerName) {
    const key = String(providerName || '').trim().toLowerCase();
    return this._adapters.delete(key);
  }

  has(providerName) {
    const key = String(providerName || '').trim().toLowerCase();
    return this._adapters.has(key);
  }

  getEntry(providerName) {
    const key = String(providerName || '').trim().toLowerCase();
    if (!this._adapters.has(key)) {
      throw new ProviderNotFoundError(key);
    }
    return this._adapters.get(key);
  }

  listNames() {
    return Array.from(this._adapters.keys());
  }
}

module.exports = { PaymentProviderRegistry };
