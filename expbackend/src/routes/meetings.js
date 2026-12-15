/**
 * Meetings routes — mirrors Django meetings/views.py
 *
 * GET    /api/meetings/                         — list
 * POST   /api/meetings/                         — create (organizer/admin)
 * GET    /api/meetings/:id/                     — detail with attendance
 * PATCH  /api/meetings/:id/                     — update
 * POST   /api/meetings/:id/cancel/              — cancel
 * GET    /api/meetings/:id/attendance/          — list attendance
 * POST   /api/meetings/:id/attendance/          — bulk save attendance
 */
const router = require('express').Router();
const prisma  = require('../prisma');
const { requireAuth } = require('../middleware/auth');
const { sendNotification } = require('../utils/notifications');
const { writeAuditLog } = require('../utils/audit');

function fmtMeeting(m) {
  return {
    id:           m.id,
    equb:         m.equbId,
    equb_name:    m.equb?.name,
    title:        m.title,
    scheduled_at: m.scheduledAt,
    location:     m.location,
    details:      m.details,
    status:       m.status,
    attendance:   m.attendances?.map(a => ({
      id:          a.id,
      user:        a.userId,
      user_name:   a.user ? (`${a.user.firstName} ${a.user.lastName}`.trim() || a.user.username) : undefined,
      status:      a.status,
    })),
    created_at:   m.createdAt,
    updated_at:   m.updatedAt,
  };
}

const INCLUDE = { equb: true, attendances: { include: { user: true } } };

// ── GET / ─────────────────────────────────────────────────────────────────────
router.get('/', requireAuth, async (req, res) => {
  const where = {};
  if (req.query.equb) where.equbId = Number(req.query.equb);

  // Role scoping — mirrors Django
  if (req.user.role === 'organizer') {
    const myEqubs = await prisma.equb.findMany({ where: { organizerId: req.user.id }, select: { id: true } });
    const scope = myEqubs.map(e => e.id);
    if (where.equbId) {
      // intersect with requested equb
      where.equbId = scope.includes(where.equbId) ? where.equbId : -1;
    } else {
      where.equbId = { in: scope };
    }
  } else if (req.user.role === 'member') {
    // Members see only meetings of equbs where they hold approved membership
    const memberships = await prisma.membership.findMany({
      where: { userId: req.user.id, status: 'approved' },
      select: { equbId: true },
    });
    const scope = memberships.map(m => m.equbId);
    if (where.equbId) {
      where.equbId = scope.includes(where.equbId) ? where.equbId : -1;
    } else {
      where.equbId = { in: scope };
    }
  }

  const items = await prisma.meeting.findMany({ where, include: INCLUDE, orderBy: { scheduledAt: 'desc' } });
  res.json(items.map(fmtMeeting));
});

// ── POST / ────────────────────────────────────────────────────────────────────
router.post('/', requireAuth, async (req, res) => {
  if (!['admin', 'organizer'].includes(req.user.role)) return res.status(403).json({ detail: 'Permission denied.' });
  const { equb, title, scheduled_at, location, details } = req.body;
  if (!equb || !title || !scheduled_at) return res.status(400).json({ detail: 'equb, title and scheduled_at are required.' });

  const equbObj = await prisma.equb.findUnique({ where: { id: Number(equb) } });
  if (!equbObj) return res.status(404).json({ detail: 'Equb not found.' });
  if (req.user.role === 'organizer' && equbObj.organizerId !== req.user.id) {
    return res.status(403).json({ detail: 'You can only create meetings for your own Equbs.' });
  }

  const meeting = await prisma.meeting.create({
    data: {
      equbId:      Number(equb),
      title,
      scheduledAt: new Date(scheduled_at),
      location:    location || '',
      details:     details  || '',
      createdById: req.user.id,
    },
    include: INCLUDE,
  });

  // Notify all approved members
  const memberships = await prisma.membership.findMany({ where: { equbId: Number(equb), status: 'approved' } });
  for (const mem of memberships) {
    await sendNotification({
      recipientId:      mem.userId,
      notificationType: 'meeting_scheduled',
      title:            'Meeting Scheduled',
      message:          `A meeting "${title}" has been scheduled on ${new Date(scheduled_at).toLocaleString()}.`,
      relatedObjectType: 'Meeting',
      relatedObjectId:   meeting.id,
    });
  }

  await writeAuditLog({ actor: req.user, action: 'create', modelName: 'Meeting', objectId: meeting.id });
  res.status(201).json(fmtMeeting(meeting));
});

// ── GET /:id/ ─────────────────────────────────────────────────────────────────
router.get('/:id/', requireAuth, async (req, res) => {
  const m = await prisma.meeting.findUnique({ where: { id: Number(req.params.id) }, include: INCLUDE });
  if (!m) return res.status(404).json({ detail: 'Meeting not found.' });
  res.json(fmtMeeting(m));
});

// ── PATCH /:id/ ───────────────────────────────────────────────────────────────
router.patch('/:id/', requireAuth, async (req, res) => {
  if (!['admin', 'organizer'].includes(req.user.role)) return res.status(403).json({ detail: 'Permission denied.' });
  const m = await prisma.meeting.findUnique({ where: { id: Number(req.params.id) }, include: { equb: true } });
  if (!m) return res.status(404).json({ detail: 'Meeting not found.' });
  if (req.user.role === 'organizer' && m.equb.organizerId !== req.user.id) {
    return res.status(403).json({ detail: 'Permission denied.' });
  }
  const { title, scheduled_at, location, details } = req.body;
  const updated = await prisma.meeting.update({
    where: { id: m.id },
    data: {
      ...(title        !== undefined && { title }),
      ...(scheduled_at !== undefined && { scheduledAt: new Date(scheduled_at) }),
      ...(location     !== undefined && { location }),
      ...(details      !== undefined && { details }),
    },
    include: INCLUDE,
  });
  res.json(fmtMeeting(updated));
});

// ── POST /:id/cancel/ ─────────────────────────────────────────────────────────
router.post('/:id/cancel/', requireAuth, async (req, res) => {
  if (!['admin', 'organizer'].includes(req.user.role)) return res.status(403).json({ detail: 'Permission denied.' });
  const m = await prisma.meeting.findUnique({ where: { id: Number(req.params.id) }, include: INCLUDE });
  if (!m) return res.status(404).json({ detail: 'Meeting not found.' });
  const updated = await prisma.meeting.update({ where: { id: m.id }, data: { status: 'cancelled' }, include: INCLUDE });
  res.json(fmtMeeting(updated));
});

// ── POST /:id/attendance/ (bulk save) ─────────────────────────────────────────
router.post('/:id/attendance/', requireAuth, async (req, res) => {
  if (!['admin', 'organizer'].includes(req.user.role)) return res.status(403).json({ detail: 'Permission denied.' });
  const m = await prisma.meeting.findUnique({ where: { id: Number(req.params.id) } });
  if (!m) return res.status(404).json({ detail: 'Meeting not found.' });

  const records = req.body.attendance || [];
  for (const rec of records) {
    await prisma.attendance.upsert({
      where:  { meetingId_userId: { meetingId: m.id, userId: Number(rec.user) } },
      update: { status: rec.status },
      create: { meetingId: m.id, userId: Number(rec.user), status: rec.status || 'absent' },
    });
  }
  const updated = await prisma.meeting.findUnique({ where: { id: m.id }, include: INCLUDE });
  res.json(fmtMeeting(updated));
});

module.exports = router;

// ── PATCH /:id/attendance/:aid/ — update single attendance record ─────────────
router.patch('/:id/attendance/:aid/', requireAuth, async (req, res) => {
  if (!['admin', 'organizer'].includes(req.user.role)) return res.status(403).json({ detail: 'Permission denied.' });
  const att = await prisma.attendance.findFirst({
    where: { id: Number(req.params.aid), meetingId: Number(req.params.id) },
    include: { user: true },
  });
  if (!att) return res.status(404).json({ detail: 'Attendance record not found.' });
  const { status } = req.body;
  const VALID = ['present', 'absent', 'excused'];
  if (status && !VALID.includes(status)) return res.status(400).json({ detail: `Invalid status.` });
  const updated = await prisma.attendance.update({
    where: { id: att.id },
    data:  { ...(status !== undefined && { status }) },
    include: { user: true },
  });
  res.json({ id: updated.id, user: updated.userId, user_name: `${updated.user.firstName} ${updated.user.lastName}`.trim() || updated.user.username, status: updated.status });
});
