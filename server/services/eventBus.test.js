import test from 'node:test';
import assert from 'node:assert/strict';
import {
  eventBus,
  notifyTransactionChange,
  subscribeTransactionChanges,
  unsubscribeTransactionChanges
} from './eventBus.js';

test('EventBus emits and receives transaction_change events', () => {
  let received = null;
  const listener = (data) => {
    received = data;
  };

  subscribeTransactionChanges(listener);

  const mockTx = { id: 999, description: 'Test SSE', amount: 1500 };
  notifyTransactionChange({ action: 'create', transaction: mockTx });

  assert.ok(received, 'Listener should receive event');
  assert.equal(received.type, 'transaction_change');
  assert.equal(received.action, 'create');
  assert.deepEqual(received.transaction, mockTx);
  assert.ok(received.timestamp, 'Event must include timestamp');

  // Cleanup
  unsubscribeTransactionChanges(listener);
});

test('EventBus unsubscribes listener properly', () => {
  let callCount = 0;
  const listener = () => {
    callCount++;
  };

  subscribeTransactionChanges(listener);
  notifyTransactionChange({ action: 'update', transaction: { id: 1 } });
  assert.equal(callCount, 1);

  unsubscribeTransactionChanges(listener);
  notifyTransactionChange({ action: 'delete', transaction: { id: 1 } });
  assert.equal(callCount, 1, 'Unsubscribed listener should not receive events');
});

test('EventBus broadcasts to multiple subscribers', () => {
  let sub1 = false;
  let sub2 = false;

  const listener1 = () => { sub1 = true; };
  const listener2 = () => { sub2 = true; };

  subscribeTransactionChanges(listener1);
  subscribeTransactionChanges(listener2);

  notifyTransactionChange({ action: 'create', transaction: { id: 2 } });

  assert.equal(sub1, true);
  assert.equal(sub2, true);

  unsubscribeTransactionChanges(listener1);
  unsubscribeTransactionChanges(listener2);
});

test('GET /api/events establishes SSE connection with connected handshake', async () => {
  const express = (await import('express')).default;
  const eventsRouter = (await import('../routes/events.js')).default;

  const app = express();
  app.use('/api/events', eventsRouter);

  const server = app.listen(0);
  const port = server.address().port;

  try {
    const controller = new AbortController();
    const res = await fetch(`http://127.0.0.1:${port}/api/events`, {
      signal: controller.signal
    });

    assert.equal(res.headers.get('content-type'), 'text/event-stream');
    assert.equal(res.headers.get('cache-control'), 'no-cache');

    const reader = res.body.getReader();
    const { value } = await reader.read();
    const text = new TextDecoder().decode(value);
    assert.match(text, /"type":"connected"/);

    controller.abort();
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

