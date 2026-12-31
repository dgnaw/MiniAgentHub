import React, { useState, useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import Sidebar from '../components/layout/Sidebar';
import axiosClient from '../services/axiosClient';
import toast from 'react-hot-toast';
import { ShieldCheck, Search, RefreshCw, ChevronLeft, ChevronRight, Loader2, CheckCircle2, XCircle } from 'lucide-react';

const ACTIONS = [
  '',
  'LOGIN_SUCCESS',
  'LOGIN_FAILED',
  'ACCOUNT_LOCKED',
  'LOGOUT',
  'CHANGE_PASSWORD',
  'TWO_FACTOR_ENABLED',
  'TWO_FACTOR_DISABLED',
  'USER_CREATE',
  'USER_UPDATE',
  'USER_DELETE',
  'GROUP_CREATE',
  'GROUP_UPDATE',
  'GROUP_DELETE',
  'DOCSTORE_CREATE',
  'DOCSTORE_UPDATE',
  'DOCSTORE_UPSERT',
  'DOCSTORE_DELETE',
  'GROUP_STORE_BIND'
];

const AuditLogsPage = () => {
  const { t } = useTranslation();
  const [logs, setLogs] = useState([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [email, setEmail] = useState('');
  const [appliedEmail, setAppliedEmail] = useState('');
  const [action, setAction] = useState('');
  const [status, setStatus] = useState('');
  const [isLoading, setIsLoading] = useState(true);

  const fetchLogs = useCallback(async (targetPage = page) => {
    setIsLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(targetPage),
        limit: '25'
      });
      if (appliedEmail.trim()) params.set('email', appliedEmail.trim());
      if (action) params.set('action', action);
      if (status) params.set('status', status);

      const res = await axiosClient.get(`/audit-logs?${params.toString()}`);
      setLogs(res.data || []);
      setTotalPages(res.pagination?.totalPages || 1);
      setTotal(res.pagination?.total || 0);
    } catch (err) {
      toast.error(err.response?.data?.message || err.message || t('auditLogs.loadError'));
    } finally {
      setIsLoading(false);
    }
  }, [page, appliedEmail, action, status, t]);

  useEffect(() => {
    fetchLogs(page);
  }, [fetchLogs, page]);

  const handleFilterSubmit = (e) => {
    e.preventDefault();
    setAppliedEmail(email);
    if (page !== 1) {
      setPage(1);
    }
  };

  return (
    <div className="flex h-[100dvh] bg-gray-50 dark:bg-[#131417] text-gray-900 dark:text-white overflow-hidden">
      <Sidebar />

      <main className="flex-1 overflow-y-auto p-6 pt-20 lg:p-8">
        <div className="max-w-6xl mx-auto space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold flex items-center gap-2.5">
                <ShieldCheck className="text-blue-500" size={26} />
                {t('auditLogs.title')}
              </h1>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                {t('auditLogs.subtitle')}
              </p>
            </div>
            <button
              onClick={() => fetchLogs(page)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white dark:bg-[#1e1f23] border border-gray-200 dark:border-[#333] hover:bg-gray-100 dark:hover:bg-[#2a2b30] text-sm font-medium shrink-0"
            >
              <RefreshCw size={15} />
              {t('auditLogs.refresh')}
            </button>
          </div>

          <form onSubmit={handleFilterSubmit} className="grid grid-cols-1 md:grid-cols-4 gap-3 bg-white dark:bg-[#1e1f23] border border-gray-200 dark:border-[#2e2f36] p-4 rounded-2xl">
            <div className="relative">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={t('auditLogs.searchEmail')}
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-gray-50 dark:bg-[#131417] border border-gray-200 dark:border-[#333] text-sm outline-none focus:border-blue-500"
              />
            </div>

            <select
              value={action}
              onChange={(e) => { setAction(e.target.value); setPage(1); }}
              className="px-3 py-2 rounded-xl bg-gray-50 dark:bg-[#131417] border border-gray-200 dark:border-[#333] text-sm outline-none focus:border-blue-500"
            >
              <option value="">{t('auditLogs.allActions')}</option>
              {ACTIONS.filter(Boolean).map((a) => (
                <option key={a} value={a}>{t(`auditLogs.actions.${a}`, { defaultValue: a })}</option>
              ))}
            </select>

            <select
              value={status}
              onChange={(e) => { setStatus(e.target.value); setPage(1); }}
              className="px-3 py-2 rounded-xl bg-gray-50 dark:bg-[#131417] border border-gray-200 dark:border-[#333] text-sm outline-none focus:border-blue-500"
            >
              <option value="">{t('auditLogs.allStatuses')}</option>
              <option value="SUCCESS">{t('auditLogs.statuses.SUCCESS')}</option>
              <option value="FAILED">{t('auditLogs.statuses.FAILED')}</option>
            </select>

            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold"
            >
              {t('auditLogs.filterBtn')}
            </button>
          </form>

          <div className="bg-white dark:bg-[#1e1f23] border border-gray-200 dark:border-[#2e2f36] rounded-2xl overflow-hidden">
            {isLoading ? (
              <div className="py-20 flex justify-center text-gray-400">
                <Loader2 size={28} className="animate-spin" />
              </div>
            ) : logs.length === 0 ? (
              <div className="py-16 text-center text-sm text-gray-500">
                {t('auditLogs.empty')}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-gray-50 dark:bg-[#17181c] uppercase text-gray-500 dark:text-gray-400">
                    <tr>
                      <th className="px-4 py-3">{t('auditLogs.colTime')}</th>
                      <th className="px-4 py-3">{t('auditLogs.colUser')}</th>
                      <th className="px-4 py-3">{t('auditLogs.colAction')}</th>
                      <th className="px-4 py-3">{t('auditLogs.colStatus')}</th>
                      <th className="px-4 py-3">{t('auditLogs.colIp')}</th>
                      <th className="px-4 py-3">{t('auditLogs.colDetails')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-[#2a2b32]">
                    {logs.map((log) => (
                      <tr key={log.id} className="hover:bg-gray-50/70 dark:hover:bg-[#23242a]">
                        <td className="px-4 py-3 whitespace-nowrap text-gray-500">
                          {new Date(log.created_at).toLocaleString()}
                        </td>
                        <td className="px-4 py-3 font-medium text-gray-900 dark:text-white">
                          {log.user_email || '—'}
                        </td>
                        <td className="px-4 py-3">
                          <span className="px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-500/10 text-blue-700 dark:text-blue-400 font-semibold">
                            {t(`auditLogs.actions.${log.action}`, { defaultValue: log.action })}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          {log.status === 'SUCCESS' ? (
                            <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                              <CheckCircle2 size={13} /> {t('auditLogs.statuses.SUCCESS')}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-red-500 font-semibold">
                              <XCircle size={13} /> {t('auditLogs.statuses.FAILED')}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono text-gray-500">
                          {log.ip_address || '—'}
                        </td>
                        <td className="px-4 py-3 text-gray-500 max-w-xs truncate" title={log.details ? JSON.stringify(log.details) : ''}>
                          {log.details ? JSON.stringify(log.details) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="px-4 py-3 border-t border-gray-100 dark:border-[#2a2b32] flex items-center justify-between text-xs text-gray-500">
              <span>{t('auditLogs.totalCount', { count: total })}</span>
              {totalPages > 1 && (
                <div className="flex items-center gap-2">
                  <button
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="p-1.5 rounded-lg border border-gray-200 dark:border-[#333] disabled:opacity-40"
                  >
                    <ChevronLeft size={14} />
                  </button>
                  <span>{page} / {totalPages}</span>
                  <button
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="p-1.5 rounded-lg border border-gray-200 dark:border-[#333] disabled:opacity-40"
                  >
                    <ChevronRight size={14} />
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};

export default AuditLogsPage;
