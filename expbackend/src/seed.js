/**
 * Seed script — creates the initial admin user.
 * Run once after deploy: node src/seed.js
 * Or set it as the build/post-deploy command.
 *
 * Uses environment variables:
 *   ADMIN_USERNAME  (default: admin)
 *   ADMIN_EMAIL     (default: admin@ercms.local)
 *   ADMIN_PASSWORD  (required)
 */
require('dotenv').config();
const bcrypt = require('bcryptjs');
const prisma = require('./prisma');

/** Retry transient DB connectivity failures (hosted Postgres flakes). */
async function withRetry(fn, attempts = 4) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      lastErr = e;
      const msg = (e && e.message) || '';
      const transient =
        ['P1001', 'P1002', 'P1017'].includes(e && e.code) ||
        /Can't reach database server|closed the connection|ConnectionReset|connection was forcibly closed|Timed out|fetch failed/i.test(msg);
      if (!transient || i === attempts - 1) throw e;
      console.warn(`Seed retry ${i + 1}/${attempts - 1} after transient DB error — waiting ${1000 * (i + 1)}ms`);
      await new Promise(r => setTimeout(r, 1000 * (i + 1)));
    }
  }
  throw lastErr;
}

async function main() {
  const username = process.env.ADMIN_USERNAME || 'admin';
  const email    = process.env.ADMIN_EMAIL    || 'admin@ercms.local';
  const password = process.env.ADMIN_PASSWORD || '';

  if (!password) {
    console.error('❌  ADMIN_PASSWORD is not set. Skipping seed.');
    process.exit(0);
  }

  // Create SiteSetting singleton if it doesn't exist
  await withRetry(() => prisma.siteSetting.upsert({
    where:  { id: 1 },
    create: { id: 1 },
    update: {},
  }));

  const hashed = await bcrypt.hash(password, 12);

  const existing = await withRetry(() => prisma.user.findFirst({ where: { role: 'admin' } }));
  if (existing) {
    // Update password and ensure correct flags (safe to re-run)
    await withRetry(() => prisma.user.update({
      where: { id: existing.id },
      data: {
        password:    hashed,
        email:       email,
        isActive:    true,
        isStaff:     true,
        isSuperuser: true,
        role:        'admin',
      },
    }));
    console.log(`✅  Admin user '${existing.username}' updated.`);
  } else {
    await withRetry(() => prisma.user.create({
      data: {
        username,
        email,
        firstName:  'System',
        lastName:   'Administrator',
        password:   hashed,
        role:       'admin',
        isActive:   true,
        isStaff:    true,
        isSuperuser: true,
      },
    }));
    console.log(`✅  Admin user '${username}' created.`);
  }
}

main()
  .catch(err => { console.error('Seed error:', err); process.exit(1); })
  .finally(() => prisma.$disconnect());
