/**
 * Global error handler — returns consistent JSON errors.
 */
function errorHandler(err, req, res, next) {
  console.error('[ERROR]', err.message || err);

  // Prisma unique constraint violation
  if (err.code === 'P2002') {
    const field = err.meta?.target?.join(', ') || 'field';
    return res.status(400).json({ detail: `A record with that ${field} already exists.` });
  }

  // Prisma record not found
  if (err.code === 'P2025') {
    return res.status(404).json({ detail: 'Record not found.' });
  }

  if (err.status) {
    return res.status(err.status).json({ detail: err.message });
  }

  res.status(500).json({ detail: 'Internal server error.' });
}

function notFound(req, res) {
  res.status(404).json({ detail: `Route ${req.method} ${req.path} not found.` });
}

module.exports = { errorHandler, notFound };
