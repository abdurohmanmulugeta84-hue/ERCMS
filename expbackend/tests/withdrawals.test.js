/**
 * Withdrawals tests — mirrors backend/withdrawals/tests/test_withdrawals.py exactly.
 */
const supertest = require('supertest');
const app = require('../src/index');
const { prisma, makeUser, makeEqub, makeMembership, cleanDb } = require('./helpers');

const WD_URL = '/api/withdrawals/';

async function login(username) {
  const res = await supertest(app).post('/api/auth/login/').send({ username, password: 'Pass123!' });
  return res.body.token;
}

let org, member, equb, ms;

beforeEach(async () => {
  await cleanDb();
  org    = await makeUser('org_wd', 'organizer');
  member = await makeUser('mem_wd', 'member');
  equb   = await makeEqub(org.id, 500);
  ms     = await makeMembership(member.id, equb.id);
});
afterAll(async () => { await cleanDb(); await prisma.$disconnect(); });

describe('WithdrawalSubmit', () => {
  test('member can submit request', async () => {
    const token = await login('mem_wd');
    const res = await supertest(app).post(WD_URL).set('Authorization', `Token ${token}`).send({
      membership: ms.id, reason: 'Moving abroad.',
    });
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('pending');
  });

  test('duplicate pending rejected', async () => {
    const token = await login('mem_wd');
    await supertest(app).post(WD_URL).set('Authorization', `Token ${token}`).send({ membership: ms.id, reason: 'First' });
    const res = await supertest(app).post(WD_URL).set('Authorization', `Token ${token}`).send({ membership: ms.id, reason: 'Second' });
    expect(res.status).toBe(400);
  });

  test('member cannot submit for another member', async () => {
    const other = await makeUser('other_wd', 'member');
    const otherMs = await makeMembership(other.id, equb.id);
    const token = await login('mem_wd');
    const res = await supertest(app).post(WD_URL).set('Authorization', `Token ${token}`).send({
      membership: otherMs.id, reason: 'X',
    });
    expect(res.status).toBe(403);
  });
});

describe('WithdrawalReview', () => {
  let wd;

  beforeEach(async () => {
    const token = await login('mem_wd');
    const r = await supertest(app).post(WD_URL).set('Authorization', `Token ${token}`).send({
      membership: ms.id, reason: 'Leaving',
    });
    wd = r.body;
  });

  test('organizer can approve', async () => {
    const token = await login('org_wd');
    const res = await supertest(app).post(`${WD_URL}${wd.id}/review/`).set('Authorization', `Token ${token}`).send({ decision: 'approved' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('approved');
  });

  test('organizer can reject', async () => {
    const token = await login('org_wd');
    const res = await supertest(app).post(`${WD_URL}${wd.id}/review/`).set('Authorization', `Token ${token}`).send({
      decision: 'rejected', review_note: 'Policy violation.',
    });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('rejected');
  });

  test('member cannot review', async () => {
    const token = await login('mem_wd');
    const res = await supertest(app).post(`${WD_URL}${wd.id}/review/`).set('Authorization', `Token ${token}`).send({ decision: 'approved' });
    expect(res.status).toBe(403);
  });
});
