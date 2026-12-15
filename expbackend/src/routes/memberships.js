/**
 * Memberships routes — mirrors Django memberships/views.py
 *
 * GET    /api/memberships/           — list (organizer/admin sees all; member sees own)
 * POST   /api/memberships/           — apply (member)
 * GET    /api/memberships/:id/       — detail
 * POST   /api/memberships/:id/review/ — approve/reject/suspend/restore (organizer/admin)
 * GET    /api/memberships/my/        — member's own memberships
 */
const router = require('express').Router();
const prisma  = require('../prisma');
const { requireAuth } = require('../middleware/auth');
const { sendNotification } = require('../utils/notifications');
const { writeAuditLog } = require('../utils/audit');

function fmtMembership(m) {
  return {
    id:               m.id,
    user:             m.userId,
    user_name:        m.user ? (`${m.user.firstName} ${m.user.lastName}`.trim() || m.user.username) : undefined,
    user_email:       m.user?.email,
    equb:             m.equbId,
    equb_name:        m.equb?.name,
    equb_frequency:   m.equb?.frequency,
    equb_contribution_amount: m.equb?.contributionAmount,
    status:           m.status,
    rotation_position: m.rotationPosition,
    review_note:      m.reviewNote,
    created_at:       m.createdAt,
    updated_at:       m.updatedAt,
  };
}

// ── GET / ─────────────────────────────────────────────────────────────────────
router.get('/', requireAuth, async (req, res) => {
  const where = {};
  if (req.query.equb)   where.equbId = Number(req.query.equb);
  if (req.query.status) where.status = req.query.status;

  if (req.user.role === 'member') {
    where.userId = req.user.id;
  } else if (req.user.role === 'organizer') {
    const myEqubs = await prisma.equb.findMany({ where: { organizerId: req.user.id }, select: { id: true } });
    where.equbId = { in: myEqubs.map(e => e.id) };
  }

  const items = await prisma.membership.findMany({
    where,
    include: { user: true, equb: true },
    orderBy: { createdAt: 'desc' },
  });
  res.json(items.map(fmtMembership));
});

// ── GET /my/ ─────────────────────────────────────────────────────────────────
router.get('/my/', requireAuth, async (req, res) => {
  const items = await prisma.membership.findMany({
    where: { userId: req.user.id },
    include: { equb: true, user: true },
    orderBy: { createdAt: 'desc' },
  });
  res.json(items.map(fmtMembership));
});

// ── POST / (apply) ───────────────────────────────────────────────────────────
router.post('/', requireAuth, async (req, res) => {
  const { equb } = req.body;
  if (!equb) return res.status(400).json({ detail: 'equb is required.' });

  const equbObj = await prisma.equb.findUnique({ where: { id: Number(equb) } });
  if (!equbObj) return res.status(404).json({ detail: 'Equb not found.' });
  if (equbObj.status !== 'active') return res.status(400).json({ detail: 'This Equb is not currently active.' });

  // Check if already a member
  const existing = await prisma.membership.findUnique({
    where: { userId_equbId: { userId: req.user.id, equbId: equbObj.id } },
  });
  if (existing) return res.status(400).json({ detail: 'You are already a member of this Equb.' });

  // Check max members
  if (equbObj.maxMembers > 0) {
    const count = await prisma.membership.count({ where: { equbId: equbObj.id, status: 'approved' } });
    if (count >= equbObj.maxMembers) {
      return res.status(400).json({ detail: 'This Equb has reached its maximum member limit.' });
    }
  }

  const membership = await prisma.membership.create({
    data: { userId: req.user.id, equbId: equbObj.id },
    include: { user: true, equb: true },
  });

  await writeAuditLog({ actor: req.user, action: 'membership_applied', modelName: 'Membership', objectId: membership.id });
  res.status(201).json(fmtMembership(membership));
});

// ── GET /:id/ ─────────────────────────────────────────────────────────────────
router.get('/:id/', requireAuth, async (req, res) => {
  const m = await prisma.membership.findUnique({
    where: { id: Number(req.params.id) },
    include: { user: true, equb: true },
  });
  if (!m) return res.status(404).json({ detail: 'Membership not found.' });

  if (req.user.role === 'member' && m.userId !== req.user.id) {
    return res.status(403).json({ detail: 'Permission denied.' });
  }
  res.json(fmtMembership(m));
});

// ── POST /:id/review/ ────────────────────────────────────────────────────────
router.post('/:id/review/', requireAuth, async (req, res) => {
  if (!['admin', 'organizer'].includes(req.user.role)) {
    return res.status(403).json({ detail: 'Only organizers and admins can review memberships.' });
  }

  const m = await prisma.membership.findUnique({
    where: { id: Number(req.params.id) },
    include: { user: true, equb: true },
  });
  if (!m) return res.status(404).json({ detail: 'Membership not found.' });

  // Organizers may only review memberships in Equbs they organise
  if (req.user.role === 'organizer' && m.equb.organizerId !== req.user.id) {
    return res.status(403).json({ detail: 'You can only review memberships for your own Equbs.' });
  }

  const { decision, review_note } = req.body;
  const VALID = ['approved', 'rejected', 'suspended', 'exited'];
  if (!VALID.includes(decision)) {
    return res.status(400).json({ detail: `Invalid decision. Choose from: ${VALID.join(', ')}` });
  }

  const updated = await prisma.membership.update({
    where: { id: m.id },
    data: {
      status:     decision,
      reviewNote: review_note || '',
      reviewedBy: req.user.id,
      reviewedAt: new Date(),
    },
    include: { user: true, equb: true },
  });

  // Notifications
  const notifMap = {
    approved:  { type: 'membership_approved',  title: 'Membership Approved'  },
    rejected:  { type: 'membership_rejected',  title: 'Membership Rejected'  },
    suspended: { type: 'membership_suspended', title: 'Membership Suspended' },
  };
  if (notifMap[decision]) {
    await sendNotification({
      recipientId:      m.userId,
      notificationType: notifMap[decision].type,
      title:            notifMap[decision].title,
      message:          `Your membership in ${m.equb.name} has been ${decision}.${review_note ? ` Note: ${review_note}` : ''}`,
      relatedObjectType: 'Membership',
      relatedObjectId:   m.id,
    });
  }

  await writeAuditLog({ actor: req.user, action: `membership_${decision}`, modelName: 'Membership', objectId: m.id });
  res.json(fmtMembership(updated));
});

module.exports = router;
