/**
 * Authentication middleware.
 * Accepts Bearer token from Authorization header.
 * Looks up token in AuthToken table, attaches user to req.user.
 */
const prisma = require('../prisma');

async function requireAuth(req, res, next) {
  const header = req.headers['authorization'] || '';
  const token = header.startsWith('Token ') ? header.slice(6).trim()
              : header.startsWith('Bearer ') ? header.slice(7).trim()
              : null;

  if (!token) {
    return res.status(401).json({ detail: 'Authentication credentials were not provided.' });
  }

  try {
    const authToken = await prisma.authToken.findUnique({
      where: { token },
      include: { user: true },
    });

    if (!authToken || !authToken.user.isActive) {
      return res.status(401).json({ detail: 'Invalid or expired token.' });
    }

    req.user = authToken.user;
    next();
  } catch (err) {
    next(err);
  }
}

/** Middleware that requires a specific role (or any of multiple roles). */
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ detail: 'Not authenticated.' });
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ detail: 'You do not have permission to perform this action.' });
    }
    next();
  };
}

/** requireAuth + only admin */
function adminOnly(req, res, next) {
  requireAuth(req, res, () => requireRole('admin')(req, res, next));
}

/** requireAuth + admin or organizer */
function orgOrAdmin(req, res, next) {
  requireAuth(req, res, () => requireRole('admin', 'organizer')(req, res, next));
}

/** requireAuth + admin, organizer, or treasurer */
function financeRoles(req, res, next) {
  requireAuth(req, res, () => requireRole('admin', 'organizer', 'treasurer')(req, res, next));
}

/** requireAuth + admin or treasurer */
function treasurerOrAdmin(req, res, next) {
  requireAuth(req, res, () => requireRole('admin', 'treasurer')(req, res, next));
}

module.exports = { requireAuth, requireRole, adminOnly, orgOrAdmin, financeRoles, treasurerOrAdmin };
