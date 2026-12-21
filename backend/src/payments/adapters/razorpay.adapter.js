'use strict';

const { PaymentProvider } = require('../interfaces/PaymentProvider');
const { SettlementCapability } = require('../interfaces/SettlementCapability');
const { verifyHmacHex } = require('../utils/security');
const { SignatureVerificationError } = require('../errors/PaymentErrors');

/**
 * Razorpay adapter scaffold.
 * Official docs: https://razorpay.com/docs/api/
 * Split settlements capability: Razorpay Route (requires separate activation on merchant account).
 * Status: scaffolded — do NOT mark production-ready until live sandbox tests pass.
 */
class RazorpayAdapter extends PaymentProvider {
  constructor(config = {}) {
    super('razorpay', config, {
      orders: true,
      checkoutInitiation: true,
      verification: true,
      statusRetrieval: true,
      refunds: true,
      webhooks: true,
      reconciliation: true,
      settlements: true, // Razorpay Route
      splitPayments: true,
      methods: ['upi', 'card', 'netbanking', 'wallet', 'emi']
    });
    this.settlement = new SettlementCapability('razorpay');
    this.integrationStatus = 'adapter_scaffold';
  }

  getMissingConfigKeys() {
    const missing = [];
    if (!this.config.keyId) missing.push('RAZORPAY_KEY_ID');
    if (!this.config.keySecret) missing.push('RAZORPAY_KEY_SECRET');
    return missing;
  }

  /**
   * Real Razorpay checkout signature verification (HMAC-SHA256 of order_id|payment_id).
   */
  async verifyPayment({ transaction, payload = {} }) {
    this.assertConfigured();
    const orderId = String(payload.razorpay_order_id || transaction?.providerOrderId || '').trim();
    const paymentId = String(payload.razorpay_payment_id || '').trim();
    const signature = String(payload.razorpay_signature || '').trim();

    if (!orderId || !paymentId || !signature) {
      throw new SignatureVerificationError('razorpay', 'Missing razorpay_order_id, razorpay_payment_id, or razorpay_signature.');
    }

    const valid = verifyHmacHex('sha256', this.config.keySecret, `${orderId}|${paymentId}`, signature);
    if (!valid) {
      throw new SignatureVerificationError('razorpay', 'Invalid Razorpay payment signature.');
    }

    return { verified: true, providerOrderId: orderId, providerPaymentId: paymentId };
  }

  /**
   * Real Razorpay webhook signature verification (HMAC-SHA256 over raw body).
   */
  verifyWebhookSignature(rawBody, signatureHeader) {
    if (!this.config.webhookSecret) return false;
    return verifyHmacHex('sha256', this.config.webhookSecret, rawBody, signatureHeader);
  }
}

module.exports = { RazorpayAdapter };
