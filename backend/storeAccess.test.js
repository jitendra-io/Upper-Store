const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');
const { randomUUID } = require('crypto');

test('store restrictions follow the signed account, including previously issued download links', async t => {
  const secret = randomUUID();
  const account = { email: 'user@example.test', isBanned: false };
  const product = { sha256Checksum: 'test', apkFile: 'https://github.com/example/test/releases/download/v1/test.zip',
    additionalDownloads: [{ label: 'Mobile', url: 'https://github.com/example/test/releases/download/v1/test.apk' }] };
  const doc = { id: 'p', exists: true, data: () => product };
  const db = { collection(name) {
    if (name === 'users') return { doc(uid) {
      assert.equal(uid, 'u');
      return { get: async () => ({ exists: true, data: () => account }) };
    } };
    assert.equal(name, 'products');
    return { doc: () => ({ get: async () => doc }), orderBy: () => ({ get: async () => ({ docs: [doc] }) }) };
  } };
  require.cache[require.resolve('./config/firebase')] = { loaded: true, exports: { db } };
  require.cache[require.resolve('./config/jwtConfig')] = { loaded: true, exports: { getJwtSecret: () => secret } };
  const app = express();
  app.use(express.json());
  const { protect } = require('./middleware/authMiddleware');
  app.get('/account', protect, (_req, res) => res.sendStatus(204));
  app.use('/products', require('./routes/productRoutes'));
  app.use('/reviews', require('./routes/reviewRoutes'));
  app.use('/downloads', require('./routes/downloadRoutes'));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await new Promise(resolve => server.once('listening', resolve));
  const token = jwt.sign({ uid: 'u', role: 'user' }, secret);
  const request = (path, body, auth = token) => fetch('http://127.0.0.1:' + server.address().port + path, {
    headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: 'Bearer ' + auth } : {}) },
    method: body ? 'POST' : 'GET', body: JSON.stringify(body),
  });

  for (const path of ['/products', '/products/p']) {
    const response = await request(path, undefined, null);
    assert.equal(response.status, 200);
    assert.doesNotMatch(await response.text(), /github.com/);
  }
  assert.equal((await request('/downloads/proxy?id=p')).status, 401);
  assert.equal((await request('/downloads/ticket', { id: 'p' }, null)).status, 401);
  const { ticket } = await (await request('/downloads/ticket', { id: 'p', variant: 0 })).json();
  const link = '/downloads/proxy?resolve=edge&ticket=' + ticket;
  assert.equal((await (await request(link)).json()).apkFile, product.additionalDownloads[0].url);
  assert.equal((await request('/products/p', undefined, ticket)).status, 401);
  assert.equal((await request('/account')).status, 204);
  account.isBanned = true;
  assert.equal((await (await request('/account')).json()).code, 'ACCOUNT_BANNED');
  for (const path of ['/products/p', '/products/manage/list', link]) {
    assert.equal((await request(path)).status, 403, path);
  }
  for (const path of ['/reviews/product/p', '/downloads/record', '/products/p/download', '/downloads/ticket']) {
    const result = await request(path, { id: 'p', userEmail: 'other@example.test' });
    assert.equal(result.status, 403, path);
    assert.equal((await result.json()).code, 'ACCOUNT_BANNED');
  }
  account.isBanned = false;
  assert.equal((await request('/account')).status, 204);
  assert.equal((await request('/products/p')).status, 200);
});
