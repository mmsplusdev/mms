import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { startTestServer, type TestServer } from './helpers.ts';

let srv: TestServer;
before(async () => {
  srv = await startTestServer();
});
after(async () => {
  await srv.close();
});

const as = async (email: string, password?: string) => {
  const c = srv.client();
  await c.login(email, password);
  return c;
};

const STORY = {
  subtitle: 'What the new single window means for importers.',
  category: 'Single story',
  fullContent:
    'The Nigerian Ports Economic Regulatory Agency has set out a four-year plan that begins in January, with new rules for charges at every terminal in Lagos.\n\nThe second paragraph is for readers who unlock the story.\n\nThe third paragraph closes it.',
  summary: Array.from({ length: 120 }, (_, i) => `word${i}`).join(' '),
  storyFormat: 'short',
  declarations: ['ownership', 'original', 'ai_check', 'human_review', 'approval'],
};

describe('human editors, added by a super admin', () => {
  let editorId = '';

  test('a new address gets an account with its profile, the editor role and a week-long link to choose a password', async () => {
    const admin = await as('admin@mmsplus.ng');
    const before = srv.email.sent.length;
    const r = await admin.post('/api/admin/editors', {
      email: ' Ngozi.Eze@Example.com ',
      name: 'Ngozi Eze',
      headline: 'Senior Editor, Maritime',
      bio: 'Fifteen years on the ports beat.',
      phone: '+2348030000000',
      location: 'Lagos',
      avatarUrl: 'https://example.com/ngozi.jpg',
    });
    assert.equal(r.status, 201, r.text);
    editorId = r.json.editor.id;
    assert.equal(r.json.editor.email, 'ngozi.eze@example.com');
    assert.equal(r.json.editor.headline, 'Senior Editor, Maritime');
    assert.equal(r.json.editor.avatarUrl, 'https://example.com/ngozi.jpg');
    assert.equal(r.json.editor.lastSignInAt, null);
    assert.match(r.json.message, /choose a password; it works for 7 days/);

    await srv.settle();
    const mail = srv.email.sent.slice(before).find((m) => m.template === 'editor_invite') as { to: string; newAccount: boolean; link: string } | undefined;
    assert.ok(mail, 'the welcome email is sent');
    assert.equal(mail.to, 'ngozi.eze@example.com');
    assert.equal(mail.newAccount, true);
    assert.match(mail.link, /\/reset-password\?token=[^&]+&welcome=editor$/);
    const token = decodeURIComponent(new URL(mail.link).searchParams.get('token')!);
    const expires = await srv.db.one<{ days: number }>(
      "SELECT round(extract(epoch FROM expires_at - now()) / 86400)::int AS days FROM email_tokens WHERE user_id = $1 AND purpose = 'reset_password'",
      [editorId]
    );
    assert.equal(expires?.days, 7);

    // The link sets their password; then they sign in with the editor's permissions only.
    const set = await srv.client().post('/api/auth/reset-password', { token, password: 'Editor-Password-789' });
    assert.equal(set.status, 200, set.text);
    const ngozi = await as('ngozi.eze@example.com', 'Editor-Password-789');
    const me = (await ngozi.get('/api/auth/me')).json.user;
    assert.deepEqual(me.staffRoles, ['editor']);
    assert.deepEqual(me.permissions, ['moderation']);
    assert.equal((await ngozi.get('/api/admin/articles')).status, 200);

    const audit = await srv.db.one<{ n: number }>("SELECT count(*)::int AS n FROM admin_audit_log WHERE action = 'editor.add' AND target_id = $1", [editorId]);
    assert.equal(audit?.n, 1);
  });

  test('editors work on stories only: no money, advertising, users, settings or support', async () => {
    const ngozi = await as('ngozi.eze@example.com', 'Editor-Password-789');
    for (const path of ['/api/admin/withdrawals', '/api/admin/settings', '/api/admin/users?q=a', '/api/admin/advertisers?status=all', '/api/admin/campaigns?status=all', '/api/admin/editors', '/api/admin/ai']) {
      assert.equal((await ngozi.get(path)).status, 403, path);
    }
    assert.equal((await ngozi.post('/api/admin/ad-categories', { label: 'Tugboats' })).status, 403);
    assert.equal((await ngozi.post('/api/admin/editors', { email: 'friend@example.com', name: 'A Friend' })).status, 403, 'editors cannot add editors');
  });

  test('an existing account keeps its password and profile; only empty details are filled in', async () => {
    const admin = await as('admin@mmsplus.ng');
    const before = await srv.db.one<{ bio: string; name: string }>("SELECT bio, name FROM users WHERE email = 'zainab@mmsplus.ng'");
    const r = await admin.post('/api/admin/editors', { email: 'zainab@mmsplus.ng', name: 'Someone Else', bio: 'Replaced?', location: 'Kano' });
    assert.equal(r.status, 201, r.text);
    assert.match(r.json.message, /already had an account/);
    const after = await srv.db.one<{ bio: string; name: string }>("SELECT bio, name FROM users WHERE email = 'zainab@mmsplus.ng'");
    assert.equal(after?.name, before?.name);
    if (before?.bio) assert.equal(after?.bio, before.bio);
    await srv.settle();
    const mail = srv.email.sent.filter((m) => m.template === 'editor_invite').at(-1) as { newAccount: boolean; link: string };
    assert.equal(mail.newAccount, false);
    assert.match(mail.link, /\/editorial$/);
    // Their password still works.
    const zainab = await as('zainab@mmsplus.ng');
    assert.ok((await zainab.get('/api/auth/me')).json.user.permissions.includes('moderation'));
  });

  test('duplicates, super admins and a missing name are refused', async () => {
    const admin = await as('admin@mmsplus.ng');
    assert.equal((await admin.post('/api/admin/editors', { email: 'ngozi.eze@example.com' })).status, 409);
    assert.equal((await admin.post('/api/admin/editors', { email: 'admin@mmsplus.ng' })).status, 409);
    assert.equal((await admin.post('/api/admin/editors', { email: 'nobody-yet@example.com' })).status, 400);
    assert.equal((await admin.post('/api/admin/editors', { email: 'not-an-email', name: 'X Y' })).status, 400);
    assert.equal((await admin.post('/api/admin/editors', { email: 'pic@example.com', name: 'Pic Test', avatarUrl: 'javascript:alert(1)' })).status, 400);
  });

  test('the list shows each editor, and the welcome email can be sent again', async () => {
    const admin = await as('admin@mmsplus.ng');
    const list = (await admin.get('/api/admin/editors')).json.editors as Array<{ email: string; lastSignInAt: string | null; addedBy: string | null }>;
    const ngozi = list.find((e) => e.email === 'ngozi.eze@example.com')!;
    assert.ok(ngozi.lastSignInAt, 'she has signed in');
    assert.ok(ngozi.addedBy);
    assert.ok(list.some((e) => e.email === 'editor@mmsplus.ng'));
    const resent = await admin.post(`/api/admin/editors/${editorId}/resend`);
    assert.equal(resent.status, 200, resent.text);
    await srv.settle();
    const mail = srv.email.sent.filter((m) => m.template === 'editor_invite').at(-1) as { to: string; newAccount: boolean };
    assert.equal(mail.to, 'ngozi.eze@example.com');
    assert.equal(mail.newAccount, false, 'someone who has signed in is pointed to the desk, not a new password');
  });

  test('removing an editor takes the desk away at once and keeps their account', async () => {
    const admin = await as('admin@mmsplus.ng');
    const zainabId = (await srv.db.one<{ id: string }>("SELECT id FROM users WHERE email = 'zainab@mmsplus.ng'"))!.id;
    assert.equal((await admin.delete(`/api/admin/editors/${zainabId}`)).status, 200);
    assert.equal((await admin.delete(`/api/admin/editors/${zainabId}`)).status, 404);
    const zainab = await as('zainab@mmsplus.ng');
    assert.equal((await zainab.get('/api/admin/articles')).status, 403);
    assert.equal((await zainab.get('/api/creator/dashboard')).status, 200, 'her own studio is untouched');
  });
});

describe('editors edit submitted stories', () => {
  let articleId = '';

  test('an editor reads the whole story, edits it, and the free part follows the new first paragraph', async () => {
    const chidi = await as('creator@mmsplus.ng');
    const sub = await chidi.post('/api/creator/articles', { ...STORY, title: 'NPERA plans four-year reform', action: 'submit' });
    assert.equal(sub.status, 201, sub.text);
    articleId = sub.json.articleId;

    const editor = await as('editor@mmsplus.ng');
    const got = await editor.get(`/api/admin/articles/${articleId}/content`);
    assert.equal(got.status, 200, got.text);
    assert.match(got.json.story.fullContent, /The third paragraph closes it/);

    const edited = await editor.patch(`/api/admin/articles/${articleId}/content`, {
      ...got.json.story,
      title: 'NPERA sets out a four-year port reform from 2027',
      fullContent: `A new opening paragraph, written by the editor, that leads with the news for importers at every terminal in Lagos and beyond this year.\n\n${got.json.story.fullContent}`,
      note: 'Led with the news.',
    });
    assert.equal(edited.status, 200, edited.text);
    assert.deepEqual(edited.json.changed, ['headline', 'story text']);

    const row = await srv.db.one<{ title: string; preview_content: string; status: string }>('SELECT title, preview_content, status FROM articles WHERE id = $1', [articleId]);
    assert.equal(row?.title, 'NPERA sets out a four-year port reform from 2027');
    assert.match(row!.preview_content, /^A new opening paragraph, written by the editor/);
    assert.equal(row?.status, 'pending_review', 'editing does not decide the story');

    const audit = await srv.db.one<{ details: { note?: string } }>("SELECT details FROM admin_audit_log WHERE action = 'article.edit' AND target_id = $1", [articleId]);
    assert.equal(audit?.details.note, 'Led with the news.');

    // Saving again with nothing changed writes nothing.
    const same = await editor.get(`/api/admin/articles/${articleId}/content`);
    const again = await editor.patch(`/api/admin/articles/${articleId}/content`, same.json.story);
    assert.deepEqual(again.json.changed, []);
  });

  test('drafts cannot be edited, and nobody but staff can edit', async () => {
    const chidi = await as('creator@mmsplus.ng');
    const draft = await chidi.post('/api/creator/articles', { category: 'Single story', title: 'Just a draft', action: 'draft' });
    const editor = await as('editor@mmsplus.ng');
    const story = { title: 'X', subtitle: '', summary: '', fullContent: 'Text.', category: 'Single story' };
    assert.equal((await editor.patch(`/api/admin/articles/${draft.json.articleId}/content`, story)).status, 409);
    assert.equal((await (await as('reader@mmsplus.ng')).patch(`/api/admin/articles/${articleId}/content`, story)).status, 403);
    assert.equal((await chidi.patch(`/api/admin/articles/${articleId}/content`, story)).status, 403);
  });

  test('an editor never reviews, edits or decides their own story', async () => {
    const editor = await as('editor@mmsplus.ng');
    const me = (await editor.get('/api/auth/me')).json.user;
    await srv.db.query('UPDATE articles SET author_id = $1 WHERE id = $2', [me.id, articleId]);
    assert.equal((await editor.get(`/api/admin/articles/${articleId}/content`)).status, 403);
    assert.equal((await editor.post(`/api/admin/articles/${articleId}/start-review`)).status, 403);
    const approve = await editor.post(`/api/admin/articles/${articleId}/approve`, {});
    assert.equal(approve.status, 403);
    assert.match(approve.json.error, /your own story/);
    // A super admin can.
    const admin = await as('admin@mmsplus.ng');
    assert.equal((await admin.post(`/api/admin/articles/${articleId}/start-review`)).status, 200);
  });
});
