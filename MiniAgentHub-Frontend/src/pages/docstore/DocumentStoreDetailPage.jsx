import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Sidebar from '../../components/layout/Sidebar';
import StatusBadge from '../../components/docstore/StatusBadge';
import ConfirmModal from '../../components/modals/ConfirmModal';
import axiosClient from '../../services/axiosClient';
import useAuthStore from '../../store/authStore';
import toast from 'react-hot-toast';
import {
  ArrowLeft, Plus, UploadCloud, Search, Trash2, Layers, FileText, Loader2, Building2
} from 'lucide-react';

const formatNumber = (n = 0) => Number(n || 0).toLocaleString();

const DocumentStoreDetailPage = () => {
  const { t } = useTranslation();
  const { storeId } = useParams();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const permissions = useAuthStore((s) => s.permissions) || [];
  const isAdmin = user?.role === 'Admin';
  const canView = isAdmin || permissions.includes('DOCSTORE_VIEW');
  const canUpdate = isAdmin || permissions.includes('DOCSTORE_UPDATE');
  const canDelete = isAdmin || permissions.includes('DOCSTORE_DELETE');

  const [store, setStore] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isUpserting, setIsUpserting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState({ isOpen: false, type: '', loaderId: null, name: '' });
  const prevStatusRef = useRef(null);

  const fetchStore = useCallback(async (silent = false) => {
    if (!silent) setIsLoading(true);
    try {
      const res = await axiosClient.get(`/document-stores/${storeId}`);
      const nextStore = res.data;
      setStore(nextStore);

      if (prevStatusRef.current === 'UPSERTING' && nextStore?.status && nextStore.status !== 'UPSERTING') {
        const failedCount = (nextStore.loaders || []).filter((l) => l.status === 'FAILED').length;
        if (failedCount > 0) {
          toast.error(t('docstore.upsertError'));
        } else {
          toast.success(t('docstore.upsertSuccess'));
        }
        window.dispatchEvent(new CustomEvent('groups-updated'));
      }
      prevStatusRef.current = nextStore?.status || null;
    } catch (err) {
      if (!silent) {
        toast.error(err.response?.data?.message || err.message || t('docstore.loadDetailError'));
        navigate('/document-stores');
      }
    } finally {
      if (!silent) setIsLoading(false);
    }
  }, [storeId, navigate, t]);

  useEffect(() => {
    prevStatusRef.current = null;
    fetchStore(false);
  }, [fetchStore]);

  const isStoreUpserting = store?.status === 'UPSERTING';

  // Auto-poll every 3s while background Vector DB upsert is running
  useEffect(() => {
    if (!isStoreUpserting) return;
    const timer = setInterval(() => {
      fetchStore(true);
    }, 3000);
    return () => clearInterval(timer);
  }, [isStoreUpserting, fetchStore]);

  const handleUpsert = async () => {
    setIsUpserting(true);
    try {
      const res = await axiosClient.post(`/document-stores/${storeId}/upsert`, {}, { timeout: 30000 });
      if (res.async || res.status === 'UPSERTING') {
        toast.success(res.message || t('docstore.upserting'));
        await fetchStore(true);
      } else {
        toast.success(res.message || t('docstore.upsertSuccess'));
        await fetchStore(true);
        window.dispatchEvent(new CustomEvent('groups-updated'));
      }
    } catch (err) {
      toast.error(err.response?.data?.message || err.message || t('docstore.upsertError'));
      await fetchStore(true);
    } finally {
      setIsUpserting(false);
    }
  };

  const handleDeleteLoader = (loaderId, name) => {
    setConfirmDelete({ isOpen: true, type: 'loader', loaderId, name });
  };

  const handleDeleteStore = () => {
    setConfirmDelete({ isOpen: true, type: 'store', loaderId: null, name: store?.name || '' });
  };

  const executeConfirmDelete = async () => {
    if (confirmDelete.type === 'loader' && confirmDelete.loaderId) {
      try {
        await axiosClient.delete(`/document-stores/${storeId}/loaders/${confirmDelete.loaderId}`);
        toast.success(t('docstore.deleteLoaderSuccess'));
        await fetchStore();
      } catch (err) {
        toast.error(err.response?.data?.message || err.message || t('docstore.deleteLoaderError'));
      }
    } else if (confirmDelete.type === 'store') {
      try {
        await axiosClient.delete(`/document-stores/${storeId}`);
        toast.success(t('docstore.deleteStoreSuccess'));
        window.dispatchEvent(new CustomEvent('groups-updated'));
        navigate('/document-stores');
      } catch (err) {
        toast.error(err.response?.data?.message || err.message || t('docstore.deleteStoreError'));
      }
    }
  };

  return (
    <div className="flex h-[100dvh] bg-gray-50 dark:bg-[#131417] text-gray-900 dark:text-white overflow-hidden">
      <Sidebar />

      <main className="flex-1 overflow-y-auto p-6 pt-20 lg:p-8">
        <div className="max-w-6xl mx-auto space-y-6">
          {isLoading || !store ? (
            <div className="py-20 flex justify-center text-gray-400">
              <Loader2 size={28} className="animate-spin" />
            </div>
          ) : (
            <>
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-gray-200 dark:border-[#2c2d34]">
                <div className="flex items-start gap-3">
                  <button
                    onClick={() => navigate('/document-stores')}
                    className="mt-1 p-2 rounded-xl bg-white dark:bg-[#1e1f23] border border-gray-200 dark:border-[#333] hover:bg-gray-100 dark:hover:bg-[#2a2b30]"
                  >
                    <ArrowLeft size={16} />
                  </button>
                  <div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h1 className="text-2xl font-bold">{store.name}</h1>
                      <StatusBadge status={store.status} />
                    </div>
                    <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                      {store.description || t('docstore.defaultStoreDesc')}
                    </p>
                    {store.where_used && store.where_used.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 mt-2">
                        <Building2 size={13} className="text-gray-400" />
                        <span className="text-xs text-gray-500">{t('docstore.attachedGroups')}</span>
                        {store.where_used.map((g) => (
                          <span key={g.id} className="text-xs px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 font-medium">
                            {g.name}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {canView && (
                    <button
                      onClick={() => navigate(`/document-stores/${storeId}/query`)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-[#1e1f23] border border-gray-200 dark:border-[#333] hover:bg-gray-100 dark:hover:bg-[#2a2b30] text-sm font-medium"
                    >
                      <Search size={15} className="text-blue-500" />
                      {t('docstore.playground')}
                    </button>
                  )}

                  {canUpdate && (
                    <button
                      onClick={handleUpsert}
                      disabled={isUpserting || isStoreUpserting || !store.loaders?.length}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold disabled:opacity-50"
                    >
                      {(isUpserting || isStoreUpserting) ? <Loader2 size={15} className="animate-spin" /> : <UploadCloud size={15} />}
                      {(isUpserting || isStoreUpserting) ? t('docstore.upserting') : t('docstore.upsertBtn')}
                    </button>
                  )}

                  {canUpdate && (
                    <button
                      onClick={() => navigate(`/document-stores/${storeId}/loader`)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold"
                    >
                      <Plus size={16} />
                      {t('docstore.addDocument')}
                    </button>
                  )}

                  {canDelete && (
                    <button
                      onClick={handleDeleteStore}
                      title={t('docstore.deleteStoreTooltip')}
                      className="p-2 rounded-xl text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10 border border-transparent hover:border-red-200 dark:hover:border-red-500/20"
                    >
                      <Trash2 size={16} />
                    </button>
                  )}
                </div>
              </div>

              {isStoreUpserting && (
                <div className="bg-blue-50 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-500/20 rounded-xl px-4 py-3 flex items-center justify-between gap-3 text-xs text-blue-700 dark:text-blue-300">
                  <div className="flex items-center gap-2 font-medium">
                    <Loader2 size={15} className="animate-spin shrink-0" />
                    <span>
                      {t('docstore.upserting')} ({(store.loaders || []).filter((l) => l.status === 'UPSERTED').length} / {(store.loaders || []).length})
                    </span>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-white dark:bg-[#1e1f23] border border-gray-200 dark:border-[#2e2f36] rounded-xl p-4">
                  <div className="text-xs text-gray-500 uppercase font-semibold">{t('docstore.statTotalDocs')}</div>
                  <div className="text-2xl font-bold mt-1">{store.loaders?.length || 0}</div>
                </div>
                <div className="bg-white dark:bg-[#1e1f23] border border-gray-200 dark:border-[#2e2f36] rounded-xl p-4">
                  <div className="text-xs text-gray-500 uppercase font-semibold">{t('docstore.statTotalChunks')}</div>
                  <div className="text-2xl font-bold mt-1 text-emerald-600 dark:text-emerald-400">
                    {formatNumber(store.total_chunks)}
                  </div>
                </div>
                <div className="bg-white dark:bg-[#1e1f23] border border-gray-200 dark:border-[#2e2f36] rounded-xl p-4">
                  <div className="text-xs text-gray-500 uppercase font-semibold">{t('docstore.statTotalChars')}</div>
                  <div className="text-2xl font-bold mt-1">{formatNumber(store.total_chars)}</div>
                </div>
              </div>

              <div className="bg-white dark:bg-[#1e1f23] border border-gray-200 dark:border-[#2e2f36] rounded-2xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-gray-200 dark:border-[#2e2f36] flex items-center justify-between">
                  <h2 className="text-sm font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                    {t('docstore.loadersHeader', { count: store.loaders?.length || 0 })}
                  </h2>
                </div>

                {!store.loaders || store.loaders.length === 0 ? (
                  <div className="py-14 text-center text-sm text-gray-500">
                    {t('docstore.loadersEmpty')}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-gray-50 dark:bg-[#17181c] text-xs uppercase text-gray-500 dark:text-gray-400">
                        <tr>
                          <th className="px-5 py-3">{t('docstore.colDocument')}</th>
                          <th className="px-4 py-3">{t('docstore.colSplitter')}</th>
                          <th className="px-4 py-3">{t('docstore.colChunks')}</th>
                          <th className="px-4 py-3">{t('docstore.colChars')}</th>
                          <th className="px-4 py-3">{t('docstore.colStatus')}</th>
                          <th className="px-5 py-3 text-right">{t('docstore.colActions')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100 dark:divide-[#2a2b32]">
                        {store.loaders.map((loader) => (
                          <tr key={loader.id} className="hover:bg-gray-50/70 dark:hover:bg-[#23242a]">
                            <td className="px-5 py-3.5">
                              <div className="flex items-center gap-2.5">
                                <FileText size={16} className="text-blue-500 shrink-0" />
                                <div>
                                  <div className="font-medium text-gray-900 dark:text-white">{loader.original_name}</div>
                                  <div className="text-[11px] text-gray-400 uppercase">{loader.loader_type}</div>
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3.5 text-xs text-gray-600 dark:text-gray-300">
                              <div className="font-semibold">
                                {loader.splitter_type === 'markdown' ? t('docstore.splitterMarkdownShort') : t('docstore.splitterRecursiveShort')}
                              </div>
                              <div className="text-[11px] text-gray-400">
                                {t('docstore.splitterConfigSummary', {
                                  size: loader.splitter_config?.chunkSize || 1200,
                                  overlap: loader.splitter_config?.chunkOverlap ?? 200
                                })}
                              </div>
                            </td>
                            <td className="px-4 py-3.5 font-semibold">{formatNumber(loader.total_chunks)}</td>
                            <td className="px-4 py-3.5 text-gray-500">{formatNumber(loader.total_chars)}</td>
                            <td className="px-4 py-3.5">
                              <StatusBadge status={loader.status} />
                              {loader.status === 'FAILED' && loader.error_message && (
                                <div className="text-[11px] text-red-500 mt-1 max-w-[220px] truncate" title={loader.error_message}>
                                  {loader.error_message}
                                </div>
                              )}
                            </td>
                            <td className="px-5 py-3.5 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  onClick={() => navigate(`/document-stores/${storeId}/chunks/${loader.id}`)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-gray-100 dark:bg-white/5 hover:bg-emerald-50 hover:text-emerald-600 dark:hover:bg-emerald-500/10 dark:hover:text-emerald-400 transition-colors"
                                >
                                  <Layers size={13} />
                                  {t('docstore.viewChunks')}
                                </button>
                                {canDelete && (
                                  <button
                                    onClick={() => handleDeleteLoader(loader.id, loader.original_name)}
                                    className="p-1.5 rounded-lg text-gray-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10"
                                    title={t('docstore.deleteDocTooltip')}
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </main>

      <ConfirmModal
        isOpen={confirmDelete.isOpen}
        title={t('confirmModal.title')}
        message={
          confirmDelete.type === 'store'
            ? t('docstore.deleteStoreConfirm', { name: confirmDelete.name })
            : t('docstore.deleteLoaderConfirm', { name: confirmDelete.name })
        }
        onConfirm={executeConfirmDelete}
        onClose={() => setConfirmDelete({ isOpen: false, type: '', loaderId: null, name: '' })}
        confirmText={t('confirmModal.confirm')}
        cancelText={t('confirmModal.cancel')}
      />
    </div>
  );
};

export default DocumentStoreDetailPage;
