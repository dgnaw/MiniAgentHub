import { useState, useEffect } from 'react';
import axiosClient from '../services/axiosClient';

export const useChatValidation = (
  apiKeyChanged,
  setGroqModels,
  setGeminiModels,
  setOpenrouterModels,
  setSelectedModel,
  chatType = 'personal'
) => {
  const [providerStatus, setProviderStatus] = useState({
    groqReady: true,
    geminiReady: true,
    openrouterReady: true
  });
  const [isApiKeyMissing, setIsApiKeyMissing] = useState(false);

  useEffect(() => {
    const checkApiKeyStatus = async () => {
      try {
        const data = await axiosClient.post('/chat', { message: 'ping', isPing: true, chatType });

        setIsApiKeyMissing(data.ready === false);
        setProviderStatus({
          groqReady: Boolean(data.groqReady),
          geminiReady: Boolean(data.geminiReady),
          openrouterReady: Boolean(data.openrouterReady)
        });

        try {
          const payload = await axiosClient.get(`/models?chatType=${encodeURIComponent(chatType || 'personal')}`);
          const groqList = Array.isArray(payload) ? payload : (payload.groq || []);
          const geminiList = Array.isArray(payload) ? [] : (payload.gemini || []);
          const openrouterList = Array.isArray(payload) ? [] : (payload.openrouter || []);

          if (setGroqModels) {
            setGroqModels(data.groqReady ? groqList : []);
          }
          if (setGeminiModels) {
            setGeminiModels(data.geminiReady ? geminiList : []);
          }
          if (setOpenrouterModels) {
            setOpenrouterModels(data.openrouterReady ? openrouterList : []);
          }

          const allIds = [...groqList, ...geminiList, ...openrouterList].map((m) => m.id);
          if (allIds.length > 0 && setSelectedModel) {
            setSelectedModel((prev) => {
              if (allIds.includes(prev)) return prev;
              if (data.geminiReady && geminiList.length > 0) return geminiList[0].id;
              if (data.groqReady && groqList.length > 0) return groqList[0].id;
              if (data.openrouterReady && openrouterList.length > 0) return openrouterList[0].id;
              return allIds[0];
            });
          }
        } catch (modelsErr) {
          console.error('Error loading models list:', modelsErr);
        }
      } catch (error) {
        console.error('Error checking API status:', error);
      }
    };
    checkApiKeyStatus();
  }, [apiKeyChanged, chatType, setGroqModels, setGeminiModels, setOpenrouterModels, setSelectedModel]);

  return {
    providerStatus,
    isApiKeyMissing,
    setIsApiKeyMissing
  };
};
