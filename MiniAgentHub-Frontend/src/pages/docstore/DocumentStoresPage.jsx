import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Sidebar from '../../components/layout/Sidebar';
import StatusBadge from '../../components/docstore/StatusBadge';
import axiosClient from '../../services/axiosClient';
import useAuthStore from '../../store/authStore';
import toast from 'react-hot-toast';
import { Database, Plus, Search, FileText, Layers, Type, Building2, X, Loader2 } from 'lucide-react';

const formatNumber = (n = 0) => Number(n || 0).toLocaleString();

const DocumentStoresPage = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const permissions = useAuthStore((s) => s.permissions) || [];
  const isAdmin = user?.role === 'Admin';
  const canCreate = isAdmin || permissions.includes('DOCSTORE_CREATE');

  const [stores, setStores] = useState([]);
  const [search, setSearch] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const fetchStores = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await axiosClient.get('/document-stores');
      setStores(res.data || []);
    } catch (err) {
      toast.error(err.response?.data?.message || err.message || t('docstore.loadError'));
    } finally {
      setIsLoading(false);
    }
  }, [t]);

  useEffect(() => {
    fetchStores();
  }, [fetchStores]);

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setIsSubmitting(true);
    try {
      const res = await axiosClient.post('/document-stores', {
        name: newName.trim(),
        description: newDesc.trim()
      });
      toast.success(t('docstore.createSuccess'));
      setShowCreateModal(false);
      setNewName('');
      setNewDesc('');
      const createdId = res.data?.id;
      if (createdId) {
        navigate(`/document-stores/${createdId}`);
      } else {
        fetchStores();
      }
    } catch (err) {
      toast.error(err.response?.data?.message || err.message || t('docstore.createError'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const filtered = stores.filter((s) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      s.name?.toLowerCase().includes(q) ||
      s.description?.toLowerCase().includes(q)
    );
  });

  return (
    <div className="flex h-screen bg-gray-50 dark:bg-[#131417] text-gray-900 dark:text-white overflow-hidden">
      <Sidebar />

      <main className="flex-1 overflow-y-auto p-6 pt-20 lg:p-8">
        <div className="max-w-6xl mx-auto space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold flex items-center gap-2.5">
                <Database className="text-emerald-500" size={26} />
                {t('docstore.pageTitle')}
              </h1>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                {t('docstore.pageSubtitle')}
              </p>
            </div>

            {canCreate && (
              <button
                onClick={() => setShowCreateModal(true)}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold shadow-sm transition-colors shrink-0"
              >
                <Plus size={18} />
                {t('docstore.addStore')}
              </button>
            )}
          </div>

          <div className="relative max-w-md">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('docstore.searchPlaceholder')}
              className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white dark:bg-[#1e1f23] border border-gray-200 dark:border-[#333] text-sm outline-none focus:border-emerald-500"
            />
          </div>

          {isLoading ? (
            <div className="py-20 flex justify-center text-gray-400">
              <Loader2 size={28} className="animate-spin" />
            </div>
          ) : filtered.length === 0 ? (
            <div className="py-16 text-center bg-white dark:bg-[#1e1f23] rounded-2xl border border-dashed border-gray-300 dark:border-[#333]">
              <Database size={40} className="mx-auto text-gray-400 mb-3" />
              <h3 className="text-base font-semibold text-gray-800 dark:text-gray-200">
                {t('docstore.emptyTitle')}
              </h3>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                {t('docstore.emptyDesc')}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
              {filtered.map((store) => (
                <div
                  key={store.id}
                  onClick={() => navigate(`/document-stores/${store.id}`)}
                  className="bg-white dark:bg-[#1e1f23] border border-gray-200 dark:border-[#2e2f36] hover:border-emerald-500 dark:hover:border-emerald-500/70 rounded-2xl p-5 cursor-pointer transition-all shadow-sm hover:shadow-md flex flex-col justify-between gap-4"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-base font-bold text-gray-900 dark:text-white line-clamp-1">
                        {store.name}
                      </h3>
                      <StatusBadge status={store.status} />
                    </div>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-2 line-clamp-2 min-h-[32px]">
                      {store.description || t('docstore.noDescription')}
                    </p>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-3 border-t border-gray-100 dark:border-[#2c2d34] text-xs">
                    <div className="flex items-center gap-1.5 text-gray-600 dark:text-gray-300">
                      <FileText size={14} className="text-blue-500 shrink-0" />
                      <span>{t('docstore.filesCount', { count: store.loader_count || 0 })}</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-gray-600 dark:text-gray-300">
                      <Layers size={14} className="text-emerald-500 shrink-0" />
                      <span>{t('docstore.chunksCount', { count: formatNumber(store.total_chunks) })}</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-gray-600 dark:text-gray-300">
                      <Type size={14} className="text-purple-500 shrink-0" />
                      <span>{formatNumber(store.total_chars)}</span>
                    </div>
                  </div>

                  {store.where_used && store.where_used.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-gray-100 dark:border-[#2c2d34]">
                      <Building2 size={12} className="text-gray-400 shrink-0" />
                      {store.where_used.map((g) => (
                        <span
                          key={g.id}
                          className="text-[11px] px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 font-medium"
                        >
                          {g.name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </main>

      {showCreateModal && (
        <div className="fixed inset-0 z-[110] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#1e1f23] border border-gray-200 dark:border-[#333] rounded-2xl w-full max-w-md p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold">{t('docstore.createModalTitle')}</h3>
              <button onClick={() => setShowCreateModal(false)} className="p-1.5 rounded-full hover:bg-gray-100 dark:hover:bg-white/10">
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleCreate} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-gray-500 mb-1.5">
                  {t('docstore.storeNameLabel')} <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder={t('docstore.storeNamePlaceholder')}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-gray-50 dark:bg-[#131417] border border-gray-200 dark:border-[#333] text-sm outline-none focus:border-emerald-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-gray-500 mb-1.5">
                  {t('docstore.storeDescLabel')}
                </label>
                <textarea
                  rows={3}
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder={t('docstore.storeDescPlaceholder')}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-gray-50 dark:bg-[#131417] border border-gray-200 dark:border-[#333] text-sm outline-none focus:border-emerald-500"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 rounded-xl text-sm text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/5"
                >
                  {t('docstore.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || !newName.trim()}
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold disabled:opacity-50"
                >
                  {isSubmitting ? t('docstore.creating') : t('docstore.createBtn')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default DocumentStoresPage;
