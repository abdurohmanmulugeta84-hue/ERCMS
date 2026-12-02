/**
 * ResetPasswordPage — visited when the user clicks the link in the
 * password-reset email: /reset-password?token=<uuid>
 *
 * Validates the token and lets the user choose a new password.
 * On success, redirects to / (HomePage with login modal suggestion).
 */
import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { resetPassword } from '../../api/authApi';
import { useTheme } from '../../hooks/useTheme';
import { useSiteSettings } from '../../hooks/useSiteSettings';
import LogoDisplay from '../../components/common/LogoDisplay';
import daymodepic from '../../imgs/daymodepic.jpg';
import nightmodepic from '../../imgs/nightmodepic.jpg';
import '../../styles/homepage.css';

export default function ResetPasswordPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { theme } = useTheme();
  const { settings } = useSiteSettings();
  const isLight = theme === 'light';

  const token = searchParams.get('token') || '';

  const [form, setForm] = useState({ new_password: '', new_password_confirm: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading]   = useState(false);
  const [error, setError]       = useState(null);
  const [success, setSuccess]   = useState(false);

  // If no token in URL, show error immediately
  const missingToken = !token;

  const set = (e) => {
    setForm(p => ({ ...p, [e.target.name]: e.target.value }));
    setError(null);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (form.new_password !== form.new_password_confirm) {
      setError(t('auth.passwordsNoMatch'));
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await resetPassword({ token, ...form });
      setSuccess(true);
    } catch (err) {
      const data = err?.response?.data;
      if (data?.detail) {
        setError(data.detail);
      } else if (data?.new_password) {
        setError(Array.isArray(data.new_password) ? data.new_password.join(' ') : data.new_password);
      } else {
        setError(t('auth.resetError'));
      }
    } finally {
      setLoading(false);
    }
  };

  const bgStyle = {
    background: isLight
      ? `linear-gradient(rgba(0,0,0,0.30), rgba(0,0,0,0.30)), url(${daymodepic}) center/cover no-repeat fixed`
      : `linear-gradient(rgba(0,0,0,0.30), rgba(0,0,0,0.30)), url(${nightmodepic}) center/cover no-repeat fixed`,
    minHeight: '100vh',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '2rem 1rem',
  };

  return (
    <div className={`hp-wrapper ${isLight ? 'hp-light' : 'hp-dark'}`} style={bgStyle}>
      {/* Minimal navbar */}
      <nav className="hp-navbar scrolled" style={{ position: 'fixed', top: 0, left: 0, right: 0,
        ...(isLight ? { background: 'rgba(255,255,255,0.80)', backdropFilter: 'blur(14px)' } : {}) }}>
        <a className="hp-nav-brand" href="/" onClick={e => { e.preventDefault(); navigate('/'); }}>
          <span className="brand-icon"><LogoDisplay settings={settings} size={22} /></span>
          {settings?.site_name || 'ERCMS'}
        </a>
      </nav>

      <div className="hp-modal-card" style={{ marginTop: '4rem', maxWidth: 440, width: '100%' }}>
        {missingToken ? (
          <>
            <div className="text-center mb-3">
              <i className="bi bi-exclamation-triangle-fill" style={{ fontSize: '3rem', color: '#dc3545' }} />
            </div>
            <h2 className="hp-modal-title">{t('auth.invalidLink')}</h2>
            <p className="hp-modal-sub">{t('auth.invalidLinkSub')}</p>
            <button className="hp-btn-primary w-100 mt-2" onClick={() => navigate('/')}>
              {t('auth.backToHome')}
            </button>
          </>
        ) : success ? (
          <>
            <div className="text-center mb-3">
              <i className="bi bi-check-circle-fill" style={{ fontSize: '3rem', color: '#2d9e60' }} />
            </div>
            <h2 className="hp-modal-title">{t('auth.passwordResetDone')}</h2>
            <p className="hp-modal-sub">{t('auth.passwordResetDoneSub')}</p>
            <button className="hp-btn-primary w-100 mt-2" onClick={() => navigate('/')}>
              {t('auth.goToLogin')}
            </button>
          </>
        ) : (
          <>
            <h2 className="hp-modal-title">{t('auth.resetYourPassword')}</h2>
            <p className="hp-modal-sub">{t('auth.resetYourPasswordSub')}</p>
            {error && <div className="hp-error-box">{error}</div>}
            <form onSubmit={handleSubmit} noValidate>
              <div className="hp-field">
                <label htmlFor="rp_new_password">{t('auth.newPassword')}</label>
                <div className="input-group">
                  <input
                    id="rp_new_password"
                    name="new_password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    autoFocus
                    value={form.new_password}
                    onChange={set}
                    placeholder={t('auth.newPasswordPlaceholder')}
                    disabled={loading}
                    required
                  />
                  <button type="button" className="btn btn-outline-secondary"
                    onClick={() => setShowPassword(s => !s)} tabIndex={-1}
                    style={{ borderColor: 'rgba(255,255,255,0.18)' }}
                    aria-label={showPassword ? 'Hide' : 'Show'}>
                    <i className={`bi ${showPassword ? 'bi-eye-slash' : 'bi-eye'}`} />
                  </button>
                </div>
              </div>
              <div className="hp-field">
                <label htmlFor="rp_confirm">{t('auth.confirmNewPassword')}</label>
                <input
                  id="rp_confirm"
                  name="new_password_confirm"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={form.new_password_confirm}
                  onChange={set}
                  placeholder={t('auth.confirmPasswordPlaceholder')}
                  disabled={loading}
                  required
                />
              </div>
              <button type="submit" className="hp-btn-primary w-100 mt-2"
                disabled={loading || !form.new_password || !form.new_password_confirm}
                style={{ padding: '0.7rem', fontSize: '0.95rem' }}>
                {loading
                  ? <><span className="spinner-border spinner-border-sm me-2" />{t('auth.resetting')}</>
                  : t('auth.resetPassword')}
              </button>
            </form>
            <p className="hp-switch-link">
              <a onClick={() => navigate('/')}>{t('auth.backToLogin')}</a>
            </p>
          </>
        )}
      </div>
    </div>
  );
}
