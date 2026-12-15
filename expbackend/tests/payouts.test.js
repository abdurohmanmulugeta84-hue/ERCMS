/**
 * Payouts tests — mirrors backend/payouts/tests/test_payouts.py exactly.
 */
const supertest = require('supertest');
const app = require('../src/index');
const {
  prisma, makeUser, makeEqub, makeMembership, makeSchedule, makeEntry, cleanDb,
} = require('./helpers');

const PAYOUT_URL = '/api/payouts/';
const MY_URL     = '/api/payouts/my/';

async function login(username) {
  const res = await supertest(app).post('/api/auth/login/').send({ username, password: 'Pass123!' });
  return res.body.token;
}

let org, tre, member, equb, memship, sched, entry;

beforeEach(async () => {
  await cleanDb();
  org    = await makeUser('org_pay', 'organizer');
  tre    = await makeUser('tre_pay', 'treasurer');
  member = await makeUser('mem_pay', 'member');
  equb   = await makeEqub(org.id, 1000);
  memship = await makeMembership(member.id, equb.id);
  sched  = await makeSchedule(equb.id, org.id, 'active');
  entry  = await makeEntry(sched.id, memship.id, 1);
});
afterAll(async () => { await cleanDb(); await prisma.$disconnect(); });

// ── Process payout tests ───────────────────────────────────────────────────────
describe('PayoutProcess', () => {
  test('treasurer can process payout', async () => {
    const token = await login('tre_pay');
    const res = await supertest(app).post(PAYOUT_URL).set('Authorization', `Token ${token}`).send({
      rotation_entry: entry.id, amount: 5000, method: 'cash',
    });
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('processed');
    expect(res.body.payout_reference).toMatch(/^PAYOUT-/);
    const refreshed = await prisma.rotationEntry.findUnique({ where: { id: entry.id } });
    expect(refreshed.status).toBe('completed');
  });

  test('member cannot process payout', async () => {
    const token = await login('mem_pay');
    const res = await supertest(app).post(PAYOUT_URL).set('Authorization', `Token ${token}`).send({
      rotation_entry: entry.id, amount: 5000, method: 'cash',
    });
    expect(res.status).toBe(403);
  });

  test('double payout rejected', async () => {
    const token = await login('tre_pay');
    await supertest(app).post(PAYOUT_URL).set('Authorization', `Token ${token}`).send({
      rotation_entry: entry.id, amount: 5000, method: 'cash',
    });
    const res = await supertest(app).post(PAYOUT_URL).set('Authorization', `Token ${token}`).send({
      rotation_entry: entry.id, amount: 5000, method: 'cash',
    });
    expect(res.status).toBe(400);
  });

  test('skipped entry payout rejected', async () => {
    await prisma.rotationEntry.update({ where: { id: entry.id }, data: { status: 'skipped' } });
    const token = await login('tre_pay');
    const res = await supertest(app).post(PAYOUT_URL).set('Authorization', `Token ${token}`).send({
      rotation_entry: entry.id, amount: 5000, method: 'cash',
    });
    expect(res.status).toBe(400);
  });

  test('inactive schedule payout rejected', async () => {
    await prisma.rotationSchedule.update({ where: { id: sched.id }, data: { status: 'draft' } });
    const token = await login('tre_pay');
    const res = await supertest(app).post(PAYOUT_URL).set('Authorization', `Token ${token}`).send({
      rotation_entry: entry.id, amount: 5000, method: 'cash',
    });
    expect(res.status).toBe(400);
  });

  test('zero amount rejected', async () => {
    const token = await login('tre_pay');
    const res = await supertest(app).post(PAYOUT_URL).set('Authorization', `Token ${token}`).send({
      rotation_entry: entry.id, amount: 0, method: 'cash',
    });
    expect(res.status).toBe(400);
  });
});

// ── View permission tests ──────────────────────────────────────────────────────
describe('PayoutViewPermissions', () => {
  test('member sees own payout detail', async () => {
    const token = await login('tre_pay');
    const r = await supertest(app).post(PAYOUT_URL).set('Authorization', `Token ${token}`).send({
      rotation_entry: entry.id, amount: 5000, method: 'cash',
    });
    const memToken = await login('mem_pay');
    const res = await supertest(app).get(`${PAYOUT_URL}${r.body.id}/`).set('Authorization', `Token ${memToken}`);
    expect(res.status).toBe(200);
  });

  test('member sees own payouts in /my/', async () => {
    const token = await login('tre_pay');
    await supertest(app).post(PAYOUT_URL).set('Authorization', `Token ${token}`).send({
      rotation_entry: entry.id, amount: 5000, method: 'cash',
    });
    const memToken = await login('mem_pay');
    const res = await supertest(app).get(MY_URL).set('Authorization', `Token ${memToken}`);
    expect(res.status).toBe(200);
    expect(res.body.length).toBe(1);
  });

  test('treasurer lists all payouts', async () => {
    const token = await login('tre_pay');
    await supertest(app).post(PAYOUT_URL).set('Authorization', `Token ${token}`).send({
      rotation_entry: entry.id, amount: 5000, method: 'cash',
    });
    const res = await supertest(app).get(PAYOUT_URL).set('Authorization', `Token ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.length).toBeGreaterThanOrEqual(1);
  });
});

// ── Cancel tests ───────────────────────────────────────────────────────────────
describe('PayoutCancel', () => {
  let payout;

  beforeEach(async () => {
    payout = await prisma.payout.create({
      data: {
        rotationEntryId: entry.id,
        equbId: equb.id,
        recipientId: member.id,
        amount: 5000,
        payoutReference: `PAYOUT-TEST${Date.now()}`,
        status: 'scheduled',
        processedById: tre.id,
      },
    });
  });

  test('treasurer can cancel scheduled payout', async () => {
    const token = await login('tre_pay');
    const res = await supertest(app).post(`${PAYOUT_URL}${payout.id}/cancel/`).set('Authorization', `Token ${token}`).send({});
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('cancelled');
  });

  test('cannot cancel processed payout', async () => {
    await prisma.payout.update({ where: { id: payout.id }, data: { status: 'processed' } });
    const token = await login('tre_pay');
    const res = await supertest(app).post(`${PAYOUT_URL}${payout.id}/cancel/`).set('Authorization', `Token ${token}`).send({});
    expect(res.status).toBe(400);
  });

  test('member cannot cancel payout', async () => {
    const token = await login('mem_pay');
    const res = await supertest(app).post(`${PAYOUT_URL}${payout.id}/cancel/`).set('Authorization', `Token ${token}`).send({});
    expect(res.status).toBe(403);
  });
});
