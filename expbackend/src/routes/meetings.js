/**
 * Meetings routes — frontend-compatible contract.
 *
 * GET    /api/meetings/                          — list (role-scoped; ?equb=&status=)
 * POST   /api/meetings/                          — create (organizer/admin)
 * GET    /api/meetings/:id/                       — detail incl. attendances
 * PATCH  /api/meetings/:id/                       — update (owner/admin; supports status)
 * POST   /api/meetings/:id/attendance/            — record one attendance
 * POST   /api/meetings/:id/attendance/bulk/       — bulk save ({records:[{membership,status,notes}]})
 * PATCH  /api/meetings/:id/attendance/:aid/       — update one attendance
 */
const router = require('express').Router();
const prisma  = require('../prisma');
const { requireAuth } = require('../middleware/auth');
const { sendNotification } = require('../utils/notifications');
const { writeAuditLog } = require('../utils/audit');

const STATUS_LABELS = { upcoming: 'Upcoming', completed: 'Completed', cancelled: 'Cancelled' };

function fmtAttendance(a) {
  const full = a.user ? (`${a.user.firstName} ${a.user.lastName}`.trim() || a.user.username) : '';
  return {
    id:          a.id,
    meeting:     a.meetingId,
    membership:  a.membershipId,
    member_name: full,
    user:        a.userId,
    status:      a.status,
    notes:       a.notes || '',
  };
}

function fmtMeeting(m) {
  return {
    id:               m.id,
    equb:             m.equbId,
    equb_name:        m.equb?.name,
    title:            m.title,
    meeting_date:     m.scheduledAt,           // frontend binding name
    scheduled_at:     m.scheduledAt,          // alias kept for API parity
    location:         m.location,
    description:      m.details,
    details:          m.details,
    status:           m.status,
    status_display:   STATUS_LABELS[m.status] || m.status,
    created_by:       m.createdById,
    created_by_name:  m._creatorName,
    attendance_count: m.attendances?.length ?? 0,
    attendances:      (m.attendances || []).map(fmtAttendance),
    created_at:       m.createdAt,
    updated_at:       m.updatedAt,
  };
}

const INCLUDE = {
  equb: true,
  attendances: { include: { user: true, membership: true } },
};

async function loadMeeting(id) {
  const m = await prisma.meeting.findUnique({
    where:   { id: Number(id) },
    include: INCLUDE,
  });
  if (!m) return null;
  const creator = await prisma.user.findUnique({ where: { id: m.createdById } });
  return { ...m, _creatorName: creator ? (`${creator.firstName} ${creator.lastName}`.trim() || creator.username) : null };
}

async function canWrite(user, meeting) {
  if (user.role === 'admin') return true;
  if (user.role === 'organizer') {
    const eq = await prisma.equb.findUnique({ where: { id: meeting.equbId } });
    return eq?.organizerId === user.id;
  }
  return false;
}

// ── GET / ─────────────────────────────────────────────────────────────────────
router.get('/', requireAuth, async (req, res) => {
  const where = {};
  if (req.query.equb)   where.equbId  = Number(req.query.equb);
  if (req.query.status) where.status  = req.query.status;

  if (req.user.role === 'organizer') {
    const scope = (await prisma.equb.findMany({ where: { organizerId: req.user.id }, select: { id: true } })).map(e => e.id);
    where.equbId = where.equbId && scope.includes(where.equbId) ? where.equbId : { in: scope };
  } else if (req.user.role === 'member') {
    const scope = (await prisma.membership.findMany({
      where: { userId: req.user.id, status: 'approved' }, select: { equbId: true },
    })).map(m => m.equbId);
    where.equbId = where.equbId && scope.includes(where.equbId) ? where.equbId : { in: scope };
  }

  const items = await prisma.meeting.findMany({ where, include: INCLUDE, orderBy: { scheduledAt: 'desc' } });
  const creatorIds = [...new Set(items.map(m => m.createdById))];
  const creators = creatorIds.length
    ? await prisma.user.findMany({ where: { id: { in: creatorIds } } })
    : [];
  const nameOf = u => (`${u.firstName} ${u.lastName}`.trim() || u.username);
  res.json(items.map(m => {
    const c = creators.find(u => u.id === m.createdById);
    return fmtMeeting({ ...m, _creatorName: c ? nameOf(c) : null });
  }));
});

// ── POST / ────────────────────────────────────────────────────────────────────
router.post('/', requireAuth, async (req, res) => {
  if (!['admin', 'organizer'].includes(req.user.role)) {
    return res.status(403).json({ detail: 'Only Organizers can create meetings.' });
  }
  const b = req.body || {};
  const equbId = Number(b.equb);
  const when  = b.meeting_date || b.scheduled_at;
  const title = b.title;
  if (!equbId || !title || !when) {
    return res.status(400).json({ detail: 'equb, title and meeting_date are required.' });
  }

  const equbObj = await prisma.equb.findUnique({ where: { id: equbId } });
  if (!equbObj) return res.status(404).json({ detail: 'Equb not found.' });
  if (req.user.role === 'organizer' && equbObj.organizerId !== req.user.id) {
    return res.status(403).json({ detail: 'You can only create meetings for your own Equbs.' });
  }

  const meeting = await prisma.meeting.create({
    data: {
      equbId,
      title,
      scheduledAt: new Date(when),
      location:     b.location || '',
      details:      b.description || b.details || '',
      status:       b.status && ['upcoming', 'completed', 'cancelled'].includes(b.status) ? b.status : 'upcoming',
      createdById: req.user.id,
    },
    include: INCLUDE,
  });

  // Notify approved members
  const members = await prisma.membership.findMany({ where: { equbId, status: 'approved' } });
  for (const mem of members) {
    await sendNotification({
      recipientId:      mem.userId,
      notificationType: 'meeting_scheduled',
      title:            `Meeting Scheduled: ${title}`,
      message:          `A meeting has been scheduled for ${equbObj.name}.\nDate: ${new Date(when).toLocaleString()}\nLocation: ${b.location || 'TBD'}`,
      relatedObjectType: 'Meeting',
      relatedObjectId:   meeting.id,
    });
  }

  await writeAuditLog({ actor: req.user, action: 'meeting_created', modelName: 'Meeting', objectId: meeting.id, details: { title } });
  const full = await loadMeeting(meeting.id);
  res.status(201).json(fmtMeeting(full));
});

// ── GET /:id/ ─────────────────────────────────────────────────────────────────
router.get('/:id/', requireAuth, async (req, res) => {
  const m = await loadMeeting(req.params.id);
  if (!m) return res.status(404).json({ detail: 'Meeting not found.' });
  res.json(fmtMeeting(m));
});

// ── PATCH /:id/ ───────────────────────────────────────────────────────────────
router.patch('/:id/', requireAuth, async (req, res) => {
  const m = await loadMeeting(req.params.id);
  if (!m) return res.status(404).json({ detail: 'Meeting not found.' });
  if (!(await canWrite(req.user, m))) return res.status(403).json({ detail: 'Permission denied.' });

  const b = req.body || {};
  const oldStatus = m.status;
  const updated = await prisma.meeting.update({
    where: { id: m.id },
    data: {
      ...(b.title        !== undefined && { title: b.title }),
      ...((b.meeting_date || b.scheduled_at) && { scheduledAt: new Date(b.meeting_date || b.scheduled_at) }),
      ...(b.location     !== undefined && { location: b.location }),
      ...((b.description !== undefined || b.details !== undefined) && { details: b.description ?? b.details }),
      ...(b.status !== undefined && ['upcoming', 'completed', 'cancelled'].includes(b.status) && { status: b.status }),
    },
    include: INCLUDE,
  });

  if (oldStatus !== 'cancelled' && updated.status === 'cancelled') {
    const members = await prisma.membership.findMany({ where: { equbId: m.equbId, status: 'approved' } });
    for (const mem of members) {
      await sendNotification({
        recipientId:      mem.userId,
        notificationType: 'meeting_cancelled',
        title:            `Meeting Cancelled: ${updated.title}`,
        message:          `The meeting '${updated.title}' has been cancelled.`,
        relatedObjectType: 'Meeting',
        relatedObjectId:   updated.id,
      });
    }
  }

  const full = await loadMeeting(updated.id);
  res.json(fmtMeeting(full));
});

// ── attendance helpers ────────────────────────────────────────────────────────
async function resolveUserForRecord(rec) {
  if (rec.user) return Number(rec.user);
  if (rec.membership) {
    const mem = await prisma.membership.findUnique({ where: { id: Number(rec.membership) } });
    if (!mem) throw Object.assign(new Error('Membership not found.'), { status: 404 });
    return mem.userId;
  }
  throw Object.assign(new Error("Record needs 'membership' or 'user'."), { status: 400 });
}

async function upsertAttendance(meetingId, userId, membershipId, status, notes) {
  return prisma.attendance.upsert({
    where:  { meetingId_userId: { meetingId, userId } },
    update: { status, notes: notes || '' },
    create: { meetingId, userId, membershipId, status: status || 'absent', notes: notes || '' },
  });
}

// ── POST /:id/attendance/ — single record ─────────────────────────────────────
router.post('/:id/attendance/', requireAuth, async (req, res) => {
  const m = await loadMeeting(req.params.id);
  if (!m) return res.status(404).json({ detail: 'Meeting not found.' });
  if (!(await canWrite(req.user, m))) return res.status(403).json({ detail: 'Permission denied.' });

  try {
    const userId = await resolveUserForRecord(req.body || {});
    const att = await upsertAttendance(m.id, userId, req.body.membership ? Number(req.body.membership) : null, req.body.status, req.body.notes);
    const full = await prisma.attendance.findUnique({ where: { id: att.id }, include: { user: true, membership: true } });
    res.status(201).json(fmtAttendance(full));
  } catch (e) {
    res.status(e.status || 400).json({ detail: e.message });
  }
});

// ── POST /:id/attendance/bulk/ — frontend saver ───────────────────────────────
router.post('/:id/attendance/bulk/', requireAuth, async (req, res) => {
  const m = await loadMeeting(req.params.id);
  if (!m) return res.status(404).json({ detail: 'Meeting not found.' });
  if (!(await canWrite(req.user, m))) return res.status(403).json({ detail: 'Permission denied.' });

  const records = req.body?.records || [];
  if (!Array.isArray(records) || records.length === 0) {
    return res.status(400).json({ detail: "Body must include records: [{membership, status}]." });
  }

  const saved = [];
  for (const rec of records) {
    try {
      const userId = await resolveUserForRecord(rec);
      const att = await upsertAttendance(m.id, userId, rec.membership ? Number(rec.membership) : null, rec.status, rec.notes);
      saved.push(att.id);
    } catch (e) {
      return res.status(e.status || 400).json({ detail: e.message });
    }
  }

  const full = await prisma.attendance.findMany({ where: { id: { in: saved } }, include: { user: true, membership: true } });
  res.json(full.map(fmtAttendance));
});

// ── PATCH /:id/attendance/:aid/ — update one record ───────────────────────────
router.patch('/:id/attendance/:aid/', requireAuth, async (req, res) => {
  const m = await loadMeeting(req.params.id);
  if (!m) return res.status(404).json({ detail: 'Meeting not found.' });
  if (!(await canWrite(req.user, m))) return res.status(403).json({ detail: 'Permission denied.' });

  const att = await prisma.attendance.findFirst({ where: { id: Number(req.params.aid), meetingId: m.id } });
  if (!att) return res.status(404).json({ detail: 'Attendance record not found.' });

  const { status, notes } = req.body || {};
  const updated = await prisma.attendance.update({
    where: { id: att.id },
    data: {
      ...(status !== undefined && ['present', 'absent', 'excused'].includes(status) && { status }),
      ...(notes  !== undefined && { notes }),
    },
    include: { user: true, membership: true },
  });
  res.json(fmtAttendance(updated));
});

module.exports = router;
