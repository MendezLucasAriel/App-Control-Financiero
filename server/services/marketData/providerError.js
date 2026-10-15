// Error raised by external market data providers. `status` is the HTTP status when there is one.
export class ProviderError extends Error {
  constructor(message, status = null) {
    super(message);
    this.name = 'ProviderError';
    this.status = status;
  }
}
