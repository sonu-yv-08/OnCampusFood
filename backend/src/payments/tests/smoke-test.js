'use strict';

const assert = require('assert');
const crypto = require('crypto');
const {
  createPaymentModule,
  ProviderDisabledError,
  ProviderNotConfiguredError,
  ProviderNotImplementedError,
  CapabilityNotSupportedError,
  PaymentValidationError,
  SignatureVerificationError,
  IdempotencyConflictError,
  PaymentProvider
} = require('../index');

async function runTests() {
  let passed = 0;
  async function test(name, fn) {
    await fn();
    passed++;
    console.log(`PASS: ${name}`);
  }

  // 1. All 8 providers registered, disabled by default
  const modDefault = createPaymentModule({ env: {} });
  await test('registers all 8 supported providers', async () => {
    const names = modDefault.manager.listProviders().map(p => p.provider).sort();
    assert.deepStrictEqual(names, [
      'cashfree',
      'ccavenue',
      'easebuzz',
      'paytm',
      'payu',
      'phonepe',
      'razorpay',
      'stripe'
    ]);
  });

  await test('no providers are enabled by default and secrets are not leaked', async () => {
    assert.strictEqual(modDefault.manager.listEnabledProviders().length, 0);
    const info = modDefault.manager.listProviders()[0];
    assert.strictEqual('keySecret' in info, false);
    assert.strictEqual('secretKey' in info, false);
  });

  // 2. Disabled provider throws ProviderDisabledError
  await test('throws ProviderDisabledError when provider is disabled', async () => {
    await assert.rejects(
      () => modDefault.manager.createOrder({
        provider: 'razorpay',
        referenceId: 'ORD-101',
        amountMinor: 15000,
        currency: 'INR'
      }),
      ProviderDisabledError
    );
  });

  // 3. Enabled but unconfigured provider throws ProviderNotConfiguredError
  const modEnabledNoCreds = createPaymentModule({
    env: { ENABLE_RAZORPAY: 'true', PAYMENT_PROVIDER: 'razorpay' }
  });
  await test('throws ProviderNotConfiguredError when credentials are missing', async () => {
    await assert.rejects(
      () => modEnabledNoCreds.manager.createOrder({
        provider: 'razorpay',
        referenceId: 'ORD-102',
        amountMinor: 15000,
        currency: 'INR'
      }),
      ProviderNotConfiguredError
    );
  });

  // 4. Configured scaffold never simulates fake payments
  const modRzp = createPaymentModule({
    env: {
      ENABLE_RAZORPAY: 'true',
      ENABLE_PHONEPE: 'true',
      PAYMENT_PROVIDER: 'razorpay',
      RAZORPAY_KEY_ID: 'rzp_test_dummy',
      RAZORPAY_KEY_SECRET: 'dummy_secret_for_hmac_test',
      RAZORPAY_WEBHOOK_SECRET: 'dummy_webhook_secret',
      PHONEPE_MERCHANT_ID: 'TEST_MID',
      PHONEPE_CLIENT_ID: 'TEST_CID',
      PHONEPE_CLIENT_SECRET: 'TEST_CSECRET'
    }
  });

  await test('scaffolded provider throws ProviderNotImplementedError instead of simulating payment', async () => {
    await assert.rejects(
      () => modRzp.manager.createOrder({
        provider: 'razorpay',
        referenceId: 'ORD-103',
        amountMinor: 25000,
        currency: 'INR'
      }),
      ProviderNotImplementedError
    );
  });

  // 5. Settlement capability separation
  await test('settlement capability allowed on Razorpay, rejected on PhonePe', async () => {
    const rzpSettlement = modRzp.manager.getSettlementCapability('razorpay');
    const split = await rzpSettlement.calculateSplit({
      amountMinor: 10000,
      commissionPercent: 10,
      commissionFlatMinor: 200
    });
    assert.deepStrictEqual(split, {
      grossAmountMinor: 10000,
      platformCommissionMinor: 1200,
      sellerNetMinor: 8800
    });
    assert.throws(
      () => modRzp.manager.getSettlementCapability('phonepe'),
      CapabilityNotSupportedError
    );
  });

  // 6. Real Razorpay HMAC verification check
  await test('Razorpay HMAC payment verification accepts valid signature and rejects invalid', async () => {
    const adapter = modRzp.factory.getProvider('razorpay');
    const validSig = crypto
      .createHmac('sha256', 'dummy_secret_for_hmac_test')
      .update('order_ABC|pay_XYZ')
      .digest('hex');

    const ok = await adapter.verifyPayment({
      transaction: { providerOrderId: 'order_ABC' },
      payload: {
        razorpay_order_id: 'order_ABC',
        razorpay_payment_id: 'pay_XYZ',
        razorpay_signature: validSig
      }
    });
    assert.strictEqual(ok.verified, true);

    await assert.rejects(
      () => adapter.verifyPayment({
        transaction: { providerOrderId: 'order_ABC' },
        payload: {
          razorpay_order_id: 'order_ABC',
          razorpay_payment_id: 'pay_XYZ',
          razorpay_signature: 'tampered_signature'
        }
      }),
      SignatureVerificationError
    );
  });

  // 7. Reject raw card/CVV data
  await test('rejects raw card number / CVV fields strictly', async () => {
    await assert.rejects(
      () => modRzp.manager.createOrder({
        provider: 'razorpay',
        referenceId: 'ORD-CARD',
        amountMinor: 5000,
        currency: 'INR',
        customer: { name: 'Test', cvv: '123' }
      }),
      PaymentValidationError
    );
  });

  // 8. Plug-and-play custom provider + idempotency replay & conflict
  class MockTestAdapter extends PaymentProvider {
    constructor(cfg) {
      super('mocktest', cfg, { orders: true, statusRetrieval: true });
      this.integrationStatus = 'integrated';
    }
    async createOrder({ referenceId }) {
      return { providerOrderId: `mock_${referenceId}`, checkoutData: { ok: true } };
    }
  }

  const modCustom = createPaymentModule({
    env: { ENABLE_MOCKTEST: 'true' }
  });
  const customCfg = {
    ...modCustom.config,
    providers: { ...modCustom.config.providers, mocktest: { enabled: true, environment: 'sandbox' } }
  };
  modCustom.factory.config = customCfg;
  modCustom.registry.register('mocktest', cfg => new MockTestAdapter(cfg));

  await test('supports idempotent order replay and rejects conflicting payload', async () => {
    const first = await modCustom.manager.createOrder({
      provider: 'mocktest',
      referenceId: 'ORD-IDEM-1',
      amountMinor: 9900,
      currency: 'INR',
      idempotencyKey: 'idem-key-1'
    });
    assert.strictEqual(first.idempotentReplay, false);

    const replay = await modCustom.manager.createOrder({
      provider: 'mocktest',
      referenceId: 'ORD-IDEM-1',
      amountMinor: 9900,
      currency: 'INR',
      idempotencyKey: 'idem-key-1'
    });
    assert.strictEqual(replay.idempotentReplay, true);
    assert.strictEqual(replay.transaction.transactionId, first.transaction.transactionId);

    await assert.rejects(
      () => modCustom.manager.createOrder({
        provider: 'mocktest',
        referenceId: 'ORD-IDEM-1',
        amountMinor: 12000, // tampered amount
        currency: 'INR',
        idempotencyKey: 'idem-key-1'
      }),
      IdempotencyConflictError
    );
  });

  console.log(`\nALL ${passed} PAYMENT MODULE SMOKE TESTS PASSED.`);
}

runTests().catch(err => {
  console.error('SMOKE TEST FAILED:', err);
  process.exit(1);
});
