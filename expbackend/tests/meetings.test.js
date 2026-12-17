/**
 * Meetings tests — Django cases re-expressed against the frontend contract:
 * list/detail field names, /attendance/ single-record, /attendance/bulk/ saver.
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
  test('organizer can create meeting (frontend meeting_date payload)', async () => {
    const token = await login('org_mt');
    const res = await supertest(app).post(MEET_URL).set('Authorization', `Token ${token}`).send({
      equb: equb.id, title: 'Q4 Meeting', meeting_date: '2026-12-01T10:00', location: 'Room 4B', description: 'Agenda',
    });
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('upcoming');
    expect(res.body.meeting_date).toBeDefined();
    expect(res.body.description).toBe('Agenda');
  });

  test('member cannot create meeting', async () => {
    const token = await login('mem_mt');
    const res = await supertest(app).post(MEET_URL).set('Authorization', `Token ${token}`).send({
      equb: equb.id, title: 'X', meeting_date: '2026-12-01T10:00',
    });
    expect(res.status).toBe(403);
  });

  test('member can list meetings for their equb, with frontend field names', async () => {
    await makeMeeting();
    const token = await login('mem_mt');
    const res = await supertest(app).get(MEET_URL).set('Authorization', `Token ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.length).toBe(1);
    expect(res.body[0].meeting_date).toBeDefined();
    expect(res.body[0].equb_name).toBe('Test Equb');
    expect(res.body[0].created_by_name).toBeDefined();
  });

  test('detail exposes attendances + attendance_count', async () => {
    const meet = await makeMeeting();
    await prisma.attendance.create({
      data: { meetingId: meet.id, userId: member.id, membershipId: ms.id, status: 'present', notes: 'on time' },
    });
    const token = await login('mem_mt');
    const res = await supertest(app).get(`${MEET_URL}${meet.id}/`).set('Authorization', `Token ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.attendance_count).toBe(1);
    expect(res.body.attendances[0].member_name).toBe('Mem_mt User');
    expect(res.body.attendances[0].membership).toBe(ms.id);
    expect(res.body.attendances[0].notes).toBe('on time');
  });

  test('other organizer cannot update meeting', async () => {
    const meet = await makeMeeting();
    const token = await login('org_mt2');
    const res = await supertest(app).patch(`${MEET_URL}${meet.id}/`).set('Authorization', `Token ${token}`).send({ title: 'Hacked' });
    expect(res.status).toBe(403);
  });

  test('owner can cancel meeting via PATCH status', async () => {
    const meet = await makeMeeting();
    const token = await login('org_mt');
    const res = await supertest(app).patch(`${MEET_URL}${meet.id}/`).set('Authorization', `Token ${token}`).send({ status: 'cancelled' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('cancelled');
  });
});

describe('Attendance', () => {
  test('organizer records one attendance via /attendance/ with {membership, status}', async () => {
    const meet = await makeMeeting();
    const token = await login('org_mt');
    const res = await supertest(app).post(`${MEET_URL}${meet.id}/attendance/`).set('Authorization', `Token ${token}`).send({
      membership: ms.id, status: 'present', notes: 'arrived early',
    });
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('present');
    expect(res.body.member_name).toBe('Mem_mt User');
    expect(res.body.notes).toBe('arrived early');
  });

  test('bulk saver upserts without duplicating rows', async () => {
    const meet = await makeMeeting();
    const token = await login('org_mt');
    const url  = `${MEET_URL}${meet.id}/attendance/bulk/`;
    const payload = { records: [{ membership: ms.id, status: 'present', notes: '' }] };

    const first = await supertest(app).post(url).set('Authorization', `Token ${token}`).send(payload);
    expect(first.status).toBe(200);
    expect(first.body.length).toBe(1);
    expect(first.body[0].status).toBe('present');

    const second = await supertest(app).post(url).set('Authorization', `Token ${token}`).send({
      records: [{ membership: ms.id, status: 'absent' }],
    });
    expect(second.status).toBe(200);
    expect(second.body.length).toBe(1);
    expect(second.body[0].status).toBe('absent');

    const count = await prisma.attendance.count({ where: { meetingId: meet.id } });
    expect(count).toBe(1);
  });

  test('member cannot record attendance', async () => {
    const meet = await makeMeeting();
    const token = await login('mem_mt');
    const res = await supertest(app).post(`${MEET_URL}${meet.id}/attendance/`).set('Authorization', `Token ${token}`).send({
      membership: ms.id, status: 'present',
    });
    expect(res.status).toBe(403);
  });
});
