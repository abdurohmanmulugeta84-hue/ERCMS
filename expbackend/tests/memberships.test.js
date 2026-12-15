/**
 * Memberships tests — mirrors backend/memberships/tests/test_memberships.py exactly.
 */
const supertest = require('supertest');
const app = require('../src/index');
const { prisma, makeUser, makeEqub, makeMembership, cleanDb } = require('./helpers');

const LIST_URL = '/api/memberships/';
const MY_URL   = '/api/memberships/my/';

async function login(username) {
  const res = await supertest(app).post('/api/auth/login/').send({ username, password: 'Pass123!' });
  return res.body.token;
}

beforeEach(async () => { await cleanDb(); });
afterAll(async () => { await cleanDb(); await prisma.$disconnect(); });

// ── Request tests ─────────────────────────────────────────────────────────────
describe('MembershipRequest', () => {
  let org, member, equb;

  beforeEach(async () => {
    org = await makeUser('org_m1', 'organizer');
    member = await makeUser('mem_m1', 'member');
    equb = await makeEqub(org.id, 500);
  });

  test('member can request membership', async () => {
    const token = await login('mem_m1');
    const res = await supertest(app).post(LIST_URL).set('Authorization', `Token ${token}`).send({ equb: equb.id });
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('pending');
  });

  test('duplicate membership rejected', async () => {
    const token = await login('mem_m1');
    await supertest(app).post(LIST_URL).set('Authorization', `Token ${token}`).send({ equb: equb.id });
    const res = await supertest(app).post(LIST_URL).set('Authorization', `Token ${token}`).send({ equb: equb.id });
    expect(res.status).toBe(400);
  });

  test('full equb rejects membership', async () => {
    const smallEqub = await prisma.equb.create({
      data: { name: 'Small Equb', organizerId: org.id, contributionAmount: 500, frequency: 'monthly', status: 'active', maxMembers: 1 },
    });
    const other = await makeUser('other_m', 'member');
    await makeMembership(other.id, smallEqub.id, 'approved');
    const token = await login('mem_m1');
    const res = await supertest(app).post(LIST_URL).set('Authorization', `Token ${token}`).send({ equb: smallEqub.id });
    expect(res.status).toBe(400);
    expect(String(res.body.detail).toLowerCase()).toContain('maximum');
  });

  test('cancelled equb rejects membership', async () => {
    await prisma.equb.update({ where: { id: equb.id }, data: { status: 'cancelled' } });
    const token = await login('mem_m1');
    const res = await supertest(app).post(LIST_URL).set('Authorization', `Token ${token}`).send({ equb: equb.id });
    expect(res.status).toBe(400);
  });

  test('unauthenticated cannot request', async () => {
    const res = await supertest(app).post(LIST_URL).send({ equb: equb.id });
    expect(res.status).toBe(401);
  });
});

// ── Review tests ──────────────────────────────────────────────────────────────
describe('MembershipReview', () => {
  let org, otherOrg, member, admin, equb, membership;

  beforeEach(async () => {
    org      = await makeUser('org_r1', 'organizer');
    otherOrg = await makeUser('org_r2', 'organizer');
    member   = await makeUser('mem_r1', 'member');
    admin    = await makeUser('adm_r1', 'admin');
    equb     = await makeEqub(org.id, 500);
    membership = await makeMembership(member.id, equb.id, 'pending');
  });

  test('organizer can approve', async () => {
    const token = await login('org_r1');
    const res = await supertest(app).post(`${LIST_URL}${membership.id}/review/`).set('Authorization', `Token ${token}`).send({ decision: 'approved' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('approved');
    const refreshed = await prisma.membership.findUnique({ where: { id: membership.id } });
    expect(refreshed.status).toBe('approved');
    expect(refreshed.reviewedAt).not.toBeNull();
  });

  test('organizer can reject', async () => {
    const token = await login('org_r1');
    const res = await supertest(app).post(`${LIST_URL}${membership.id}/review/`).set('Authorization', `Token ${token}`).send({
      decision: 'rejected', review_note: 'Not eligible.',
    });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('rejected');
  });

  test('admin can approve', async () => {
    const token = await login('adm_r1');
    const res = await supertest(app).post(`${LIST_URL}${membership.id}/review/`).set('Authorization', `Token ${token}`).send({ decision: 'approved' });
    expect(res.status).toBe(200);
  });

  test('other organizer cannot review', async () => {
    const token = await login('org_r2');
    const res = await supertest(app).post(`${LIST_URL}${membership.id}/review/`).set('Authorization', `Token ${token}`).send({ decision: 'approved' });
    expect(res.status).toBe(403);
  });

  test('member cannot review', async () => {
    const token = await login('mem_r1');
    const res = await supertest(app).post(`${LIST_URL}${membership.id}/review/`).set('Authorization', `Token ${token}`).send({ decision: 'approved' });
    expect(res.status).toBe(403);
  });

  test('invalid decision rejected', async () => {
    const token = await login('org_r1');
    const res = await supertest(app).post(`${LIST_URL}${membership.id}/review/`).set('Authorization', `Token ${token}`).send({ decision: 'delete' });
    expect(res.status).toBe(400);
  });
});

// ── List permission tests ─────────────────────────────────────────────────────
describe('MembershipListPermissions', () => {
  let org, member1, member2, equb;

  beforeEach(async () => {
    org     = await makeUser('org_l1', 'organizer');
    member1 = await makeUser('mem_l1', 'member');
    member2 = await makeUser('mem_l2', 'member');
    equb    = await makeEqub(org.id, 500);
    await makeMembership(member1.id, equb.id, 'approved');
    await makeMembership(member2.id, equb.id, 'pending');
  });

  test('organizer sees all memberships for their equb', async () => {
    const token = await login('org_l1');
    const res = await supertest(app).get(`${LIST_URL}?equb=${equb.id}`).set('Authorization', `Token ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.length).toBe(2);
  });

  test('member sees only own memberships', async () => {
    const token = await login('mem_l1');
    const res = await supertest(app).get(LIST_URL).set('Authorization', `Token ${token}`);
    expect(res.status).toBe(200);
    const ids = res.body.map(m => m.user);
    expect(ids.every(i => i === member1.id)).toBe(true);
  });

  test('my memberships returns own records', async () => {
    const token = await login('mem_l1');
    const res = await supertest(app).get(MY_URL).set('Authorization', `Token ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.length).toBe(1);
  });
});
