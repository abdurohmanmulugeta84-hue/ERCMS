/**
 * Test helpers — mirrors the make_user / make_equb / make_membership
 * factories from the Django tests.
 *
 * Uses SQLite in-memory via Prisma db push on a temp schema so tests
 * run without PostgreSQL.
 */
require('dotenv').config();
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || 'file:./test.db';
process.env.NODE_ENV = 'test';

const bcrypt = require('bcryptjs');

const prisma = require('../src/prisma');

/** Create a user with hashed password, mirroring Django's create_user. */
async function makeUser(username, role = 'member', active = true) {
  const hashed = await bcrypt.hash('Pass123!', 10);
  return prisma.user.create({
    data: {
      username,
      email: `${username}@test.com`,
      firstName: username.charAt(0).toUpperCase() + username.slice(1),
      lastName: 'User',
      password: hashed,
      role,
      isActive: active,
    },
  });
}

/** Create an active equb with contribution amount 1000. */
async function makeEqub(organizerId, amount = 1000) {
  return prisma.equb.create({
    data: {
      name: 'Test Equb',
      organizerId,
      contributionAmount: amount,
      frequency: 'monthly',
      status: 'active',
      maxMembers: 0,
    },
  });
}

async function makeMembership(userId, equbId, status = 'approved') {
  return prisma.membership.create({ data: { userId, equbId, status } });
}

async function makeSchedule(equbId, createdById, status = 'active') {
  return prisma.rotationSchedule.create({
    data: { equbId, title: 'Test Schedule', status, createdById },
  });
}

async function makeEntry(scheduleId, membershipId, position = 1, status = 'pending') {
  return prisma.rotationEntry.create({
    data: { scheduleId, membershipId, position, status },
  });
}

async function makeContribution(membershipId, equbId, submittedById, amount = 1000, period = '2026-10', status = 'submitted') {
  const { generateContribRef } = require('../src/utils/refs');
  return prisma.contribution.create({
    data: {
      membershipId,
      equbId,
      amount,
      periodLabel: period,
      transactionReference: generateContribRef(),
      status,
      submittedById,
    },
  });
}

/** Clean every table between tests — mirrors Django TestCase isolation. */
async function cleanDb() {
  // Delete children first to respect FKs
  await prisma.notification.deleteMany();
  await prisma.auditLog.deleteMany();
  await prisma.attendance.deleteMany();
  await prisma.meeting.deleteMany();
  await prisma.payout.deleteMany();
  await prisma.rotationEntry.deleteMany();
  await prisma.rotationSchedule.deleteMany();
  await prisma.payment.deleteMany();
  await prisma.contribution.deleteMany();
  await prisma.withdrawalRequest.deleteMany();
  await prisma.membership.deleteMany();
  await prisma.equb.deleteMany();
  await prisma.passwordResetToken.deleteMany();
  await prisma.authToken.deleteMany();
  await prisma.siteSetting.deleteMany();
  await prisma.user.deleteMany();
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
