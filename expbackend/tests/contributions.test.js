/**
 * Contributions + Payments tests — mirrors backend/contributions/tests/test_contributions.py.
 */
const supertest = require('supertest');
const app = require('../src/index');
const {
  prisma, makeUser, makeEqub, makeMembership, makeContribution, cleanDb,
} = require('./helpers');

const CONTRIB_URL    = '/api/contributions/';
const PAYMENTS_URL   = '/api/contributions/payments/';
const OUTSTANDING_URL = '/api/contributions/outstanding/';

async function login(username) {
  const res = await supertest(app).post('/api/auth/login/').send({ username, password: 'Pass123!' });
  return res.body.token;
}

beforeEach(async () => { await cleanDb(); });
afterAll(async () => { await cleanDb(); await prisma.$disconnect(); });

// ── Submit tests ────────────────────────────────────────────────────────────────
describe('ContributionSubmit', () => {
  let org, tre, mem, mem2, equb, membership;

  beforeEach(async () => {
    org = await makeUser('org_c', 'organizer');
    tre = await makeUser('tre_c', 'treasurer');
    mem = await makeUser('mem_c', 'member');
    mem2 = await makeUser('mem_c2', 'member');
    equb = await makeEqub(org.id, 1000);
    membership = await makeMembership(mem.id, equb.id);
  });

  test('member can submit contribution', async () => {
    const token = await login('mem_c');
    const res = await supertest(app).post(CONTRIB_URL).set('Authorization', `Token ${token}`).send({
      membership: membership.id, amount: 1000, period_label: '2026-10',
    });
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('submitted');
    expect(res.body.transaction_reference).toMatch(/^CONTRIB-/);
  });

  test('duplicate period rejected', async () => {
    const token = await login('mem_c');
    await supertest(app).post(CONTRIB_URL).set('Authorization', `Token ${token}`).send({
      membership: membership.id, amount: 1000, period_label: '2026-10',
    });
    const res = await supertest(app).post(CONTRIB_URL).set('Authorization', `Token ${token}`).send({
      membership: membership.id, amount: 1000, period_label: '2026-10',
    });
    expect(res.status).toBe(400);
  });

  test('wrong amount rejected', async () => {
    const token = await login('mem_c');
    const res = await supertest(app).post(CONTRIB_URL).set('Authorization', `Token ${token}`).send({
      membership: membership.id, amount: 500, period_label: '2026-10',
    });
    expect(res.status).toBe(400);
    expect(res.body.amount).toBeDefined();
  });

  test('pending membership rejected', async () => {
    const pending = await makeMembership(mem2.id, equb.id, 'pending');
    const token = await login('mem_c2');
    const res = await supertest(app).post(CONTRIB_URL).set('Authorization', `Token ${token}`).send({
      membership: pending.id, amount: 1000, period_label: '2026-11',
    });
    expect(res.status).toBe(400);
  });

  test('member cannot submit for another member', async () => {
    await makeMembership(mem2.id, equb.id);
    const token = await login('mem_c');
    const other = await prisma.membership.findFirst({ where: { userId: mem2.id } });
    const res = await supertest(app).post(CONTRIB_URL).set('Authorization', `Token ${token}`).send({
      membership: other.id, amount: 1000, period_label: '2026-10',
    });
    expect(res.status).toBe(403);
  });

  test('treasurer can submit on behalf', async () => {
    const token = await login('tre_c');
    const res = await supertest(app).post(CONTRIB_URL).set('Authorization', `Token ${token}`).send({
      membership: membership.id, amount: 1000, period_label: '2026-12',
    });
    expect(res.status).toBe(201);
  });

  test('unauthenticated rejected', async () => {
    const res = await supertest(app).post(CONTRIB_URL).send({
      membership: membership.id, amount: 1000, period_label: '2026-10',
    });
    expect(res.status).toBe(401);
  });
});

// ── Verify tests ───────────────────────────────────────────────────────────────
describe('ContributionVerify', () => {
  let org, tre, mem, equb, membership, contribution;

  beforeEach(async () => {
    org = await makeUser('org_v', 'organizer');
    tre = await makeUser('tre_v', 'treasurer');
    mem = await makeUser('mem_v', 'member');
    equb = await makeEqub(org.id, 1000);
    membership = await makeMembership(mem.id, equb.id);
    contribution = await makeContribution(membership.id, equb.id, mem.id, 1000, '2026-10');
  });

  test('treasurer can verify', async () => {
    const token = await login('tre_v');
    const res = await supertest(app).post(`${CONTRIB_URL}${contribution.id}/verify/`).set('Authorization', `Token ${token}`).send({ action: 'verify' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('verified');
    const refreshed = await prisma.contribution.findUnique({ where: { id: contribution.id } });
    expect(refreshed.verifiedAt).not.toBeNull();
    expect(refreshed.verifiedById).toBe(tre.id);
  });

  test('treasurer can reject', async () => {
    const token = await login('tre_v');
    const res = await supertest(app).post(`${CONTRIB_URL}${contribution.id}/verify/`).set('Authorization', `Token ${token}`).send({
      action: 'reject', verification_note: 'No receipt provided.',
    });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('rejected');
  });

  test('member cannot verify', async () => {
    const token = await login('mem_v');
    const res = await supertest(app).post(`${CONTRIB_URL}${contribution.id}/verify/`).set('Authorization', `Token ${token}`).send({ action: 'verify' });
    expect(res.status).toBe(403);
  });

  test('organizer cannot verify', async () => {
    const token = await login('org_v');
    const res = await supertest(app).post(`${CONTRIB_URL}${contribution.id}/verify/`).set('Authorization', `Token ${token}`).send({ action: 'verify' });
    expect(res.status).toBe(403);
  });

  test('already verified cannot be re-verified', async () => {
    await prisma.contribution.update({ where: { id: contribution.id }, data: { status: 'verified' } });
    const token = await login('tre_v');
    const res = await supertest(app).post(`${CONTRIB_URL}${contribution.id}/verify/`).set('Authorization', `Token ${token}`).send({ action: 'verify' });
    expect(res.status).toBe(400);
  });

  test('invalid action rejected', async () => {
    const token = await login('tre_v');
    const res = await supertest(app).post(`${CONTRIB_URL}${contribution.id}/verify/`).set('Authorization', `Token ${token}`).send({ action: 'delete' });
    expect(res.status).toBe(400);
  });
});

// ── List tests ─────────────────────────────────────────────────────────────────
describe('ContributionList', () => {
  beforeEach(async () => {
    const org = await makeUser('org_l', 'organizer');
    const tre = await makeUser('tre_l', 'treasurer');
    const m1 = await makeUser('mem_l1', 'member');
    const m2 = await makeUser('mem_l2', 'member');
    const equb = await makeEqub(org.id, 1000);
    const ms1 = await makeMembership(m1.id, equb.id);
    const ms2 = await makeMembership(m2.id, equb.id);
    await makeContribution(ms1.id, equb.id, m1.id, 1000, '2026-10');
    await makeContribution(ms2.id, equb.id, m2.id, 1000, '2026-10');
  });

  test('treasurer sees all contributions', async () => {
    const token = await login('tre_l');
    const res = await supertest(app).get(CONTRIB_URL).set('Authorization', `Token ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.length).toBe(2);
  });

  test('member sees only own contributions', async () => {
    const token = await login('mem_l1');
    const res = await supertest(app).get(CONTRIB_URL).set('Authorization', `Token ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.length).toBe(1);
    expect(res.body[0].member_email).toBe('mem_l1@test.com');
  });

  test('filter by equb', async () => {
    const token = await login('tre_l');
    const equb = await prisma.equb.findFirst();
    const res = await supertest(app).get(`${CONTRIB_URL}?equb=${equb.id}`).set('Authorization', `Token ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.length).toBe(2);
  });
});

// ── Payment tests ──────────────────────────────────────────────────────────────
describe('Payments', () => {
  let org, tre, mem, equb, membership, contribution;

  beforeEach(async () => {
    org = await makeUser('org_p', 'organizer');
    tre = await makeUser('tre_p', 'treasurer');
    mem = await makeUser('mem_p', 'member');
    equb = await makeEqub(org.id, 1000);
    membership = await makeMembership(mem.id, equb.id);
    contribution = await makeContribution(membership.id, equb.id, mem.id, 1000, '2026-10');
  });

  test('treasurer can record payment', async () => {
    const token = await login('tre_p');
    const res = await supertest(app).post(`${CONTRIB_URL}${contribution.id}/payment/`).set('Authorization', `Token ${token}`).send({
      amount: 1000, method: 'cash',
    });
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('completed');
    expect(res.body.payment_reference).toMatch(/^PAY-/);
  });

  test('member cannot record payment', async () => {
    const token = await login('mem_p');
    const res = await supertest(app).post(`${CONTRIB_URL}${contribution.id}/payment/`).set('Authorization', `Token ${token}`).send({
      amount: 1000, method: 'cash',
    });
    expect(res.status).toBe(403);
  });

  test('payment on verified contribution rejected', async () => {
    await prisma.contribution.update({ where: { id: contribution.id }, data: { status: 'verified' } });
    const token = await login('tre_p');
    const res = await supertest(app).post(`${CONTRIB_URL}${contribution.id}/payment/`).set('Authorization', `Token ${token}`).send({
      amount: 1000, method: 'cash',
    });
    expect(res.status).toBe(400);
  });

  test('member can view own payment via payments endpoint', async () => {
    const token = await login('tre_p');
    await supertest(app).post(`${CONTRIB_URL}${contribution.id}/payment/`).set('Authorization', `Token ${token}`).send({ amount: 1000, method: 'cash' });
    const memToken = await login('mem_p');
    const res = await supertest(app).get(PAYMENTS_URL).set('Authorization', `Token ${memToken}`);
    expect(res.status).toBe(200);
    expect(res.body.length).toBe(1);
  });

  test('member cannot view another member payment', async () => {
    const other = await makeUser('other_pay', 'member');
    const otherMs = await makeMembership(other.id, equb.id);
    const otherC = await makeContribution(otherMs.id, equb.id, other.id, 1000, '2026-11');
    const token = await login('tre_p');
    await supertest(app).post(`${CONTRIB_URL}${otherC.id}/payment/`).set('Authorization', `Token ${token}`).send({ amount: 1000, method: 'cash' });

    const memToken = await login('mem_p');
    const payments = await prisma.payment.findMany();
    const res = await supertest(app).get(`${PAYMENTS_URL}${payments[0].id}/`).set('Authorization', `Token ${memToken}`);
    expect(res.status).toBe(403);
  });
});

// ── Outstanding tests ───────────────────────────────────────────────────────────
describe('OutstandingContributions', () => {
  let org, tre, mem, mem2, equb, ms1, ms2;

  beforeEach(async () => {
    org = await makeUser('org_o', 'organizer');
    tre = await makeUser('tre_o', 'treasurer');
    mem = await makeUser('mem_o1', 'member');
    mem2 = await makeUser('mem_o2', 'member');
    equb = await makeEqub(org.id, 1000);
    ms1 = await makeMembership(mem.id, equb.id);
    ms2 = await makeMembership(mem2.id, equb.id);
  });

  test('shows members without verified contributions', async () => {
    // mem has a verified contribution; mem2 has none
    await makeContribution(ms1.id, equb.id, mem.id, 1000, '2026-10', 'verified');
    const token = await login('tre_o');
    const res = await supertest(app).get(`${OUTSTANDING_URL}?equb=${equb.id}&period=2026-10`).set('Authorization', `Token ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.length).toBe(1);
    expect(res.body[0].user_id).toBe(mem2.id);
  });

  test('missing equb param returns 400', async () => {
    const token = await login('tre_o');
    const res = await supertest(app).get(OUTSTANDING_URL).set('Authorization', `Token ${token}`);
    expect(res.status).toBe(400);
  });

  test('member cannot access outstanding', async () => {
    const token = await login('mem_o1');
    const res = await supertest(app).get(`${OUTSTANDING_URL}?equb=${equb.id}`).set('Authorization', `Token ${token}`);
    expect(res.status).toBe(403);
  });
});
