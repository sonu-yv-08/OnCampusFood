'use strict';

/**
 * Isolated in-memory transaction & idempotency store.
 *
 * Replaceable in the future with Appwrite, PostgreSQL, or Redis by passing
 * any store object implementing the same method signatures to PaymentManager.
 */
class InMemoryTransactionStore {
  constructor() {
    this._transactions = new Map();
    this._idempotencyKeys = new Map(); // key -> { fingerprint, transactionId, createdAt }
    this._webhookEvents = new Map();   // `${provider}:${eventId}` -> { processedAt, status }
    this._refunds = new Map();         // refundId -> refundRecord
  }

  async saveTransaction(record) {
    const now = new Date().toISOString();
    const saved = {
      ...record,
      createdAt: record.createdAt || now,
      updatedAt: now
    };
    this._transactions.set(saved.transactionId, saved);
    return { ...saved };
  }

  async getTransaction(transactionId) {
    const found = this._transactions.get(String(transactionId));
    return found ? { ...found } : null;
  }

  async findByProviderOrderId(provider, providerOrderId) {
    const p = String(provider || '').toLowerCase();
    const id = String(providerOrderId || '');
    for (const tx of this._transactions.values()) {
      if (tx.provider === p && tx.providerOrderId === id) {
        return { ...tx };
      }
    }
    return null;
  }

  async listTransactions({ provider = null, status = null, limit = 100 } = {}) {
    let items = Array.from(this._transactions.values());
    if (provider) {
      const p = String(provider).toLowerCase();
      items = items.filter(t => t.provider === p);
    }
    if (status) {
      const s = String(status).toUpperCase();
      items = items.filter(t => t.status === s);
    }
    items.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    return items.slice(0, Math.min(Math.max(1, Number(limit) || 100), 500)).map(t => ({ ...t }));
  }

  async getIdempotencyRecord(key) {
    const found = this._idempotencyKeys.get(String(key));
    return found ? { ...found } : null;
  }

  async saveIdempotencyRecord(key, { fingerprint, transactionId }) {
    this._idempotencyKeys.set(String(key), {
      fingerprint,
      transactionId,
      createdAt: new Date().toISOString()
    });
  }

  async hasWebhookEvent(provider, eventId) {
    if (!eventId) return false;
    return this._webhookEvents.has(`${String(provider).toLowerCase()}:${String(eventId)}`);
  }

  async markWebhookEventProcessed(provider, eventId, status = 'PROCESSED') {
    if (!eventId) return;
    this._webhookEvents.set(`${String(provider).toLowerCase()}:${String(eventId)}`, {
      status,
      processedAt: new Date().toISOString()
    });
  }

  async saveRefund(refundRecord) {
    const saved = {
      ...refundRecord,
      createdAt: refundRecord.createdAt || new Date().toISOString()
    };
    this._refunds.set(saved.refundId, saved);
    return { ...saved };
  }

  async listRefunds(transactionId) {
    return Array.from(this._refunds.values())
      .filter(r => r.transactionId === String(transactionId))
      .map(r => ({ ...r }));
  }
}

module.exports = { InMemoryTransactionStore };
