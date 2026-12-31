import React, { useState, useEffect, useCallback, useRef } from 'react';
import { X, Upload, FileText, Trash2, RefreshCw, CheckCircle2, AlertCircle, Loader2, Database } from 'lucide-react';
import axiosClient from '../../services/axiosClient';
import useAuthStore from '../../store/authStore';
import ConfirmModal from './ConfirmModal';
import toast from 'react-hot-toast';

const formatBytes = (bytes = 0) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

const StatusBadge = ({ status, chunkCount, errorMessage }) => {
  if (status === 'indexed') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400">
        <CheckCircle2 size={12} />
        Sẵn sàng ({chunkCount} chunks)
      </span>
    );
  }
  if (status === 'indexing' || status === 'pending') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-400">
        <Loader2 size={12} className="animate-spin" />
        {status === 'indexing' ? 'Đang lập chỉ mục...' : 'Đang chờ xử lý...'}
      </span>
    );
  }
  return (
    <span
      title={errorMessage || 'Lỗi lập chỉ mục'}
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-400"
    >
      <AlertCircle size={12} />
      Lỗi index
    </span>
  );
};

const GroupDocumentModal = ({ isOpen, group, onClose, onUpdated }) => {
  const user = useAuthStore((s) => s.user);
  const permissions = useAuthStore((s) => s.permissions) || [];
  const isAdmin = user?.role === 'Admin';
  const canUpload = isAdmin || permissions.includes('DOC_UPLOAD');
  const canDelete = isAdmin || permissions.includes('DOC_DELETE');

  const [docs, setDocs] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [busyDocId, setBusyDocId] = useState(null);
  const [confirmDeleteDoc, setConfirmDeleteDoc] = useState(null);
  const fileInputRef = useRef(null);
  const onUpdatedRef = useRef(onUpdated);
  onUpdatedRef.current = onUpdated;

  const fetchDocs = useCallback(async (silent = false) => {
    if (!group?.id) return;
    if (!silent) setIsLoading(true);
    try {
      const res = await axiosClient.get(`/groups/${group.id}/documents`);
      const list = res.data || [];
      setDocs(list);
    } catch (err) {
      if (!silent) toast.error(err.response?.data?.message || err.message || 'Không thể tải danh sách tài liệu.');
    } finally {
      if (!silent) setIsLoading(false);
    }
  }, [group?.id]);

  useEffect(() => {
    if (isOpen && group?.id) {
      setDocs([]);
      fetchDocs();
    }
  }, [isOpen, group?.id, fetchDocs]);

  const hasPending = docs.some((d) => d.status === 'pending' || d.status === 'indexing');

  // Poll while any document is still indexing/pending
  useEffect(() => {
    if (!isOpen || !group?.id || !hasPending) return;
    let active = true;

    const timer = setInterval(() => {
      fetchDocs(true).then(() => {
        if (active && onUpdatedRef.current) onUpdatedRef.current();
      });
    }, 3000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [isOpen, group?.id, hasPending, fetchDocs]);

  if (!isOpen || !group) return null;

  const handleUploadFiles = async (fileList) => {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    const formData = new FormData();
    files.forEach((f) => formData.append('files', f));

    setIsUploading(true);
    try {
      await axiosClient.post(`/groups/${group.id}/documents`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      toast.success('Đã tải lên tài liệu! Hệ thống đang lập chỉ mục RAG...');
      await fetchDocs(true);
      if (onUpdatedRef.current) onUpdatedRef.current();
    } catch (err) {
      toast.error(err.response?.data?.message || err.message || 'Tải tài liệu thất bại.');
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const executeDelete = async () => {
    if (!confirmDeleteDoc) return;
    const docId = confirmDeleteDoc.id;
    setBusyDocId(docId);
    try {
      await axiosClient.delete(`/groups/${group.id}/documents/${docId}`);
      toast.success('Đã xóa tài liệu khỏi kho nhóm.');
      await fetchDocs(true);
      if (onUpdatedRef.current) onUpdatedRef.current();
    } catch (err) {
      toast.error(err.response?.data?.message || err.message || 'Không thể xóa tài liệu.');
    } finally {
      setBusyDocId(null);
      setConfirmDeleteDoc(null);
    }
  };

  const handleReindex = async (docId) => {
    if (busyDocId) return;
    setBusyDocId(docId);
    try {
      await axiosClient.post(`/groups/${group.id}/documents/${docId}/reindex`);
      toast.success('Đang lập chỉ mục lại tài liệu...');
      await fetchDocs(true);
    } catch (err) {
      toast.error(err.response?.data?.message || err.message || 'Không thể lập chỉ mục lại.');
    } finally {
      setBusyDocId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-[110] bg-black/60 backdrop-blur-md flex items-center justify-center p-4">
      <div className="bg-white dark:bg-[#1e1f23] border border-gray-200 dark:border-[#333] w-full max-w-2xl rounded-2xl shadow-2xl flex flex-col max-h-[85vh] overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-[#2c2d33]">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
              <Database size={20} />
            </div>
            <div>
              <h3 className="text-lg font-bold text-gray-900 dark:text-white">
                Kho tài liệu nội bộ — {group.name}
              </h3>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Tài liệu được chia nhỏ & lưu Vector (pgvector) để Chatbot nội bộ truy vấn chính xác
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-full text-gray-500 hover:bg-gray-100 dark:hover:bg-white/10 transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {canUpload && (
            <div
              onClick={() => !isUploading && fileInputRef.current?.click()}
              className="border-2 border-dashed border-gray-300 dark:border-[#3a3b42] hover:border-emerald-500 dark:hover:border-emerald-500 rounded-2xl p-6 text-center cursor-pointer transition-colors bg-gray-50/70 dark:bg-[#16171b]"
            >
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".pdf,.docx,.txt,.md,.csv"
                className="hidden"
                onChange={(e) => handleUploadFiles(e.target.files)}
              />
              {isUploading ? (
                <div className="flex flex-col items-center gap-2 text-emerald-600 dark:text-emerald-400">
                  <Loader2 size={28} className="animate-spin" />
                  <span className="text-sm font-medium">Đang tải lên và đưa vào hàng đợi RAG...</span>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-1.5">
                  <Upload size={26} className="text-emerald-600 dark:text-emerald-400" />
                  <p className="text-sm font-semibold text-gray-800 dark:text-gray-200">
                    Nhấn để tải lên tài liệu nội bộ cho nhóm
                  </p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    Hỗ trợ: PDF, DOCX, TXT, MD, CSV (tối đa 25MB/file)
                  </p>
                </div>
              )}
            </div>
          )}

          <div>
            <div className="flex items-center justify-between mb-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                Danh sách tài liệu ({docs.length})
              </h4>
              <button
                onClick={() => fetchDocs()}
                className="text-xs text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1"
              >
                <RefreshCw size={12} /> Làm mới
              </button>
            </div>

            {isLoading ? (
              <div className="py-10 flex justify-center text-gray-400">
                <Loader2 size={24} className="animate-spin" />
              </div>
            ) : docs.length === 0 ? (
              <div className="py-10 text-center text-sm text-gray-500 dark:text-gray-400 bg-gray-50 dark:bg-[#16171b] rounded-xl border border-gray-200/70 dark:border-[#2a2b30]">
                Nhóm chưa có tài liệu nội bộ nào. Hãy tải lên tài liệu để kích hoạt RAG.
              </div>
            ) : (
              <div className="space-y-2">
                {docs.map((doc) => (
                  <div
                    key={doc.id}
                    className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-gray-50 dark:bg-[#16171b] border border-gray-200 dark:border-[#2a2b30]"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <FileText size={18} className="text-blue-500 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-gray-900 dark:text-white truncate" title={doc.original_name}>
                          {doc.original_name}
                        </p>
                        <div className="flex flex-wrap items-center gap-2 mt-1">
                          <span className="text-[11px] text-gray-500">{formatBytes(doc.file_size)}</span>
                          <StatusBadge
                            status={doc.status}
                            chunkCount={doc.chunk_count}
                            errorMessage={doc.error_message}
                          />
                        </div>
                        {doc.status === 'failed' && doc.error_message && (
                          <p className="text-[11px] text-red-500 mt-1 truncate" title={doc.error_message}>
                            {doc.error_message}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {canUpload && doc.status === 'failed' && (
                        <button
                          onClick={() => handleReindex(doc.id)}
                          disabled={busyDocId === doc.id}
                          title="Lập chỉ mục lại"
                          className="p-2 rounded-lg text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-500/10 transition-colors disabled:opacity-50"
                        >
                          <RefreshCw size={15} className={busyDocId === doc.id ? 'animate-spin' : ''} />
                        </button>
                      )}
                      {canDelete && (
                        <button
                          onClick={() => setConfirmDeleteDoc(doc)}
                          disabled={busyDocId === doc.id}
                          title="Xóa tài liệu"
                          className="p-2 rounded-lg text-gray-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors disabled:opacity-50"
                        >
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <ConfirmModal
        isOpen={Boolean(confirmDeleteDoc)}
        title="Xóa tài liệu"
        message={`Bạn có chắc muốn xóa tài liệu "${confirmDeleteDoc?.original_name || ''}" khỏi kho nhóm?`}
        onConfirm={executeDelete}
        onClose={() => setConfirmDeleteDoc(null)}
        confirmText="Xóa"
        cancelText="Hủy"
      />
    </div>
  );
};

export default GroupDocumentModal;
