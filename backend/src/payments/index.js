'use strict';

const { loadPaymentConfig } = require('./config/paymentConfig');
const { PaymentProviderRegistry } = require('./registry/PaymentProviderRegistry');
const { PaymentProviderFactory } = require('./factory/PaymentProviderFactory');
const { InMemoryTransactionStore } = require('./store/InMemoryTransactionStore');
const { PaymentManager } = require('./services/PaymentManager');
const { createPaymentRouter } = require('./routes/paymentRoutes');
const PaymentErrors = require('./errors/PaymentErrors');
const { PaymentProvider } = require('./interfaces/PaymentProvider');
const { SettlementCapability } = require('./interfaces/SettlementCapability');

const { RazorpayAdapter } = require('./adapters/razorpay.adapter');
const { CashfreeAdapter } = require('./adapters/cashfree.adapter');
const { PhonePeAdapter } = require('./adapters/phonepe.adapter');
const { PayUAdapter } = require('./adapters/payu.adapter');
const { StripeAdapter } = require('./adapters/stripe.adapter');
const { PaytmAdapter } = require('./adapters/paytm.adapter');
const { CCAvenueAdapter } = require('./adapters/ccavenue.adapter');
const { EasebuzzAdapter } = require('./adapters/easebuzz.adapter');

function createDefaultRegistry() {
  return new PaymentProviderRegistry()
    .register('razorpay', cfg => new RazorpayAdapter(cfg))
    .register('cashfree', cfg => new CashfreeAdapter(cfg))
    .register('phonepe', cfg => new PhonePeAdapter(cfg))
    .register('payu', cfg => new PayUAdapter(cfg))
    .register('stripe', cfg => new StripeAdapter(cfg))
    .register('paytm', cfg => new PaytmAdapter(cfg))
    .register('ccavenue', cfg => new CCAvenueAdapter(cfg))
    .register('easebuzz', cfg => new EasebuzzAdapter(cfg));
}

/**
 * Bootstraps a self-contained payment module instance without mutating the host app.
 */
function createPaymentModule({ env = process.env, store = null, registry = null } = {}) {
  const config = loadPaymentConfig(env);
  const activeRegistry = registry || createDefaultRegistry();
  const factory = new PaymentProviderFactory(activeRegistry, config);
  const activeStore = store || new InMemoryTransactionStore();
  const manager = new PaymentManager({ factory, store: activeStore });
  const router = createPaymentRouter(manager);

  return {
    config,
    registry: activeRegistry,
    factory,
    store: activeStore,
    manager,
    router
  };
}

module.exports = {
  createPaymentModule,
  createDefaultRegistry,
  loadPaymentConfig,
  PaymentProvider,
  SettlementCapability,
  PaymentProviderRegistry,
  PaymentProviderFactory,
  InMemoryTransactionStore,
  PaymentManager,
  createPaymentRouter,
  ...PaymentErrors
};
