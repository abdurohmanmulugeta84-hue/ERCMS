/**
 * Withdrawals routes — mirrors Django withdrawals/views.py
 *
 * GET    /api/withdrawals/           — list (organizer/admin; member sees own)
 * POST   /api/withdrawals/           — submit request (member)
 * GET    /api/withdrawals/:id/       — detail
 * POST   /api/withdrawals/:id/review/ — approve/reject (organizer/admin)
 */
const router = require('express').Router();
const prisma  = require('../utils/../prisma');
const { requireAuth } = require('../middleware/auth');
const { sendNotification } = require('../utils/notifications');
const { writeAuditLog } = require('../utils/audit');

function fmtWR(w) {
  const full = w.user ? (`${w.user.firstName} ${w.user.lastName}`.trim() || w.user.username) : undefined;
  return {
    id:           w.id,
    membership:   w.membershipId,
    equb_name:    w.membership?.equb?.name,
    user:         w.userId,
    user_name:    full,
    member_name:  full,   // alias the frontend table binds to
    reason:       w.reason,
    status:       w.status,
    review_note:  w.reviewNote,
    reviewed_by:  w.reviewedBy,
    reviewed_at:  w.reviewedAt,
    created_at:   w.createdAt,
    updated_at:   w.updatedAt,
  };
}

const INCLUDE = { membership: { include: { equb: true } }, user: true };

// ── GET / ─────────────────────────────────────────────────────────────────────
router.get('/', requireAuth, async (req, res) => {
  const where = {};
  if (req.user.role === 'member') where.userId = req.user.id;
  if (req.query.status) where.status = req.query.status;

  const items = await prisma.withdrawalRequest.findMany({ where, include: INCLUDE, orderBy: { createdAt: 'desc' } });
  res.json(items.map(fmtWR));
});

// ── POST / ────────────────────────────────────────────────────────────────────
router.post('/', requireAuth, async (req, res) => {
  const { membership, reason } = req.body;
  if (!membership) return res.status(400).json({ detail: 'membership is required.' });

  const mem = await prisma.membership.findUnique({ where: { id: Number(membership) }, include: { equb: true } });
  if (!mem) return res.status(404).json({ detail: 'Membership not found.' });
  if (mem.userId !== req.user.id && req.user.role !== 'admin') {
    return res.status(403).json({ detail: 'You can only submit withdrawal requests for your own membership.' });
  }

  // Duplicate pending request rejected — mirrors Django serializer rule
  const dup = await prisma.withdrawalRequest.findFirst({
    where: { membershipId: mem.id, status: 'pending' },
  });
  if (dup) {
    return res.status(400).json({ detail: 'A pending withdrawal request already exists for this membership.' });
  }

  const wr = await prisma.withdrawalRequest.create({
    data: { membershipId: mem.id, userId: req.user.id, reason: reason || '' },
    include: INCLUDE,
  });

  await writeAuditLog({ actor: req.user, action: 'withdrawal_submitted', modelName: 'WithdrawalRequest', objectId: wr.id });
  res.status(201).json(fmtWR(wr));
});

// ── GET /:id/ ─────────────────────────────────────────────────────────────────
router.get('/:id/', requireAuth, async (req, res) => {
  const w = await prisma.withdrawalRequest.findUnique({ where: { id: Number(req.params.id) }, include: INCLUDE });
  if (!w) return res.status(404).json({ detail: 'Withdrawal request not found.' });
  if (req.user.role === 'member' && w.userId !== req.user.id) return res.status(403).json({ detail: 'Permission denied.' });
  res.json(fmtWR(w));
});

// ── POST /:id/review/ ────────────────────────────────────────────────────────
router.post('/:id/review/', requireAuth, async (req, res) => {
  if (!['admin', 'organizer'].includes(req.user.role)) return res.status(403).json({ detail: 'Permission denied.' });
  const w = await prisma.withdrawalRequest.findUnique({ where: { id: Number(req.params.id) }, include: INCLUDE });
  if (!w) return res.status(404).json({ detail: 'Withdrawal request not found.' });

  // Already-reviewed requests cannot be reviewed again — mirrors Django rule
  if (w.status !== 'pending') {
    return res.status(400).json({ detail: 'This withdrawal request has already been reviewed.' });
  }

  const { action, decision, review_note } = req.body;

  // Accept the frontend verb form and the status form.
  const resolved = { approve: 'approved', reject: 'rejected', approved: 'approved', rejected: 'rejected' }[action] ||
                   { approve: 'approved', reject: 'rejected', approved: 'approved', rejected: 'rejected' }[decision];
  if (!resolved) return res.status(400).json({ detail: "Provide action ('approve'/'reject')." });

  const updated = await prisma.withdrawalRequest.update({
    where: { id: w.id },
    data: { status: resolved, reviewNote: review_note || '', reviewedBy: req.user.id, reviewedAt: new Date() },
    include: INCLUDE,
  });

  if (resolved === 'approved') {
    await prisma.membership.update({ where: { id: w.membershipId }, data: { status: 'exited' } });
  }

  const notifType = resolved === 'approved' ? 'withdrawal_approved' : 'withdrawal_rejected';
  await sendNotification({
    recipientId: w.userId, notificationType: notifType,
    title: `Withdrawal Request ${resolved === 'approved' ? 'Approved' : 'Rejected'}`,
    message: `Your withdrawal request has been ${resolved}.${review_note ? ` Note: ${review_note}` : ''}`,
    relatedObjectType: 'WithdrawalRequest', relatedObjectId: w.id,
  });

  await writeAuditLog({ actor: req.user, action: `withdrawal_${resolved}`, modelName: 'WithdrawalRequest', objectId: w.id });
  res.json(fmtWR(updated));
});

module.exports = router;
