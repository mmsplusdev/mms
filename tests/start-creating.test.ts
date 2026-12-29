import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { DEMO_PASSWORD, startTestServer, type TestServer } from './helpers.ts';

let srv: TestServer;
before(async () => {
  srv = await startTestServer();
});
after(async () => {
  await srv.close();
});

describe('start creating', () => {
  test('a reader switches to a creator account and keeps their session and wallet', async () => {
    const c = srv.client();
    const reg = await c.post('/api/auth/register', { name: 'Kemi Reader', email: 'kemi@example.com', password: 'kemi-password-1', acceptTerms: true });
    const alertsBefore = srv.email.sent.filter((m) => m.template === 'staff_alert').length;
    assert.equal(reg.json.user.role, 'reader');
    assert.equal((await c.get('/api/creator/dashboard')).status, 403);

    const res = await c.post('/api/auth/start-creating', { role: 'creator' });
    assert.equal(res.status, 200);
    assert.equal(res.json.user.role, 'creator');
    assert.ok(res.json.wallet, 'the wallet comes back with the new session');
    assert.equal((await c.get('/api/auth/me')).json.user.role, 'creator');
    assert.equal((await c.get('/api/creator/dashboard')).status, 200);

    // The editors hear about the new writer.
    assert.ok(srv.email.sent.filter((m) => m.template === 'staff_alert').length > alertsBefore);

    // Asking again changes nothing.
    const again = await c.post('/api/auth/start-creating', { role: 'publisher' });
    assert.equal(again.status, 200);
    assert.equal(again.json.user.role, 'creator');
  });

  test('a reader can become a publisher, but never an admin', async () => {
    const c = srv.client();
    // Sign-ups are rate limited per network, so use a seeded reader here.
    assert.equal((await c.post('/api/auth/login', { email: 'exhausted@mmsplus.ng', password: DEMO_PASSWORD })).status, 200);
    assert.equal((await c.post('/api/auth/start-creating', { role: 'admin' })).status, 400);
    const res = await c.post('/api/auth/start-creating', { role: 'publisher' });
    assert.equal(res.json.user.role, 'publisher');
  });

  test('signed-out visitors cannot use it', async () => {
    assert.equal((await srv.client().post('/api/auth/start-creating', { role: 'creator' })).status, 401);
  });
});
