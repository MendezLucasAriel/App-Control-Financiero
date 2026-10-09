import { EventEmitter } from 'node:events';

class AppEventBus extends EventEmitter {}

export const eventBus = new AppEventBus();

// Set higher listener limit to support multiple open tabs or clients
eventBus.setMaxListeners(100);

/**
 * Emit transaction changes (created, updated, deleted) to all SSE subscribers.
 * @param {{ action: 'create' | 'update' | 'delete', transaction: Object }} param0
 */
export function notifyTransactionChange({ action, transaction }) {
  eventBus.emit('transaction_change', {
    type: 'transaction_change',
    action,
    transaction,
    timestamp: new Date().toISOString()
  });
}

/**
 * Subscribe a callback to transaction change events.
 * @param {Function} listener
 */
export function subscribeTransactionChanges(listener) {
  eventBus.on('transaction_change', listener);
}

/**
 * Unsubscribe a callback from transaction change events.
 * @param {Function} listener
 */
export function unsubscribeTransactionChanges(listener) {
  eventBus.off('transaction_change', listener);
}
