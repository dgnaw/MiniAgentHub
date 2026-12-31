import React, { useState, useEffect } from 'react';
import { X, ShieldCheck, Copy, Check, Loader2, KeyRound, Eye, EyeOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import axiosClient from '../../services/axiosClient';

const TwoFactorModal = ({ isOpen, onClose, mode = 'enable', onSuccess }) => {
  const { t } = useTranslation();
  const [qrCodeUrl, setQrCodeUrl] = useState('');
  const [manualKey, setManualKey] = useState('');
  const [otp, setOtp] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoadingSetup, setIsLoadingSetup] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setOtp('');
    setPassword('');
    setShowPassword(false);
    setQrCodeUrl('');
    setManualKey('');
    setError('');
    setCopied(false);

    if (mode === 'enable') {
      const initSetup = async () => {
        setIsLoadingSetup(true);
        try {
          const data = await axiosClient.post('/auth/2fa/setup');
          setQrCodeUrl(data.qrCodeUrl || '');
          setManualKey(data.manualKey || '');
        } catch (err) {
          setError(err.response?.data?.message || t('twoFactor.setupError'));
        } finally {
          setIsLoadingSetup(false);
        }
      };
      initSetup();
    }
  }, [isOpen, mode, t]);

  if (!isOpen) return null;

  const handleCopyKey = async () => {
    if (!manualKey) return;
    try {
      await navigator.clipboard.writeText(manualKey);
      setCopied(true);
      toast.success(t('twoFactor.keyCopied'));
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Không thể sao chép tự động. Vui lòng bôi đen và copy thủ công.');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const cleanOtp = otp.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(cleanOtp)) {
      setError(t('twoFactor.otpInvalidFormat'));
      return;
    }

    if (mode === 'disable' && !password) {
      setError(t('twoFactor.passwordRequired'));
      return;
    }

    setIsSubmitting(true);
    try {
      if (mode === 'enable') {
        await axiosClient.post('/auth/2fa/verify', { token: cleanOtp });
        toast.success(t('twoFactor.enableSuccess'));
        onSuccess?.(true);
        onClose();
      } else {
        await axiosClient.post('/auth/2fa/disable', { password, token: cleanOtp });
        toast.success(t('twoFactor.disableSuccess'));
        onSuccess?.(false);
        onClose();
      }
    } catch (err) {
      setError(err.response?.data?.message || (mode === 'enable' ? t('twoFactor.verifyError') : t('twoFactor.disableError')));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div className="bg-white dark:bg-[#1a1b20] w-full max-w-md rounded-2xl border border-gray-200 dark:border-[#26272b] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-[#26272b]">
          <div className="flex items-center gap-2.5">
            <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${mode === 'enable' ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400' : 'bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-400'}`}>
              <ShieldCheck size={18} />
            </div>
            <h3 className="text-base font-bold text-gray-900 dark:text-white">
              {mode === 'enable' ? t('twoFactor.enableTitle') : t('twoFactor.disableTitle')}
            </h3>
          </div>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 transition-colors"
          >
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {mode === 'enable' ? (
            <>
              <p className="text-xs text-gray-600 dark:text-gray-400 leading-relaxed">
                {t('twoFactor.setupInstructions')}
              </p>

              {isLoadingSetup ? (
                <div className="flex flex-col items-center justify-center py-8 gap-2 text-gray-500">
                  <Loader2 size={24} className="animate-spin text-blue-500" />
                  <span className="text-xs">{t('twoFactor.generatingQr')}</span>
                </div>
              ) : qrCodeUrl ? (
                <div className="flex flex-col items-center gap-3">
                  <div className="p-3 bg-white rounded-xl border border-gray-200 shadow-sm">
                    <img src={qrCodeUrl} alt="2FA QR Code" className="w-44 h-44" />
                  </div>

                  <div className="w-full">
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-gray-500 mb-1">
                      {t('twoFactor.manualKeyLabel')}
                    </label>
                    <div className="flex items-center gap-2 bg-gray-50 dark:bg-[#131417] border border-gray-200 dark:border-[#26272b] rounded-lg px-3 py-2">
                      <code className="text-xs font-mono text-gray-800 dark:text-gray-200 flex-1 break-all select-all">
                        {manualKey}
                      </code>
                      <button
                        type="button"
                        onClick={handleCopyKey}
                        className="text-gray-400 hover:text-blue-500 transition-colors shrink-0"
                        title={t('twoFactor.copyKey')}
                      >
                        {copied ? <Check size={15} className="text-emerald-500" /> : <Copy size={15} />}
                      </button>
                    </div>
                  </div>
                </div>
              ) : null}
            </>
          ) : (
            <>
              <p className="text-xs text-gray-600 dark:text-gray-400 leading-relaxed">
                {t('twoFactor.disableInstructions')}
              </p>

              <div>
                <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1.5">
                  {t('twoFactor.currentPasswordLabel')} <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => { setPassword(e.target.value); setError(''); }}
                    placeholder="••••••••"
                    className="w-full bg-gray-50 dark:bg-[#131417] border border-gray-300 dark:border-[#26272b] focus:border-blue-500 rounded-lg px-3.5 py-2.5 text-sm text-gray-900 dark:text-white focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-white"
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>
            </>
          )}

          <div>
            <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1.5">
              {t('twoFactor.otpLabel')} <span className="text-red-500">*</span>
            </label>
            <div className="relative">
              <KeyRound size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={otp}
                onChange={(e) => {
                  const val = e.target.value.replace(/\D/g, '').slice(0, 6);
                  setOtp(val);
                  setError('');
                }}
                placeholder="000000"
                className="w-full bg-gray-50 dark:bg-[#131417] border border-gray-300 dark:border-[#26272b] focus:border-blue-500 rounded-lg pl-10 pr-4 py-2.5 text-base font-mono tracking-[0.3em] text-gray-900 dark:text-white focus:outline-none"
                autoFocus={mode === 'enable'}
              />
            </div>
          </div>

          {error && (
            <p className="text-xs text-red-500 dark:text-red-400 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-xs font-semibold text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-[#26272b] transition-colors"
            >
              {t('twoFactor.cancel')}
            </button>
            <button
              type="submit"
              disabled={isSubmitting || (mode === 'enable' && isLoadingSetup)}
              className={`px-5 py-2 rounded-lg text-xs font-semibold text-white transition-colors disabled:opacity-50 flex items-center gap-2 ${
                mode === 'enable'
                  ? 'bg-emerald-600 hover:bg-emerald-700'
                  : 'bg-red-600 hover:bg-red-700'
              }`}
            >
              {isSubmitting && <Loader2 size={14} className="animate-spin" />}
              {mode === 'enable' ? t('twoFactor.verifyAndEnableBtn') : t('twoFactor.confirmDisableBtn')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default TwoFactorModal;
