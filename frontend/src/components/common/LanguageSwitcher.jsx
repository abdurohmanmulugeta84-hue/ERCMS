import React from 'react';
import { useTranslation } from 'react-i18next';

export default function LanguageSwitcher({ compact = false }) {
  const { i18n } = useTranslation();
  const current = i18n.language?.startsWith('am') ? 'am' : 'en';

  const toggle = () => i18n.changeLanguage(current === 'en' ? 'am' : 'en');

  if (compact) {
    return (
      <button
        className="theme-toggle-btn"
        onClick={toggle}
        title={current === 'en' ? 'Switch to Amharic' : 'Switch to English'}
        aria-label="Switch language"
        style={{ fontWeight: 700, fontSize: '0.8rem', letterSpacing: '0.03em' }}
      >
        {current === 'en' ? 'አማ' : 'EN'}
      </button>
    );
  }

  return (
    <select
      className="form-select form-select-sm"
      style={{ width: 'auto', fontSize: '0.8rem' }}
      value={current}
      onChange={e => i18n.changeLanguage(e.target.value)}
      aria-label="Select language"
    >
      <option value="en">English</option>
      <option value="am">አማርኛ</option>
    </select>
  );
}
