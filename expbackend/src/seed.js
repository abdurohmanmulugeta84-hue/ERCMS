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

async function main() {
  const username = process.env.ADMIN_USERNAME || 'admin';
  const email    = process.env.ADMIN_EMAIL    || 'admin@ercms.local';
  const password = process.env.ADMIN_PASSWORD || '';

  if (!password) {
    console.error('❌  ADMIN_PASSWORD is not set. Skipping seed.');
    process.exit(0);
  }

  // Create SiteSetting singleton if it doesn't exist
  await prisma.siteSetting.upsert({
    where:  { id: 1 },
    create: { id: 1 },
    update: {},
  });

  const hashed = await bcrypt.hash(password, 12);

  const existing = await prisma.user.findFirst({ where: { role: 'admin' } });
  if (existing) {
    // Update password and ensure correct flags (safe to re-run)
    await prisma.user.update({
      where: { id: existing.id },
      data: {
        password:   hashed,
        email:      email,
        isActive:   true,
        isStaff:    true,
        isSuperuser: true,
        role:       'admin',
      },
    });
    console.log(`✅  Admin user '${existing.username}' updated.`);
  } else {
    await prisma.user.create({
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
    });
    console.log(`✅  Admin user '${username}' created.`);
  }
}

main()
  .catch(err => { console.error('Seed error:', err); process.exit(1); })
  .finally(() => prisma.$disconnect());
