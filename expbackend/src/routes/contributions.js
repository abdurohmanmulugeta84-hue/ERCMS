/**
 * Contributions + Payments routes — mirrors Django contributions/views.py
 *
 * GET    /api/contributions/              — list
 * POST   /api/contributions/              — submit
 * GET    /api/contributions/:id/          — detail
 * POST   /api/contributions/:id/verify/   — verify/reject (treasurer/admin)
 * POST   /api/contributions/:id/payment/  — record payment (treasurer/admin)
 * GET    /api/contributions/outstanding/  — outstanding report
 */
const router = require('express').Router();
const prisma  = require('../prisma');
const { requireAuth } = require('../middleware/auth');
const { sendNotification } = require('../utils/notifications');
const { writeAuditLog } = require('../utils/audit');
const { generateContribRef, generatePaymentRef } = require('../utils/refs');

function fmtContrib(c) {
  return {
    id:                    c.id,
    transaction_reference: c.transactionReference,
    membership:            c.membershipId,
    member_name:           c.membership?.user ? (`${c.membership.user.firstName} ${c.membership.user.lastName}`.trim() || c.membership.user.username) : undefined,
    member_email:          c.membership?.user?.email,
    equb:                  c.equbId,
    equb_name:             c.equb?.name,
    amount:                c.amount,
    period_label:          c.periodLabel,
    status:                c.status,
    status_display:        { submitted: 'Submitted', verified: 'Verified', rejected: 'Rejected', outstanding: 'Outstanding' }[c.status],
    submitted_by:          c.submittedById,
    submitted_by_name:     c.submittedBy ? (`${c.submittedBy.firstName} ${c.submittedBy.lastName}`.trim() || c.submittedBy.username) : undefined,
    notes:                 c.notes,
    verified_by:           c.verifiedById,
    verified_by_name:      c.verifiedBy ? (`${c.verifiedBy.firstName} ${c.verifiedBy.lastName}`.trim() || c.verifiedBy.username) : undefined,
    verified_at:           c.verifiedAt,
    verification_note:     c.verificationNote,
    payments:              c.payments?.map(fmtPayment),
    created_at:            c.createdAt,
    updated_at:            c.updatedAt,
  };
}

function fmtPayment(p) {
  return {
    id:               p.id,
    payment_reference: p.paymentReference,
    contribution:     p.contributionId,
    amount:           p.amount,
    method:           p.method,
    method_display:   { cash: 'Cash', bank_transfer: 'Bank Transfer', mpesa: 'M-Pesa', chapa: 'Chapa', other: 'Other' }[p.method] || p.method,
    status:           p.status,
    gateway_reference: p.gatewayReference,
    recorded_by:      p.recordedById,
    recorded_by_name: p.recordedBy ? (`${p.recordedBy.firstName} ${p.recordedBy.lastName}`.trim() || p.recordedBy.username) : undefined,
    notes:            p.notes,
    created_at:       p.createdAt,
  };
}

const INCLUDE_FULL = {
  membership: { include: { user: true } },
  equb:       true,
  submittedBy: true,
  verifiedBy:  true,
  payments:    { include: { recordedBy: true } },
};

// ── GET / ─────────────────────────────────────────────────────────────────────
router.get('/', requireAuth, async (req, res) => {
  const where = {};
  if (req.query.equb)   where.equbId = Number(req.query.equb);
  if (req.query.status) where.status = req.query.status;

  if (req.user.role === 'member') {
    const memberships = await prisma.membership.findMany({ where: { userId: req.user.id }, select: { id: true } });
    where.membershipId = { in: memberships.map(m => m.id) };
  } else if (req.user.role === 'organizer') {
    // Organizers see contributions from their own Equbs only
    const myEqubs = await prisma.equb.findMany({ where: { organizerId: req.user.id }, select: { id: true } });
    const scope = myEqubs.map(e => e.id);
    where.equbId = where.equbId && scope.includes(where.equbId) ? where.equbId : { in: scope };
  }

  const items = await prisma.contribution.findMany({
    where,
    include: INCLUDE_FULL,
    orderBy: { createdAt: 'desc' },
  });
  res.json(items.map(fmtContrib));
});

// ── POST / (submit) ───────────────────────────────────────────────────────────
router.post('/', requireAuth, async (req, res) => {
  const { membership, amount, period_label, notes } = req.body;
  if (!membership || !amount || !period_label) {
    return res.status(400).json({ detail: 'membership, amount and period_label are required.' });
  }

  const mem = await prisma.membership.findUnique({
    where: { id: Number(membership) },
    include: { equb: true },
  });
  if (!mem) return res.status(404).json({ detail: 'Membership not found.' });
  if (mem.status !== 'approved') return res.status(400).json({ membership: 'Only approved members can submit contributions.' });
  if (req.user.role === 'member' && mem.userId !== req.user.id) {
    return res.status(403).json({ membership: 'You can only submit contributions for your own membership.' });
  }
  if (mem.equb.status !== 'active') return res.status(400).json({ membership: 'This Equb is not currently active.' });

  const equbAmount = parseFloat(mem.equb.contributionAmount);
  if (Math.abs(parseFloat(amount) - equbAmount) > 0.01) {
    return res.status(400).json({ amount: `Contribution amount must be ETB ${equbAmount}.` });
  }

  const existing = await prisma.contribution.findUnique({
    where: { membershipId_periodLabel: { membershipId: mem.id, periodLabel: period_label } },
  });
  if (existing) return res.status(400).json({ period_label: `A contribution for period '${period_label}' already exists.` });

  const contrib = await prisma.contribution.create({
    data: {
      membershipId:         mem.id,
      equbId:               mem.equbId,
      amount:               parseFloat(amount),
      periodLabel:          period_label,
      transactionReference: generateContribRef(),
      status:               'submitted',
      submittedById:        req.user.id,
      notes:                notes || '',
    },
    include: INCLUDE_FULL,
  });

  await writeAuditLog({ actor: req.user, action: 'contribution_submitted', modelName: 'Contribution', objectId: contrib.id });
  res.status(201).json(fmtContrib(contrib));
});

// ── GET /outstanding/ ─────────────────────────────────────────────────────────
router.get('/outstanding/', requireAuth, async (req, res) => {
  if (!['admin', 'organizer', 'treasurer'].includes(req.user.role)) {
    return res.status(403).json({ detail: 'Members cannot view outstanding contribution reports.' });
  }
  const equbId = req.query.equb;
  const period = req.query.period;
  if (!equbId) return res.status(400).json({ detail: "Query parameter 'equb' is required." });

  const memberships = await prisma.membership.findMany({
    where:   { equbId: Number(equbId), status: 'approved' },
    include: { user: true },
  });

  if (period) {
    // Members who have NOT submitted a verified contribution for this period
    const paidMemberIds = (await prisma.contribution.findMany({
      where:  { equbId: Number(equbId), periodLabel: period, status: 'verified' },
      select: { membership: { select: { userId: true } } },
    })).map(c => c.membership.userId);

    const outstanding = memberships.filter(m => !paidMemberIds.includes(m.userId));
    return res.json(outstanding.map(m => ({
      membership_id: m.id,
      user_id:       m.userId,
      member_name:   `${m.user.firstName} ${m.user.lastName}`.trim() || m.user.username,
      member_email:  m.user.email,
    })));
  }

  // No period filter — return all approved members
  const result = await Promise.all(memberships.map(async mem => {
    const contribs = await prisma.contribution.findMany({ where: { membershipId: mem.id } });
    const verified = contribs.filter(c => c.status === 'verified').length;
    const pending  = contribs.filter(c => c.status === 'submitted').length;
    return {
      member_id:    mem.userId,
      member_name:  `${mem.user.firstName} ${mem.user.lastName}`.trim() || mem.user.username,
      total_contributions: contribs.length,
      verified_count: verified,
      pending_count:  pending,
    };
  }));
  res.json(result);
});

// ── Payments sub-routes — MUST precede the /:id/ catch-all ──────────────────────

router.post('/payments/', requireAuth, async (req, res) => {
  // Frontend record-payment path: body { contribution, amount, method, ... }
  if (!['admin', 'treasurer'].includes(req.user.role)) {
    return res.status(403).json({ detail: 'Only treasurers and admins can record payments.' });
  }
  const { contribution, amount, method, gateway_reference, notes } = req.body || {};
  if (!contribution || !amount) return res.status(400).json({ detail: 'contribution and amount are required.' });

  const c = await prisma.contribution.findUnique({
    where:   { id: Number(contribution) },
    include: { membership: { include: { user: true } } },
  });
  if (!c) return res.status(404).json({ detail: 'Contribution not found.' });
  if (!['submitted', 'outstanding'].includes(c.status)) {
    return res.status(400).json({ detail: `Cannot record payment for a contribution with status '${c.status}'.` });
  }

  const payment = await prisma.payment.create({
    data: {
      contributionId:   c.id,
      amount:          parseFloat(amount),
      method:          method || 'cash',
      status:          'completed',
      gatewayReference: gateway_reference || '',
      paymentReference: generatePaymentRef(),
      recordedById:    req.user.id,
      notes:           notes || '',
    },
    include: { recordedBy: true },
  });
  await writeAuditLog({ actor: req.user, action: 'payment_recorded', modelName: 'Payment', objectId: payment.id });
  res.status(201).json(fmtPayment(payment));
});

router.get('/payments/', requireAuth, async (req, res) => {
  let where = {};

  if (req.user.role === 'member') {
    // Members see only payments on their own contributions
    const memberships = await prisma.membership.findMany({ where: { userId: req.user.id }, select: { id: true } });
    where.contribution = { membershipId: { in: memberships.map(m => m.id) } };
  } else if (req.query.equb) {
    where.contribution = { equbId: Number(req.query.equb) };
  }

  const items = await prisma.payment.findMany({
    where,
    include: { recordedBy: true, contribution: { include: { membership: { include: { user: true } }, equb: true } } },
    orderBy: { createdAt: 'desc' },
  });
  res.json(items.map(fmtPayment));
});

router.get('/payments/:id/', requireAuth, async (req, res) => {
  const p = await prisma.payment.findUnique({
    where:   { id: Number(req.params.id) },
    include: { recordedBy: true, contribution: { include: { membership: { include: { user: true } } } } },
  });
  if (!p) return res.status(404).json({ detail: 'Payment not found.' });

  // Members can only view their own payments
  if (req.user.role === 'member' && p.contribution?.membership?.userId !== req.user.id) {
    return res.status(403).json({ detail: 'Permission denied.' });
  }
  res.json(fmtPayment(p));
});

// ── GET /:id/ ─────────────────────────────────────────────────────────────────
router.get('/:id/', requireAuth, async (req, res) => {
  const c = await prisma.contribution.findUnique({
    where: { id: Number(req.params.id) },
    include: INCLUDE_FULL,
  });
  if (!c) return res.status(404).json({ detail: 'Contribution not found.' });
  if (req.user.role === 'member' && c.membership?.userId !== req.user.id) {
    return res.status(403).json({ detail: 'Permission denied.' });
  }
  res.json(fmtContrib(c));
});

// ── POST /:id/verify/ ─────────────────────────────────────────────────────────
router.post('/:id/verify/', requireAuth, async (req, res) => {
  if (!['admin', 'treasurer'].includes(req.user.role)) {
    return res.status(403).json({ detail: 'Only treasurers and admins can verify contributions.' });
  }

  const c = await prisma.contribution.findUnique({
    where: { id: Number(req.params.id) },
    include: { membership: { include: { user: true } }, equb: true },
  });
  if (!c) return res.status(404).json({ detail: 'Contribution not found.' });
  if (!['submitted', 'outstanding'].includes(c.status)) {
    return res.status(400).json({ detail: `Cannot verify a contribution with status '${c.status}'.` });
  }

  const { action, verification_note } = req.body;
  if (!['verify', 'reject'].includes(action)) {
    return res.status(400).json({ detail: "action must be 'verify' or 'reject'." });
  }

  const updated = await prisma.contribution.update({
    where: { id: c.id },
    data: {
      status:           action === 'verify' ? 'verified' : 'rejected',
      verifiedById:     req.user.id,
      verifiedAt:       new Date(),
      verificationNote: verification_note || '',
    },
    include: INCLUDE_FULL,
  });

  const notifType = action === 'verify' ? 'contribution_verified' : 'contribution_rejected';
  const notifTitle = action === 'verify' ? 'Contribution Verified' : 'Contribution Rejected';
  await sendNotification({
    recipientId:      c.membership.userId,
    notificationType: notifType,
    title:            notifTitle,
    message:          `Your contribution of ETB ${c.amount} for ${c.equb?.name} [${c.periodLabel}] has been ${action === 'verify' ? 'verified' : 'rejected'}.${verification_note ? ` Note: ${verification_note}` : ''}`,
    relatedObjectType: 'Contribution',
    relatedObjectId:   c.id,
  });

  await writeAuditLog({ actor: req.user, action: `contribution_${action}d`, modelName: 'Contribution', objectId: c.id });
  res.json(fmtContrib(updated));
});

// ── POST /:id/payment/ ────────────────────────────────────────────────────────
router.post('/:id/payment/', requireAuth, async (req, res) => {
  if (!['admin', 'treasurer'].includes(req.user.role)) {
    return res.status(403).json({ detail: 'Only treasurers and admins can record payments.' });
  }

  const c = await prisma.contribution.findUnique({
    where: { id: Number(req.params.id) },
    include: { membership: { include: { user: true } } },
  });
  if (!c) return res.status(404).json({ detail: 'Contribution not found.' });
  if (!['submitted', 'outstanding'].includes(c.status)) {
    return res.status(400).json({ detail: `Cannot record payment for a contribution with status '${c.status}'.` });
  }

  const { amount, method, gateway_reference, notes } = req.body;
  if (!amount) return res.status(400).json({ detail: 'amount is required.' });

  const payment = await prisma.payment.create({
    data: {
      contributionId:  c.id,
      amount:          parseFloat(amount),
      method:          method || 'cash',
      status:          'completed',
      gatewayReference: gateway_reference || '',
      paymentReference: generatePaymentRef(),
      recordedById:    req.user.id,
      notes:           notes || '',
    },
    include: { recordedBy: true },
  });

  await writeAuditLog({ actor: req.user, action: 'payment_recorded', modelName: 'Payment', objectId: payment.id });
  res.status(201).json(fmtPayment(payment));
});

module.exports = router;

