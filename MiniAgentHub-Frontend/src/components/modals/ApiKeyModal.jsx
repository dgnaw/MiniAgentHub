import React, { useState, useEffect } from 'react';
import { X, Settings, Eye, EyeOff, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import axiosClient from '../../services/axiosClient';

const PROVIDER_META = {
  groq: {
    field: 'groq_api_key',
    hasFlag: 'has_groq_key',
    titleKey: 'providers.groqKeyTitle',
    descKey: 'providers.groqKeyDesc',
    labelKey: 'providers.groqKeyLabel',
    placeholder: 'gsk_...',
    accentBg: 'bg-blue-50 dark:bg-blue-500/10 text-blue-600 dark:text-blue-400',
    btnBg: 'bg-[#3b82f6] hover:bg-[#2563eb]'
  },
  gemini: {
    field: 'gemini_api_key',
    hasFlag: 'has_gemini_key',
    titleKey: 'providers.geminiKeyTitle',
    descKey: 'providers.geminiKeyDesc',
    labelKey: 'providers.geminiKeyLabel',
    placeholder: 'AIza...',
    accentBg: 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
    btnBg: 'bg-[#10b981] hover:bg-[#059669]'
  },
  openrouter: {
    field: 'openrouter_api_key',
    hasFlag: 'has_openrouter_key',
    titleKey: 'providers.openrouterKeyTitle',
    descKey: 'providers.openrouterKeyDesc',
    labelKey: 'providers.openrouterKeyLabel',
    placeholder: 'sk-or-v1-...',
    accentBg: 'bg-purple-50 dark:bg-purple-500/10 text-purple-600 dark:text-purple-400',
    btnBg: 'bg-purple-600 hover:bg-purple-700'
  }
};

const MASK = '••••••••••••••••••••••••••••';

const ApiKeyModal = ({ isOpen, type = 'groq', user, onClose, onSuccess }) => {
  const { t } = useTranslation();
  const meta = PROVIDER_META[type] || PROVIDER_META.groq;

  const [tempApiKey, setTempApiKey] = useState('');
  const [hadExistingKey, setHadExistingKey] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (!isOpen || !user?.id) return;
    let active = true;
    setTempApiKey('');
    setHadExistingKey(false);
    setShowKey(false);

    axiosClient.get(`/users/${user.id}`)
      .then((res) => {
        if (!active) return;
        const userData = res.user || res.data?.user || {};
        const hasKey = Boolean(userData[meta.hasFlag] || userData[meta.field]);
        setHadExistingKey(hasKey);
        setTempApiKey(hasKey ? MASK : '');
      })
      .catch(err => {
        console.error('Error loading user info:', err);
      });

    return () => { active = false; };
  }, [isOpen, type, user?.id, meta.field, meta.hasFlag]);

  if (!isOpen) return null;

  const saveApiKeyConfig = async (forceClear = false) => {
    if (!user?.id) return;
    setIsLoading(true);
    try {
      const val = forceClear ? '' : tempApiKey.trim();
      if (!forceClear && val === MASK) {
        onSuccess();
        onClose();
        return;
      }

      const payload = { [meta.field]: val || null };
      await axiosClient.put(`/users/${user.id}`, payload);
      toast.success(forceClear ? t('dashboard.clearConfig') : t('providers.saveSuccess'));
      onSuccess();
      onClose();
    } catch (error) {
      toast.error(error.response?.data?.message || error.message || t('providers.saveError'));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[110] bg-black/60 backdrop-blur-md flex items-center justify-center p-4">
      <div className="bg-white dark:bg-[#1e1f23] border border-gray-200 dark:border-[#333] w-full max-w-md rounded-2xl shadow-2xl p-6 relative animate-in zoom-in-95 duration-200">
        <button
          onClick={onClose}
          disabled={isLoading}
          className="absolute top-4 right-4 bg-gray-100 hover:bg-gray-200 dark:bg-white/5 dark:hover:bg-white/10 text-gray-500 dark:text-gray-400 rounded-full p-2 transition-colors disabled:opacity-50"
        >
          <X size={16} />
        </button>

        <div className="flex items-center gap-3 mb-4">
          <div className={`p-3 rounded-xl ${meta.accentBg}`}>
            <Settings size={20} />
          </div>
          <h3 className="text-lg font-bold text-gray-900 dark:text-white">
            {t(meta.titleKey)}
          </h3>
        </div>

        <p className="text-sm text-gray-600 dark:text-gray-400 mb-5 leading-relaxed">
          {t(meta.descKey)}
        </p>

        <div className="space-y-4 mb-6">
          <div>
            <label className="block text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-2">
              {t(meta.labelKey)} <span className="text-red-500">*</span>
            </label>
            <div className="relative">
              <input
                type={showKey && tempApiKey !== MASK ? 'text' : 'password'}
                value={tempApiKey}
                onChange={(e) => setTempApiKey(e.target.value)}
                onFocus={() => { if (tempApiKey === MASK) setTempApiKey(''); }}
                placeholder={meta.placeholder}
                disabled={isLoading}
                className="w-full px-4 py-3 pr-11 bg-gray-50 dark:bg-[#131417] border border-gray-200 dark:border-[#333] rounded-xl text-sm outline-none focus:border-blue-500 transition-colors text-gray-900 dark:text-white placeholder-gray-400"
              />
              {tempApiKey && tempApiKey !== MASK && (
                <button
                  type="button"
                  onClick={() => setShowKey((prev) => !prev)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-white transition-colors"
                >
                  {showKey ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="flex gap-2 justify-between items-center">
          <div>
            {hadExistingKey && (
              <button
                type="button"
                onClick={() => saveApiKeyConfig(true)}
                disabled={isLoading}
                className="inline-flex items-center gap-1.5 px-3 py-2.5 text-sm font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 rounded-xl transition-colors disabled:opacity-50"
              >
                <Trash2 size={14} />
                {t('dashboard.clearConfig')}
              </button>
            )}
          </div>
          <div className="flex gap-2 items-center">
            <button
              onClick={onClose}
              disabled={isLoading}
              className="px-4 py-2.5 text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-[#26272b] rounded-xl transition-colors disabled:opacity-50"
            >
              {t('dashboard.cancel')}
            </button>
            <button
              onClick={() => saveApiKeyConfig(false)}
              disabled={isLoading || (!tempApiKey.trim() && !hadExistingKey) || tempApiKey === MASK}
              className={`px-5 py-2.5 text-sm font-medium text-white rounded-xl shadow-md transition-all active:scale-95 disabled:opacity-50 ${meta.btnBg}`}
            >
              {t('dashboard.saveConfig')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ApiKeyModal;
