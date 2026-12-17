/**
 * Equbs tests — mirrors backend/equbs/tests/test_equbs.py exactly.
 */
const supertest = require('supertest');
const app = require('../src/index');
const { prisma, makeUser, makeEqub, cleanDb } = require('./helpers');

const EQUB_URL = '/api/equbs/';
const MY_URL   = '/api/equbs/my/';

async function login(username) {
  const res = await supertest(app).post('/api/auth/login/').send({ username, password: 'Pass123!' });
  return res.body.token;
}

let org, otherOrg, admin, member, equb;

beforeEach(async () => {
  await cleanDb();
  org      = await makeUser('owner_org', 'organizer');
  otherOrg = await makeUser('other_org', 'organizer');
  admin    = await makeUser('admin_eq', 'admin');
  member   = await makeUser('member_eq', 'member');
  equb     = await makeEqub(org.id, 1000);
});
afterAll(async () => { await cleanDb(); await prisma.$disconnect(); });

describe('EqubList', () => {
  test('any authenticated user lists equbs', async () => {
    const token = await login('member_eq');
    const res = await supertest(app).get(EQUB_URL).set('Authorization', `Token ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.length).toBe(1);
    expect(res.body[0].name).toBe('Test Equb');
    expect(res.body[0].approved_member_count).toBe(0);
  });
});

describe('EqubCreate', () => {
  test('organizer can create equb', async () => {
    const token = await login('owner_org');
    const res = await supertest(app).post(EQUB_URL).set('Authorization', `Token ${token}`).send({
      name: 'New Equb', contribution_amount: 500, frequency: 'weekly',
    });
    expect(res.status).toBe(201);
    expect(res.body.name).toBe('New Equb');
    expect(res.body.status).toBe('draft');
  });

  test('member cannot create equb', async () => {
    const token = await login('member_eq');
    const res = await supertest(app).post(EQUB_URL).set('Authorization', `Token ${token}`).send({
      name: 'Bad', contribution_amount: 100,
    });
    expect(res.status).toBe(403);
  });
});

describe('EqubDetailUpdate', () => {
  test('any authenticated user retrieves detail', async () => {
    const token = await login('member_eq');
    const res = await supertest(app).get(`${EQUB_URL}${equb.id}/`).set('Authorization', `Token ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('Test Equb');
  });

  test('owner organizer can update', async () => {
    const token = await login('owner_org');
    const res = await supertest(app).patch(`${EQUB_URL}${equb.id}/`).set('Authorization', `Token ${token}`).send({
      description: 'Updated description',
    });
    expect(res.status).toBe(200);
    expect(res.body.description).toBe('Updated description');
  });

  test('admin can update any equb', async () => {
    const token = await login('admin_eq');
    const res = await supertest(app).patch(`${EQUB_URL}${equb.id}/`).set('Authorization', `Token ${token}`).send({
      description: 'Admin edit',
    });
    expect(res.status).toBe(200);
  });

  test('other organizer cannot update', async () => {
    const token = await login('other_org');
    const res = await supertest(app).patch(`${EQUB_URL}${equb.id}/`).set('Authorization', `Token ${token}`).send({
      description: 'Hijack',
    });
    expect(res.status).toBe(403);
  });

  test('member cannot update', async () => {
    const token = await login('member_eq');
    const res = await supertest(app).patch(`${EQUB_URL}${equb.id}/`).set('Authorization', `Token ${token}`).send({
      description: 'Hijack',
    });
    expect(res.status).toBe(403);
  });
});

describe('EqubStatus', () => {
  test('organizer can change status to active', async () => {
    const token = await login('owner_org');
    const res = await supertest(app).patch(`${EQUB_URL}${equb.id}/status/`).set('Authorization', `Token ${token}`).send({
      status: 'active',
    });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('active');
  });

  test('member cannot change status', async () => {
    const token = await login('member_eq');
    const res = await supertest(app).patch(`${EQUB_URL}${equb.id}/status/`).set('Authorization', `Token ${token}`).send({
      status: 'active',
    });
    expect(res.status).toBe(403);
  });
});

describe('AdminPrivilege', () => {
  test('admin can delete completed equb', async () => {
    await prisma.equb.update({ where: { id: equb.id }, data: { status: 'completed' } });
    const token = await login('admin_eq');
    const res = await supertest(app).delete(`${EQUB_URL}${equb.id}/`).set('Authorization', `Token ${token}`);
    expect(res.status).toBe(200);
    expect(await prisma.equb.findUnique({ where: { id: equb.id } })).toBeNull();
  });

  test('organizer cannot delete completed equb', async () => {
    await prisma.equb.update({ where: { id: equb.id }, data: { status: 'completed' } });
    const token = await login('owner_org');
    const res = await supertest(app).delete(`${EQUB_URL}${equb.id}/`).set('Authorization', `Token ${token}`);
    expect(res.status).toBe(403);
  });

  test('admin can reactivate cancelled equb', async () => {
    await prisma.equb.update({ where: { id: equb.id }, data: { status: 'cancelled' } });
    const token = await login('admin_eq');
    const res = await supertest(app).patch(`${EQUB_URL}${equb.id}/status/`).set('Authorization', `Token ${token}`).send({
      status: 'active',
    });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('active');
  });

  test('organizer cannot change status of completed equb', async () => {
    await prisma.equb.update({ where: { id: equb.id }, data: { status: 'completed' } });
    const token = await login('owner_org');
    const res = await supertest(app).patch(`${EQUB_URL}${equb.id}/status/`).set('Authorization', `Token ${token}`).send({
      status: 'active',
    });
    expect(res.status).toBe(403);
  });

  test('organizer can delete own draft equb', async () => {
    // Deletion is only legal for draft/cancelled/completed equbs — make it draft
    await prisma.equb.update({ where: { id: equb.id }, data: { status: 'draft' } });
    const token = await login('owner_org');
    const res = await supertest(app).delete(`${EQUB_URL}${equb.id}/`).set('Authorization', `Token ${token}`);
    expect(res.status).toBe(200);
  });
});

describe('MyEqubs', () => {
  test('organizer sees own equbs only', async () => {
    await makeEqub(otherOrg.id, 1000); // second equb by other organizer
    const token = await login('owner_org');
    const res = await supertest(app).get(MY_URL).set('Authorization', `Token ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.length).toBe(1);
  });

  test('member cannot access my-equbs', async () => {
    const token = await login('member_eq');
    const res = await supertest(app).get(MY_URL).set('Authorization', `Token ${token}`);
    expect(res.status).toBe(403);
  });
});
