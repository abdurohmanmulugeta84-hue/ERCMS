/**
 * EqubsPage â€” Organizers and Admins manage Equb groups.
 *
 * Clean rewrite: detail view manages its own state via useEffect + local
 * loading so it always fetches fresh data and re-renders correctly.
 */
import React, { useState, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { useFetch } from '../../hooks/useFetch';
import {
  listEqubs, getEqub, createEqub, updateEqub,
  updateEqubStatus, deleteEqub,
} from '../../api/equbsApi';
import LoadingSpinner from '../../components/common/LoadingSpinner';
import ErrorMessage from '../../components/common/ErrorMessage';
import StatusBadge from '../../components/common/StatusBadge';
import ConfirmDialog from '../../components/common/ConfirmDialog';

const FREQUENCIES = [
  { value: 'weekly',   label: 'Weekly' },
  { value: 'biweekly', label: 'Bi-Weekly' },
  { value: 'monthly',  label: 'Monthly' },
];
const STATUS_OPTIONS = ['draft', 'active', 'suspended', 'completed', 'cancelled'];
const STATUS_LABELS  = { draft: 'Draft', active: 'Active', suspended: 'Suspended', completed: 'Completed', cancelled: 'Cancelled' };
const EMPTY_FORM = {
  name: '', description: '', contribution_amount: '',
  frequency: 'monthly', max_members: 0,
  allow_multiple_memberships: false,
  start_date: '', expected_end_date: '',
};

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// Equb Form
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function EqubForm({ initial = EMPTY_FORM, onSave, onCancel, saving, error, isEdit }) {
  const { t } = useTranslation();
  const [form, setForm] = useState({ ...EMPTY_FORM, ...initial });
  const set = (e) => {
    const { name, value, type, checked } = e.target;
    setForm(p => ({ ...p, [name]: type === 'checkbox' ? checked : value }));
  };
  const handleSubmit = (e) => {
    e.preventDefault();
    const payload = { ...form };
    if (!payload.start_date)        delete payload.start_date;
    if (!payload.expected_end_date) delete payload.expected_end_date;
    onSave(payload);
  };
  return (
    <form onSubmit={handleSubmit} noValidate>
      <ErrorMessage error={error} />
      <div className="row g-3">
        <div className="col-12">
          <label className="form-label fw-semibold">Group Name <span className="text-danger">*</span></label>
          <input name="name" type="text" className="form-control" value={form.name}
            onChange={set} required disabled={saving} placeholder="e.g. Monthly Office Equb" />
        </div>
        <div className="col-12">
          <label className="form-label fw-semibold">Description</label>
          <textarea name="description" className="form-control" rows={2}
            value={form.description} onChange={set} disabled={saving} />
        </div>
        <div className="col-md-4">
          <label className="form-label fw-semibold">Contribution Amount (ETB) <span className="text-danger">*</span></label>
          <input name="contribution_amount" type="number" min="1" step="0.01"
            className="form-control" value={form.contribution_amount}
            onChange={set} required disabled={saving} placeholder="500.00" />
        </div>
        <div className="col-md-4">
          <label className="form-label fw-semibold">Frequency</label>
          <select name="frequency" className="form-select" value={form.frequency}
            onChange={set} disabled={saving}>
            {FREQUENCIES.map(f => <option key={f.value} value={f.value}>{f.label}</option>)}
          </select>
        </div>
        <div className="col-md-4">
          <label className="form-label fw-semibold">Max Members</label>
          <input name="max_members" type="number" min="0" className="form-control"
            value={form.max_members} onChange={set} disabled={saving} />
          <div className="form-text">0 = no limit</div>
        </div>
        <div className="col-md-4">
          <label className="form-label fw-semibold">Start Date</label>
          <input name="start_date" type="date" className="form-control"
            value={form.start_date} onChange={set} disabled={saving} />
        </div>
        <div className="col-md-4">
          <label className="form-label fw-semibold">Expected End Date</label>
          <input name="expected_end_date" type="date" className="form-control"
            value={form.expected_end_date} onChange={set} disabled={saving} />
        </div>
        <div className="col-md-4 d-flex align-items-end pb-1">
          <div className="form-check">
            <input id="eq_multi" name="allow_multiple_memberships" type="checkbox"
              className="form-check-input" checked={form.allow_multiple_memberships}
              onChange={set} disabled={saving} />
            <label htmlFor="eq_multi" className="form-check-label fw-semibold">
              Allow multiple memberships
            </label>
          </div>
        </div>
      </div>
      <div className="d-flex gap-2 mt-4">
        <button type="submit" className="btn btn-ercms-primary" disabled={saving}>
          {saving ? <><span className="spinner-border spinner-border-sm me-2" />{isEdit ? 'Savingâ€¦' : 'Creatingâ€¦'}</> : isEdit ? 'Save Changes' : 'Create Equb'}
        </button>
        <button type="button" className="btn btn-outline-secondary" onClick={onCancel} disabled={saving}>Cancel</button>
      </div>
    </form>
  );
}

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// Status Dropdown â€” pure React, no Bootstrap JS
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function StatusDropdown({ currentStatus, onSelect, locked }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return;
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  if (locked) return null;

  const options = STATUS_OPTIONS.filter(s => s !== currentStatus);

  return (
    <div ref={ref} style={{ position: 'relative', display: 'inline-block' }}>
      <button
        type="button"
        className="btn btn-sm btn-outline-secondary ms-2"
        onClick={() => setOpen(o => !o)}
      >
        Change <i className="bi bi-chevron-down ms-1" style={{ fontSize: '0.65rem' }} />
      </button>
      {open && (
        <div style={{
          position: 'absolute', top: '110%', left: 0, zIndex: 9999,
          background: '#fff', border: '1px solid #dee2e6', borderRadius: 6,
          boxShadow: '0 4px 16px rgba(0,0,0,0.12)', minWidth: 150, padding: '4px 0',
        }}>
          {options.map(s => (
            <button key={s} type="button"
              className="dropdown-item py-2 px-3"
              style={{ display: 'block', width: '100%', textAlign: 'left', background: 'none', border: 'none', cursor: 'pointer', fontSize: '0.875rem' }}
              onMouseEnter={e => e.target.style.background = '#f8f9fa'}
              onMouseLeave={e => e.target.style.background = 'none'}
              onClick={() => { setOpen(false); onSelect(s); }}
            >
              Set to <strong>{STATUS_LABELS[s]}</strong>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// Detail View â€” manages its own data fetch
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function EqubDetail({ equbId, canEditFn, userRole, onBack, onDeleted, onListRefetch }) {
  const navigate = useNavigate();
  const [equb, setEqub]       = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState(null);
  const [actionError, setActionError] = useState(null);
  const [actionSaving, setActionSaving] = useState(false);
  const [pendingStatus, setPendingStatus] = useState(null); // status to confirm
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [view, setView]       = useState('detail'); // 'detail' | 'edit'

  // Fetch the equb fresh from server
  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getEqub(equbId);
      setEqub(data);
    } catch (err) {
      setError(err?.response?.data?.detail || 'Failed to load Equb.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [equbId]);

  const handleStatusChange = async (newStatus) => {
    setActionSaving(true);
    setActionError(null);
    try {
      await updateEqubStatus(equbId, newStatus);
      // Re-fetch from server â€” guaranteed fresh data
      await load();
      onListRefetch();
    } catch (err) {
      const d = err?.response?.data;
      setActionError(d?.detail || d?.status?.[0] || `HTTP ${err?.response?.status ?? 'error'}`);
    } finally {
      setActionSaving(false);
      setPendingStatus(null);
    }
  };

  const handleDelete = async () => {
    setActionSaving(true);
    setActionError(null);
    try {
      await deleteEqub(equbId);
      onDeleted();
      onListRefetch();
    } catch (err) {
      const d = err?.response?.data;
      setActionError(d?.detail || 'Delete failed.');
      setActionSaving(false);
    }
    setConfirmDelete(false);
  };

  const handleUpdate = async (payload) => {
    setActionSaving(true);
    setActionError(null);
    try {
      await updateEqub(equbId, payload);
      await load();
      onListRefetch();
      setView('detail');
    } catch (err) {
      setActionError(err?.response?.data || 'Update failed.');
    } finally {
      setActionSaving(false);
    }
  };

  if (loading) return <LoadingSpinner message="Loading Equbâ€¦" />;
  if (error)   return <ErrorMessage error={error} />;
  if (!equb)   return null;

  const editable    = canEditFn(equb);
  const isUserAdmin = userRole === 'admin';
  // Admin can transition from ANY status; organizer is blocked from completed/cancelled
  const locked      = !isUserAdmin && (equb.status === 'completed' || equb.status === 'cancelled');
  // Admin can delete draft, cancelled, AND completed; organizer only draft/cancelled
  const canDelete   = editable && (
    isUserAdmin
      ? ['draft', 'cancelled', 'completed'].includes(equb.status)
      : ['draft', 'cancelled'].includes(equb.status)
  );
  // Which status buttons to show
  const availableStatuses = STATUS_OPTIONS.filter(s => {
    if (s === equb.status) return false;
    if (!isUserAdmin && (equb.status === 'completed' || equb.status === 'cancelled')) return false;
    return true;
  });

  if (view === 'edit') {
    return (
      <div>
        <div className="ercms-page-header">
          <button className="btn btn-link p-0 text-muted small mb-1" onClick={() => setView('detail')}>
            <i className="bi bi-arrow-left me-1" />Back
          </button>
          <h1>Edit: {equb.name}</h1>
        </div>
        <div className="card border-0 shadow-sm">
          <div className="card-body p-4">
            <EqubForm
              initial={{
                name: equb.name, description: equb.description || '',
                contribution_amount: equb.contribution_amount,
                frequency: equb.frequency, max_members: equb.max_members,
                allow_multiple_memberships: equb.allow_multiple_memberships,
                start_date: equb.start_date || '', expected_end_date: equb.expected_end_date || '',
              }}
              onSave={handleUpdate}
              onCancel={() => setView('detail')}
              saving={actionSaving}
              error={actionError}
              isEdit
            />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      {/* Header */}
      <div className="ercms-page-header d-flex justify-content-between align-items-start flex-wrap gap-2">
        <div>
          <button className="btn btn-link p-0 text-muted small mb-1" onClick={onBack}>
            <i className="bi bi-arrow-left me-1" />{t('equbs.backToList')}
          </button>
          <h1 className="mb-0">{equb.name}</h1>
        </div>
        <div className="d-flex gap-2 align-items-center flex-wrap">
          {editable && (
            <button className="btn btn-sm btn-outline-primary"
              onClick={() => { setActionError(null); setView('edit'); }}>
              <i className="bi bi-pencil me-1" />{t('common.edit')}
            </button>
          )}
          <button className="btn btn-sm btn-outline-secondary"
            onClick={() => navigate(`/memberships?equb=${equb.id}`)}>
            <i className="bi bi-people me-1" />{t('equbs.members')}
          </button>
          {canDelete && (
            <button className="btn btn-sm btn-outline-danger"
              onClick={() => setConfirmDelete(true)}>
              <i className="bi bi-trash me-1" />{t('common.delete')}
            </button>
          )}
        </div>
      </div>

      {actionError && <ErrorMessage error={actionError} onDismiss={() => setActionError(null)} />}

      {/* Admin-only: info banner when equb is completed/cancelled */}
      {isUserAdmin && (equb.status === 'completed' || equb.status === 'cancelled') && (
        <div className="alert alert-info py-2 d-flex align-items-center gap-2 mb-3" role="status">
          <i className="bi bi-shield-check" />
          <span>
            <strong>Administrator privilege:</strong> You can reactivate or delete this{' '}
            {equb.status} Equb. Organizers cannot perform these actions.
          </span>
        </div>
      )}

      {/* Status bar â€” prominent, full width */}
      <div className="card border-0 shadow-sm mb-3">
        <div className="card-body py-3 d-flex align-items-center justify-content-between flex-wrap gap-2">
          <div className="d-flex align-items-center gap-3">
            <span className="fw-semibold text-muted small">STATUS</span>
            <StatusBadge status={equb.status} label={STATUS_LABELS[equb.status]} />
            {actionSaving && (
              <span className="text-muted small">
                <span className="spinner-border spinner-border-sm me-1" />Updatingâ€¦
              </span>
            )}
          </div>
          {editable && (
            <div className="d-flex align-items-center gap-2 flex-wrap">
              {availableStatuses.map(s => (
                <button
                  key={s}
                  type="button"
                  className={`btn btn-sm ${s === 'active' ? 'btn-success' : s === 'cancelled' ? 'btn-danger' : 'btn-outline-secondary'}`}
                  disabled={actionSaving}
                  onClick={() => setPendingStatus(s)}
                >
                  Set {STATUS_LABELS[s]}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Details card */}
      <div className="row g-3">
        <div className="col-md-6">
          <div className="card border-0 shadow-sm h-100">
            <div className="card-header bg-white fw-semibold">{t('equbs.groupDetails')}</div>
            <div className="card-body">
              <dl className="row mb-0 small">
                {[
                  ['Frequency',          equb.frequency_display],
                  ['Contribution',       `ETB ${Number(equb.contribution_amount).toLocaleString()}`],
                  ['Members',            `${equb.member_count} / ${equb.max_members || 'âˆž'}`],
                  ['Multiple members',   equb.allow_multiple_memberships ? 'Allowed' : 'Not allowed'],
                  ['Start date',         equb.start_date || 'â€”'],
                  ['Expected end',       equb.expected_end_date || 'â€”'],
                  ['Organizer',          equb.organizer_detail?.full_name || 'â€”'],
                  ['Created',            new Date(equb.created_at).toLocaleDateString()],
                ].map(([label, value]) => (
                  <React.Fragment key={label}>
                    <dt className="col-5 text-muted">{label}</dt>
                    <dd className="col-7 mb-2 fw-semibold">{value}</dd>
                  </React.Fragment>
                ))}
              </dl>
            </div>
          </div>
        </div>
        {equb.description && (
          <div className="col-md-6">
            <div className="card border-0 shadow-sm h-100">
              <div className="card-header bg-white fw-semibold">Description</div>
              <div className="card-body">
                <p className="mb-0 small" style={{ whiteSpace: 'pre-wrap' }}>{equb.description}</p>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Confirm status change */}
      <ConfirmDialog
        show={!!pendingStatus}
        title="Change Status"
        message={`Set "${equb.name}" to ${STATUS_LABELS[pendingStatus]}?`}
        confirmLabel={`Set to ${STATUS_LABELS[pendingStatus] ?? ''}`}
        confirmStyle={pendingStatus === 'cancelled' ? 'danger' : 'success'}
        isLoading={actionSaving}
        onConfirm={() => handleStatusChange(pendingStatus)}
        onCancel={() => setPendingStatus(null)}
      />

      {/* Confirm delete */}
      <ConfirmDialog
        show={confirmDelete}
        title={`Delete ${STATUS_LABELS[equb.status]} Equb`}
        message={
          equb.status === 'completed'
            ? `This is a COMPLETED Equb. Permanently delete "${equb.name}" and all its history? This cannot be undone. Only Administrators can delete completed Equbs.`
            : `Permanently delete "${equb.name}"? This cannot be undone.`
        }
        confirmLabel="Delete"
        confirmStyle="danger"
        isLoading={actionSaving}
        onConfirm={handleDelete}
        onCancel={() => setConfirmDelete(false)}
      />
    </div>
  );
}

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// Main EqubsPage
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
export default function EqubsPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [view, setView]           = useState('list'); // 'list' | 'create' | 'detail'
  const [selectedId, setSelectedId] = useState(null);
  const [saving, setSaving]       = useState(false);
  const [createError, setCreateError] = useState(null);

  const { data: equbs, isLoading, error, refetch } = useFetch(listEqubs, []);

  const canEditFn = (equb) =>
    user?.role === 'admin' || (user?.role === 'organizer' && equb.organizer === user?.id);

  const canCreate = user?.role === 'admin' || user?.role === 'organizer';

  const handleCreate = async (payload) => {
    setSaving(true);
    setCreateError(null);
    try {
      const created = await createEqub(payload);
      await refetch();
      setSelectedId(created.id);
      setView('detail');
    } catch (err) {
      setCreateError(err?.response?.data || 'Failed to create Equb.');
    } finally {
      setSaving(false);
    }
  };

  if (view === 'create') {
    return (
      <div>
        <div className="ercms-page-header">
          <button className="btn btn-link p-0 text-muted small mb-1" onClick={() => setView('list')}>
            <i className="bi bi-arrow-left me-1" />Back to list
          </button>
          <h1>{t('equbs.createTitle')}</h1>
        </div>
        <div className="card border-0 shadow-sm">
          <div className="card-body p-4">
            <EqubForm
              onSave={handleCreate}
              onCancel={() => setView('list')}
              saving={saving}
              error={createError}
              isEdit={false}
            />
          </div>
        </div>
      </div>
    );
  }

  if (view === 'detail' && selectedId) {
    return (
      <EqubDetail
        key={selectedId}
        equbId={selectedId}
        canEditFn={canEditFn}
        userRole={user?.role}
        onBack={() => setView('list')}
        onDeleted={() => { setSelectedId(null); setView('list'); }}
        onListRefetch={refetch}
      />
    );
  }

  // â”€â”€ List view â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  return (
    <div>
      <div className="ercms-page-header d-flex justify-content-between align-items-center">
        <div>
          <h1>{t('equbs.title')}</h1>
          <p className="text-muted mb-0">All registered Equb savings groups.</p>
        </div>
        {canCreate && (
          <button className="btn btn-ercms-primary"
            onClick={() => { setCreateError(null); setView('create'); }}>
            <i className="bi bi-plus-circle me-2" />New Equb
          </button>
        )}
      </div>

      {isLoading && <LoadingSpinner message="Loading Equb groupsâ€¦" />}
      {error && <ErrorMessage error={error} />}

      {!isLoading && !error && (
        equbs?.length === 0 ? (
          <div className="card border-0 shadow-sm">
            <div className="card-body text-center py-5">
              <i className="bi bi-collection text-muted" style={{ fontSize: '2.5rem' }} />
              <p className="text-muted mt-2 mb-0">No Equb groups yet.</p>
              {canCreate && (
                <button className="btn btn-ercms-primary mt-3" onClick={() => setView('create')}>
                  Create the first Equb
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="card border-0 shadow-sm">
            <div className="table-responsive">
              <table className="table table-hover align-middle mb-0">
                <thead className="table-light">
                  <tr>
                    <th>Name</th>
                    <th>Status</th>
                    <th>Frequency</th>
                    <th>Contribution (ETB)</th>
                    <th>Members</th>
                    <th>Organizer</th>
                    <th>Start Date</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {equbs.map(eq => (
                    <tr key={eq.id}>
                      <td className="fw-semibold">{eq.name}</td>
                      <td><StatusBadge status={eq.status} label={STATUS_LABELS[eq.status]} /></td>
                      <td>{eq.frequency_display}</td>
                      <td>{Number(eq.contribution_amount).toLocaleString()}</td>
                      <td>{eq.member_count} / {eq.max_members || 'âˆž'}</td>
                      <td>{eq.organizer_name}</td>
                      <td>{eq.start_date || 'â€”'}</td>
                      <td>
                        <button className="btn btn-sm btn-outline-primary"
                          onClick={() => { setSelectedId(eq.id); setView('detail'); }}>
                          View
                        </button>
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
