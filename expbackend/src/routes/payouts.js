/**
 * Payouts routes — mirrors Django payouts/views.py
 *
 * GET    /api/payouts/           — list (treasurer/admin)
 * POST   /api/payouts/           — process payout (treasurer/admin)
 * GET    /api/payouts/:id/       — detail
 * POST   /api/payouts/:id/cancel/ — cancel scheduled payout
 * GET    /api/payouts/my/        — member's own payouts
 */
const router = require('express').Router();
const prisma  = require('../prisma');
const { requireAuth } = require('../middleware/auth');
const { sendNotification } = require('../utils/notifications');
const { writeAuditLog } = require('../utils/audit');
const { generatePayoutRef } = require('../utils/refs');

function fmtPayout(p) {
  return {
    id:               p.id,
    payout_reference: p.payoutReference,
    equb:             p.equbId,
    equb_name:        p.equb?.name,
    recipient:        p.recipientId,
    recipient_name:   p.recipient ? (`${p.recipient.firstName} ${p.recipient.lastName}`.trim() || p.recipient.username) : undefined,
    position:         p.rotationEntry?.position,
    amount:           p.amount,
    status:           p.status,
    status_display:   { scheduled: 'Scheduled', processed: 'Processed', cancelled: 'Cancelled' }[p.status],
    method:           p.method,
    method_display:   { cash: 'Cash', bank_transfer: 'Bank Transfer', mpesa: 'M-Pesa', chapa: 'Chapa', other: 'Other' }[p.method] || p.method,
    gateway_reference: p.gatewayReference,
    processed_by:     p.processedById,
    processed_by_name: p.processedBy ? (`${p.processedBy.firstName} ${p.processedBy.lastName}`.trim() || p.processedBy.username) : undefined,
    processed_at:     p.processedAt,
    notes:            p.notes,
    created_at:       p.createdAt,
    updated_at:       p.updatedAt,
  };
}

const INCLUDE = {
  equb: true,
  recipient: true,
  rotationEntry: { include: { membership: { include: { user: true } } } },
  processedBy: true,
};

// ── GET / ─────────────────────────────────────────────────────────────────────
router.get('/', requireAuth, async (req, res) => {
  if (!['admin', 'organizer', 'treasurer'].includes(req.user.role)) {
    return res.status(403).json({ detail: 'Permission denied.' });
  }
  const where = {};
  if (req.query.status) where.status = req.query.status;
  if (req.query.equb)   where.equbId = Number(req.query.equb);

  const items = await prisma.payout.findMany({ where, include: INCLUDE, orderBy: { createdAt: 'desc' } });
  res.json(items.map(fmtPayout));
});

// ── GET /my/ ──────────────────────────────────────────────────────────────────
router.get('/my/', requireAuth, async (req, res) => {
  const items = await prisma.payout.findMany({
    where:   { recipientId: req.user.id },
    include: INCLUDE,
    orderBy: { createdAt: 'desc' },
  });
  res.json(items.map(fmtPayout));
});

// ── POST / (process payout) ───────────────────────────────────────────────────
router.post('/', requireAuth, async (req, res) => {
  if (!['admin', 'treasurer'].includes(req.user.role)) {
    return res.status(403).json({ detail: 'Only treasurers and admins can process payouts.' });
  }

  const { rotation_entry, amount, method, gateway_reference, notes } = req.body;
  if (!rotation_entry || !amount) return res.status(400).json({ detail: 'rotation_entry and amount are required.' });

  const entry = await prisma.rotationEntry.findUnique({
    where:   { id: Number(rotation_entry) },
    include: { schedule: true, membership: { include: { user: true } }, payout: true },
  });
  if (!entry) return res.status(404).json({ detail: 'Rotation entry not found.' });
  if (entry.payout?.status === 'processed') return res.status(400).json({ detail: 'This rotation entry has already been paid out.' });
  if (['skipped', 'completed'].includes(entry.status)) return res.status(400).json({ detail: `Cannot process payout for entry with status '${entry.status}'.` });
  if (entry.schedule.status !== 'active') return res.status(400).json({ detail: 'The rotation schedule must be active.' });

  // Atomic: create payout + mark entry completed
  const [payout] = await prisma.$transaction([
    prisma.payout.create({
      data: {
        rotationEntryId:  entry.id,
        equbId:           entry.schedule.equbId,
        recipientId:      entry.membership.userId,
        amount:           parseFloat(amount),
        payoutReference:  generatePayoutRef(),
        status:           'processed',
        method:           method || 'cash',
        gatewayReference: gateway_reference || '',
        processedById:    req.user.id,
        processedAt:      new Date(),
        notes:            notes || '',
      },
    }),
    prisma.rotationEntry.update({
      where: { id: entry.id },
      data:  { status: 'completed' },
    }),
  ]);

  const member = entry.membership.user;
  await sendNotification({
    recipientId:      member.id,
    notificationType: 'payout_processed',
    title:            'Payout Processed',
    message:          `Your Equb payout of ETB ${amount} has been processed.`,
    relatedObjectType: 'Payout',
    relatedObjectId:   payout.id,
  });

  await writeAuditLog({ actor: req.user, action: 'payout_processed', modelName: 'Payout', objectId: payout.id });

  const full = await prisma.payout.findUnique({ where: { id: payout.id }, include: INCLUDE });
  res.status(201).json(fmtPayout(full));
});

// ── GET /:id/ ─────────────────────────────────────────────────────────────────
router.get('/:id/', requireAuth, async (req, res) => {
  const p = await prisma.payout.findUnique({ where: { id: Number(req.params.id) }, include: INCLUDE });
  if (!p) return res.status(404).json({ detail: 'Payout not found.' });
  res.json(fmtPayout(p));
});

// ── POST /:id/cancel/ ─────────────────────────────────────────────────────────
router.post('/:id/cancel/', requireAuth, async (req, res) => {
  if (!['admin', 'treasurer'].includes(req.user.role)) return res.status(403).json({ detail: 'Permission denied.' });
  const p = await prisma.payout.findUnique({ where: { id: Number(req.params.id) } });
  if (!p) return res.status(404).json({ detail: 'Payout not found.' });
  if (p.status !== 'scheduled') return res.status(400).json({ detail: `Only scheduled payouts can be cancelled. Current status: ${p.status}.` });

  const updated = await prisma.payout.update({
    where: { id: p.id },
    data:  { status: 'cancelled', notes: req.body.notes || p.notes },
    include: INCLUDE,
  });
  await writeAuditLog({ actor: req.user, action: 'payout_cancelled', modelName: 'Payout', objectId: p.id });
  res.json(fmtPayout(updated));
});

module.exports = router;
