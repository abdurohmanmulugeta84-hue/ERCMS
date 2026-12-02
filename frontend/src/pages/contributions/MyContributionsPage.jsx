/**
 * MyContributionsPage – Equb Member view.
 *
 * Tabs:
 *   History  – member's own contribution records with status + payment buttons
 *   Submit   – form for the member to submit a contribution
 */
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useFetch } from '../../hooks/useFetch';
import { listContributions, submitContribution } from '../../api/contributionsApi';
import { getMyMemberships } from '../../api/membershipsApi';
import { initiateChapa, initiateMpesa } from '../../api/paymentsApi';
import LoadingSpinner from '../../components/common/LoadingSpinner';
import ErrorMessage from '../../components/common/ErrorMessage';
import StatusBadge from '../../components/common/StatusBadge';

// ── Payment modal ─────────────────────────────────────────────────────────────
function PaymentModal({ contribution, onClose, onPaid }) {
  const { t } = useTranslation();
  const [method, setMethod]       = useState('chapa');
  const [phone, setPhone]         = useState('');
  const [loading, setLoading]     = useState(false);
  const [error, setError]         = useState(null);
  const [chapaUrl, setChapaUrl]   = useState(null);
  const [mpesaSent, setMpesaSent] = useState(false);

  const handlePay = async () => {
    setLoading(true);
    setError(null);
    try {
      if (method === 'chapa') {
        const result = await initiateChapa(contribution.id);
        setChapaUrl(result.checkout_url);
      } else {
        if (!phone.trim()) { setError(t('payment.phoneRequired')); setLoading(false); return; }
        await initiateMpesa(contribution.id, phone.trim());
        setMpesaSent(true);
        onPaid();
      }
    } catch (err) {
      const msg = err?.response?.data?.detail
        || (typeof err?.response?.data === 'string' ? err.response.data : null)
        || t('payment.gatewayError');
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal show d-block" tabIndex="-1" style={{ background: 'rgba(0,0,0,0.5)' }}>
      <div className="modal-dialog modal-dialog-centered">
        <div className="modal-content">
          <div className="modal-header">
            <h5 className="modal-title">{t('payment.payContribution')}</h5>
            <button type="button" className="btn-close" onClick={onClose} />
          </div>
          <div className="modal-body">
            {/* Summary */}
            <div className="alert alert-secondary py-2 mb-3">
              <div className="small text-muted">{t('payment.ref')}</div>
              <div className="font-monospace fw-semibold">{contribution.transaction_reference}</div>
              <div className="mt-1">
                <span className="fw-bold fs-5">ETB {Number(contribution.amount).toLocaleString()}</span>
                <span className="text-muted ms-2 small">— {contribution.equb_name} [{contribution.period_label}]</span>
              </div>
            </div>

            {chapaUrl ? (
              <div className="text-center py-2">
                <p className="mb-3">{t('payment.chapaRedirect')}</p>
                <a href={chapaUrl} target="_blank" rel="noopener noreferrer"
                   className="btn btn-success btn-lg w-100"
                   onClick={() => { onPaid(); onClose(); }}>
                  <i className="bi bi-box-arrow-up-right me-2" />
                  {t('payment.openChapaCheckout')}
                </a>
                <button className="btn btn-link mt-2 text-muted small" onClick={onClose}>
                  {t('common.cancel')}
                </button>
              </div>
            ) : mpesaSent ? (
              <div className="text-center py-3">
                <i className="bi bi-phone-fill text-success" style={{ fontSize: '2.5rem' }} />
                <p className="mt-2 fw-semibold">{t('payment.mpesaPromptSent')}</p>
                <p className="text-muted small">{t('payment.mpesaInstructions')}</p>
                <button className="btn btn-ercms-primary mt-2" onClick={onClose}>
                  {t('common.close')}
                </button>
              </div>
            ) : (
              <>
                {error && <div className="alert alert-danger py-2 small">{error}</div>}
                {/* Method selector */}
                <div className="mb-3">
                  <label className="form-label fw-semibold">{t('payment.selectMethod')}</label>
                  <div className="d-flex gap-2">
                    {[
                      { value: 'chapa', label: 'Chapa', icon: 'bi-credit-card-2-front-fill', color: '#1abc9c' },
                      { value: 'mpesa', label: 'M-Pesa', icon: 'bi-phone-fill', color: '#4CAF50' },
                    ].map(m => (
                      <button key={m.value} type="button"
                        className={`btn flex-fill py-3 ${method === m.value ? 'btn-dark' : 'btn-outline-secondary'}`}
                        onClick={() => { setMethod(m.value); setError(null); }}>
                        <i className={`bi ${m.icon} me-2`} style={{ color: m.color }} />
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                {method === 'mpesa' && (
                  <div className="mb-3">
                    <label className="form-label fw-semibold">
                      {t('payment.phoneNumber')} <span className="text-danger">*</span>
                    </label>
                    <input type="tel" className="form-control"
                      value={phone} onChange={e => { setPhone(e.target.value); setError(null); }}
                      placeholder="e.g. 0712345678 or 254712345678"
                      disabled={loading} />
                    <div className="form-text">{t('payment.phoneTip')}</div>
                  </div>
                )}

                {method === 'chapa' && (
                  <div className="alert alert-info py-2 small mb-3">
                    <i className="bi bi-info-circle me-1" />
                    {t('payment.chapaInfo')}
                  </div>
                )}
              </>
            )}
          </div>

          {!chapaUrl && !mpesaSent && (
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={onClose} disabled={loading}>
                {t('common.cancel')}
              </button>
              <button className="btn btn-ercms-primary" onClick={handlePay} disabled={loading}>
                {loading
                  ? <><span className="spinner-border spinner-border-sm me-2" />{t('payment.processing')}</>
                  : method === 'chapa' ? t('payment.payWithChapa') : t('payment.payWithMpesa')}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Submit Contribution form ──────────────────────────────────────────────────
function SubmitContributionForm({ memberships, onSaved }) {
  const { t } = useTranslation();
  const [form, setForm]   = useState({ membership: '', amount: '', period_label: '', notes: '' });
  const [saving, setSaving]   = useState(false);
  const [error, setError]     = useState(null);
  const [success, setSuccess] = useState(null);

  const set = e => setForm(p => ({ ...p, [e.target.name]: e.target.value }));
  const activeMemberships = (memberships || []).filter(m => m.status === 'approved');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true); setError(null); setSuccess(null);
    try {
      const result = await submitContribution({
        membership: Number(form.membership),
        amount: form.amount,
        period_label: form.period_label,
        notes: form.notes,
      });
      setSuccess(`${t('contributions.submitSuccess')} ${result.transaction_reference}`);
      setForm({ membership: form.membership, amount: '', period_label: '', notes: '' });
      onSaved();
    } catch (err) {
      setError(err?.response?.data || t('contributions.submitError'));
    } finally { setSaving(false); }
  };

  if (activeMemberships.length === 0) {
    return (
      <div className="card border-0 shadow-sm">
        <div className="card-body text-center py-5">
          <i className="bi bi-collection text-muted" style={{ fontSize: '2.5rem' }} />
          <p className="text-muted mt-2 mb-0">{t('contributions.noActiveMemberships')}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="card border-0 shadow-sm">
      <div className="card-header bg-white fw-semibold">{t('contributions.submitTab')}</div>
      <div className="card-body">
        {success && (
          <div className="alert alert-success d-flex align-items-center gap-2">
            <i className="bi bi-check-circle-fill" />
            <span>{success}</span>
          </div>
        )}
        <ErrorMessage error={error} onDismiss={() => setError(null)} />
        <form onSubmit={handleSubmit} noValidate>
          <div className="row g-3">
            <div className="col-md-6">
              <label className="form-label fw-semibold">
                {t('contributions.equbGroup')} <span className="text-danger">*</span>
              </label>
              <select name="membership" className="form-select"
                value={form.membership}
                onChange={e => setForm(p => ({ ...p, membership: e.target.value, amount: '' }))}
                disabled={saving} required>
                <option value="">— {t('contributions.selectEqub')} —</option>
                {activeMemberships.map(m => (
                  <option key={m.id} value={m.id}>{m.equb_name}</option>
                ))}
              </select>
            </div>
            <div className="col-md-3">
              <label className="form-label fw-semibold">
                {t('contributions.period')} <span className="text-danger">*</span>
              </label>
              <input name="period_label" type="text" className="form-control"
                value={form.period_label} onChange={set} disabled={saving}
                placeholder="e.g. 2026-10" required />
              <div className="form-text">{t('contributions.periodTip')}</div>
            </div>
            <div className="col-md-3">
              <label className="form-label fw-semibold">
                {t('contributions.amount')} <span className="text-danger">*</span>
              </label>
              <input name="amount" type="number" min="1" step="0.01"
                className="form-control" value={form.amount} onChange={set}
                disabled={saving} required />
            </div>
            <div className="col-12">
              <label className="form-label fw-semibold">{t('contributions.notes')}</label>
              <input name="notes" type="text" className="form-control"
                value={form.notes} onChange={set} disabled={saving}
                placeholder={t('contributions.notesPlaceholder')} />
            </div>
          </div>
          <button type="submit" className="btn btn-ercms-primary mt-4"
            disabled={saving || !form.membership || !form.period_label || !form.amount}>
            {saving
              ? <><span className="spinner-border spinner-border-sm me-2" />{t('contributions.submitting')}</>
              : t('contributions.submitBtn')}
          </button>
        </form>
      </div>
    </div>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────
export default function MyContributionsPage() {
  const { t } = useTranslation();
  const [tab, setTab]           = useState('history');
  const [payTarget, setPayTarget] = useState(null);

  const { data: contributions, isLoading, error, refetch } = useFetch(listContributions, []);
  const { data: memberships } = useFetch(getMyMemberships, []);

  const verified    = (contributions || []).filter(c => c.status === 'verified').length;
  const submitted   = (contributions || []).filter(c => c.status === 'submitted').length;
  const outstanding = (contributions || []).filter(c => c.status === 'outstanding').length;

  // A contribution is payable if it is not yet verified
  const canPay = (c) => c.status !== 'verified' && c.status !== 'rejected';

  return (
    <div>
      <div className="ercms-page-header">
        <h1>{t('contributions.myTitle')}</h1>
        <p className="text-muted mb-0">{t('contributions.mySubtitle')}</p>
      </div>

      {/* Summary row */}
      {contributions && contributions.length > 0 && (
        <div className="row g-3 mb-4">
          {[
            { label: t('common.total'),          value: contributions.length, colour: 'secondary' },
            { label: t('contributions.verified'), value: verified,             colour: 'success'   },
            { label: t('contributions.pending'),  value: submitted,            colour: 'warning'   },
            { label: t('contributions.outstanding'), value: outstanding,       colour: 'danger'    },
          ].map(s => (
            <div className="col-6 col-md-3" key={s.label}>
              <div className={`card border-0 shadow-sm border-start border-4 border-${s.colour}`}>
                <div className="card-body py-2">
                  <div className={`fw-bold fs-4 text-${s.colour}`}>{s.value}</div>
                  <div className="text-muted small">{s.label}</div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Tabs */}
      <ul className="nav nav-tabs mb-3" role="tablist">
        <li className="nav-item">
          <button className={`nav-link ${tab === 'history' ? 'active' : ''}`}
            onClick={() => setTab('history')}>{t('contributions.historyTab')}</button>
        </li>
        <li className="nav-item">
          <button className={`nav-link ${tab === 'submit' ? 'active' : ''}`}
            onClick={() => setTab('submit')}>{t('contributions.submitTab')}</button>
        </li>
      </ul>

      {/* History tab */}
      {tab === 'history' && (
        <>
          {isLoading && <LoadingSpinner message={t('contributions.loading')} />}
          {error && <ErrorMessage error={error} />}
          {!isLoading && !error && (
            (!contributions || contributions.length === 0) ? (
              <div className="card border-0 shadow-sm">
                <div className="card-body text-center py-5">
                  <i className="bi bi-cash-coin text-muted" style={{ fontSize: '2.5rem' }} />
                  <p className="text-muted mt-2 mb-0">{t('contributions.noContributions')}</p>
                  <button className="btn btn-ercms-primary mt-3" onClick={() => setTab('submit')}>
                    {t('contributions.submitFirst')}
                  </button>
                </div>
              </div>
            ) : (
              <div className="card border-0 shadow-sm">
                <div className="table-responsive">
                  <table className="table table-hover align-middle mb-0">
                    <thead className="table-light">
                      <tr>
                        <th>{t('contributions.reference')}</th>
                        <th>{t('equbs.title')}</th>
                        <th>{t('contributions.period')}</th>
                        <th>{t('contributions.amount')}</th>
                        <th>{t('common.status')}</th>
                        <th>{t('contributions.submittedDate')}</th>
                        <th>{t('contributions.note')}</th>
                        <th>{t('payment.action')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {contributions.map(c => (
                        <tr key={c.id}>
                          <td className="font-monospace small text-muted">{c.transaction_reference}</td>
                          <td className="fw-semibold">{c.equb_name}</td>
                          <td>{c.period_label}</td>
                          <td>{Number(c.amount).toLocaleString()}</td>
                          <td><StatusBadge status={c.status} /></td>
                          <td className="text-muted small">{new Date(c.created_at).toLocaleDateString()}</td>
                          <td className="text-muted small">{c.verification_note || '—'}</td>
                          <td>
                            {canPay(c) && (
                              <button className="btn btn-sm btn-ercms-primary"
                                onClick={() => setPayTarget(c)}>
                                <i className="bi bi-credit-card me-1" />
                                {t('payment.pay')}
                              </button>
                            )}
                            {c.status === 'verified' && (
                              <span className="text-success small">
                                <i className="bi bi-check-circle-fill me-1" />{t('payment.paid')}
                              </span>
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
        </>
      )}

      {/* Submit tab */}
      {tab === 'submit' && (
        <SubmitContributionForm memberships={memberships} onSaved={() => { refetch(); setTab('history'); }} />
      )}

      {/* Payment modal */}
      {payTarget && (
        <PaymentModal
          contribution={payTarget}
          onClose={() => setPayTarget(null)}
          onPaid={() => { refetch(); setPayTarget(null); }}
        />
      )}
    </div>
  );
}
