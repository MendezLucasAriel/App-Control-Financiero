import { Router } from 'express';
import { subscribeTransactionChanges, unsubscribeTransactionChanges } from '../services/eventBus.js';

const router = Router();

router.get('/', (req, res) => {
  try {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    if (res.flushHeaders) {
      res.flushHeaders();
    }

    // Send initial handshake
    res.write(`data: ${JSON.stringify({ type: 'connected', timestamp: new Date().toISOString() })}\n\n`);

    const onTransactionChange = (payload) => {
      try {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      } catch (err) {
        console.error('[SSE] Error sending transaction_change event:', err.message);
      }
    };

    subscribeTransactionChanges(onTransactionChange);

    // Keepalive ping every 30 seconds to prevent timeout
    const keepAliveInterval = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(keepAliveInterval);
      }
    }, 30000);

    req.on('close', () => {
      clearInterval(keepAliveInterval);
      unsubscribeTransactionChanges(onTransactionChange);
      res.end();
    });
  } catch (err) {
    console.error('[SSE] Connection error:', err.message);
    if (!res.headersSent) {
      res.status(500).json({ success: false, error: err.message });
    }
  }
});

export default router;
