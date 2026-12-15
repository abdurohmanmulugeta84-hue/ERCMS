/**
 * Site settings tests — mirrors backend/reports/tests/test_site_settings.py exactly.
 */
const supertest = require('supertest');
const app = require('../src/index');
const { prisma, makeUser, cleanDb } = require('./helpers');

const SETTINGS_URL = '/api/reports/site-settings/';

async function login(username) {
  const res = await supertest(app).post('/api/auth/login/').send({ username, password: 'Pass123!' });
  return res.body.token;
}

let adminUser, memberUser;

beforeEach(async () => {
  await cleanDb();
  adminUser  = await makeUser('adm_ss', 'admin');
  memberUser = await makeUser('mem_ss', 'member');
});
afterAll(async () => { await cleanDb(); await prisma.$disconnect(); });

describe('SiteSettingRead', () => {
  test('public can read settings with defaults', async () => {
    const res = await supertest(app).get(SETTINGS_URL);
    expect(res.status).toBe(200);
    expect(res.body.site_name).toBe('ERCMS');
    expect(res.body.hero_title).toBeDefined();
    expect(res.body.primary_color).toBeDefined();
  });

  test('unauthenticated can read', async () => {
    const res = await supertest(app).get(SETTINGS_URL);
    expect(res.status).toBe(200);
  });
});

describe('SiteSettingUpdate', () => {
  test('admin can update settings', async () => {
    const token = await login('adm_ss');
    const res = await supertest(app).patch(SETTINGS_URL).set('Authorization', `Token ${token}`).send({
      site_name: 'My Equb System', logo_emoji: '🏦', primary_color: '#ff0000',
    });
    expect(res.status).toBe(200);
    expect(res.body.site_name).toBe('My Equb System');
    expect(res.body.logo_emoji).toBe('🏦');
    expect(res.body.primary_color).toBe('#ff0000');
  });

  test('member cannot update', async () => {
    const token = await login('mem_ss');
    const res = await supertest(app).patch(SETTINGS_URL).set('Authorization', `Token ${token}`).send({ site_name: 'Hacked' });
    expect(res.status).toBe(403);
  });

  test('unauthenticated cannot update', async () => {
    const res = await supertest(app).patch(SETTINGS_URL).send({ site_name: 'Hacked' });
    expect(res.status).toBe(401);
  });

  test('singleton pattern — edits update same row', async () => {
    const token = await login('adm_ss');
    await supertest(app).patch(SETTINGS_URL).set('Authorization', `Token ${token}`).send({ site_name: 'First' });
    await supertest(app).patch(SETTINGS_URL).set('Authorization', `Token ${token}`).send({ site_name: 'Second' });
    const count = await prisma.siteSetting.count();
    expect(count).toBe(1);
    const s = await prisma.siteSetting.findUnique({ where: { id: 1 } });
    expect(s.siteName).toBe('Second');
  });
});
