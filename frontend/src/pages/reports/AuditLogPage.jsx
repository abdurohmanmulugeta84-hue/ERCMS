/**
 * AuditLogPage — Audit Log for Administrators and Auditors.
 *
 * Features:
 *   - Filter by action, model, actor, and free-text search
 *   - Copy all results as formatted text to clipboard
 *   - Export filtered results as PDF (using browser print)
 */
import React, { useState, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useFetch } from '../../hooks/useFetch';
import { listAuditLogs } from '../../api/auditApi';
import LoadingSpinner from '../../components/common/LoadingSpinner';
import ErrorMessage from '../../components/common/ErrorMessage';

const ACTION_ICONS = {
  user_created:              'bi-person-plus',
  user_updated:              'bi-person-gear',
  equb_created:              'bi-collection-plus',
  equb_updated:              'bi-collection',
  equb_status_changed:       'bi-arrow-left-right',
  equb_deleted:              'bi-trash',
  membership_requested:      'bi-person-badge',
  membership_reviewed:       'bi-check2-circle',
  membership_status_changed: 'bi-arrow-left-right',
  contribution_submitted:    'bi-cash-coin',
  contribution_verified:     'bi-check-circle',
  payment_recorded:          'bi-receipt',
  payout_processed:          'bi-wallet2',
  payout_cancelled:          'bi-x-circle',
  meeting_created:           'bi-calendar-plus',
  withdrawal_requested:      'bi-box-arrow-left',
  withdrawal_reviewed:       'bi-check2-circle',
  rotation_schedule_created: 'bi-arrow-repeat',
  rotation_entry_assigned:   'bi-list-ol',
  site_settings_updated:     'bi-gear',
  site_logo_uploaded:        'bi-image',
};

const ACTIONS = [
  '', 'user_created', 'user_updated',
  'equb_created', 'equb_updated', 'equb_status_changed', 'equb_deleted',
  'membership_requested', 'membership_reviewed', 'membership_status_changed',
  'contribution_submitted', 'contribution_verified', 'payment_recorded',
  'payout_processed', 'payout_cancelled',
  'meeting_created',
  'withdrawal_requested', 'withdrawal_reviewed',
  'rotation_schedule_created', 'rotation_entry_assigned',
  'site_settings_updated', 'site_logo_uploaded',
];

const MODELS = [
  '', 'CustomUser', 'Equb', 'Membership',
  'Contribution', 'Payment', 'Payout',
  'Meeting', 'WithdrawalRequest',
  'RotationSchedule', 'RotationEntry', 'SiteSetting',
];

export default function AuditLogPage() {
  const { t } = useTranslation();
  const [actionFilter, setActionFilter] = useState('');
  const [modelFilter,  setModelFilter]  = useState('');
  const [actorFilter,  setActorFilter]  = useState('');
  const [search,       setSearch]       = useState('');
  const [copyMsg,      setCopyMsg]      = useState('');
  const tableRef = useRef(null);

  const fetchFn = () => {
    const params = {};
    if (actionFilter) params.action    = actionFilter;
    if (modelFilter)  params.model_name = modelFilter;
    if (actorFilter)  params.actor_id  = actorFilter;
    return listAuditLogs(params);
  };
  const { data: logs, isLoading, error } = useFetch(fetchFn, [actionFilter, modelFilter, actorFilter]);

  // Client-side text search on top of server filters
  const filtered = (logs || []).filter(log => {
    if (!search) return true;
    const q = search.toLowerCase();
    return (
      log.actor_name?.toLowerCase().includes(q) ||
      log.action?.toLowerCase().includes(q) ||
      log.model_name?.toLowerCase().includes(q) ||
      log.object_id?.toLowerCase().includes(q) ||
      JSON.stringify(log.detail)?.toLowerCase().includes(q)
    );
  });

  // ── Copy to clipboard ──────────────────────────────────────────────────────
  const handleCopy = () => {
    const header = 'Timestamp\tActor\tAction\tModel\tObject ID\tDetails';
    const rows = filtered.map(log =>
      [
        new Date(log.timestamp).toLocaleString(),
        log.actor_name,
        log.action,
        log.model_name,
        log.object_id || '—',
        JSON.stringify(log.detail),
      ].join('\t')
    );
    const text = [header, ...rows].join('\n');
    navigator.clipboard.writeText(text).then(() => {
      setCopyMsg(`${filtered.length} records copied!`);
      setTimeout(() => setCopyMsg(''), 3000);
    }).catch(() => {
      setCopyMsg('Copy failed — try PDF export instead.');
      setTimeout(() => setCopyMsg(''), 3000);
    });
  };

  // ── Export as PDF via browser print ───────────────────────────────────────
  const handleExportPDF = () => {
    const printContent = `
      <html>
      <head>
        <title>ERCMS Audit Log</title>
        <style>
          body { font-family: Arial, sans-serif; font-size: 11px; margin: 20px; }
          h2 { color: #1a6b3a; }
          p  { color: #666; margin: 4px 0 12px; }
          table { width: 100%; border-collapse: collapse; }
          th { background: #1a6b3a; color: #fff; padding: 6px 8px; text-align: left; font-size: 10px; }
          td { border-bottom: 1px solid #eee; padding: 5px 8px; vertical-align: top; word-break: break-word; max-width: 200px; }
          tr:nth-child(even) td { background: #f9f9f9; }
          .detail { font-size: 9px; color: #888; white-space: pre-wrap; }
        </style>
      </head>
      <body>
        <h2>ERCMS — Audit Log Report</h2>
        <p>
          Generated: ${new Date().toLocaleString()}
          ${actionFilter ? ` | Action: ${actionFilter}` : ''}
          ${modelFilter  ? ` | Model: ${modelFilter}`  : ''}
          ${search       ? ` | Search: "${search}"`    : ''}
          | Total records: ${filtered.length}
        </p>
        <table>
          <thead>
            <tr>
              <th>Timestamp</th>
              <th>Actor</th>
              <th>Action</th>
              <th>Model</th>
              <th>Object ID</th>
              <th>Details</th>
            </tr>
          </thead>
          <tbody>
            ${filtered.map(log => `
              <tr>
                <td>${new Date(log.timestamp).toLocaleString()}</td>
                <td>${log.actor_name}</td>
                <td>${log.action}</td>
                <td>${log.model_name}</td>
                <td>${log.object_id || '—'}</td>
                <td class="detail">${JSON.stringify(log.detail, null, 1)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </body>
      </html>
    `;
    const win = window.open('', '_blank', 'width=900,height=700');
    if (!win) { alert('Allow pop-ups to export PDF.'); return; }
    win.document.write(printContent);
    win.document.close();
    win.focus();
    setTimeout(() => { win.print(); win.close(); }, 500);
  };

  return (
    <div>
      <div className="ercms-page-header d-flex justify-content-between align-items-start flex-wrap gap-2">
        <div>
          <h1>{t('auditLog.title')}</h1>
          <p className="text-muted mb-0">{t('auditLog.subtitle')}</p>
        </div>
        {/* Export actions */}
        <div className="d-flex gap-2 align-items-center flex-wrap">
          {copyMsg && (
            <span className="badge bg-success text-white py-2 px-3">{copyMsg}</span>
          )}
          <button className="btn btn-sm btn-outline-secondary" onClick={handleCopy}
            disabled={!filtered.length} title="Copy as tab-separated text">
            <i className="bi bi-clipboard me-1" />Copy ({filtered.length})
          </button>
          <button className="btn btn-sm btn-outline-danger" onClick={handleExportPDF}
            disabled={!filtered.length} title="Export as PDF">
            <i className="bi bi-file-earmark-pdf me-1" />Export PDF
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="card border-0 shadow-sm mb-3">
        <div className="card-body py-2">
          <div className="row g-2 align-items-center">
            {/* Free-text search */}
            <div className="col-md-3">
              <div className="input-group input-group-sm">
                <span className="input-group-text"><i className="bi bi-search" /></span>
                <input type="search" className="form-control" placeholder="Search actor, action, model…"
                  value={search} onChange={e => setSearch(e.target.value)} />
              </div>
            </div>
            {/* Action filter */}
            <div className="col-md-3">
              <select className="form-select form-select-sm" value={actionFilter}
                onChange={e => setActionFilter(e.target.value)} aria-label="Filter by action">
                <option value="">{t('auditLog.filterAction')}</option>
                {ACTIONS.filter(a => a).map(a => (
                  <option key={a} value={a}>{a.replace(/_/g, ' ')}</option>
                ))}
              </select>
            </div>
            {/* Model filter */}
            <div className="col-md-3">
              <select className="form-select form-select-sm" value={modelFilter}
                onChange={e => setModelFilter(e.target.value)} aria-label="Filter by model">
                <option value="">{t('auditLog.filterModel')}</option>
                {MODELS.filter(m => m).map(m => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            </div>
            {/* Result count + clear */}
            <div className="col-md-3 d-flex gap-2 align-items-center justify-content-end">
              <span className="text-muted small">
                {filtered.length} {filtered.length !== 1 ? 'records' : 'record'}
              </span>
              {(actionFilter || modelFilter || actorFilter || search) && (
                <button className="btn btn-sm btn-outline-secondary"
                  onClick={() => { setActionFilter(''); setModelFilter(''); setActorFilter(''); setSearch(''); }}>
                  <i className="bi bi-x-circle me-1" />Clear
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {isLoading && <LoadingSpinner message={t('common.loading')} />}
      {error && <ErrorMessage error={error} />}

      {!isLoading && !error && (
        filtered.length === 0 ? (
          <div className="card border-0 shadow-sm">
            <div className="card-body text-center py-5">
              <i className="bi bi-shield-check text-muted" style={{ fontSize: '2.5rem' }} aria-hidden="true" />
              <p className="text-muted mt-2 mb-0">No audit log entries match your filters.</p>
            </div>
          </div>
        ) : (
          <div className="card border-0 shadow-sm">
            <div className="table-responsive" ref={tableRef}>
              <table className="table table-hover align-middle mb-0 table-sm">
                <thead className="table-light">
                  <tr>
                    <th style={{ width: 32 }}></th>
                    <th>{t('auditLog.timestamp')}</th>
                    <th>{t('auditLog.actor')}</th>
                    <th>{t('auditLog.action')}</th>
                    <th>{t('auditLog.model')}</th>
                    <th>{t('auditLog.objectId')}</th>
                    <th>{t('auditLog.details')}</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map(log => (
                    <tr key={log.id}>
                      <td>
                        <i className={`bi ${ACTION_ICONS[log.action] || 'bi-circle'} text-muted`}
                          aria-hidden="true" />
                      </td>
                      <td className="text-muted small" style={{ whiteSpace: 'nowrap' }}>
                        {new Date(log.timestamp).toLocaleString()}
                      </td>
                      <td className="fw-semibold small">{log.actor_name}</td>
                      <td>
                        <span className="badge bg-secondary bg-opacity-75 small">
                          {log.action.replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td className="text-muted small">{log.model_name}</td>
                      <td className="text-muted small font-monospace">{log.object_id || '—'}</td>
                      <td>
                        {log.detail && Object.keys(log.detail).length > 0 && (
                          <details className="small text-muted">
                            <summary className="cursor-pointer" style={{ listStyle: 'none', cursor: 'pointer' }}>
                              <i className="bi bi-info-circle me-1" />{t('auditLog.view')}
                            </summary>
                            <pre className="mt-1 mb-0 p-2 bg-light rounded"
                              style={{ fontSize: '0.72rem', maxWidth: 320, overflow: 'auto' }}>
                              {JSON.stringify(log.detail, null, 2)}
                            </pre>
                          </details>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      )}
    </div>
  );
}
