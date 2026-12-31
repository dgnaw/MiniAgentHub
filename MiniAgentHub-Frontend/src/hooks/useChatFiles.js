import { useState } from 'react';
import toast from 'react-hot-toast';

const MAX_FILES = 10;
const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024;

export const getBase64 = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.readAsDataURL(file);
  reader.onload = () => resolve(reader.result);
  reader.onerror = error => reject(error);
});

export const useChatFiles = () => {
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [isDragging, setIsDragging] = useState(false);

  const handleDragOver = (e) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    if (!e.currentTarget.contains(e.relatedTarget)) {
      setIsDragging(false);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const incoming = Array.from(e.dataTransfer.files);
      const validFiles = incoming.filter((f) => {
        if (f.size > MAX_FILE_SIZE_BYTES) {
          toast.error(`Tệp "${f.name}" vượt quá giới hạn 25MB.`);
          return false;
        }
        return true;
      });
      setSelectedFiles((prev) => {
        const merged = [...prev, ...validFiles];
        if (merged.length > MAX_FILES) {
          toast.error(`Chỉ hỗ trợ tối đa ${MAX_FILES} tệp đính kèm cùng lúc.`);
        }
        return merged.slice(0, MAX_FILES);
      });
    }
  };

  const removeFile = (indexToRemove) => {
    setSelectedFiles(prev => prev.filter((_, idx) => idx !== indexToRemove));
  };

  return {
    selectedFiles,
    setSelectedFiles,
    isDragging,
    handleDragOver,
    handleDragLeave,
    handleDrop,
    removeFile
  };
};
