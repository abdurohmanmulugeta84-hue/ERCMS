/**
 * Notifications tests — mirrors backend/notifications/tests/test_notifications.py exactly.
 */
const supertest = require('supertest');
const app = require('../src/index');
const { prisma, makeUser, cleanDb } = require('./helpers');

const NOTIF_URL = '/api/notifications/';

async function login(username) {
  const res = await supertest(app).post('/api/auth/login/').send({ username, password: 'Pass123!' });
  return res.body.token;
}

let user1, user2, n1, n2, n3;

beforeEach(async () => {
  await cleanDb();
  user1 = await makeUser('n_user1', 'member');
  user2 = await makeUser('n_user2', 'member');
  n1 = await prisma.notification.create({ data: { recipientId: user1.id, title: 'Hello', message: 'Msg 1', notificationType: 'general' } });
  n2 = await prisma.notification.create({ data: { recipientId: user1.id, title: 'Hello 2', message: 'Msg 2', notificationType: 'payout_processed' } });
  n3 = await prisma.notification.create({ data: { recipientId: user2.id, title: 'Other', message: 'Other', notificationType: 'general' } });
});
afterAll(async () => { await cleanDb(); await prisma.$disconnect(); });

describe('Notifications', () => {
  test('user sees only own notifications', async () => {
    const token = await login('n_user1');
    const res = await supertest(app).get(NOTIF_URL).set('Authorization', `Token ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.length).toBe(2);
  });

  test('unread filter', async () => {
    const token = await login('n_user1');
    const res = await supertest(app).get(`${NOTIF_URL}?unread=true`).set('Authorization', `Token ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.length).toBe(2);
  });

  test('mark single read', async () => {
    const token = await login('n_user1');
    const res = await supertest(app).patch(`${NOTIF_URL}${n1.id}/read/`).set('Authorization', `Token ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.is_read).toBe(true);
  });

  test('mark all read', async () => {
    const token = await login('n_user1');
    const res = await supertest(app).post(`${NOTIF_URL}mark-read/`).set('Authorization', `Token ${token}`);
    expect(res.status).toBe(200);
    const after = await supertest(app).get(`${NOTIF_URL}?unread=true`).set('Authorization', `Token ${token}`);
    expect(after.body.length).toBe(0);
  });

  test('unread count', async () => {
    const token = await login('n_user1');
    const res = await supertest(app).get(`${NOTIF_URL}unread-count/`).set('Authorization', `Token ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.unread_count).toBe(2);
  });

  test('cannot mark another user notification', async () => {
    const token = await login('n_user1');
    const res = await supertest(app).patch(`${NOTIF_URL}${n3.id}/read/`).set('Authorization', `Token ${token}`);
    expect(res.status).toBe(403);
  });

  test('unauthenticated cannot list', async () => {
    const res = await supertest(app).get(NOTIF_URL);
    expect(res.status).toBe(401);
  });
});
