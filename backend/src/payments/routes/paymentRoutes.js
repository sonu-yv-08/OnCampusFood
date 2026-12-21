'use strict';

const express = require('express');
const { PaymentError, PaymentValidationError } = require('../errors/PaymentErrors');
const { assertNoRawCardData } = require('../utils/security');

/**
 * Standalone Express router for the isolated payments module.
 *
 * IMPORTANT: This router is NOT mounted in backend/server.js yet.
 * When integrating later, mount behind your backend authentication middleware
 * (except the provider-signed webhook endpoint, which must verify raw body signatures).
 *
 * Example future mount:
 *   const { createPaymentModule } = require('./src/payments');
 *   const payments = createPaymentModule();
 *   app.use('/api/payments', payments.router);
 */
function createPaymentRouter(manager) {
  const router = express.Router();

  function asyncHandler(fn) {
    return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  }

  // List registered providers and their capability/configuration status (no secrets exposed)
  router.get('/providers', (req, res) => {
    const onlyEnabled = String(req.query.enabled || '').toLowerCase() === 'true';
    const providers = onlyEnabled ? manager.listEnabledProviders() : manager.listProviders();
    res.json({ ok: true, providers });
  });

  // Create payment order (amountMinor MUST be computed server-side before calling in production)
  router.post(
    '/orders',
    asyncHandler(async (req, res) => {
      assertNoRawCardData(req.body);
      const idempotencyKey = String(req.headers['idempotency-key'] || req.body?.idempotencyKey || '').trim() || null;
      const result = await manager.createOrder({
        provider: req.body?.provider || null,
        referenceId: req.body?.referenceId,
        amountMinor: req.body?.amountMinor,
        currency: req.body?.currency || 'INR',
        idempotencyKey,
        customer: req.body?.customer || null,
        metadata: req.body?.metadata || {},
        notes: req.body?.notes || {}
      });
      res.status(result.idempotentReplay ? 200 : 201).json({ ok: true, ...result });
    })
  );

  // Initiate checkout session
  router.post(
    '/:transactionId/initiate',
    asyncHandler(async (req, res) => {
      assertNoRawCardData(req.body);
      const result = await manager.initiatePayment({
        transactionId: req.params.transactionId,
        provider: req.body?.provider || null,
        method: req.body?.method || null,
        returnUrl: req.body?.returnUrl || null,
        metadata: req.body?.metadata || {}
      });
      res.json({ ok: true, ...result });
    })
  );

  // Verify payment signature/status on the backend
  router.post(
    '/:transactionId/verify',
    asyncHandler(async (req, res) => {
      assertNoRawCardData(req.body);
      const result = await manager.verifyPayment({
        transactionId: req.params.transactionId,
        provider: req.body?.provider || null,
        payload: req.body?.payload || {}
      });
      res.json({ ok: true, ...result });
    })
  );

  // Retrieve transaction status
  router.get(
    '/:transactionId/status',
    asyncHandler(async (req, res) => {
      const result = await manager.getPaymentStatus({
        transactionId: req.params.transactionId,
        provider: req.query.provider || null
      });
      res.json({ ok: true, ...result });
    })
  );

  // Process full or partial refund
  router.post(
    '/:transactionId/refund',
    asyncHandler(async (req, res) => {
      const idempotencyKey = String(req.headers['idempotency-key'] || req.body?.idempotencyKey || '').trim() || null;
      const result = await manager.processRefund({
        transactionId: req.params.transactionId,
        amountMinor: req.body?.amountMinor ?? null,
        reason: req.body?.reason || '',
        idempotencyKey
      });
      res.status(201).json({ ok: true, ...result });
    })
  );

  // Reconcile transaction state with provider
  router.post(
    '/:transactionId/reconcile',
    asyncHandler(async (req, res) => {
      const result = await manager.reconcileTransaction({
        transactionId: req.params.transactionId
      });
      res.json({ ok: true, ...result });
    })
  );

  // List stored transactions
  router.get(
    '/transactions',
    asyncHandler(async (req, res) => {
      const items = await manager.listTransactions({
        provider: req.query.provider || null,
        status: req.query.status || null,
        limit: req.query.limit || 100
      });
      res.json({ ok: true, transactions: items });
    })
  );

  // Provider webhook receiver (note: mount with express.raw for exact signature verification in production)
  router.post(
    '/webhooks/:provider',
    asyncHandler(async (req, res) => {
      const provider = String(req.params.provider || '').trim().toLowerCase();
      if (!provider) throw new PaymentValidationError('Provider parameter is required.');
      const rawBody = Buffer.isBuffer(req.body) ? req.body : JSON.stringify(req.body || {});
      const result = await manager.processWebhook({
        provider,
        rawBody,
        headers: req.headers
      });
      res.json({ ok: true, ...result });
    })
  );

  // Scoped error handler for payment errors
  router.use((err, _req, res, _next) => {
    if (err instanceof PaymentError) {
      return res.status(err.statusCode).json({ ok: false, ...err.toJSON() });
    }
    return res.status(500).json({
      ok: false,
      error: 'PaymentModuleError',
      code: 'INTERNAL_PAYMENT_ERROR',
      message: 'An unexpected payment error occurred.'
    });
  });

  return router;
}

module.exports = { createPaymentRouter };
