/**
 * Rotations routes — mirrors Django rotations/views.py
 *
 * GET    /api/rotations/                   — list schedules
 * POST   /api/rotations/                   — create schedule (organizer/admin)
 * GET    /api/rotations/:id/               — detail with entries
 * PATCH  /api/rotations/:id/               — update schedule
 * PATCH  /api/rotations/:id/status/        — change schedule status
 * POST   /api/rotations/:id/entries/       — add entry (assign member to position)
 * PATCH  /api/rotations/:id/entries/:eid/  — update entry
 * GET    /api/rotations/my/                — member's own entries
 */
const router = require('express').Router();
const prisma  = require('../prisma');
const { requireAuth } = require('../middleware/auth');
const { writeAuditLog } = require('../utils/audit');

function fmtEntry(e) {
  return {
    id:                   e.id,
    schedule:             e.scheduleId,
    membership:           e.membershipId,
    member_name:          e.membership?.user ? (`${e.membership.user.firstName} ${e.membership.user.lastName}`.trim() || e.membership.user.username) : undefined,
    position:             e.position,
    expected_payout_date: e.expectedPayoutDate,
    status:               e.status,
    has_payout:           !!e.payout,
    notes:                e.notes,
    created_at:           e.createdAt,
  };
}

function fmtSchedule(s) {
  return {
    id:              s.id,
    equb:            s.equbId,
    equb_name:       s.equb?.name,
    title:           s.title,
    status:          s.status,
    notes:           s.notes,
    created_by:      s.createdById,
    total_entries:   s.entries?.length ?? 0,
    completed_entries: s.entries?.filter(e => e.status === 'completed').length ?? 0,
    entries:         s.entries?.map(fmtEntry),
    created_at:      s.createdAt,
    updated_at:      s.updatedAt,
  };
}

const ENTRY_INCLUDE = {
  membership: { include: { user: true } },
  payout:     true,
};

/** Organizers may only manage schedules/entries of Equbs they organise. */
async function canManageSchedule(user, scheduleId) {
  if (user.role === 'admin') return true;
  if (user.role !== 'organizer') return false;
  const sched = await prisma.rotationSchedule.findUnique({
    where:   { id: scheduleId },
    include: { equb: true },
  });
  return !!sched && sched.equb.organizerId === user.id;
}

// ── GET / ─────────────────────────────────────────────────────────────────────
router.get('/', requireAuth, async (req, res) => {
  const where = {};
  if (req.query.equb)   where.equbId  = Number(req.query.equb);
  if (req.query.status) where.status  = req.query.status;

  const schedules = await prisma.rotationSchedule.findMany({
    where,
    include: { equb: true, entries: { include: ENTRY_INCLUDE } },
    orderBy: { createdAt: 'desc' },
  });
  res.json(schedules.map(fmtSchedule));
});

// ── GET /my/ ──────────────────────────────────────────────────────────────────
router.get('/my/', requireAuth, async (req, res) => {
  const memberships = await prisma.membership.findMany({
    where: { userId: req.user.id },
    select: { id: true },
  });
  const entries = await prisma.rotationEntry.findMany({
    where: { membershipId: { in: memberships.map(m => m.id) } },
    include: { ...ENTRY_INCLUDE, schedule: { include: { equb: true } } },
    orderBy: { position: 'asc' },
  });
  res.json(entries.map(e => ({ ...fmtEntry(e), equb_name: e.schedule?.equb?.name, schedule_title: e.schedule?.title })));
});

// ── POST / ────────────────────────────────────────────────────────────────────
router.post('/', requireAuth, async (req, res) => {
  if (!['admin', 'organizer'].includes(req.user.role)) {
    return res.status(403).json({ detail: 'Only organizers and admins can create rotation schedules.' });
  }
  const { equb, title, notes } = req.body;
  if (!equb || !title) return res.status(400).json({ detail: 'equb and title are required.' });

  const equbObj = await prisma.equb.findUnique({ where: { id: Number(equb) } });
  if (!equbObj) return res.status(404).json({ detail: 'Equb not found.' });
  if (req.user.role === 'organizer' && equbObj.organizerId !== req.user.id) {
    return res.status(403).json({ detail: 'You can only create schedules for your own Equbs.' });
  }

  const schedule = await prisma.rotationSchedule.create({
    data: { equbId: Number(equb), title, notes: notes || '', createdById: req.user.id },
    include: { equb: true, entries: { include: ENTRY_INCLUDE } },
  });
  await writeAuditLog({ actor: req.user, action: 'create', modelName: 'RotationSchedule', objectId: schedule.id });
  res.status(201).json(fmtSchedule(schedule));
});

// ── GET /:id/ ─────────────────────────────────────────────────────────────────
router.get('/:id/', requireAuth, async (req, res) => {
  const s = await prisma.rotationSchedule.findUnique({
    where: { id: Number(req.params.id) },
    include: { equb: true, entries: { include: ENTRY_INCLUDE, orderBy: { position: 'asc' } } },
  });
  if (!s) return res.status(404).json({ detail: 'Rotation schedule not found.' });
  res.json(fmtSchedule(s));
});

// ── PATCH /:id/ ───────────────────────────────────────────────────────────────
router.patch('/:id/', requireAuth, async (req, res) => {
  if (!['admin', 'organizer'].includes(req.user.role)) return res.status(403).json({ detail: 'Permission denied.' });
  const s = await prisma.rotationSchedule.findUnique({ where: { id: Number(req.params.id) } });
  if (!s) return res.status(404).json({ detail: 'Not found.' });
  const { title, notes } = req.body;
  const updated = await prisma.rotationSchedule.update({
    where: { id: s.id },
    data: {
      ...(title !== undefined && { title }),
      ...(notes !== undefined && { notes }),
    },
    include: { equb: true, entries: { include: ENTRY_INCLUDE } },
  });
  res.json(fmtSchedule(updated));
});

// ── PATCH /:id/status/ ────────────────────────────────────────────────────────
router.patch('/:id/status/', requireAuth, async (req, res) => {
  if (!['admin', 'organizer'].includes(req.user.role)) return res.status(403).json({ detail: 'Permission denied.' });
  const s = await prisma.rotationSchedule.findUnique({ where: { id: Number(req.params.id) } });
  if (!s) return res.status(404).json({ detail: 'Not found.' });
  const { status } = req.body;
  const VALID = ['draft', 'active', 'completed', 'cancelled'];
  if (!VALID.includes(status)) return res.status(400).json({ detail: `Invalid status.` });
  const updated = await prisma.rotationSchedule.update({
    where: { id: s.id },
    data: { status },
    include: { equb: true, entries: { include: ENTRY_INCLUDE } },
  });
  res.json(fmtSchedule(updated));
});

// ── POST /:id/entries/ ────────────────────────────────────────────────────────
router.post('/:id/entries/', requireAuth, async (req, res) => {
  if (!['admin', 'organizer'].includes(req.user.role)) return res.status(403).json({ detail: 'Permission denied.' });
  const schedule = await prisma.rotationSchedule.findUnique({ where: { id: Number(req.params.id) } });
  if (!schedule) return res.status(404).json({ detail: 'Schedule not found.' });
  if (!(await canManageSchedule(req.user, schedule.id))) {
    return res.status(403).json({ detail: 'You can only manage entries for your own Equbs.' });
  }

  const { membership, position, expected_payout_date, notes } = req.body;
  if (!membership || !position) return res.status(400).json({ detail: 'membership and position are required.' });

  const entry = await prisma.rotationEntry.create({
    data: {
      scheduleId:          schedule.id,
      membershipId:        Number(membership),
      position:            Number(position),
      expectedPayoutDate:  expected_payout_date ? new Date(expected_payout_date) : null,
      notes:               notes || '',
    },
    include: ENTRY_INCLUDE,
  });
  res.status(201).json(fmtEntry(entry));
});

// ── PATCH /:id/entries/:eid/ ──────────────────────────────────────────────────
router.patch('/:id/entries/:eid/', requireAuth, async (req, res) => {
  if (!['admin', 'organizer'].includes(req.user.role)) return res.status(403).json({ detail: 'Permission denied.' });
  if (!(await canManageSchedule(req.user, Number(req.params.id)))) {
    return res.status(403).json({ detail: 'You can only manage entries for your own Equbs.' });
  }
  const entry = await prisma.rotationEntry.findUnique({
    where: { id: Number(req.params.eid) },
    include: ENTRY_INCLUDE,
  });
  if (!entry || entry.scheduleId !== Number(req.params.id)) return res.status(404).json({ detail: 'Entry not found.' });

  const { position, expected_payout_date, status, notes } = req.body;
  const updated = await prisma.rotationEntry.update({
    where: { id: entry.id },
    data: {
      ...(position              !== undefined && { position: Number(position) }),
      ...(expected_payout_date  !== undefined && { expectedPayoutDate: expected_payout_date ? new Date(expected_payout_date) : null }),
      ...(status                !== undefined && { status }),
      ...(notes                 !== undefined && { notes }),
    },
    include: ENTRY_INCLUDE,
  });
  res.json(fmtEntry(updated));
});

// ── DELETE /:id/entries/:eid/ ─────────────────────────────────────────────────
router.delete('/:id/entries/:eid/', requireAuth, async (req, res) => {
  if (!['admin', 'organizer'].includes(req.user.role)) return res.status(403).json({ detail: 'Permission denied.' });
  if (!(await canManageSchedule(req.user, Number(req.params.id)))) {
    return res.status(403).json({ detail: 'You can only manage entries for your own Equbs.' });
  }
  const entry = await prisma.rotationEntry.findFirst({
    where: { id: Number(req.params.eid), scheduleId: Number(req.params.id) },
  });
  if (!entry) return res.status(404).json({ detail: 'Entry not found.' });
  if (entry.status === 'completed') {
    return res.status(400).json({ detail: 'Completed rotation entries cannot be deleted.' });
  }
  await prisma.rotationEntry.delete({ where: { id: entry.id } });
  res.status(204).end();
});

module.exports = router;
