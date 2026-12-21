'use strict';

const crypto = require('crypto');
const {
  assertNoRawCardData,
  assertValidAmountMinor,
  assertRequiredString,
  hashRequestFingerprint
} = require('../utils/security');
const {
  CapabilityNotSupportedError,
  IdempotencyConflictError,
  TransactionNotFoundError,
  PaymentValidationError
} = require('../errors/PaymentErrors');
const { SettlementCapability } = require('../interfaces/SettlementCapability');

/**
 * Central orchestrator for all payment lifecycle operations.
 * Completely independent of OnCampusFood orders, users, sellers, or frontend.
 */
class PaymentManager {
  constructor({ factory, store }) {
    this.factory = factory;
    this.store = store;
  }

  listProviders() {
    return this.factory.listAllProviders();
  }

  listEnabledProviders() {
    return this.factory.listEnabledProviders();
  }

  /**
   * Create a payment order.
   * Caller MUST compute `amountMinor` on the backend from trusted item prices —
   * never pass raw client-submitted totals.
   */
  async createOrder({
    provider = null,
    referenceId,
    amountMinor,
    currency = 'INR',
    idempotencyKey = null,
    customer = null,
    metadata = {},
    notes = {}
  }) {
    assertNoRawCardData({ customer, metadata, notes });
    const cleanRef = assertRequiredString(referenceId, 'referenceId', 120);
    const amount = assertValidAmountMinor(amountMinor, currency);

    const adapter = this.factory.getProvider(provider);
    if (!adapter.capabilities.orders) {
      throw new CapabilityNotSupportedError(adapter.providerName, 'orders');
    }

    const fingerprint = hashRequestFingerprint({
      provider: adapter.providerName,
      referenceId: cleanRef,
      amountMinor: amount.amountMinor,
      currency: amount.currency
    });

    if (idempotencyKey) {
      const existingKey = await this.store.getIdempotencyRecord(idempotencyKey);
      if (existingKey) {
        if (existingKey.fingerprint !== fingerprint) {
          throw new IdempotencyConflictError(idempotencyKey);
        }
        const existingTx = await this.store.getTransaction(existingKey.transactionId);
        if (existingTx) {
          return { transaction: existingTx, idempotentReplay: true };
        }
      }
    }

    const transactionId = `tx_${crypto.randomUUID().replace(/-/g, '')}`;
    const providerOrder = await adapter.createOrder({
      transactionId,
      referenceId: cleanRef,
      amountMinor: amount.amountMinor,
      currency: amount.currency,
      customer,
      metadata,
      notes
    });

    const record = await this.store.saveTransaction({
      transactionId,
      referenceId: cleanRef,
      provider: adapter.providerName,
      providerOrderId: providerOrder?.providerOrderId || null,
      providerPaymentId: null,
      amountMinor: amount.amountMinor,
      currency: amount.currency,
      status: 'CREATED',
      idempotencyKey: idempotencyKey || null,
      refundedAmountMinor: 0,
      providerPayload: providerOrder?.checkoutData || null
    });

    if (idempotencyKey) {
      await this.store.saveIdempotencyRecord(idempotencyKey, {
        fingerprint,
        transactionId: record.transactionId
      });
    }

    return { transaction: record, idempotentReplay: false };
  }

  async initiatePayment({ transactionId, provider = null, method = null, returnUrl = null, metadata = {} }) {
    assertNoRawCardData({ method, metadata });
    const tx = await this.store.getTransaction(assertRequiredString(transactionId, 'transactionId'));
    if (!tx) throw new TransactionNotFoundError(transactionId);

    const adapter = this.factory.getProvider(provider || tx.provider);
    if (!adapter.capabilities.checkoutInitiation) {
      throw new CapabilityNotSupportedError(adapter.providerName, 'checkoutInitiation');
    }

    const result = await adapter.initiatePayment({
      transaction: tx,
      method,
      returnUrl,
      metadata
    });

    const updated = await this.store.saveTransaction({
      ...tx,
      status: 'PENDING',
      paymentMethod: method || tx.paymentMethod || null,
      checkoutSession: result || null
    });

    return { transaction: updated, initiation: result };
  }

  async verifyPayment({ transactionId, provider = null, payload = {} }) {
    assertNoRawCardData(payload);
    const tx = await this.store.getTransaction(assertRequiredString(transactionId, 'transactionId'));
    if (!tx) throw new TransactionNotFoundError(transactionId);

    const adapter = this.factory.getProvider(provider || tx.provider);
    if (!adapter.capabilities.verification) {
      throw new CapabilityNotSupportedError(adapter.providerName, 'verification');
    }

    const verification = await adapter.verifyPayment({
      transaction: tx,
      payload
    });

    const nextStatus = verification?.verified ? 'PAID' : 'FAILED';
    const updated = await this.store.saveTransaction({
      ...tx,
      status: nextStatus,
      providerPaymentId: verification?.providerPaymentId || tx.providerPaymentId,
      verifiedAt: verification?.verified ? new Date().toISOString() : null
    });

    return { transaction: updated, verification };
  }

  async getPaymentStatus({ transactionId, provider = null }) {
    const tx = await this.store.getTransaction(assertRequiredString(transactionId, 'transactionId'));
    if (!tx) throw new TransactionNotFoundError(transactionId);

    const adapter = this.factory.getProvider(provider || tx.provider);
    if (!adapter.capabilities.statusRetrieval) {
      throw new CapabilityNotSupportedError(adapter.providerName, 'statusRetrieval');
    }

    const providerStatus = await adapter.getPaymentStatus({ transaction: tx });
    return { transaction: tx, providerStatus };
  }

  async processRefund({ transactionId, amountMinor = null, reason = '', idempotencyKey = null }) {
    const tx = await this.store.getTransaction(assertRequiredString(transactionId, 'transactionId'));
    if (!tx) throw new TransactionNotFoundError(transactionId);
    if (tx.status !== 'PAID' && tx.status !== 'PARTIALLY_REFUNDED') {
      throw new PaymentValidationError(`Transaction "${transactionId}" in status "${tx.status}" cannot be refunded.`);
    }

    const refundable = tx.amountMinor - (tx.refundedAmountMinor || 0);
    const refundAmount = amountMinor === null ? refundable : Number(amountMinor);
    if (!Number.isSafeInteger(refundAmount) || refundAmount <= 0 || refundAmount > refundable) {
      throw new PaymentValidationError(`Refund amount must be between 1 and ${refundable} ${tx.currency} minor units.`);
    }

    const adapter = this.factory.getProvider(tx.provider);
    if (!adapter.capabilities.refunds) {
      throw new CapabilityNotSupportedError(adapter.providerName, 'refunds');
    }

    const refundId = `rf_${crypto.randomUUID().replace(/-/g, '')}`;
    const providerRefund = await adapter.processRefund({
      transaction: tx,
      refundId,
      amountMinor: refundAmount,
      reason: String(reason || '').trim().slice(0, 200),
      idempotencyKey
    });

    const refundRecord = await this.store.saveRefund({
      refundId,
      transactionId: tx.transactionId,
      provider: tx.provider,
      providerRefundId: providerRefund?.providerRefundId || null,
      amountMinor: refundAmount,
      currency: tx.currency,
      reason: String(reason || '').trim().slice(0, 200),
      status: providerRefund?.status || 'PENDING'
    });

    const totalRefunded = (tx.refundedAmountMinor || 0) + refundAmount;
    const updatedTx = await this.store.saveTransaction({
      ...tx,
      refundedAmountMinor: totalRefunded,
      status: totalRefunded >= tx.amountMinor ? 'REFUNDED' : 'PARTIALLY_REFUNDED'
    });

    return { transaction: updatedTx, refund: refundRecord };
  }

  async processWebhook({ provider, rawBody, headers = {} }) {
    const adapter = this.factory.getProvider(provider);
    if (!adapter.capabilities.webhooks) {
      throw new CapabilityNotSupportedError(adapter.providerName, 'webhooks');
    }

    const event = await adapter.processWebhook({ rawBody, headers });
    const eventId = event?.eventId || null;

    if (eventId && (await this.store.hasWebhookEvent(adapter.providerName, eventId))) {
      return { duplicate: true, eventId, status: 'IGNORED_DUPLICATE' };
    }

    if (eventId) {
      await this.store.markWebhookEventProcessed(adapter.providerName, eventId, 'PROCESSED');
    }

    if (event?.providerOrderId && event?.normalizedStatus) {
      const tx = await this.store.findByProviderOrderId(adapter.providerName, event.providerOrderId);
      if (tx) {
        await this.store.saveTransaction({
          ...tx,
          status: event.normalizedStatus,
          providerPaymentId: event.providerPaymentId || tx.providerPaymentId,
          lastWebhookEventId: eventId
        });
      }
    }

    return { duplicate: false, event };
  }

  async reconcileTransaction({ transactionId }) {
    const tx = await this.store.getTransaction(assertRequiredString(transactionId, 'transactionId'));
    if (!tx) throw new TransactionNotFoundError(transactionId);

    const adapter = this.factory.getProvider(tx.provider);
    if (!adapter.capabilities.reconciliation) {
      throw new CapabilityNotSupportedError(adapter.providerName, 'reconciliation');
    }

    const report = await adapter.reconcileTransaction({ transaction: tx });
    return { transaction: tx, reconciliation: report };
  }

  /**
   * Separate settlement capability check so core payments never assume
   * every gateway supports marketplace split payouts.
   */
  getSettlementCapability(provider) {
    const adapter = this.factory.getProvider(provider);
    SettlementCapability.assertSupported(adapter);
    return adapter.settlement;
  }

  async listTransactions(filters = {}) {
    return this.store.listTransactions(filters);
  }
}

module.exports = { PaymentManager };
