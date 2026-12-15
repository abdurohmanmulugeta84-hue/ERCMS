/**
 * Auth tests — mirrors backend/accounts/tests/test_auth.py exactly.
 * All 22 Django tests ported.
 */
const supertest = require('supertest');
const app = require('../src/index');
const { prisma, makeUser, cleanDb } = require('./helpers');

const REGISTER_URL = '/api/auth/register/';
const LOGIN_URL    = '/api/auth/login/';
const LOGOUT_URL    = '/api/auth/logout/';
const ME_URL        = '/api/auth/me/';
const USERS_URL     = '/api/auth/users/';
const HEALTH_URL    = '/api/health/';

async function login(username) {
  const res = await supertest(app)
    .post(LOGIN_URL)
    .send({ username, password: 'Pass123!' });
  return res.body.token;
}

beforeAll(async () => { await cleanDb(); });
afterAll(async () => { await cleanDb(); await prisma.$disconnect(); });

// ── Health check ───────────────────────────────────────────────────────────────
describe('HealthCheck', () => {
  test('health check returns ok without auth', async () => {
    const res = await supertest(app).get(HEALTH_URL);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });
});

// ── Registration ───────────────────────────────────────────────────────────────
describe('Registration', () => {
  beforeEach(async () => { await cleanDb(); });

  test('member registration creates active account', async () => {
    const res = await supertest(app).post(REGISTER_URL).send({
      username: 'testmember', email: 'member@test.com',
      first_name: 'Test', last_name: 'Member',
      password: 'SecurePass123!', password_confirm: 'SecurePass123!', role: 'member',
    });
    expect(res.status).toBe(201);
    const user = await prisma.user.findUnique({ where: { username: 'testmember' } });
    expect(user.isActive).toBe(true);
    expect(user.role).toBe('member');
  });

  test('organizer registration creates inactive account', async () => {
    const res = await supertest(app).post(REGISTER_URL).send({
      username: 'testorganizer', email: 'organizer@test.com',
      first_name: 'Test', last_name: 'Organizer',
      password: 'SecurePass123!', password_confirm: 'SecurePass123!', role: 'organizer',
    });
    expect(res.status).toBe(201);
    const user = await prisma.user.findUnique({ where: { username: 'testorganizer' } });
    expect(user.isActive).toBe(false);
  });

  test('treasurer registration creates inactive account', async () => {
    const res = await supertest(app).post(REGISTER_URL).send({
      username: 'testtreasurer', email: 'treasurer@test.com',
      first_name: 'Test', last_name: 'Treasurer',
      password: 'SecurePass123!', password_confirm: 'SecurePass123!', role: 'treasurer',
    });
    expect(res.status).toBe(201);
    const user = await prisma.user.findUnique({ where: { username: 'testtreasurer' } });
    expect(user.isActive).toBe(false);
  });

  test('admin registration blocked on public endpoint', async () => {
    const res = await supertest(app).post(REGISTER_URL).send({
      username: 'badactor', email: 'bad@test.com',
      first_name: 'Bad', last_name: 'Actor',
      password: 'SecurePass123!', password_confirm: 'SecurePass123!', role: 'admin',
    });
    expect(res.status).toBe(400);
    expect(await prisma.user.findUnique({ where: { username: 'badactor' } })).toBeNull();
  });

  test('mismatched passwords rejected', async () => {
    const res = await supertest(app).post(REGISTER_URL).send({
      username: 'user1', email: 'user1@test.com',
      first_name: 'User', last_name: 'One',
      password: 'SecurePass123!', password_confirm: 'DifferentPass!', role: 'member',
    });
    expect(res.status).toBe(400);
  });

  test('duplicate email rejected', async () => {
    await makeUser('existing', 'member');
    // Update email to the one we will collide with
    await prisma.user.update({ where: { username: 'existing' }, data: { email: 'taken@test.com' } });
    const res = await supertest(app).post(REGISTER_URL).send({
      username: 'newuser', email: 'taken@test.com',
      first_name: 'New', last_name: 'User',
      password: 'SecurePass123!', password_confirm: 'SecurePass123!', role: 'member',
    });
    expect(res.status).toBe(400);
  });
});

// ── Login ──────────────────────────────────────────────────────────────────────
describe('Login', () => {
  beforeEach(async () => { await cleanDb(); await makeUser('loginuser', 'member'); });

  test('login with valid credentials returns token', async () => {
    const res = await supertest(app).post(LOGIN_URL).send({ username: 'loginuser', password: 'Pass123!' });
    expect(res.status).toBe(200);
    expect(res.body.username).toBe('loginuser');
    expect(res.body.role).toBe('member');
    expect(typeof res.body.token).toBe('string');
  });

  test('login with wrong password returns 401', async () => {
    const res = await supertest(app).post(LOGIN_URL).send({ username: 'loginuser', password: 'WrongPassword!' });
    expect(res.status).toBe(401);
  });

  test('login with nonexistent user returns 401', async () => {
    const res = await supertest(app).post(LOGIN_URL).send({ username: 'nobody', password: 'Pass123!' });
    expect(res.status).toBe(401);
  });

  test('inactive user cannot login — returns 403', async () => {
    await prisma.user.update({ where: { username: 'loginuser' }, data: { isActive: false } });
    const res = await supertest(app).post(LOGIN_URL).send({ username: 'loginuser', password: 'Pass123!' });
    expect(res.status).toBe(403);
  });

  test('login without credentials returns 400', async () => {
    const res = await supertest(app).post(LOGIN_URL).send({});
    expect(res.status).toBe(400);
  });
});

// ── Logout ──────────────────────────────────────────────────────────────────────
describe('Logout', () => {
  beforeEach(async () => { await cleanDb(); await makeUser('logoutuser', 'member'); });

  test('logout invalidates the token', async () => {
    const token = await login('logoutuser');
    const res = await supertest(app).post(LOGOUT_URL).set('Authorization', `Token ${token}`);
    expect(res.status).toBe(200);
    // Token should no longer authenticate
    const me = await supertest(app).get(ME_URL).set('Authorization', `Token ${token}`);
    expect(me.status).toBe(401);
  });

  test('logout without auth returns 401', async () => {
    const res = await supertest(app).post(LOGOUT_URL);
    expect(res.status).toBe(401);
  });
});

// ── /me ────────────────────────────────────────────────────────────────────────
describe('MeView', () => {
  beforeEach(async () => { await cleanDb(); await makeUser('meuser', 'member'); });

  test('returns profile when authenticated', async () => {
    const token = await login('meuser');
    const res = await supertest(app).get(ME_URL).set('Authorization', `Token ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.username).toBe('meuser');
    expect(res.body.role).toBe('member');
    expect(res.body.role_display).toBeDefined();
    expect(res.body.password).toBeUndefined();
  });

  test('returns 401 when unauthenticated', async () => {
    const res = await supertest(app).get(ME_URL);
    expect(res.status).toBe(401);
  });

  test('PATCH updates allowed fields', async () => {
    const token = await login('meuser');
    const res = await supertest(app).patch(ME_URL).set('Authorization', `Token ${token}`).send({
      first_name: 'Updated', phone: '0912345678',
    });
    expect(res.status).toBe(200);
    const user = await prisma.user.findUnique({ where: { username: 'meuser' } });
    expect(user.firstName).toBe('Updated');
    expect(user.phone).toBe('0912345678');
  });

  test('PATCH cannot change role', async () => {
    const token = await login('meuser');
    await supertest(app).patch(ME_URL).set('Authorization', `Token ${token}`).send({ role: 'admin' });
    const user = await prisma.user.findUnique({ where: { username: 'meuser' } });
    expect(user.role).toBe('member');
  });
});

// ── Users admin endpoints ──────────────────────────────────────────────────────
describe('UserManagement', () => {
  beforeEach(async () => {
    await cleanDb();
    await makeUser('adminuser', 'admin');
    await makeUser('plainmember', 'member');
    await makeUser('inactiveuser', 'treasurer', false);
  });

  test('admin can list users', async () => {
    const token = await login('adminuser');
    const res = await supertest(app).get(USERS_URL).set('Authorization', `Token ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.length).toBe(3);
  });

  test('member cannot list users', async () => {
    const token = await login('plainmember');
    const res = await supertest(app).get(USERS_URL).set('Authorization', `Token ${token}`);
    expect(res.status).toBe(403);
  });

  test('unauthenticated cannot list users', async () => {
    const res = await supertest(app).get(USERS_URL);
    expect(res.status).toBe(401);
  });

  test('admin can activate inactive user', async () => {
    const token = await login('adminuser');
    const target = await prisma.user.findUnique({ where: { username: 'inactiveuser' } });
    const res = await supertest(app).patch(`${USERS_URL}${target.id}/`).set('Authorization', `Token ${token}`).send({ is_active: true });
    expect(res.status).toBe(200);
    const refreshed = await prisma.user.findUnique({ where: { id: target.id } });
    expect(refreshed.isActive).toBe(true);
  });
});
