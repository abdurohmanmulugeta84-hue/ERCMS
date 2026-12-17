/**
 * Notifications routes — mirrors Django notifications/views.py
 *
 * GET    /api/notifications/              — list own notifications
 * POST   /api/notifications/mark-read/    — mark all as read
 * PATCH  /api/notifications/:id/read/    — mark one as read
 * GET    /api/notifications/unread-count/ — unread count
 */
const router = require('express').Router();
const prisma  = require('../prisma');
const { requireAuth } = require('../middleware/auth');

function fmtNotif(n) {
  return {
    id:                 n.id,
    notification_type:  n.notificationType,
    title:              n.title,
    message:            n.message,
    is_read:            n.isRead,
    email_sent:         n.emailSent,
    related_object_type: n.relatedObjectType,
    related_object_id:  n.relatedObjectId,
    created_at:         n.createdAt,
  };
}

// ── GET / ─────────────────────────────────────────────────────────────────────
router.get('/', requireAuth, async (req, res) => {
  const where = { recipientId: req.user.id };
  if (req.query.unread === 'true') where.isRead = false;
  const items = await prisma.notification.findMany({ where, orderBy: { createdAt: 'desc' } });
  res.json(items.map(fmtNotif));
});

// ── GET /unread-count/ ────────────────────────────────────────────────────────
router.get('/unread-count/', requireAuth, async (req, res) => {
  const count = await prisma.notification.count({ where: { recipientId: req.user.id, isRead: false } });
  res.json({ unread_count: count });
});

// ── POST /:id/read/ — frontend mark-single-read (POST alias) ──────────────────
router.post('/:id/read/', requireAuth, async (req, res) => {
  const n = await prisma.notification.findUnique({ where: { id: Number(req.params.id) } });
  if (!n) return res.status(404).json({ detail: 'Notification not found.' });
  if (n.recipientId !== req.user.id) return res.status(403).json({ detail: 'Permission denied.' });
  const updated = await prisma.notification.update({ where: { id: n.id }, data: { isRead: true } });
  res.json(fmtNotif(updated));
});

// ── PATCH /:id/read/ — same behaviour via PATCH ───────────────────────────────
router.patch('/:id/read/', requireAuth, async (req, res) => {
  const n = await prisma.notification.findUnique({ where: { id: Number(req.params.id) } });
  if (!n) return res.status(404).json({ detail: 'Notification not found.' });
  if (n.recipientId !== req.user.id) return res.status(403).json({ detail: 'Permission denied.' });
  const updated = await prisma.notification.update({ where: { id: n.id }, data: { isRead: true } });
  res.json(fmtNotif(updated));
});

// ── POST /read-all/ — frontend bulk read ─────────────────────────────────────
router.post('/read-all/', requireAuth, async (req, res) => {
  const marked = await prisma.notification.updateMany({
    where:  { recipientId: req.user.id, isRead: false },
    data:   { isRead: true },
  });
  res.json({ detail: 'All notifications marked as read.', marked_read: marked.count });
});

// ── POST /mark-read/ — legacy alias ──────────────────────────────────────────
router.post('/mark-read/', requireAuth, async (req, res) => {
  const marked = await prisma.notification.updateMany({
    where:  { recipientId: req.user.id, isRead: false },
    data:   { isRead: true },
  });
  res.json({ detail: 'All notifications marked as read.', marked_read: marked.count });
});

module.exports = router;
