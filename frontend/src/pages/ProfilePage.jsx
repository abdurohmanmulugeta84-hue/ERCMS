import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../hooks/useAuth';
import { updateProfile, changePassword } from '../api/authApi';
import ErrorMessage from '../components/common/ErrorMessage';

export default function ProfilePage() {
  const { user, refreshUser } = useAuth();
  const { t } = useTranslation();

  const [profileForm, setProfileForm]       = useState({ first_name: user?.first_name ?? '', last_name: user?.last_name ?? '', phone: user?.phone ?? '' });
  const [profileSaving, setProfileSaving]   = useState(false);
  const [profileError,  setProfileError]    = useState(null);
  const [profileSuccess, setProfileSuccess] = useState(false);
  const [pwForm, setPwForm]   = useState({ old_password: '', new_password: '', new_password_confirm: '' });
  const [pwSaving, setPwSaving]   = useState(false);
  const [pwError, setPwError]     = useState(null);
  const [pwSuccess, setPwSuccess] = useState(false);

  const handleProfileSubmit = async (e) => {
    e.preventDefault(); setProfileSaving(true); setProfileError(null);
    try { await updateProfile(profileForm); await refreshUser(); setProfileSuccess(true); }
    catch (err) { setProfileError(err?.response?.data ?? t('common.error')); }
    finally { setProfileSaving(false); }
  };

  const handlePwSubmit = async (e) => {
    e.preventDefault();
    if (pwForm.new_password !== pwForm.new_password_confirm) { setPwError(t('auth.passwordsNoMatch')); return; }
    setPwSaving(true); setPwError(null);
    try { await changePassword(pwForm); setPwSuccess(true); setPwForm({ old_password: '', new_password: '', new_password_confirm: '' }); }
    catch (err) { setPwError(err?.response?.data ?? t('common.error')); }
    finally { setPwSaving(false); }
  };

  const set = (setter) => (e) => setter(p => ({ ...p, [e.target.name]: e.target.value }));

  return (
    <div>
      <div className="ercms-page-header">
        <h1>{t('profile.title')}</h1>
        <p className="text-muted mb-0">{t('profile.subtitle')}</p>
      </div>
      <div className="row g-4">
        <div className="col-12 col-lg-6">
          <div className="card border-0 shadow-sm h-100">
            <div className="card-header bg-white fw-semibold">
              <i className="bi bi-person me-2" />{t('profile.personalInfo')}
            </div>
            <div className="card-body">
              <div className="mb-3"><label className="form-label text-muted small">{t('auth.username')}</label><input className="form-control bg-light" value={user?.username ?? ''} readOnly /></div>
              <div className="mb-3"><label className="form-label text-muted small">{t('auth.email')}</label><input className="form-control bg-light" value={user?.email ?? ''} readOnly /></div>
              <div className="mb-3"><label className="form-label text-muted small">{t('auth.role')}</label><input className="form-control bg-light" value={t(`roles.${user?.role}`, user?.role ?? '')} readOnly /></div>
              <hr />
              <ErrorMessage error={profileError} onDismiss={() => setProfileError(null)} />
              {profileSuccess && <div className="alert alert-success py-2">{t('profile.updateSuccess')}</div>}
              <form onSubmit={handleProfileSubmit}>
                <div className="row g-3 mb-3">
                  <div className="col-6"><label className="form-label fw-semibold">{t('auth.firstName')}</label><input name="first_name" type="text" className="form-control" value={profileForm.first_name} onChange={set(setProfileForm)} disabled={profileSaving} required /></div>
                  <div className="col-6"><label className="form-label fw-semibold">{t('auth.lastName')}</label><input name="last_name" type="text" className="form-control" value={profileForm.last_name} onChange={set(setProfileForm)} disabled={profileSaving} required /></div>
                </div>
                <div className="mb-3"><label className="form-label fw-semibold">{t('auth.phone')}</label><input name="phone" type="tel" className="form-control" value={profileForm.phone} onChange={set(setProfileForm)} disabled={profileSaving} /></div>
                <button type="submit" className="btn btn-ercms-primary" disabled={profileSaving}>
                  {profileSaving ? <><span className="spinner-border spinner-border-sm me-2" />{t('common.saving', 'Saving…')}</> : t('profile.saveChanges')}
                </button>
              </form>
            </div>
          </div>
        </div>

        <div className="col-12 col-lg-6">
          <div className="card border-0 shadow-sm h-100">
            <div className="card-header bg-white fw-semibold">
              <i className="bi bi-lock me-2" />{t('profile.changePassword')}
            </div>
            <div className="card-body">
              <ErrorMessage error={pwError} onDismiss={() => setPwError(null)} />
              {pwSuccess && <div className="alert alert-success py-2">{t('profile.passwordSuccess')}</div>}
              <form onSubmit={handlePwSubmit}>
                <div className="mb-3"><label className="form-label fw-semibold">{t('profile.currentPassword')}</label><input name="old_password" type="password" className="form-control" value={pwForm.old_password} onChange={set(setPwForm)} disabled={pwSaving} required autoComplete="current-password" /></div>
                <div className="mb-3"><label className="form-label fw-semibold">{t('profile.newPassword')}</label><input name="new_password" type="password" className="form-control" value={pwForm.new_password} onChange={set(setPwForm)} disabled={pwSaving} required autoComplete="new-password" /></div>
                <div className="mb-4"><label className="form-label fw-semibold">{t('profile.confirmNewPassword')}</label><input name="new_password_confirm" type="password" className="form-control" value={pwForm.new_password_confirm} onChange={set(setPwForm)} disabled={pwSaving} required autoComplete="new-password" /></div>
                <button type="submit" className="btn btn-outline-danger" disabled={pwSaving}>
                  {pwSaving ? <><span className="spinner-border spinner-border-sm me-2" />{t('profile.changing')}</> : t('profile.changeBtn')}
                </button>
              </form>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
