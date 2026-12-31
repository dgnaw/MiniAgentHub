import React, { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Sidebar from '../../components/layout/Sidebar';
import axiosClient from '../../services/axiosClient';
import toast from 'react-hot-toast';
import { ArrowLeft, Search, Loader2, Clock, FileText } from 'lucide-react';

const RetrievalPlaygroundPage = () => {
  const { t } = useTranslation();
  const { storeId } = useParams();
  const navigate = useNavigate();

  const [query, setQuery] = useState('');
  const [topK, setTopK] = useState(5);
  const [results, setResults] = useState([]);
  const [elapsedMs, setElapsedMs] = useState(null);
  const [isQuerying, setIsQuerying] = useState(false);

  const handleQuery = async (e) => {
    e.preventDefault();
    if (!query.trim()) return;
    setIsQuerying(true);
    try {
      const res = await axiosClient.post(`/document-stores/${storeId}/query`, {
        query: query.trim(),
        topK
      });
      const data = res.data || {};
      setResults(data.chunks || []);
      setElapsedMs(data.elapsed_ms ?? 0);
    } catch (err) {
      toast.error(err.response?.data?.message || err.message || t('docstore.queryError'));
    } finally {
      setIsQuerying(false);
    }
  };

  return (
    <div className="flex h-screen bg-gray-50 dark:bg-[#131417] text-gray-900 dark:text-white overflow-hidden">
      <Sidebar />

      <main className="flex-1 overflow-y-auto p-6 pt-20 lg:p-8">
        <div className="max-w-5xl mx-auto space-y-6">
          <div className="flex items-center gap-3 pb-4 border-b border-gray-200 dark:border-[#2c2d34]">
            <button
              onClick={() => navigate(`/document-stores/${storeId}`)}
              className="p-2 rounded-xl bg-white dark:bg-[#1e1f23] border border-gray-200 dark:border-[#333] hover:bg-gray-100 dark:hover:bg-[#2a2b30]"
            >
              <ArrowLeft size={16} />
            </button>
            <div>
              <h1 className="text-xl font-bold">{t('docstore.playgroundTitle')}</h1>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {t('docstore.playgroundDesc')}
              </p>
            </div>
          </div>

          <form onSubmit={handleQuery} className="bg-white dark:bg-[#1e1f23] border border-gray-200 dark:border-[#2e2f36] rounded-2xl p-5 flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('docstore.playgroundPlaceholder')}
              className="flex-1 px-4 py-2.5 rounded-xl bg-gray-50 dark:bg-[#131417] border border-gray-200 dark:border-[#333] text-sm outline-none focus:border-blue-500"
            />
            <div className="flex items-center gap-2">
              <label className="text-xs font-semibold text-gray-500 whitespace-nowrap">{t('docstore.topKLabel')}</label>
              <input
                type="number"
                min={1}
                max={20}
                value={topK}
                onChange={(e) => setTopK(Number(e.target.value))}
                className="w-16 px-2.5 py-2.5 rounded-xl bg-gray-50 dark:bg-[#131417] border border-gray-200 dark:border-[#333] text-sm text-center outline-none"
              />
              <button
                type="submit"
                disabled={isQuerying || !query.trim()}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold disabled:opacity-50"
              >
                {isQuerying ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />}
                {t('docstore.queryBtn')}
              </button>
            </div>
          </form>

          {elapsedMs !== null && (
            <div className="flex items-center justify-between text-xs text-gray-500">
              <span>{t('docstore.queryFound', { count: results.length })}</span>
              <span className="inline-flex items-center gap-1">
                <Clock size={13} /> {elapsedMs} ms
              </span>
            </div>
          )}

          <div className="space-y-3">
            {elapsedMs !== null && results.length === 0 && (
              <div className="bg-white dark:bg-[#1e1f23] border border-dashed border-gray-300 dark:border-[#333] rounded-xl p-10 text-center text-sm text-gray-500 dark:text-gray-400">
                {t('docstore.queryNoResults', 'No matching chunks found in this Document Store.')}
              </div>
            )}
            {results.map((chunk, idx) => (
              <div
                key={`${chunk.chunk_id}-${idx}`}
                className="bg-white dark:bg-[#1e1f23] border border-gray-200 dark:border-[#2e2f36] rounded-xl p-5 space-y-2.5 shadow-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-500/10 text-blue-600 dark:text-blue-400 font-bold">
                      #{idx + 1}
                    </span>
                    <span className="inline-flex items-center gap-1 font-medium text-gray-700 dark:text-gray-300">
                      <FileText size={13} className="text-emerald-500" />
                      {chunk.source || t('docstore.unknownSource')}
                    </span>
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 font-semibold">
                    {t('docstore.scoreLabel')}: {chunk.score}
                  </span>
                </div>
                <p className="text-sm text-gray-800 dark:text-gray-200 whitespace-pre-wrap leading-relaxed">
                  {chunk.text}
                </p>
              </div>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
};

export default RetrievalPlaygroundPage;
