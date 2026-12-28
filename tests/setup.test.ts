import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { ensureAdmins, parseAdminEmails } from '../server/services/admin-seed.ts';
import { checkPaystackKeys } from '../server/services/paystack.ts';
import { PAYSTACK_TEST_KEY, startTestServer, type TestServer } from './helpers.ts';

/** Production set-up: Paystack keys that belong together, and super admins named in the environment. */

describe('Paystack keys', () => {
  test('a matching pair is accepted and its mode reported', () => {
    const live = checkPaystackKeys('sk_live_abc123', 'pk_live_def456');
    assert.equal(live.mode, 'live');
    assert.equal(live.publicKey, 'pk_live_def456');
    assert.deepEqual(live.problems, []);
    assert.equal(checkPaystackKeys('sk_test_abc', 'pk_test_def').mode, 'test');
  });

  test('mixed modes, swapped keys and a missing secret are caught', () => {
    const mixed = checkPaystackKeys('sk_live_abc', 'pk_test_def');
    assert.equal(mixed.publicKey, null, 'no popup with a key from the other mode');
    assert.match(mixed.problems[0], /live key but the public key is a test key/);

    const swapped = checkPaystackKeys('pk_live_def', 'sk_live_abc');
    assert.equal(swapped.secretKey, null, 'a public key cannot run payments');
    assert.equal(swapped.publicKey, null, 'a secret key is never sent to browsers');
    assert.equal(swapped.problems.length, 2);

    assert.equal(checkPaystackKeys(null, 'pk_live_def').publicKey, null);
    assert.deepEqual(checkPaystackKeys('sk_test_abc', null).problems, []);
  });
});

describe('with a public key', () => {
  let srv: TestServer;
  before(async () => {
    srv = await startTestServer({ env: { PAYSTACK_SECRET_KEY: PAYSTACK_TEST_KEY, PAYSTACK_PUBLIC_KEY: 'pk_test_fake_public_key' } });
  });
  after(async () => {
    await srv.close();
  });

  test('the browser gets the public key and test mode, and checkout returns an access code for the popup', async () => {
    const settings = (await srv.client().get('/api/settings/public')).json;
    assert.equal(settings.paystackPublicKey, 'pk_test_fake_public_key');
    assert.equal(settings.paymentsTestMode, true);
    assert.ok(!JSON.stringify(settings).includes(PAYSTACK_TEST_KEY), 'the secret key never reaches the browser');

    const c = srv.client();
    await c.login('reader@mmsplus.ng');
    const init = await c.post('/api/payments/initiate', { packageId: 'pkg-basic', paymentMethod: 'card' });
    assert.equal(init.status, 201);
    assert.equal(init.json.accessCode, 'x');
    assert.equal(init.json.reference, init.json.payment.transactionRef);
    assert.match(init.json.authorizationUrl, /^https:\/\/checkout\.paystack\.test\//);
  });
});

describe('super admins from ADMIN_EMAILS', () => {
  let srv: TestServer;
  before(async () => {
    srv = await startTestServer();
  });
  after(async () => {
    await srv.close();
  });

  test('addresses are read from a comma-separated list', () => {
    assert.deepEqual(parseAdminEmails(' One@Example.com, two@example.com;two@example.com  not-an-email '), ['one@example.com', 'two@example.com']);
    assert.deepEqual(parseAdminEmails(undefined), []);
  });

  test('missing accounts are created, existing ones promoted, and it is safe to run again', async () => {
    const r1 = await ensureAdmins(srv.db, ['new-admin@example.com', 'creator@mmsplus.ng'], { initialPassword: 'A-temporary-pass-123' });
    assert.deepEqual(r1, { created: 1, promoted: 1, unchanged: 0 });
    const r2 = await ensureAdmins(srv.db, ['new-admin@example.com', 'creator@mmsplus.ng'], { initialPassword: 'Another-password-456' });
    assert.deepEqual(r2, { created: 0, promoted: 0, unchanged: 2 });

    const fresh = srv.client();
    const login = await fresh.post('/api/auth/login', { email: 'new-admin@example.com', password: 'A-temporary-pass-123' });
    assert.equal(login.status, 200, 'the initial password is kept, not replaced on the second run');
    assert.equal(login.json.user.role, 'admin');
    assert.equal(login.json.user.emailVerified, true);
    assert.equal((await fresh.get('/api/admin/overview')).status, 200);

    // The promoted creator keeps their own password.
    const creator = srv.client();
    const back = await creator.post('/api/auth/login', { email: 'creator@mmsplus.ng', password: 'Demo-Password-123' });
    assert.equal(back.json.user.role, 'admin');
  });

  test('without an initial password the new account cannot be signed into until its owner resets it', async () => {
    await ensureAdmins(srv.db, ['reset-me@example.com']);
    const c = srv.client();
    const res = await c.post('/api/auth/login', { email: 'reset-me@example.com', password: 'A-temporary-pass-123' });
    assert.equal(res.status, 401);
    assert.equal((await c.post('/api/auth/forgot-password', { email: 'reset-me@example.com' })).status, 200);
    assert.equal(srv.email.last('reset_password')?.to, 'reset-me@example.com');
  });
});
