import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Sidebar from '../../components/layout/Sidebar';
import axiosClient from '../../services/axiosClient';
import useAuthStore from '../../store/authStore';
import toast from 'react-hot-toast';
import { ArrowLeft, ChevronLeft, ChevronRight, Loader2, Save, Trash2, X } from 'lucide-react';

const StoredChunksPage = () => {
  const { t } = useTranslation();
  const { storeId, loaderId } = useParams();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const permissions = useAuthStore((s) => s.permissions) || [];
  const isAdmin = user?.role === 'Admin';
  const canUpdate = isAdmin || permissions.includes('DOCSTORE_UPDATE');
  const canDelete = isAdmin || permissions.includes('DOCSTORE_DELETE');

  const [storeName, setStoreName] = useState('');
  const [loader, setLoader] = useState(null);
  const [chunks, setChunks] = useState([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(true);

  const [selectedChunk, setSelectedChunk] = useState(null);
  const [editContent, setEditContent] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const fetchChunks = useCallback(async (targetPage = page) => {
    setIsLoading(true);
    try {
      const res = await axiosClient.get(`/document-stores/${storeId}/chunks/${loaderId}?page=${targetPage}&limit=30`);
      const data = res.data || {};
      setStoreName(data.storeName || '');
      setLoader(data.loader || null);
      setChunks(data.chunks || []);
      setTotal(data.total || 0);
      setTotalPages(data.totalPages || 1);
    } catch (err) {
      toast.error(err.response?.data?.message || err.message || t('docstore.loadError'));
    } finally {
      setIsLoading(false);
    }
  }, [storeId, loaderId, page, t]);

  useEffect(() => {
    fetchChunks(page);
  }, [fetchChunks, page]);

  const openChunk = (chunk) => {
    setSelectedChunk(chunk);
    setEditContent(chunk.page_content || '');
  };

  const handleSaveEdit = async () => {
    if (!selectedChunk) return;
    setIsSaving(true);
    try {
      await axiosClient.put(`/document-stores/${storeId}/chunks/${selectedChunk.id}`, {
        page_content: editContent
      });
      toast.success(t('docstore.editChunkSuccess'));
      setSelectedChunk(null);
      fetchChunks(page);
    } catch (err) {
      toast.error(err.response?.data?.message || err.message || t('docstore.editChunkError'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteChunk = async () => {
    if (!selectedChunk) return;
    if (!window.confirm(t('docstore.deleteChunkConfirm', { no: selectedChunk.chunk_no }))) return;
    setIsSaving(true);
    try {
      await axiosClient.delete(`/document-stores/${storeId}/chunks/${selectedChunk.id}`);
      toast.success(t('docstore.deleteChunkSuccess'));
      setSelectedChunk(null);
      fetchChunks(page);
    } catch (err) {
      toast.error(err.response?.data?.message || err.message || t('docstore.deleteChunkError'));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="flex h-screen bg-gray-50 dark:bg-[#131417] text-gray-900 dark:text-white overflow-hidden">
      <Sidebar />

      <main className="flex-1 overflow-y-auto p-6 pt-20 lg:p-8">
        <div className="max-w-7xl mx-auto space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-gray-200 dark:border-[#2c2d34]">
            <div className="flex items-center gap-3">
              <button
                onClick={() => navigate(`/document-stores/${storeId}`)}
                className="p-2 rounded-xl bg-white dark:bg-[#1e1f23] border border-gray-200 dark:border-[#333] hover:bg-gray-100 dark:hover:bg-[#2a2b30]"
              >
                <ArrowLeft size={16} />
              </button>
              <div>
                <h1 className="text-xl font-bold">{loader?.original_name || t('docstore.chunksFallbackTitle')}</h1>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  {t('docstore.chunksHeaderSub', { store: storeName, total })}
                </p>
              </div>
            </div>

            {totalPages > 1 && (
              <div className="flex items-center gap-2 text-sm">
                <button
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="p-2 rounded-lg bg-white dark:bg-[#1e1f23] border border-gray-200 dark:border-[#333] disabled:opacity-40"
                >
                  <ChevronLeft size={16} />
                </button>
                <span className="text-xs font-medium px-2">{t('docstore.pageIndicator', { page, totalPages })}</span>
                <button
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="p-2 rounded-lg bg-white dark:bg-[#1e1f23] border border-gray-200 dark:border-[#333] disabled:opacity-40"
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            )}
          </div>

          {isLoading ? (
            <div className="py-20 flex justify-center text-gray-400">
              <Loader2 size={28} className="animate-spin" />
            </div>
          ) : chunks.length === 0 ? (
            <div className="py-16 text-center text-sm text-gray-500 bg-white dark:bg-[#1e1f23] rounded-2xl border border-gray-200 dark:border-[#2e2f36]">
              {t('docstore.noChunks')}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {chunks.map((chunk) => (
                <div
                  key={chunk.id}
                  onClick={() => openChunk(chunk)}
                  className="bg-white dark:bg-[#1e1f23] border border-gray-200 dark:border-[#2e2f36] hover:border-emerald-500 rounded-xl p-4 cursor-pointer transition-all h-56 flex flex-col justify-between overflow-hidden shadow-sm"
                >
                  <div className="flex items-center justify-between text-xs mb-2 shrink-0">
                    <span className="font-bold text-emerald-600 dark:text-emerald-400">{t('docstore.chunkLabel')} #{chunk.chunk_no}</span>
                    <span className="text-gray-400">{chunk.page_content?.length || 0} {t('docstore.charsUnit')}</span>
                  </div>
                  <p className="text-xs text-gray-700 dark:text-gray-300 whitespace-pre-wrap overflow-hidden line-clamp-[9] flex-1">
                    {chunk.page_content}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </main>

      {selectedChunk && (
        <div className="fixed inset-0 z-[110] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setSelectedChunk(null)}>
          <div className="bg-white dark:bg-[#1e1f23] border border-gray-200 dark:border-[#333] rounded-2xl max-w-3xl w-full max-h-[85vh] flex flex-col overflow-hidden shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-[#2e2f36]">
              <h3 className="font-bold text-base">{t('docstore.chunkLabel')} #{selectedChunk.chunk_no}</h3>
              <button onClick={() => setSelectedChunk(null)} className="p-1.5 rounded-full hover:bg-gray-100 dark:hover:bg-white/10">
                <X size={18} />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4 flex-1">
              <div>
                <label className="block text-xs font-semibold uppercase text-gray-500 mb-1.5">
                  {t('docstore.chunkContentLabel', { count: editContent.length })}
                </label>
                <textarea
                  rows={12}
                  disabled={!canUpdate}
                  value={editContent}
                  onChange={(e) => setEditContent(e.target.value)}
                  className="w-full p-3.5 rounded-xl bg-gray-50 dark:bg-[#131417] border border-gray-200 dark:border-[#333] text-sm font-mono outline-none focus:border-emerald-500 disabled:opacity-75"
                />
              </div>

              {selectedChunk.metadata && (
                <div>
                  <label className="block text-xs font-semibold uppercase text-gray-500 mb-1.5">{t('docstore.metadataLabel')}</label>
                  <pre className="p-3 rounded-xl bg-gray-100 dark:bg-[#131417] text-xs overflow-x-auto text-gray-600 dark:text-gray-400">
                    {JSON.stringify(selectedChunk.metadata, null, 2)}
                  </pre>
                </div>
              )}
            </div>

            {(canUpdate || canDelete) && (
              <div className="flex items-center justify-between px-6 py-4 border-t border-gray-200 dark:border-[#2e2f36]">
                <button
                  onClick={handleDeleteChunk}
                  disabled={isSaving}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-sm font-medium text-red-600 hover:bg-red-50 dark:hover:bg-red-500/10"
                >
                  <Trash2 size={15} />
                  {t('docstore.deleteChunkBtn')}
                </button>
                <div className="flex gap-2">
                  <button
                    onClick={() => setSelectedChunk(null)}
                    className="px-4 py-2 rounded-xl text-sm text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/5"
                  >
                    {t('docstore.close')}
                  </button>
                  {canUpdate && (
                    <button
                      onClick={handleSaveEdit}
                      disabled={isSaving}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold disabled:opacity-50"
                    >
                      <Save size={15} />
                      {isSaving ? t('docstore.saving') : t('docstore.saveChanges')}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default StoredChunksPage;
