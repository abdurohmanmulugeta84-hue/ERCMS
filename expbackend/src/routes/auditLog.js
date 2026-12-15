/**
 * Audit Log routes — mirrors Django auditing/views.py
 *
 * GET /api/audit-log/   — list (admin/auditor only), supports filters
 */
const router = require('express').Router();
const prisma  = require('../prisma');
const { requireAuth } = require('../middleware/auth');

// ── GET / ─────────────────────────────────────────────────────────────────────
router.get('/', requireAuth, async (req, res) => {
  if (!['admin', 'auditor'].includes(req.user.role)) {
    return res.status(403).json({ detail: 'Only admins and auditors can view audit logs.' });
  }

  const where = {};
  if (req.query.action)     where.action    = { contains: req.query.action,    mode: 'insensitive' };
  if (req.query.model_name) where.modelName = { contains: req.query.model_name, mode: 'insensitive' };
  if (req.query.search)     where.OR = [
    { actorName: { contains: req.query.search, mode: 'insensitive' } },
    { action:    { contains: req.query.search, mode: 'insensitive' } },
  ];

  const logs = await prisma.auditLog.findMany({
    where,
    include: { actor: { select: { id: true, username: true, firstName: true, lastName: true } } },
    orderBy: { createdAt: 'desc' },
    take: req.query.limit ? Number(req.query.limit) : 500,
  });

  res.json(logs.map(l => ({
    id:         l.id,
    actor:      l.actorId,
    actor_name: l.actorName || (l.actor ? (`${l.actor.firstName} ${l.actor.lastName}`.trim() || l.actor.username) : 'System'),
    action:     l.action,
    model_name: l.modelName,
    object_id:  l.objectId,
    details:    l.details,
    timestamp:  l.createdAt,
  })));
});

module.exports = router;
