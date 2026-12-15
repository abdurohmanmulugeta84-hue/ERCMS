const prisma = require('../prisma');

/**
 * Write an audit log entry. Never throws — failures are logged silently.
 */
async function writeAuditLog({ actor, action, modelName, objectId, details = {} }) {
  try {
    await prisma.auditLog.create({
      data: {
        actorId: actor?.id || null,
        actorName: actor ? `${actor.firstName} ${actor.lastName}`.trim() || actor.username : 'System',
        action,
        modelName,
        objectId: String(objectId),
        details,
      },
    });
  } catch (err) {
    console.error('[AUDIT ERROR]', err.message);
  }
}

module.exports = { writeAuditLog };
