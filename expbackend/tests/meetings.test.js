/**
 * Meetings tests — mirrors backend/meetings/tests/test_meetings.py exactly.
 */
const supertest = require('supertest');
const app = require('../src/index');
const { prisma, makeUser, makeEqub, makeMembership, cleanDb } = require('./helpers');

const MEET_URL = '/api/meetings/';

async function login(username) {
  const res = await supertest(app).post('/api/auth/login/').send({ username, password: 'Pass123!' });
  return res.body.token;
}

let org, org2, member, equb, ms;

beforeEach(async () => {
  await cleanDb();
  org    = await makeUser('org_mt', 'organizer');
  org2   = await makeUser('org_mt2', 'organizer');
  member = await makeUser('mem_mt', 'member');
  equb   = await makeEqub(org.id, 500);
  ms     = await makeMembership(member.id, equb.id);
});
afterAll(async () => { await cleanDb(); await prisma.$disconnect(); });

async function makeMeeting() {
  return prisma.meeting.create({
    data: {
      equbId: equb.id,
      title: 'Test Meeting',
      scheduledAt: new Date(),
      createdById: org.id,
    },
  });
}

describe('MeetingCRUD', () => {
  test('organizer can create meeting', async () => {
    const token = await login('org_mt');
    const res = await supertest(app).post(MEET_URL).set('Authorization', `Token ${token}`).send({
      equb: equb.id, title: 'Q4 Meeting', scheduled_at: '2026-12-01T10:00:00',
    });
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('upcoming');
  });

  test('member cannot create meeting', async () => {
    const token = await login('mem_mt');
    const res = await supertest(app).post(MEET_URL).set('Authorization', `Token ${token}`).send({
      equb: equb.id, title: 'X', scheduled_at: '2026-12-01T10:00:00',
    });
    expect(res.status).toBe(403);
  });

  test('member can list meetings for their equb', async () => {
    await makeMeeting();
    const token = await login('mem_mt');
    const res = await supertest(app).get(MEET_URL).set('Authorization', `Token ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.length).toBe(1);
  });

  test('other organizer cannot update meeting', async () => {
    const meet = await makeMeeting();
    const token = await login('org_mt2');
    const res = await supertest(app).patch(`${MEET_URL}${meet.id}/`).set('Authorization', `Token ${token}`).send({ title: 'Hacked' });
    expect(res.status).toBe(403);
  });
});

describe('Attendance', () => {
  test('organizer can record attendance via bulk endpoint', async () => {
    const meet = await makeMeeting();
    const token = await login('org_mt');
    const res = await supertest(app).post(`${MEET_URL}${meet.id}/attendance/`).set('Authorization', `Token ${token}`).send({
      attendance: [{ user: member.id, status: 'present' }],
    });
    expect(res.status).toBe(200);
    expect(res.body.attendance.length).toBe(1);
    expect(res.body.attendance[0].status).toBe('present');
  });

  test('duplicate attendance updates rather than duplicates', async () => {
    const meet = await makeMeeting();
    const token = await login('org_mt');
    await supertest(app).post(`${MEET_URL}${meet.id}/attendance/`).set('Authorization', `Token ${token}`).send({
      attendance: [{ user: member.id, status: 'present' }],
    });
    const res = await supertest(app).post(`${MEET_URL}${meet.id}/attendance/`).set('Authorization', `Token ${token}`).send({
      attendance: [{ user: member.id, status: 'absent' }],
    });
    expect(res.status).toBe(200);
    expect(res.body.attendance.length).toBe(1);
    expect(res.body.attendance[0].status).toBe('absent');
  });

  test('member cannot record attendance', async () => {
    const meet = await makeMeeting();
    const token = await login('mem_mt');
    const res = await supertest(app).post(`${MEET_URL}${meet.id}/attendance/`).set('Authorization', `Token ${token}`).send({
      attendance: [{ user: member.id, status: 'present' }],
    });
    expect(res.status).toBe(403);
  });
});
