/**
 * DashboardLayout — authenticated shell with sidebar and top navigation bar.
 *
 * The sidebar shows only the navigation items that are relevant to the
 * logged-in user's role. The main content area renders the current route
 * via <Outlet />.
 */
import React, { useState, useEffect } from 'react';
import { Outlet, NavLink, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../hooks/useAuth';
import { useSiteSettings } from '../hooks/useSiteSettings';
import { getUnreadCount } from '../api/notificationsApi';
import LogoDisplay from '../components/common/LogoDisplay';
import ThemeToggle from '../components/common/ThemeToggle';
import LanguageSwitcher from '../components/common/LanguageSwitcher';

// ── Navigation menu definition ──────────────────────────────────────────────
// Each item specifies which roles can see it.
// A null `section` means it goes in the first group with no label.

// Nav items use translation keys so labels update when language changes
const NAV_ITEMS = [
  { path: '/dashboard',          labelKey: 'nav.dashboard',        icon: 'bi-speedometer2',  roles: ['admin','organizer','treasurer','member','auditor'] },
  { section: 'Administration',   sectionKey: 'nav.administration', roles: ['admin'] },
  { path: '/admin/users',        labelKey: 'nav.userManagement',   icon: 'bi-people',        roles: ['admin'] },
  { path: '/admin/settings',     labelKey: 'nav.settings',         icon: 'bi-gear',          roles: ['admin'] },
  { path: '/admin/site',         labelKey: 'nav.siteContent',      icon: 'bi-palette2',      roles: ['admin'] },
  { section: 'Equb Management',  sectionKey: 'nav.equbManagement', roles: ['admin','organizer'] },
  { path: '/equbs',              labelKey: 'nav.equbGroups',       icon: 'bi-collection',    roles: ['admin','organizer'] },
  { path: '/memberships',        labelKey: 'nav.memberships',      icon: 'bi-person-badge',  roles: ['admin','organizer'] },
  { path: '/meetings',           labelKey: 'nav.meetings',         icon: 'bi-calendar3',     roles: ['admin','organizer'] },
  { path: '/rotations',          labelKey: 'nav.rotations',        icon: 'bi-arrow-repeat',  roles: ['admin','organizer'] },
  { section: 'Finance',          sectionKey: 'nav.finance',        roles: ['admin','organizer','treasurer','auditor'] },
  { path: '/contributions',      labelKey: 'nav.contributions',    icon: 'bi-cash-coin',     roles: ['admin','organizer','treasurer'] },
  { path: '/payouts',            labelKey: 'nav.payouts',          icon: 'bi-wallet2',       roles: ['admin','organizer','treasurer'] },
  { path: '/withdrawals',        labelKey: 'nav.withdrawals',      icon: 'bi-box-arrow-left', roles: ['admin','organizer','treasurer'] },
  { path: '/reports',            labelKey: 'nav.reports',          icon: 'bi-bar-chart-line', roles: ['admin','organizer','treasurer','auditor'] },
  { path: '/audit-log',          labelKey: 'nav.auditLog',         icon: 'bi-shield-check',  roles: ['admin','auditor'] },
  { section: 'My Equb',          sectionKey: 'nav.myEqub',         roles: ['member'] },
  { path: '/my-equbs',           labelKey: 'nav.myEqubGroups',     icon: 'bi-collection',    roles: ['member'] },
  { path: '/my-contributions',   labelKey: 'nav.myContributions',  icon: 'bi-cash-coin',     roles: ['member'] },
  { path: '/my-payouts',         labelKey: 'nav.myPayouts',        icon: 'bi-wallet2',       roles: ['member'] },
  { path: '/my-rotation',        labelKey: 'nav.myRotation',       icon: 'bi-arrow-repeat',  roles: ['member'] },
  { path: '/withdrawal-request', labelKey: 'nav.requestWithdrawal',icon: 'bi-box-arrow-left', roles: ['member'] },
  { section: 'Account',          sectionKey: 'nav.account',        roles: ['admin','organizer','treasurer','member','auditor'] },
  { path: '/notifications',      labelKey: 'nav.notifications',    icon: 'bi-bell',          roles: ['admin','organizer','treasurer','member','auditor'] },
  { path: '/profile',            labelKey: 'nav.profile',          icon: 'bi-person-circle', roles: ['admin','organizer','treasurer','member','auditor'] },
];

// Role display names and badge colours
const ROLE_META = {
  admin:     { labelKey: 'roles.admin',     colour: 'role-badge-admin' },
  organizer: { labelKey: 'roles.organizer', colour: 'role-badge-organizer' },
  treasurer: { labelKey: 'roles.treasurer', colour: 'role-badge-treasurer' },
  member:    { labelKey: 'roles.member',    colour: 'role-badge-member' },
  auditor:   { labelKey: 'roles.auditor',   colour: 'role-badge-auditor' },
};

export default function DashboardLayout() {
  const { user, logout } = useAuth();
  const { settings } = useSiteSettings();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);

  // Poll unread count every 60 seconds
  useEffect(() => {
    let cancelled = false;
    const fetch = () => {
      getUnreadCount().then(data => {
        if (!cancelled) setUnreadCount(data.unread_count ?? 0);
      }).catch(() => {});
    };
    fetch();
    const interval = setInterval(fetch, 60000);
    return () => { cancelled = true; clearInterval(interval); };
  }, []);

  const role = user?.role ?? 'member';
  const roleMeta = ROLE_META[role] ?? { label: role, colour: '' };

  const handleLogout = async () => {
    setLoggingOut(true);
    await logout();
    navigate('/', { replace: true });
  };

  // Filter items visible to this role
  const visibleItems = NAV_ITEMS.filter(
    (item) => item.roles?.includes(role)
  );

  return (
    <div>
      {/* ── Sidebar ────────────────────────────────────────────────────── */}
      <nav
        className={`ercms-sidebar ${sidebarOpen ? 'open' : ''}`}
        aria-label="Main navigation"
      >
        {/* Brand */}
        <a href="/dashboard" className="sidebar-brand" onClick={(e) => { e.preventDefault(); navigate('/dashboard'); }}>
          <LogoDisplay settings={settings} size={32} />
          <span>{settings?.site_name || 'ERCMS'}</span>
        </a>

        {/* Nav items */}
        <nav className="flex-grow-1 pt-2 overflow-auto">
          {visibleItems.map((item, idx) => {
            if (item.section) {
              return (
                <div key={`section-${idx}`} className="nav-section-label">
                  {t(item.sectionKey, item.section)}
                </div>
              );
            }
            return (
              <NavLink
                key={item.path}
                to={item.path}
                className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
                onClick={() => setSidebarOpen(false)}
              >
                <i className={`bi ${item.icon}`} aria-hidden="true" />
                {t(item.labelKey, item.labelKey)}
              </NavLink>
            );
          })}
        </nav>

        {/* User info + logout */}
        <div className="p-3 border-top border-white border-opacity-25">
          <div className="d-flex align-items-center gap-2 mb-2">
            <div
              className="rounded-circle d-flex align-items-center justify-content-center text-white fw-bold flex-shrink-0"
              style={{ width: 36, height: 36, background: 'rgba(255,255,255,0.25)', fontSize: '0.9rem' }}
              aria-hidden="true"
            >
              {user?.first_name?.[0]?.toUpperCase() ?? '?'}
            </div>
            <div className="overflow-hidden">
              <div className="text-white fw-semibold text-truncate" style={{ fontSize: '0.85rem' }}>
                {user?.full_name || user?.username}
              </div>
              <span className={`badge ${roleMeta.colour}`} style={{ fontSize: '0.65rem' }}>
                {t(roleMeta.labelKey)}
              </span>
            </div>
          </div>
          <button
            className="btn btn-sm btn-outline-light w-100 d-flex align-items-center gap-1 justify-content-center"
            onClick={handleLogout}
            disabled={loggingOut}
          >
            {loggingOut ? (
              <span className="spinner-border spinner-border-sm" aria-hidden="true" />
            ) : (
              <i className="bi bi-box-arrow-right" aria-hidden="true" />
            )}
            {loggingOut ? 'Logging out…' : t('nav.logout')}
          </button>
        </div>
      </nav>

      {/* ── Main content area ──────────────────────────────────────────── */}
      <div className="ercms-main">
        {/* Top bar */}
        <header className="ercms-topbar" role="banner">
          {/* Mobile: sidebar toggle */}
          <button
            className="btn btn-link text-dark p-0 me-3 d-md-none"
            onClick={() => setSidebarOpen((o) => !o)}
            aria-label="Toggle navigation"
            aria-expanded={sidebarOpen}
          >
            <i className="bi bi-list fs-5" aria-hidden="true" />
          </button>

          <span
            className="fw-semibold text-muted"
            title="Equb Rotation & Contribution Management System"
            style={{
              fontSize: '0.9rem',
              maxWidth: '100%',
              overflowX: 'auto',
              overflowY: 'hidden',
              whiteSpace: 'nowrap',
              scrollbarWidth: 'thin',
              msOverflowStyle: 'auto',
              WebkitOverflowScrolling: 'touch',
            }}
          >
            Equb Rotation &amp; Contribution Management System
          </span>

          <div className="ms-auto d-flex align-items-center gap-2">
            <ThemeToggle />
            <LanguageSwitcher compact />
            <NavLink to="/notifications" className="text-dark text-decoration-none position-relative ms-1" aria-label="Notifications">
              <i className="bi bi-bell" style={{ fontSize: '1.1rem', color: 'var(--text-primary)' }} aria-hidden="true" />
              {unreadCount > 0 && (
                <span
                  className="position-absolute top-0 start-100 translate-middle badge rounded-pill bg-danger"
                  style={{ fontSize: '0.55rem' }}
                  aria-label={`${unreadCount} unread notifications`}
                >
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </NavLink>
            <NavLink to="/profile" className="text-dark text-decoration-none" aria-label="My profile">
              <i className="bi bi-person-circle" style={{ fontSize: '1.1rem' }} aria-hidden="true" />
            </NavLink>
          </div>
        </header>

        {/* Page content */}
        <main className="ercms-content" id="main-content">
          <Outlet />
        </main>
      </div>

      {/* Mobile sidebar backdrop */}
      {sidebarOpen && (
        <div
          className="d-md-none"
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 1025 }}
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}
    </div>
  );
}
