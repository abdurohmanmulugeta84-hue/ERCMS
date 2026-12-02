/**
 * PayoutsPage – Treasurer / Admin view.
 *
 * Two tabs:
 *   History – all payouts with status filter + "Send via Chapa" action
 *   Process – form to process a payout for a rotation entry
 */
import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useFetch } from '../../hooks/useFetch';
import { listPayouts, processPayout, cancelPayout } from '../../api/payoutsApi';
import { listSchedules, getSchedule } from '../../api/rotationsApi';
import { listEqubs } from '../../api/equbsApi';
import { initiateChapaTransfer, listChapaBanks } from '../../api/paymentsApi';
import LoadingSpinner from '../../components/common/LoadingSpinner';
import ErrorMessage from '../../components/common/ErrorMessage';
import StatusBadge from '../../components/common/StatusBadge';
import ConfirmDialog from '../../components/common/ConfirmDialog';

const PAYOUT_METHODS = [
  { value: 'cash',          label: 'Cash' },
  { value: 'bank_transfer', label: 'Bank Transfer' },
  { value: 'mpesa',         label: 'M-Pesa' },
  { value: 'chapa',         label: 'Chapa' },
  { value: 'other',         label: 'Other' },
];

// ── Chapa Transfer Modal ──────────────────────────────────────────────────────
function ChapaTransferModal({ payout, onClose, onSent }) {
  const { t } = useTranslation();
  const [banks, setBanks]           = useState([]);
  const [loadingBanks, setLB]       = useState(true);
  const [bankCode, setBankCode]     = useState('');
  const [accountNumber, setAccount] = useState('');
  const [loading, setLoading]       = useState(false);
  const [error, setError]           = useState(null);
  const [success, setSuccess]       = useState(null);

  useEffect(() => {
    setLB(true);
    listChapaBanks()
      .then(resp => setBanks(resp?.data || []))
      .catch(() => setBanks([]))
      .finally(() => setLB(false));
  }, []);

  const handleSend = async () => {
    if (!bankCode || !accountNumber.trim()) {
      setError(t('payment.bankAndAccountRequired'));
      return;
    }
    setLoading(true); setError(null);
    try {
      const result = await initiateChapaTransfer({
        payout_id: payout.id,
        account_number: accountNumber.trim(),
        bank_code: bankCode,
      });
      setSuccess(result.reference || t('payment.transferInitiated'));
      onSent();
    } catch (err) {
      setError(err?.response?.data?.detail || t('payment.transferError'));
    } finally { setLoading(false); }
  };

  return (
    <div className="modal show d-block" tabIndex="-1" style={{ background: 'rgba(0,0,0,0.5)' }}>
      <div className="modal-dialog modal-dialog-centered">
        <div className="modal-content">
          <div className="modal-header">
            <h5 className="modal-title">{t('payment.chapaDisbursement')}</h5>
            <button type="button" className="btn-close" onClick={onClose} />
          </div>
          <div className="modal-body">
            <div className="alert alert-secondary py-2 mb-3">
              <div className="small text-muted">{t('payment.ref')}</div>
              <div className="font-monospace fw-semibold">{payout.payout_reference}</div>
              <div className="mt-1">
                <span className="fw-bold fs-5">ETB {Number(payout.amount).toLocaleString()}</span>
                <span className="text-muted ms-2 small">— {payout.recipient_name}</span>
              </div>
            </div>

            {success ? (
              <div className="text-center py-3">
                <i className="bi bi-check-circle-fill text-success" style={{ fontSize: '2.5rem' }} />
                <p className="mt-2 fw-semibold">{t('payment.transferInitiated')}</p>
                <p className="text-muted small font-monospace">{success}</p>
                <button className="btn btn-ercms-primary mt-2" onClick={onClose}>{t('common.close')}</button>
              </div>
            ) : (
              <>
                {error && <div className="alert alert-danger py-2 small">{error}</div>}
                <div className="mb-3">
                  <label className="form-label fw-semibold">
                    {t('payment.bank')} <span className="text-danger">*</span>
                  </label>
                  {loadingBanks ? (
                    <div className="text-muted small"><span className="spinner-border spinner-border-sm me-1" />{t('common.loading')}</div>
                  ) : banks.length > 0 ? (
                    <select className="form-select" value={bankCode}
                      onChange={e => setBankCode(e.target.value)} disabled={loading}>
                      <option value="">— {t('payment.selectBank')} —</option>
                      {banks.map(b => (
                        <option key={b.id || b.bank_code} value={b.bank_code}>{b.name}</option>
                      ))}
                    </select>
                  ) : (
                    <input type="text" className="form-control"
                      value={bankCode} onChange={e => setBankCode(e.target.value)}
                      placeholder={t('payment.bankCodePlaceholder')} disabled={loading} />
                  )}
                </div>
                <div className="mb-3">
                  <label className="form-label fw-semibold">
                    {t('payment.accountNumber')} <span className="text-danger">*</span>
                  </label>
                  <input type="text" className="form-control"
                    value={accountNumber} onChange={e => setAccount(e.target.value)}
                    placeholder={t('payment.accountNumberPlaceholder')} disabled={loading} />
                </div>
                <div className="alert alert-info py-2 small">
                  <i className="bi bi-info-circle me-1" />{t('payment.chapaTransferInfo')}
                </div>
              </>
            )}
          </div>
          {!success && (
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={onClose} disabled={loading}>{t('common.cancel')}</button>
              <button className="btn btn-ercms-primary" onClick={handleSend} disabled={loading || !bankCode || !accountNumber}>
                {loading
                  ? <><span className="spinner-border spinner-border-sm me-2" />{t('payment.processing')}</>
                  : t('payment.sendViaChapa')}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Process Payout form ───────────────────────────────────────────────────────
function ProcessPayoutForm({ equbs, onSaved }) {
  const { t } = useTranslation();
  const [equbId, setEqubId]       = useState('');
  const [schedules, setSchedules] = useState([]);
  const [schedId, setSchedId]     = useState('');
  const [entries, setEntries]     = useState([]);
  const [loadingSched, setLoadingSched] = useState(false);
  const [form, setForm] = useState({
    rotation_entry: '', amount: '', method: 'cash',
    gateway_reference: '', notes: '',
  });
  const [saving, setSaving]   = useState(false);
  const [error, setError]     = useState(null);
  const [success, setSuccess] = useState(null);

  const set = e => setForm(p => ({ ...p, [e.target.name]: e.target.value }));

  const handleEqubChange = async (id) => {
    setEqubId(id);
    setSchedId('');
    setEntries([]);
    setForm(p => ({ ...p, rotation_entry: '', amount: '' }));
    if (!id) { setSchedules([]); return; }
    setLoadingSched(true);
    try {
      const data = await listSchedules({ equb: id });
      setSchedules(data.filter(s => s.status === 'active'));
    } catch { setSchedules([]); }
    finally { setLoadingSched(false); }
  };

  const handleSchedChange = async (id) => {
    setSchedId(id);
    setForm(p => ({ ...p, rotation_entry: '', amount: '' }));
    if (!id) { setEntries([]); return; }
    const detail = await getSchedule(Number(id));
    const eligible = (detail.entries || []).filter(
      e => e.status !== 'completed' && e.status !== 'skipped' && !e.has_payout
    );
    setEntries(eligible);
    const equb = equbs?.find(e => String(e.id) === equbId);
    if (equb) setForm(p => ({ ...p, amount: equb.contribution_amount }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true); setError(null); setSuccess(null);
    try {
      const result = await processPayout({
        rotation_entry: Number(form.rotation_entry),
        amount: form.amount,
        method: form.method,
        ...(form.gateway_reference ? { gateway_reference: form.gateway_reference } : {}),
        ...(form.notes ? { notes: form.notes } : {}),
      });
      setSuccess(`${t('payouts.processSuccess')} ${result.payout_reference} — ${result.recipient_name}`);
      setForm({ rotation_entry: '', amount: '', method: 'cash', gateway_reference: '', notes: '' });
      if (schedId) handleSchedChange(schedId);
      onSaved();
    } catch (err) {
      setError(err?.response?.data || t('payouts.processError'));
    } finally { setSaving(false); }
  };

  return (
    <div className="card border-0 shadow-sm">
      <div className="card-header bg-white fw-semibold">{t('payouts.processTab')}</div>
      <div className="card-body">
        {success && (
          <div className="alert alert-success d-flex align-items-center gap-2">
            <i className="bi bi-check-circle-fill" />{success}
          </div>
        )}
        <ErrorMessage error={error} onDismiss={() => setError(null)} />
        <form onSubmit={handleSubmit} noValidate>
          <div className="row g-3">
            <div className="col-md-4">
              <label className="form-label fw-semibold">{t('equbs.title')} <span className="text-danger">*</span></label>
              <select className="form-select" value={equbId}
                onChange={e => handleEqubChange(e.target.value)} disabled={saving}>
                <option value="">— {t('contributions.selectEqub')} —</option>
                {(equbs || []).filter(e => e.status === 'active').map(e => (
                  <option key={e.id} value={e.id}>{e.name}</option>
                ))}
              </select>
            </div>
            <div className="col-md-4">
              <label className="form-label fw-semibold">{t('rotations.title')} <span className="text-danger">*</span></label>
              <select className="form-select" value={schedId}
                onChange={e => handleSchedChange(e.target.value)} disabled={saving || !equbId}>
                <option value="">— {t('payouts.selectSchedule')} —</option>
                {loadingSched
                  ? <option disabled>{t('common.loading')}</option>
                  : schedules.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}
              </select>
            </div>
            <div className="col-md-4">
              <label className="form-label fw-semibold">{t('rotations.totalPositions')} <span className="text-danger">*</span></label>
              <select name="rotation_entry" className="form-select" value={form.rotation_entry}
                onChange={set} disabled={saving || !schedId} required>
                <option value="">— {t('payouts.selectPosition')} —</option>
                {entries.map(e => (
                  <option key={e.id} value={e.id}>#{e.position} — {e.member_name}</option>
                ))}
              </select>
            </div>
            <div className="col-md-3">
              <label className="form-label fw-semibold">{t('contributions.amount')} <span className="text-danger">*</span></label>
              <input name="amount" type="number" min="1" step="0.01"
                className="form-control" value={form.amount} onChange={set} disabled={saving} required />
            </div>
            <div className="col-md-3">
              <label className="form-label fw-semibold">{t('payouts.method')}</label>
              <select name="method" className="form-select" value={form.method}
                onChange={set} disabled={saving}>
                {PAYOUT_METHODS.map(m => (
                  <option key={m.value} value={m.value}>{m.label}</option>
                ))}
              </select>
            </div>
            {['mpesa', 'chapa', 'bank_transfer'].includes(form.method) && (
              <div className="col-md-6">
                <label className="form-label fw-semibold">{t('payouts.gatewayRef')}</label>
                <input name="gateway_reference" type="text" className="form-control"
                  value={form.gateway_reference} onChange={set} disabled={saving}
                  placeholder={t('payouts.gatewayRefPlaceholder')} />
              </div>
            )}
            <div className="col-12">
              <label className="form-label fw-semibold">{t('contributions.notes')}</label>
              <input name="notes" type="text" className="form-control"
                value={form.notes} onChange={set} disabled={saving} />
            </div>
          </div>
          <button type="submit" className="btn btn-ercms-primary mt-3"
            disabled={saving || !form.rotation_entry || !form.amount}>
            {saving
              ? <><span className="spinner-border spinner-border-sm me-2" />{t('payouts.processing')}</>
              : t('payouts.processBtn')}
          </button>
        </form>
      </div>
    </div>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────
export default function PayoutsPage() {
  const { t } = useTranslation();
  const [tab, setTab]                   = useState('history');
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelling, setCancelling]     = useState(false);
  const [cancelError, setCancelError]   = useState(null);
  const [statusFilter, setStatusFilter] = useState('all');
  const [chapaTarget, setChapaTarget]   = useState(null);

  const { data: payouts, isLoading, error, refetch } = useFetch(listPayouts, []);
  const { data: equbs } = useFetch(listEqubs, []);

  const displayed = (payouts || []).filter(
    p => statusFilter === 'all' || p.status === statusFilter
  );

  const handleCancel = async () => {
    setCancelling(true); setCancelError(null);
    try {
      await cancelPayout(cancelTarget.id, {});
      await refetch();
      setCancelTarget(null);
    } catch (err) {
      setCancelError(err?.response?.data?.non_field_errors?.[0] || t('payouts.cancelError'));
    } finally { setCancelling(false); }
  };

  return (
    <div>
      <div className="ercms-page-header">
        <h1>{t('payouts.title')}</h1>
        <p className="text-muted mb-0">{t('payouts.subtitle')}</p>
      </div>

      <ul className="nav nav-tabs mb-3" role="tablist">
        {[
          { key: 'history', label: t('payouts.historyTab') },
          { key: 'process', label: t('payouts.processTab') },
        ].map(item => (
          <li className="nav-item" key={item.key}>
            <button className={`nav-link ${tab === item.key ? 'active' : ''}`}
              onClick={() => setTab(item.key)}>
              {item.label}
            </button>
          </li>
        ))}
      </ul>

      {tab === 'history' && (
        <>
          {cancelError && <ErrorMessage error={cancelError} onDismiss={() => setCancelError(null)} />}
          <div className="mb-3 d-flex gap-2 align-items-center flex-wrap">
            <span className="fw-semibold small text-muted me-1">{t('common.filter')}:</span>
            {['all', 'scheduled', 'processed', 'cancelled'].map(s => (
              <button key={s}
                className={`btn btn-sm ${statusFilter === s ? 'btn-dark' : 'btn-outline-secondary'}`}
                onClick={() => setStatusFilter(s)}>
                {s === 'all' ? t('common.all') : t(`payouts.${s}`)}
              </button>
            ))}
          </div>

          {isLoading && <LoadingSpinner message={t('payouts.loading')} />}
          {error && <ErrorMessage error={error} />}
          {!isLoading && !error && (
            displayed.length === 0 ? (
              <div className="card border-0 shadow-sm">
                <div className="card-body text-center py-5">
                  <i className="bi bi-wallet2 text-muted" style={{ fontSize: '2.5rem' }} />
                  <p className="text-muted mt-2 mb-0">{t('payouts.noPayouts')}</p>
                </div>
              </div>
            ) : (
              <div className="card border-0 shadow-sm">
                <div className="table-responsive">
                  <table className="table table-hover align-middle mb-0">
                    <thead className="table-light">
                      <tr>
                        <th>{t('payouts.reference')}</th>
                        <th>{t('equbs.title')}</th>
                        <th>{t('payouts.recipient')}</th>
                        <th>{t('payouts.position')}</th>
                        <th>{t('contributions.amount')}</th>
                        <th>{t('payouts.method')}</th>
                        <th>{t('common.status')}</th>
                        <th>{t('payouts.processedDate')}</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {displayed.map(p => (
                        <tr key={p.id}>
                          <td className="font-monospace small">{p.payout_reference}</td>
                          <td>{p.equb_name}</td>
                          <td className="fw-semibold">{p.recipient_name}</td>
                          <td>#{p.position}</td>
                          <td>{Number(p.amount).toLocaleString()}</td>
                          <td className="text-muted small">{p.method_display}</td>
                          <td><StatusBadge status={p.status} /></td>
                          <td className="text-muted small">
                            {p.processed_at ? new Date(p.processed_at).toLocaleDateString() : '—'}
                          </td>
                          <td>
                            <div className="d-flex gap-1 flex-wrap">
                              {p.status === 'scheduled' && (
                                <button className="btn btn-sm btn-outline-warning"
                                  onClick={() => setCancelTarget(p)}>
                                  {t('payouts.cancel')}
                                </button>
                              )}
                              {p.status === 'processed' && (
                                <button className="btn btn-sm btn-outline-success"
                                  onClick={() => setChapaTarget(p)}
                                  title={t('payment.sendViaChapa')}>
                                  <i className="bi bi-send me-1" />
                                  {t('payment.sendViaChapa')}
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )
          )}
        </>
      )}

      {tab === 'process' && <ProcessPayoutForm equbs={equbs} onSaved={refetch} />}

      <ConfirmDialog
        show={!!cancelTarget}
        title={t('payouts.cancelPayout')}
        message={`${t('payouts.cancelConfirm')} ${cancelTarget?.payout_reference} ${t('common.for')} ${cancelTarget?.recipient_name}?`}
        confirmLabel={t('payouts.cancel')}
        confirmStyle="warning"
        isLoading={cancelling}
        onConfirm={handleCancel}
        onCancel={() => setCancelTarget(null)}
      />

      {chapaTarget && (
        <ChapaTransferModal
          payout={chapaTarget}
          onClose={() => setChapaTarget(null)}
          onSent={() => { refetch(); }}
        />
      )}
    </div>
  );
}
