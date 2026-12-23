import { useState, useEffect } from 'react';
import axiosClient from '../services/axiosClient';

export const useChatValidation = (
  apiKeyChanged,
  setGroqModels,
  setGeminiModels,
  setOpenrouterModels,
  setSelectedModel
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
        const data = await axiosClient.post('/chat', { message: 'ping', isPing: true });

        setIsApiKeyMissing(data.ready === false);
        setProviderStatus({
          groqReady: Boolean(data.groqReady),
          geminiReady: Boolean(data.geminiReady),
          openrouterReady: Boolean(data.openrouterReady)
        });

        try {
          const payload = await axiosClient.get('/models');
          const groqList = Array.isArray(payload) ? payload : (payload.groq || []);
          const geminiList = Array.isArray(payload) ? [] : (payload.gemini || []);
          const openrouterList = Array.isArray(payload) ? [] : (payload.openrouter || []);

          if (groqList.length > 0 && setGroqModels) {
            setGroqModels(groqList);
          }
          if (geminiList.length > 0 && setGeminiModels) {
            setGeminiModels(geminiList);
          }
          if (openrouterList.length > 0 && setOpenrouterModels) {
            setOpenrouterModels(openrouterList);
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
  }, [apiKeyChanged, setGroqModels, setGeminiModels, setOpenrouterModels, setSelectedModel]);

  return {
    providerStatus,
    isApiKeyMissing,
    setIsApiKeyMissing
  };
};
