import React from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { useFetch } from '../../hooks/useFetch';
import { getSystemOverview } from '../../api/reportsApi';

const QuickCard = ({ icon, label, value, sub, colour, to, badge }) => (
  <div className="col-6 col-lg-3">
    <Link to={to} className="text-decoration-none">
      <div className={`card ercms-stat-card h-100 border-start border-4 border-${colour}`}>
        <div className="card-body d-flex align-items-center gap-3">
          <div
            className={`rounded-circle d-flex align-items-center justify-content-center text-${colour} flex-shrink-0`}
            style={{ width: 48, height: 48, background: 'var(--ercms-primary-light)', fontSize: '1.3rem' }}
            aria-hidden="true"
          >
            <i className={`bi ${icon}`} />
          </div>
          <div>
            <div className="fw-bold fs-4 lh-1">
              {value ?? '—'}
              {badge != null && badge > 0 && (
                <span className="badge bg-warning text-dark ms-1" style={{ fontSize: '0.55rem' }}>
                  {badge} pending
                </span>
              )}
            </div>
            <div className="text-muted small">{sub || label}</div>
          </div>
        </div>
      </div>
    </Link>
  </div>
);

export default function AdminDashboard() {
  const { t } = useTranslation();
  const { user } = useAuth();

  const { data: overview, isLoading } = useFetch(getSystemOverview, []);

  // system-overview returns nested objects:
  // { users: { total, active, inactive, by_role },
  //   equbs: { total, active },
  //   contributions: { total, verified, pending },
  //   payouts: { total, processed },
  //   meetings: { total, upcoming },
  //   withdrawals: { total, pending } }

  const totalUsers         = overview?.users?.total         ?? null;
  const inactiveUsers      = overview?.users?.inactive      ?? null;
  const activeEqubs        = overview?.equbs?.active        ?? null;
  const totalEqubs         = overview?.equbs?.total         ?? null;
  const totalContribs      = overview?.contributions?.total ?? null;
  const pendingContribs    = overview?.contributions?.pending ?? null;
  const processedPayouts   = overview?.payouts?.processed   ?? null;

  return (
    <div>
      <div className="ercms-page-header">
        <h1>{t('dashboard.adminTitle')}</h1>
        <p className="text-muted mb-0">
          {t('dashboard.welcome', { name: user?.first_name || user?.username })}
        </p>
      </div>

      {isLoading ? (
        <div className="row g-3 mb-4">
          {[1,2,3,4].map(i => (
            <div className="col-6 col-lg-3" key={i}>
              <div className="card border-0 shadow-sm" style={{ height: 88 }}>
                <div className="card-body d-flex align-items-center">
                  <div className="placeholder-glow w-100">
                    <span className="placeholder col-8" />
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="row g-3 mb-4">
          <QuickCard
            icon="bi-people-fill"
            label="Total Users"
            value={totalUsers}
            sub={`${totalUsers ?? '—'} total users`}
            colour="primary"
            to="/admin/users"
            badge={inactiveUsers}
          />
          <QuickCard
            icon="bi-collection-fill"
            label="Equb Groups"
            value={activeEqubs}
            sub={`${activeEqubs ?? '—'} active / ${totalEqubs ?? '—'} total`}
            colour="success"
            to="/equbs"
          />
          <QuickCard
            icon="bi-cash-coin"
            label="Contributions"
            value={totalContribs}
            sub={`${pendingContribs ?? '—'} pending verification`}
            colour="warning"
            to="/contributions"
            badge={pendingContribs}
          />
          <QuickCard
            icon="bi-wallet2"
            label="Payouts"
            value={processedPayouts}
            sub={`${processedPayouts ?? '—'} processed`}
            colour="danger"
            to="/payouts"
          />
        </div>
      )}

      {/* Secondary stats row */}
      {overview && (
        <div className="row g-3 mb-4">
          {[
            { label: 'Members',      value: overview.users?.by_role?.member,    icon: 'bi-person',          colour: 'secondary', to: '/admin/users' },
            { label: 'Organizers',   value: overview.users?.by_role?.organizer, icon: 'bi-person-workspace', colour: 'info',      to: '/admin/users' },
            { label: 'Meetings',     value: overview.meetings?.upcoming,        icon: 'bi-calendar-event',  colour: 'primary',   to: '/meetings' },
            { label: 'Withdrawals',  value: overview.withdrawals?.pending,      icon: 'bi-box-arrow-right', colour: 'warning',   to: '/withdrawals' },
          ].map(s => (
            <div className="col-6 col-md-3" key={s.label}>
              <Link to={s.to} className="text-decoration-none">
                <div className={`card border-0 shadow-sm border-start border-3 border-${s.colour}`}>
                  <div className="card-body py-2 d-flex align-items-center gap-2">
                    <i className={`bi ${s.icon} text-${s.colour}`} />
                    <div>
                      <div className="fw-semibold">{s.value ?? '—'}</div>
                      <div className="text-muted" style={{ fontSize: '0.75rem' }}>{s.label}</div>
                    </div>
                  </div>
                </div>
              </Link>
            </div>
          ))}
        </div>
      )}

      <div className="card border-0 shadow-sm">
        <div className="card-header bg-white fw-semibold">Quick Actions</div>
        <div className="card-body d-flex flex-wrap gap-2">
          <Link to="/admin/users"    className="btn btn-outline-primary btn-sm"><i className="bi bi-person-plus me-1" />Manage Users</Link>
          <Link to="/equbs"          className="btn btn-outline-success btn-sm"><i className="bi bi-plus-circle me-1" />Equb Groups</Link>
          <Link to="/memberships"    className="btn btn-outline-info btn-sm"><i className="bi bi-person-badge me-1" />Memberships</Link>
          <Link to="/contributions"  className="btn btn-outline-warning btn-sm"><i className="bi bi-cash-coin me-1" />Contributions</Link>
          <Link to="/payouts"        className="btn btn-outline-danger btn-sm"><i className="bi bi-wallet2 me-1" />Payouts</Link>
          <Link to="/reports"        className="btn btn-outline-secondary btn-sm"><i className="bi bi-bar-chart me-1" />Reports</Link>
          <Link to="/audit-log"      className="btn btn-outline-dark btn-sm"><i className="bi bi-shield-check me-1" />Audit Log</Link>
          <Link to="/admin/settings" className="btn btn-outline-dark btn-sm"><i className="bi bi-gear me-1" />System Overview</Link>
          <Link to="/admin/site"     className="btn btn-outline-warning btn-sm"><i className="bi bi-palette2 me-1" />Site Content</Link>
        </div>
      </div>
    </div>
  );
}
