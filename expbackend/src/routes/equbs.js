/**
 * Equbs routes — mirrors Django equbs/views.py exactly
 *
 * GET    /api/equbs/              — list (all authenticated users)
 * GET    /api/equbs/my/           — list organizer's own equbs (organizer/admin)
 * POST   /api/equbs/              — create (organizer/admin)
 * GET    /api/equbs/:id/          — detail (all authenticated)
 * PATCH  /api/equbs/:id/          — update (owner organizer/admin)
 * DELETE /api/equbs/:id/          — delete (organizer/admin — draft/cancelled; admin-only for completed)
 * PATCH  /api/equbs/:id/status/   — change status (organizer/admin)
 */
const router = require('express').Router();
const prisma  = require('../prisma');
const { requireAuth } = require('../middleware/auth');
const { writeAuditLog } = require('../utils/audit');

function fmtEqub(e) {
  return {
    id: e.id,
    name: e.name,
    description: e.description,
    contribution_amount: e.contributionAmount,
    frequency: e.frequency,
    max_members: e.maxMembers,
    start_date: e.startDate,
    expected_end_date: e.expectedEndDate,
    allow_multiple: e.allowMultiple,
    status: e.status,
    organizer: e.organizerId,
    organizer_name: e._organizer
      ? `${e._organizer.firstName} ${e._organizer.lastName}`.trim() || e._organizer.username
      : undefined,
    approved_member_count: e._memberCount ?? undefined,
    created_at: e.createdAt,
    updated_at: e.updatedAt,
  };
}

// ── GET / ─────────────────────────────────────────────────────────────────────
router.get('/', requireAuth, async (req, res) => {
  const where = {};
  if (req.query.status) where.status = req.query.status;
  // All roles see all equbs (organizer filter removed — matches Django behaviour)

  const equbs = await prisma.equb.findMany({
    where,
    include: {
      organizer: true,
      _count: { select: { memberships: { where: { status: 'approved' } } } },
    },
    orderBy: { createdAt: 'desc' },
  });

  res.json(equbs.map(e => fmtEqub({
    ...e,
    _organizer: e.organizer,
    _memberCount: e._count.memberships,
  })));
});

// ── GET /my/ (organizer/admin) ────────────────────────────────────────────────
router.get('/my/', requireAuth, async (req, res) => {
  if (!['admin', 'organizer'].includes(req.user.role)) {
    return res.status(403).json({ detail: 'Only organizers and admins can access this endpoint.' });
  }
  const equbs = await prisma.equb.findMany({
    where: { organizerId: req.user.id },
    include: {
      organizer: true,
      _count: { select: { memberships: { where: { status: 'approved' } } } },
    },
    orderBy: { createdAt: 'desc' },
  });
  res.json(equbs.map(e => fmtEqub({ ...e, _organizer: e.organizer, _memberCount: e._count.memberships })));
});

// ── POST / ────────────────────────────────────────────────────────────────────
router.post('/', requireAuth, async (req, res) => {
  if (!['admin', 'organizer'].includes(req.user.role)) {
    return res.status(403).json({ detail: 'Only organizers and admins can create Equbs.' });
  }
  const { name, description, contribution_amount, frequency, max_members,
          start_date, expected_end_date, allow_multiple } = req.body;

  if (!name || !contribution_amount) {
    return res.status(400).json({ detail: 'name and contribution_amount are required.' });
  }

  const equb = await prisma.equb.create({
    data: {
      name,
      description:        description || '',
      contributionAmount: parseFloat(contribution_amount),
      frequency:          frequency || 'monthly',
      maxMembers:         max_members ? parseInt(max_members) : 0,
      startDate:          start_date ? new Date(start_date) : null,
      expectedEndDate:    expected_end_date ? new Date(expected_end_date) : null,
      allowMultiple:      allow_multiple || false,
      organizerId:        req.user.id,
    },
    include: { organizer: true },
  });

  await writeAuditLog({ actor: req.user, action: 'create', modelName: 'Equb', objectId: equb.id, details: { name } });
  res.status(201).json(fmtEqub({ ...equb, _organizer: equb.organizer }));
});

// ── GET /:id/ ─────────────────────────────────────────────────────────────────
router.get('/:id/', requireAuth, async (req, res) => {
  const equb = await prisma.equb.findUnique({
    where: { id: Number(req.params.id) },
    include: {
      organizer: true,
      _count: { select: { memberships: { where: { status: 'approved' } } } },
    },
  });
  if (!equb) return res.status(404).json({ detail: 'Equb not found.' });
  res.json(fmtEqub({ ...equb, _organizer: equb.organizer, _memberCount: equb._count.memberships }));
});

// ── PATCH /:id/ ───────────────────────────────────────────────────────────────
router.patch('/:id/', requireAuth, async (req, res) => {
  const equb = await prisma.equb.findUnique({ where: { id: Number(req.params.id) } });
  if (!equb) return res.status(404).json({ detail: 'Equb not found.' });

  const isOwner = equb.organizerId === req.user.id;
  if (req.user.role !== 'admin' && !isOwner) {
    return res.status(403).json({ detail: 'Only the organizer or admin can update this Equb.' });
  }

  const { name, description, contribution_amount, frequency, max_members,
          start_date, expected_end_date, allow_multiple } = req.body;

  const updated = await prisma.equb.update({
    where: { id: equb.id },
    data: {
      ...(name               !== undefined && { name }),
      ...(description        !== undefined && { description }),
      ...(contribution_amount !== undefined && { contributionAmount: parseFloat(contribution_amount) }),
      ...(frequency          !== undefined && { frequency }),
      ...(max_members        !== undefined && { maxMembers: parseInt(max_members) }),
      ...(start_date         !== undefined && { startDate: start_date ? new Date(start_date) : null }),
      ...(expected_end_date  !== undefined && { expectedEndDate: expected_end_date ? new Date(expected_end_date) : null }),
      ...(allow_multiple     !== undefined && { allowMultiple: allow_multiple }),
    },
    include: { organizer: true },
  });

  await writeAuditLog({ actor: req.user, action: 'update', modelName: 'Equb', objectId: equb.id, details: req.body });
  res.json(fmtEqub({ ...updated, _organizer: updated.organizer }));
});

// ── DELETE /:id/ (organizer owns it for draft/cancelled; admin for completed) ─
router.delete('/:id/', requireAuth, async (req, res) => {
  if (!['admin', 'organizer'].includes(req.user.role)) {
    return res.status(403).json({ detail: 'Only organizers and admins can delete Equbs.' });
  }
  const equb = await prisma.equb.findUnique({ where: { id: Number(req.params.id) } });
  if (!equb) return res.status(404).json({ detail: 'Equb not found.' });

  const isOwner = equb.organizerId === req.user.id;
  const isAdmin = req.user.role === 'admin';

  if (!isAdmin && !isOwner) {
    return res.status(403).json({ detail: 'You do not have permission to delete this Equb.' });
  }

  const deletableStatuses = ['draft', 'cancelled', 'completed'];
  if (!deletableStatuses.includes(equb.status)) {
    return res.status(400).json({ detail: 'Only Draft, Cancelled, or Completed Equbs can be deleted.' });
  }

  // Organizers cannot delete completed Equbs — admin only
  if (!isAdmin && equb.status === 'completed') {
    return res.status(403).json({ detail: 'Organizers cannot delete Completed Equbs. Contact an Administrator.' });
  }

  await prisma.equb.delete({ where: { id: equb.id } });
  await writeAuditLog({ actor: req.user, action: 'delete', modelName: 'Equb', objectId: equb.id, details: { name: equb.name } });
  res.json({ detail: `'${equb.name}' deleted successfully.` });
});

// ── PATCH /:id/status/ ────────────────────────────────────────────────────────
router.patch('/:id/status/', requireAuth, async (req, res) => {
  const equb = await prisma.equb.findUnique({ where: { id: Number(req.params.id) } });
  if (!equb) return res.status(404).json({ detail: 'Equb not found.' });

  const isAdmin = req.user.role === 'admin';
  const isOwner = equb.organizerId === req.user.id;
  if (!isAdmin && !isOwner) return res.status(403).json({ detail: 'Permission denied.' });

  const { status } = req.body;
  const VALID = ['draft', 'active', 'suspended', 'completed', 'cancelled'];
  if (!VALID.includes(status)) return res.status(400).json({ detail: `Invalid status. Choose from: ${VALID.join(', ')}` });

  // Organizers cannot change completed/cancelled equbs (admin only)
  if (!isAdmin && ['completed', 'cancelled'].includes(equb.status)) {
    return res.status(403).json({ detail: 'Only admins can change the status of completed or cancelled Equbs.' });
  }

  const updated = await prisma.equb.update({
    where: { id: equb.id },
    data:  { status },
    include: { organizer: true },
  });

  await writeAuditLog({ actor: req.user, action: 'status_change', modelName: 'Equb', objectId: equb.id, details: { from: equb.status, to: status } });
  res.json(fmtEqub({ ...updated, _organizer: updated.organizer }));
});

module.exports = router;
