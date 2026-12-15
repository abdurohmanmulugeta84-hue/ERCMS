/**
 * Reports tests — mirrors backend/reports/tests/test_reports.py exactly.
 */
const supertest = require('supertest');
const app = require('../src/index');
const {
  prisma, makeUser, makeEqub, makeMembership, makeSchedule, makeEntry,
  makeContribution, cleanDb,
} = require('./helpers');
const { generatePayoutRef } = require('../src/utils/refs');

async function login(username) {
  const res = await supertest(app).post('/api/auth/login/').send({ username, password: 'Pass123!' });
  return res.body.token;
}

let org, tre, admin, auditor, member, equb, ms;

beforeEach(async () => {
  await cleanDb();
  org    = await makeUser('org_rep', 'organizer');
  tre    = await makeUser('tre_rep', 'treasurer');
  admin  = await makeUser('adm_rep', 'admin');
  auditor= await makeUser('aud_rep', 'auditor');
  member = await makeUser('mem_rep', 'member');
  equb   = await makeEqub(org.id, 1000);
  ms     = await makeMembership(member.id, equb.id);
  const sched = await makeSchedule(equb.id, org.id, 'active');
  const entry = await makeEntry(sched.id, ms.id, 1);
  await makeContribution(ms.id, equb.id, member.id, 1000, '2026-10', 'verified');
  await prisma.payout.create({
    data: {
      rotationEntryId: entry.id, equbId: equb.id, recipientId: member.id,
      amount: 10000, payoutReference: generatePayoutRef(), status: 'processed', processedById: tre.id,
    },
  });
});
afterAll(async () => { await cleanDb(); await prisma.$disconnect(); });

describe('FinancialSummary', () => {
  test('treasurer can access with correct numbers', async () => {
    const token = await login('tre_rep');
    const res = await supertest(app).get(`/api/reports/financial-summary/?equb=${equb.id}`).set('Authorization', `Token ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.equb.name).toBe('Test Equb');
    expect(res.body.members.approved).toBe(1);
    expect(res.body.contributions.verified_count).toBe(1);
    expect(res.body.payouts.processed_count).toBe(1);
  });

  test('auditor can access', async () => {
    const token = await login('aud_rep');
    const res = await supertest(app).get(`/api/reports/financial-summary/?equb=${equb.id}`).set('Authorization', `Token ${token}`);
    expect(res.status).toBe(200);
  });

  test('missing equb param returns 400', async () => {
    const token = await login('tre_rep');
    const res = await supertest(app).get('/api/reports/financial-summary/').set('Authorization', `Token ${token}`);
    expect(res.status).toBe(400);
  });
});

describe('ContributionReport', () => {
  test('returns per member breakdown', async () => {
    const token = await login('tre_rep');
    const res = await supertest(app).get(`/api/reports/contributions/?equb=${equb.id}`).set('Authorization', `Token ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.length).toBe(1);
    expect(res.body[0].member_name).toBe('Mem_rep User');
    expect(res.body[0].verified_count).toBe(1);
  });
});

describe('SystemOverview', () => {
  test('admin can access with all sections', async () => {
    const token = await login('adm_rep');
    const res = await supertest(app).get('/api/reports/system-overview/').set('Authorization', `Token ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.users).toBeDefined();
    expect(res.body.equbs).toBeDefined();
    expect(res.body.contributions).toBeDefined();
  });

  test('member cannot access', async () => {
    const token = await login('mem_rep');
    const res = await supertest(app).get('/api/reports/system-overview/').set('Authorization', `Token ${token}`);
    expect(res.status).toBe(403);
  });

  test('auditor cannot access', async () => {
    const token = await login('aud_rep');
    const res = await supertest(app).get('/api/reports/system-overview/').set('Authorization', `Token ${token}`);
    expect(res.status).toBe(403);
  });
});
