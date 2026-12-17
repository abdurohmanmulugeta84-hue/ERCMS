/**
 * Reports + Site Settings routes — mirrors Django reports/views.py
 *
 * GET    /api/reports/financial-summary/?equb=   — financial summary for one equb
 * GET    /api/reports/contributions/?equb=        — per-member contribution breakdown
 * GET    /api/reports/payouts/?equb=              — payout breakdown
 * GET    /api/reports/memberships/?equb=          — membership stats
 * GET    /api/reports/system-overview/            — admin system-wide stats
 * GET    /api/reports/site-settings/              — public site settings
 * PATCH  /api/reports/site-settings/              — update (admin only)
 * POST   /api/reports/site-settings/logo/         — upload logo (admin only)
 */
const router  = require('express').Router();
const prisma  = require('../prisma');
const multer  = require('multer');
const path    = require('path');
const fs      = require('fs');
const { requireAuth } = require('../middleware/auth');
const { writeAuditLog } = require('../utils/audit');

// ── Multer for logo upload ────────────────────────────────────────────────────
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = path.join(process.cwd(), 'media', 'logos');
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `logo-${Date.now()}${ext}`);
  },
});
const upload = multer({ storage, limits: { fileSize: 2 * 1024 * 1024 } });

// ── Ensure site setting singleton exists ─────────────────────────────────────
async function getOrCreateSiteSetting() {
  let s = await prisma.siteSetting.findUnique({ where: { id: 1 } });
  if (!s) {
    s = await prisma.siteSetting.create({ data: { id: 1 } });
  }
  return s;
}

function fmtSetting(s) {
  return {
    id:                s.id,
    site_name:         s.siteName,
    logo_emoji:        s.logoEmoji,
    logo_icon:         s.logoIcon,
    primary_color:     s.primaryColor,
    primary_dark_color: s.primaryDarkColor,
    accent_color:      s.accentColor,
    secondary_color:   s.secondaryColor,
    hero_title:        s.heroTitle,
    hero_subtitle:     s.heroSubtitle,
    cta_primary_text:  s.ctaPrimaryText,
    cta_secondary_text: s.ctaSecondaryText,
    watermark_1:       s.watermark1,
    watermark_2:       s.watermark2,
    watermark_3:       s.watermark3,
    footer_text:       s.footerText,
    svg_cycle_seconds: s.svgCycleSeconds,
    logo_image_url:    s.logoImageUrl || null,
    logo_image:        s.logoImageUrl || null,
  };
}

// ── GET /site-settings/ (public) ──────────────────────────────────────────────
router.get('/site-settings/', async (req, res) => {
  const s = await getOrCreateSiteSetting();
  res.json(fmtSetting(s));
});

// ── PATCH /site-settings/ (admin) ─────────────────────────────────────────────
router.patch('/site-settings/', requireAuth, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ detail: 'Admin only.' });
  const {
    site_name, logo_emoji, logo_icon, primary_color, primary_dark_color,
    accent_color, secondary_color,
    hero_title, hero_subtitle, cta_primary_text, cta_secondary_text,
    watermark_1, watermark_2, watermark_3, footer_text, svg_cycle_seconds,
  } = req.body;

  const fields = {
    ...(site_name           !== undefined && { siteName: site_name }),
    ...(logo_emoji          !== undefined && { logoEmoji: logo_emoji }),
    ...(logo_icon           !== undefined && { logoIcon: logo_icon }),
    ...(primary_color       !== undefined && { primaryColor: primary_color }),
    ...(primary_dark_color  !== undefined && { primaryDarkColor: primary_dark_color }),
    ...(accent_color        !== undefined && { accentColor: accent_color }),
    ...(secondary_color     !== undefined && { secondaryColor: secondary_color }),
    ...(hero_title         !== undefined && { heroTitle: hero_title }),
    ...(hero_subtitle      !== undefined && { heroSubtitle: hero_subtitle }),
    ...(cta_primary_text   !== undefined && { ctaPrimaryText: cta_primary_text }),
    ...(cta_secondary_text !== undefined && { ctaSecondaryText: cta_secondary_text }),
    ...(watermark_1        !== undefined && { watermark1: watermark_1 }),
    ...(watermark_2        !== undefined && { watermark2: watermark_2 }),
    ...(watermark_3        !== undefined && { watermark3: watermark_3 }),
    ...(footer_text        !== undefined && { footerText: footer_text }),
    ...(svg_cycle_seconds  !== undefined && { svgCycleSeconds: parseInt(svg_cycle_seconds) }),
  };

  const s = await prisma.siteSetting.upsert({
    where:  { id: 1 },
    create: { id: 1, ...fields },   // honour the payload when the row is missing too
    update: fields,
  });
  await writeAuditLog({ actor: req.user, action: 'site_settings_updated', modelName: 'SiteSetting', objectId: 1, details: { fields: Object.keys(req.body) } });
  res.json(fmtSetting(s));
});

// ── POST /site-settings/logo/ ─────────────────────────────────────────────────
router.post('/site-settings/logo/', requireAuth, upload.single('logo'), async (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ detail: 'Admin only.' });
  if (!req.file) return res.status(400).json({ detail: "No file uploaded. Use form-data key 'logo'." });

  const url = `/media/logos/${req.file.filename}`;
  await prisma.siteSetting.upsert({ where: { id: 1 }, create: { id: 1, logoImageUrl: url }, update: { logoImageUrl: url } });
  res.json({ detail: 'Logo uploaded successfully.', logo_image_url: url });
});

// ── DELETE /site-settings/logo/ — frontend remove-logo ────────────────────────
router.delete('/site-settings/logo/', requireAuth, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ detail: 'Admin only.' });
  const existing = await prisma.siteSetting.findUnique({ where: { id: 1 } });
  if (existing?.logoImageUrl) {
    try {
      const fs = require('fs');
      const pathLib = require('path');
      const file = pathLib.join(process.cwd(), existing.logoImageUrl.replace(/^\//, ''));
      if (fs.existsSync(file)) fs.unlinkSync(file);
    } catch { /* best-effort cleanup */ }
  }
  await prisma.siteSetting.upsert({ where: { id: 1 }, create: { id: 1 }, update: { logoImageUrl: '' } });
  await writeAuditLog({ actor: req.user, action: 'site_logo_removed', modelName: 'SiteSetting', objectId: 1, details: {} });
  res.json({ detail: 'Logo removed. Falling back to emoji/icon.' });
});

// ── GET /financial-summary/ ───────────────────────────────────────────────────
router.get('/financial-summary/', requireAuth, async (req, res) => {
  const equbId = req.query.equb;
  if (!equbId) return res.status(400).json({ detail: "Query parameter 'equb' is required." });

  const equb = await prisma.equb.findUnique({ where: { id: Number(equbId) } });
  if (!equb) return res.status(404).json({ detail: 'Equb not found.' });

  const memberCount = await prisma.membership.count({ where: { equbId: equb.id, status: 'approved' } });
  const contribs    = await prisma.contribution.findMany({ where: { equbId: equb.id } });
  const payouts     = await prisma.payout.findMany({ where: { equbId: equb.id } });

  const totalContributed = contribs.filter(c => c.status === 'verified').reduce((s, c) => s + parseFloat(c.amount), 0);
  const totalPaidOut     = payouts.filter(p => p.status === 'processed').reduce((s, p) => s + parseFloat(p.amount), 0);

  res.json({
    equb: { id: equb.id, name: equb.name, status: equb.status, frequency: equb.frequency, contribution_amount: equb.contributionAmount },
    members: { approved: memberCount, max: equb.maxMembers || null },
    contributions: {
      total_verified_amount: totalContributed.toFixed(2),
      verified_count:        contribs.filter(c => c.status === 'verified').length,
      pending_count:         contribs.filter(c => c.status === 'submitted').length,
      outstanding_count:     contribs.filter(c => c.status === 'outstanding').length,
    },
    payouts: {
      total_paid_amount: totalPaidOut.toFixed(2),
      processed_count:   payouts.filter(p => p.status === 'processed').length,
      scheduled_count:   payouts.filter(p => p.status === 'scheduled').length,
    },
    balance: (totalContributed - totalPaidOut).toFixed(2),
  });
});

// ── GET /contributions/ ───────────────────────────────────────────────────────
router.get('/contributions/', requireAuth, async (req, res) => {
  const equbId = req.query.equb;
  if (!equbId) return res.status(400).json({ detail: "Query parameter 'equb' is required." });

  const memberships = await prisma.membership.findMany({
    where:   { equbId: Number(equbId), status: 'approved' },
    include: { user: true },
  });

  const result = await Promise.all(memberships.map(async mem => {
    const contribs  = await prisma.contribution.findMany({ where: { membershipId: mem.id } });
    const verified  = contribs.filter(c => c.status === 'verified');
    return {
      member_id:    mem.userId,
      member_name:  `${mem.user.firstName} ${mem.user.lastName}`.trim() || mem.user.username,
      total_verified: verified.reduce((s, c) => s + parseFloat(c.amount), 0).toFixed(2),
      verified_count: verified.length,
      pending_count:  contribs.filter(c => c.status === 'submitted').length,
      outstanding_count: contribs.filter(c => c.status === 'outstanding').length,
    };
  }));
  res.json(result);
});

// ── GET /payouts/ ─────────────────────────────────────────────────────────────
router.get('/payouts/', requireAuth, async (req, res) => {
  const equbId = req.query.equb;
  if (!equbId) return res.status(400).json({ detail: "Query parameter 'equb' is required." });

  const payouts = await prisma.payout.findMany({
    where:   { equbId: Number(equbId) },
    include: { recipient: true, rotationEntry: true },
  });
  res.json(payouts.map(p => ({
    payout_reference: p.payoutReference,
    recipient:        `${p.recipient.firstName} ${p.recipient.lastName}`.trim() || p.recipient.username,
    position:         p.rotationEntry?.position,
    amount:           p.amount,
    method:           p.method,
    status:           p.status,
    processed_at:     p.processedAt,
  })));
});

// ── GET /memberships/ ─────────────────────────────────────────────────────────
router.get('/memberships/', requireAuth, async (req, res) => {
  const equbId = req.query.equb;
  if (!equbId) return res.status(400).json({ detail: "Query parameter 'equb' is required." });

  const memberships = await prisma.membership.findMany({
    where:   { equbId: Number(equbId) },
    include: { user: true },
  });
  const bySt = memberships.reduce((acc, m) => { acc[m.status] = (acc[m.status] || 0) + 1; return acc; }, {});
  res.json({
    total:     memberships.length,
    by_status: bySt,
    members:   memberships.map(m => ({
      member_name:       `${m.user.firstName} ${m.user.lastName}`.trim() || m.user.username,
      status:            m.status,
      rotation_position: m.rotationPosition,
      joined:            m.createdAt,
    })),
  });
});

// ── GET /system-overview/ (admin only) ────────────────────────────────────────
router.get('/system-overview/', requireAuth, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ detail: 'Admin only.' });

  const [users, equbs, contribs, payouts, meetings, withdrawals] = await Promise.all([
    prisma.user.groupBy({ by: ['role'], _count: { id: true } }),
    prisma.equb.groupBy({ by: ['status'], _count: { id: true } }),
    prisma.contribution.groupBy({ by: ['status'], _count: { id: true } }),
    prisma.payout.groupBy({ by: ['status'], _count: { id: true } }),
    prisma.meeting.groupBy({ by: ['status'], _count: { id: true } }),
    prisma.withdrawalRequest.groupBy({ by: ['status'], _count: { id: true } }),
  ]);

  const toMap = (arr) => arr.reduce((acc, r) => { acc[r[Object.keys(r)[0]]] = r._count.id; return acc; }, {});
  const userMap   = toMap(users.map(r => ({ [r.role]: r._count.id, _count: r._count })));
  const equbMap   = toMap(equbs.map(r => ({ [r.status]: r._count.id, _count: r._count })));
  const ctMap     = toMap(contribs.map(r => ({ [r.status]: r._count.id, _count: r._count })));
  const pyMap     = toMap(payouts.map(r => ({ [r.status]: r._count.id, _count: r._count })));
  const mtMap     = toMap(meetings.map(r => ({ [r.status]: r._count.id, _count: r._count })));
  const wdMap     = toMap(withdrawals.map(r => ({ [r.status]: r._count.id, _count: r._count })));

  const totalUsers = await prisma.user.count();

  res.json({
    users: {
      total:    totalUsers,
      by_role:  { admin: userMap.admin||0, organizer: userMap.organizer||0, treasurer: userMap.treasurer||0, member: userMap.member||0, auditor: userMap.auditor||0 },
      active:   await prisma.user.count({ where: { isActive: true } }),
      inactive: await prisma.user.count({ where: { isActive: false } }),
    },
    equbs:         { total: Object.values(equbMap).reduce((a,b)=>a+b,0)||0, active: equbMap.active||0, completed: equbMap.completed||0 },
    contributions: { total: Object.values(ctMap).reduce((a,b)=>a+b,0)||0, verified: ctMap.verified||0, pending: ctMap.submitted||0 },
    payouts:       { total: Object.values(pyMap).reduce((a,b)=>a+b,0)||0, processed: pyMap.processed||0, scheduled: pyMap.scheduled||0 },
    meetings:      { total: Object.values(mtMap).reduce((a,b)=>a+b,0)||0, upcoming: mtMap.upcoming||0 },
    withdrawals:   { total: Object.values(wdMap).reduce((a,b)=>a+b,0)||0, pending: wdMap.pending||0 },
  });
});

module.exports = router;
