/**
 * Rotations tests — mirrors backend/rotations/tests/test_rotations.py exactly.
 */
const supertest = require('supertest');
const app = require('../src/index');
const {
  prisma, makeUser, makeEqub, makeMembership, makeSchedule, makeEntry, cleanDb,
} = require('./helpers');

const SCHED_URL = '/api/rotations/';
const MY_URL    = '/api/rotations/my/';

async function login(username) {
  const res = await supertest(app).post('/api/auth/login/').send({ username, password: 'Pass123!' });
  return res.body.token;
}

let org, other, member, member1, member2, equb, m1, m2, sched;

beforeEach(async () => {
  await cleanDb();
  org     = await makeUser('org_rs', 'organizer');
  other   = await makeUser('org_rs2', 'organizer');
  member  = await makeUser('mem_rs', 'member');
  member1 = await makeUser('mem_re1', 'member');
  member2 = await makeUser('mem_re2', 'member');
  equb    = await makeEqub(org.id, 500);
  m1      = await makeMembership(member1.id, equb.id);
  m2      = await makeMembership(member2.id, equb.id);
  sched   = await makeSchedule(equb.id, org.id, 'active');
});
afterAll(async () => { await cleanDb(); await prisma.$disconnect(); });

// ── Schedule create tests ─────────────────────────────────────────────────────
describe('ScheduleCreate', () => {
  test('organizer can create schedule', async () => {
    const token = await login('org_rs');
    const res = await supertest(app).post(SCHED_URL).set('Authorization', `Token ${token}`).send({
      equb: equb.id, title: '2026 Schedule',
    });
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('draft');
  });

  test('member cannot create schedule', async () => {
    const token = await login('mem_rs');
    const res = await supertest(app).post(SCHED_URL).set('Authorization', `Token ${token}`).send({
      equb: equb.id, title: 'Attempt',
    });
    expect(res.status).toBe(403);
  });
});

// ── Entry assign tests ─────────────────────────────────────────────────────────
describe('EntryAssign', () => {
  test('organizer can assign entry', async () => {
    const token = await login('org_rs');
    const res = await supertest(app).post(`${SCHED_URL}${sched.id}/entries/`).set('Authorization', `Token ${token}`).send({
      membership: m1.id, position: 1,
    });
    expect(res.status).toBe(201);
    expect(res.body.position).toBe(1);
  });

  test('duplicate position rejected', async () => {
    await makeEntry(sched.id, m1.id, 1);
    const token = await login('org_rs');
    const res = await supertest(app).post(`${SCHED_URL}${sched.id}/entries/`).set('Authorization', `Token ${token}`).send({
      membership: m2.id, position: 1,
    });
    expect(res.status).toBe(400);
  });

  test('duplicate membership rejected', async () => {
    await makeEntry(sched.id, m1.id, 1);
    const token = await login('org_rs');
    const res = await supertest(app).post(`${SCHED_URL}${sched.id}/entries/`).set('Authorization', `Token ${token}`).send({
      membership: m1.id, position: 2,
    });
    expect(res.status).toBe(400);
  });

  test('other organizer cannot assign', async () => {
    const token = await login('org_rs2');
    const res = await supertest(app).post(`${SCHED_URL}${sched.id}/entries/`).set('Authorization', `Token ${token}`).send({
      membership: m1.id, position: 1,
    });
    expect(res.status).toBe(403);
  });

  test('member can see own entries via /my/', async () => {
    await makeEntry(sched.id, m1.id, 1);
    const token = await login('mem_re1');
    const res = await supertest(app).get(MY_URL).set('Authorization', `Token ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.length).toBe(1);
  });
});

// ── Schedule detail tests ──────────────────────────────────────────────────────
describe('ScheduleDetail', () => {
  test('schedule detail includes entries sorted by position', async () => {
    await makeEntry(sched.id, m2.id, 2);
    await makeEntry(sched.id, m1.id, 1);
    const token = await login('mem_rs');
    const res = await supertest(app).get(`${SCHED_URL}${sched.id}/`).set('Authorization', `Token ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.entries.length).toBe(2);
    expect(res.body.entries[0].position).toBe(1);
    expect(res.body.total_entries).toBe(2);
  });
});
