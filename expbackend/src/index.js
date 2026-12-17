require('dotenv').config();
require('express-async-errors');

const express = require('express');
const cors    = require('cors');
const { errorHandler, notFound } = require('./middleware/error');

const app = express();

// ── CORS ────────────────────────────────────────────────────────────────────
const allowedOrigins = (process.env.FRONTEND_URL || 'http://localhost:5173')
  .split(',').map(s => s.trim());

app.use(cors({
  origin: (origin, cb) => {
    // Allow requests with no origin (mobile, Postman, server-to-server)
    if (!origin) return cb(null, true);
    if (allowedOrigins.includes(origin)) return cb(null, true);
    cb(new Error(`CORS: origin ${origin} not allowed`));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));

// ── Body parsing ─────────────────────────────────────────────────────────────
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ── Static media ─────────────────────────────────────────────────────────────
app.use('/media', express.static('media'));

// ── Health check ─────────────────────────────────────────────────────────────
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', version: '1.0' });
});

app.get('/', (req, res) => {
  res.json({ message: 'ERCMS Express API. Use /api/* endpoints.' });
});

// ── Routes ───────────────────────────────────────────────────────────────────
app.use('/api/auth',          require('./routes/auth'));
app.use('/api/equbs',         require('./routes/equbs'));
app.use('/api/memberships',   require('./routes/memberships'));
app.use('/api/contributions', require('./routes/contributions'));
app.use('/api/rotations',     require('./routes/rotations'));
app.use('/api/payouts',       require('./routes/payouts'));
app.use('/api/meetings',      require('./routes/meetings'));
app.use('/api/withdrawals',   require('./routes/withdrawals'));
app.use('/api/notifications', require('./routes/notifications'));
app.use('/api/reports',       require('./routes/reports'));
app.use('/api/audit-log',     require('./routes/auditLog'));
app.use('/api/payments',      require('./routes/payments'));

// ── Error handlers ───────────────────────────────────────────────────────────
app.use(notFound);
app.use(errorHandler);

// ── Start ────────────────────────────────────────────────────────────────────
// Only bind a port when run directly (node src/index.js / npm start).
// Under Jest the app is imported for supertest and must NOT hold the port
// or the event loop alive.
if (require.main === module) {
  const PORT = process.env.PORT || 4000;
  app.listen(PORT, () => {
    console.log(`ERCMS API running on port ${PORT}`);
  });
}

module.exports = app;
