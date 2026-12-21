'use strict';

/**
 * Typed error hierarchy for the Universal Multi-Provider Payment Gateway Module.
 * Never include raw secrets, credentials, or card details in error messages or details.
 */
class PaymentError extends Error {
  constructor(message, { code = 'PAYMENT_ERROR', statusCode = 500, provider = null, details = null } = {}) {
    super(message);
    this.name = this.constructor.name;
    this.code = code;
    this.statusCode = statusCode;
    this.provider = provider;
    this.details = details;
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, this.constructor);
    }
  }

  toJSON() {
    return {
      error: this.name,
      code: this.code,
      message: this.message,
      provider: this.provider,
      ...(this.details ? { details: this.details } : {})
    };
  }
}

class PaymentValidationError extends PaymentError {
  constructor(message, details = null) {
    super(message, { code: 'PAYMENT_VALIDATION_ERROR', statusCode: 400, details });
  }
}

class ProviderNotFoundError extends PaymentError {
  constructor(provider) {
    super(`Payment provider "${provider}" is not registered.`, {
      code: 'PROVIDER_NOT_FOUND',
      statusCode: 404,
      provider
    });
  }
}

class ProviderDisabledError extends PaymentError {
  constructor(provider) {
    super(`Payment provider "${provider}" is disabled via configuration.`, {
      code: 'PROVIDER_DISABLED',
      statusCode: 503,
      provider
    });
  }
}

class ProviderNotConfiguredError extends PaymentError {
  constructor(provider, missingKeys = []) {
    super(
      `Payment provider "${provider}" is enabled but missing required environment variables: ${missingKeys.join(', ') || 'unknown'}.`,
      {
        code: 'PROVIDER_NOT_CONFIGURED',
        statusCode: 503,
        provider,
        details: { missingKeys }
      }
    );
  }
}

class ProviderNotImplementedError extends PaymentError {
  constructor(provider, operation) {
    super(
      `Operation "${operation}" is not yet integrated for provider "${provider}". Configure the official SDK/API adapter before enabling production traffic.`,
      {
        code: 'PROVIDER_NOT_IMPLEMENTED',
        statusCode: 501,
        provider,
        details: { operation }
      }
    );
  }
}

class CapabilityNotSupportedError extends PaymentError {
  constructor(provider, capability) {
    super(`Provider "${provider}" does not declare support for capability "${capability}".`, {
      code: 'CAPABILITY_NOT_SUPPORTED',
      statusCode: 501,
      provider,
      details: { capability }
    });
  }
}

class SignatureVerificationError extends PaymentError {
  constructor(provider, message = 'Invalid payment or webhook signature.') {
    super(message, {
      code: 'SIGNATURE_VERIFICATION_FAILED',
      statusCode: 401,
      provider
    });
  }
}

class IdempotencyConflictError extends PaymentError {
  constructor(key, message = 'A transaction with this idempotency key is already being processed with different parameters.') {
    super(message, {
      code: 'IDEMPOTENCY_CONFLICT',
      statusCode: 409,
      details: { idempotencyKey: key }
    });
  }
}

class TransactionNotFoundError extends PaymentError {
  constructor(transactionId) {
    super(`Transaction "${transactionId}" was not found.`, {
      code: 'TRANSACTION_NOT_FOUND',
      statusCode: 404,
      details: { transactionId }
    });
  }
}

module.exports = {
  PaymentError,
  PaymentValidationError,
  ProviderNotFoundError,
  ProviderDisabledError,
  ProviderNotConfiguredError,
  ProviderNotImplementedError,
  CapabilityNotSupportedError,
  SignatureVerificationError,
  IdempotencyConflictError,
  TransactionNotFoundError
};
