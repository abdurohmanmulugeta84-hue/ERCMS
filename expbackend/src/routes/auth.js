/**
 * Auth routes — mirrors Django accounts/views.py exactly
 *
 * POST   /api/auth/register/
 * POST   /api/auth/login/
 * POST   /api/auth/logout/
 * GET    /api/auth/me/
 * PATCH  /api/auth/me/
 * POST   /api/auth/change-password/
 * POST   /api/auth/forgot-password/
 * POST   /api/auth/verify-otp/
 * POST   /api/auth/reset-password/
 * GET    /api/auth/users/          (admin only)
 * GET    /api/auth/users/:id/      (admin only)
 * PATCH  /api/auth/users/:id/      (admin only)
 */
const router  = require('express').Router();
const bcrypt  = require('bcryptjs');
const crypto  = require('crypto');
const prisma  = require('../prisma');
const { requireAuth, adminOnly } = require('../middleware/auth');
const { sendEmail }  = require('../services/email');
const { sendNotification } = require('../utils/notifications');
const { generateOtp } = require('../utils/refs');

// ── Helpers ──────────────────────────────────────────────────────────────────

const ROLES_REQUIRING_APPROVAL = ['organizer', 'treasurer', 'auditor'];

function maskEmail(email) {
  if (!email || !email.includes('@')) return '***';
  const [local, domain] = email.split('@');
  const visible = local.length >= 2 ? local.slice(0, 2) : local.slice(0, 1);
  return `${visible}***@${domain}`;
}

function formatUser(u) {
  return {
    id:          u.id,
    username:    u.username,
    email:       u.email,
    first_name:  u.firstName,
    last_name:   u.lastName,
    phone:       u.phone,
    role:        u.role,
    is_active:   u.isActive,
    date_joined: u.createdAt,
    full_name:   `${u.firstName} ${u.lastName}`.trim() || u.username,
    role_display: {
      admin: 'System Administrator', organizer: 'Equb Organizer',
      treasurer: 'Treasurer', member: 'Equb Member', auditor: 'Auditor',
    }[u.role] || u.role,
  };
}

// ── POST /register/ ──────────────────────────────────────────────────────────
router.post('/register/', async (req, res) => {
  const { username, email, first_name, last_name, phone, role, password, password_confirm } = req.body;

  if (!username || !email || !password || !first_name || !last_name) {
    return res.status(400).json({ detail: 'username, email, first_name, last_name and password are required.' });
  }
  if (password !== password_confirm) {
    return res.status(400).json({ password_confirm: 'Passwords do not match.' });
  }
  if (role === 'admin') {
    return res.status(400).json({ detail: 'Administrator accounts cannot be created through public registration.' });
  }
  if (password.length < 8) {
    return res.status(400).json({ password: 'Password must be at least 8 characters.' });
  }

  const existing = await prisma.user.findFirst({
    where: { OR: [{ username }, { email }] },
  });
  if (existing) {
    if (existing.username === username) return res.status(400).json({ username: ['A user with that username already exists.'] });
    return res.status(400).json({ email: ['A user with that email already exists.'] });
  }

  const hashed   = await bcrypt.hash(password, 12);
  const isActive = !ROLES_REQUIRING_APPROVAL.includes(role || 'member');

  const user = await prisma.user.create({
    data: {
      username,
      email,
      firstName: first_name || '',
      lastName:  last_name  || '',
      phone:     phone || '',
      role:      role || 'member',
      password:  hashed,
      isActive,
    },
  });

  const message = isActive
    ? 'Account created successfully. You can now log in.'
    : 'Account created. Your account requires Administrator approval before you can log in. You will be notified when it is activated.';

  res.status(201).json({ detail: message, username: user.username, role: user.role });
});

// ── POST /login/ ─────────────────────────────────────────────────────────────
router.post('/login/', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ detail: 'Username and password are required.' });
  }

  const user = await prisma.user.findUnique({ where: { username } });
  if (!user) {
    return res.status(401).json({ detail: 'Invalid credentials. Please check your username and password.' });
  }
  if (!user.isActive) {
    return res.status(403).json({ detail: 'Your account has not been activated yet. Please contact an Administrator.' });
  }

  const valid = await bcrypt.compare(password, user.password);
  if (!valid) {
    return res.status(401).json({ detail: 'Invalid credentials. Please check your username and password.' });
  }

  // Create auth token
  const tokenValue = crypto.randomBytes(20).toString('hex');
  await prisma.authToken.create({ data: { token: tokenValue, userId: user.id } });

  res.json({ ...formatUser(user), token: tokenValue });
});

// ── POST /logout/ ────────────────────────────────────────────────────────────
router.post('/logout/', requireAuth, async (req, res) => {
  const header = req.headers['authorization'] || '';
  const token  = header.startsWith('Token ') ? header.slice(6).trim() : header.slice(7).trim();
  await prisma.authToken.deleteMany({ where: { token } });
  res.json({ detail: 'Logged out successfully.' });
});

// ── GET/PATCH /me/ ───────────────────────────────────────────────────────────
router.get('/me/', requireAuth, (req, res) => {
  res.json(formatUser(req.user));
});

router.patch('/me/', requireAuth, async (req, res) => {
  const { first_name, last_name, phone } = req.body;
  const updated = await prisma.user.update({
    where: { id: req.user.id },
    data: {
      ...(first_name !== undefined && { firstName: first_name }),
      ...(last_name  !== undefined && { lastName:  last_name  }),
      ...(phone      !== undefined && { phone }),
    },
  });
  res.json(formatUser(updated));
});

// ── POST /change-password/ ───────────────────────────────────────────────────
router.post('/change-password/', requireAuth, async (req, res) => {
  const { old_password, new_password, new_password_confirm } = req.body;
  if (!old_password || !new_password || !new_password_confirm) {
    return res.status(400).json({ detail: 'All password fields are required.' });
  }
  if (new_password !== new_password_confirm) {
    return res.status(400).json({ new_password_confirm: 'New passwords do not match.' });
  }
  if (new_password.length < 8) {
    return res.status(400).json({ new_password: 'Password must be at least 8 characters.' });
  }
  const valid = await bcrypt.compare(old_password, req.user.password);
  if (!valid) {
    return res.status(400).json({ old_password: 'Incorrect current password.' });
  }
  const hashed = await bcrypt.hash(new_password, 12);
  await prisma.user.update({ where: { id: req.user.id }, data: { password: hashed } });
  res.json({ detail: 'Password changed successfully.' });
});

// ── POST /forgot-password/ ───────────────────────────────────────────────────
router.post('/forgot-password/', async (req, res) => {
  const { username } = req.body;
  const generic = { masked_email: '***@***.***', detail: 'If that username exists, a code has been sent.' };

  if (!username) return res.json(generic);

  const user = await prisma.user.findFirst({ where: { username: username.trim(), isActive: true } });
  if (!user || !user.email) return res.json(generic);

  // Invalidate old OTPs
  await prisma.passwordResetToken.updateMany({
    where: { userId: user.id, isUsed: false },
    data:  { isUsed: true },
  });

  const otp      = generateOtp();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

  await prisma.passwordResetToken.create({
    data: { userId: user.id, otp, expiresAt },
  });

  const masked = maskEmail(user.email);
  const fullName = `${user.firstName} ${user.lastName}`.trim() || user.username;

  await sendEmail({
    to: user.email,
    subject: 'ERCMS — Your password reset code',
    text: `Hello ${fullName},\n\nYour ERCMS password reset code is:\n\n    ${otp}\n\nThis code expires in 10 minutes.\n\nIf you did not request a reset, ignore this email.\n\n— The ERCMS Team`,
  });

  res.json({ masked_email: masked, detail: `A 6-digit code has been sent to ${masked}.` });
});

// ── POST /verify-otp/ ────────────────────────────────────────────────────────
router.post('/verify-otp/', async (req, res) => {
  const { username, otp } = req.body;
  if (!username || !otp) return res.status(400).json({ detail: 'username and otp are required.' });

  const user = await prisma.user.findFirst({ where: { username: username.trim(), isActive: true } });
  if (!user) return res.status(400).json({ detail: 'Invalid code. Please request a new one.' });

  const tokenObj = await prisma.passwordResetToken.findFirst({
    where: { userId: user.id, isUsed: false, otpVerified: false },
    orderBy: { createdAt: 'desc' },
  });

  if (!tokenObj || new Date() > tokenObj.expiresAt) {
    return res.status(400).json({ detail: 'Your code has expired. Please request a new one.' });
  }
  if (tokenObj.otp !== otp.trim()) {
    return res.status(400).json({ detail: 'Incorrect code. Please try again.' });
  }

  await prisma.passwordResetToken.update({
    where: { id: tokenObj.id },
    data:  { otpVerified: true },
  });

  res.json({ session_token: tokenObj.token });
});

// ── POST /reset-password/ ────────────────────────────────────────────────────
router.post('/reset-password/', async (req, res) => {
  const { session_token, new_password, new_password_confirm } = req.body;
  if (!session_token || !new_password) {
    return res.status(400).json({ detail: 'session_token and new_password are required.' });
  }
  if (new_password !== new_password_confirm) {
    return res.status(400).json({ new_password_confirm: 'Passwords do not match.' });
  }
  if (new_password.length < 8) {
    return res.status(400).json({ new_password: 'Password must be at least 8 characters.' });
  }

  const tokenObj = await prisma.passwordResetToken.findUnique({
    where:   { token: session_token },
    include: { user: true },
  });

  if (!tokenObj || !tokenObj.otpVerified || tokenObj.isUsed) {
    return res.status(400).json({ detail: 'Session expired or invalid. Please start over.' });
  }
  if (new Date() > tokenObj.expiresAt) {
    return res.status(400).json({ detail: 'Session expired. Please request a new code.' });
  }

  const hashed = await bcrypt.hash(new_password, 12);
  await prisma.user.update({ where: { id: tokenObj.userId }, data: { password: hashed } });
  await prisma.passwordResetToken.update({ where: { id: tokenObj.id }, data: { isUsed: true } });

  res.json({ detail: 'Password reset successfully. You can now log in.' });
});

// ── GET /users/ (admin only) ─────────────────────────────────────────────────
router.get('/users/', requireAuth, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ detail: 'Admin only.' });
  const users = await prisma.user.findMany({ orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }] });
  res.json(users.map(formatUser));
});

// ── GET /users/:id/ (admin only) ─────────────────────────────────────────────
router.get('/users/:id/', requireAuth, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ detail: 'Admin only.' });
  const user = await prisma.user.findUnique({ where: { id: Number(req.params.id) } });
  if (!user) return res.status(404).json({ detail: 'User not found.' });
  res.json(formatUser(user));
});

// ── PATCH /users/:id/ (admin only) ───────────────────────────────────────────
router.patch('/users/:id/', requireAuth, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ detail: 'Admin only.' });

  const userId = Number(req.params.id);
  const existing = await prisma.user.findUnique({ where: { id: userId } });
  if (!existing) return res.status(404).json({ detail: 'User not found.' });

  const wasInactive = !existing.isActive;
  const { role, is_active } = req.body;

  const updated = await prisma.user.update({
    where: { id: userId },
    data: {
      ...(role      !== undefined && { role }),
      ...(is_active !== undefined && { isActive: is_active }),
    },
  });

  // Notify user when their account is activated
  if (wasInactive && updated.isActive) {
    const fullName = `${updated.firstName} ${updated.lastName}`.trim() || updated.username;
    await sendNotification({
      recipientId:       updated.id,
      notificationType:  'account_activated',
      title:             'Your account has been activated',
      message:           `Hello ${fullName},\n\nYour ERCMS account has been activated by an Administrator. You can now log in with your username and password.`,
      relatedObjectType: 'User',
      relatedObjectId:   updated.id,
    });
  }

  res.json(formatUser(updated));
});

module.exports = router;
