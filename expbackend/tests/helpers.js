/**
 * Test helpers — mirrors the make_user / make_equb / make_membership
 * factories from the Django tests.
 *
 * Uses SQLite in-memory via Prisma db push on a temp schema so tests
 * run without PostgreSQL.
 */
require('dotenv').config();
// DATABASE_URL comes from expbackend/.env (loaded by the jest setupFiles
// dotenv/config hook). Do NOT override it here — the datasource is Postgres.
process.env.NODE_ENV = 'test';

const bcrypt = require('bcryptjs');

const prisma = require('../src/prisma');

/**
 * Retry transient remote-Postgres failures (connection resets / pool closes).
 * The test database is remote (db.prisma.io), so sockets occasionally drop
 * under rapid TRUNCATE churn; a short bounded retry keeps suites deterministic.
 */
async function withRetry(fn, attempts = 3) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      lastErr = e;
      const msg = (e && e.message) || '';
      const code = e && e.code;
      const transient =
        ['P1001', 'P1002', 'P1017', 'P1024'].includes(code) ||
        /Can't reach database server|closed the connection|ConnectionReset|connection was forcibly closed|Timed out|fetch failed/i.test(msg);
      if (!transient || i === attempts - 1) throw e;
      await new Promise(r => setTimeout(r, 800 * (i + 1)));
    }
  }
  throw lastErr;
}

/** Create a user with hashed password, mirroring Django's create_user. */
async function makeUser(username, role = 'member', active = true) {
  const hashed = await bcrypt.hash('Pass123!', 10);
  return withRetry(() => prisma.user.create({
    data: {
      username,
      email: `${username}@test.com`,
      firstName: username.charAt(0).toUpperCase() + username.slice(1),
      lastName: 'User',
      password: hashed,
      role,
      isActive: active,
    },
  }));
}

/** Create an active equb with contribution amount 1000. */
async function makeEqub(organizerId, amount = 1000) {
  return withRetry(() => prisma.equb.create({
    data: {
      name: 'Test Equb',
      organizerId,
      contributionAmount: amount,
      frequency: 'monthly',
      status: 'active',
      maxMembers: 0,
    },
  }));
}

async function makeMembership(userId, equbId, status = 'approved') {
  return withRetry(() => prisma.membership.create({ data: { userId, equbId, status } }));
}

async function makeSchedule(equbId, createdById, status = 'active') {
  return withRetry(() => prisma.rotationSchedule.create({
    data: { equbId, title: 'Test Schedule', status, createdById },
  }));
}

async function makeEntry(scheduleId, membershipId, position = 1, status = 'pending') {
  return withRetry(() => prisma.rotationEntry.create({
    data: { scheduleId, membershipId, position, status },
  }));
}

async function makeContribution(membershipId, equbId, submittedById, amount = 1000, period = '2026-10', status = 'submitted') {
  const { generateContribRef } = require('../src/utils/refs');
  return withRetry(() => prisma.contribution.create({
    data: {
      membershipId,
      equbId,
      amount,
      periodLabel: period,
      transactionReference: generateContribRef(),
      status,
      submittedById,
    },
  }));
}

/** Clean every table between tests — mirrors Django TestCase isolation.
 *  deleteMany (NOT TRUNCATE) — on the hosted Postgres endpoint TRUNCATE does
 *  not settle synchronously, producing stale reads / phantom missing rows.
 *  All deletes run inside ONE transaction on one pooled connection. */
async function cleanDb() {
  await withRetry(() => prisma.$transaction([
    prisma.notification.deleteMany(),
    prisma.auditLog.deleteMany(),
    prisma.attendance.deleteMany(),
    prisma.meeting.deleteMany(),
    prisma.payout.deleteMany(),
    prisma.rotationEntry.deleteMany(),
    prisma.rotationSchedule.deleteMany(),
    prisma.payment.deleteMany(),
    prisma.contribution.deleteMany(),
    prisma.withdrawalRequest.deleteMany(),
    prisma.membership.deleteMany(),
    prisma.equb.deleteMany(),
    prisma.passwordResetToken.deleteMany(),
    prisma.authToken.deleteMany(),
    prisma.siteSetting.deleteMany(),
    prisma.user.deleteMany(),
  ]), 5);
}

/** Login helper — returns Authorization header value. */
async function loginToken(username) {
  // Tests bypass bcrypt verification where needed by logging in with known password
  const app = require('../src/index');
  const supertest = require('supertest');
  const res = await supertest(app)
    .post('/api/auth/login/')
    .send({ username, password: 'Pass123!' });
  return res.body.token;
}

function auth(token) {
  return { Authorization: `Token ${token}` };
}

module.exports = {
  prisma, makeUser, makeEqub, makeMembership, makeSchedule, makeEntry,
  makeContribution, cleanDb, loginToken, auth,
};
