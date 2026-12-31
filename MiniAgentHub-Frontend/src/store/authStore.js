import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { messageCache, pageCache, backgroundStreams } from '../utils/chatCaches';
import useGenerationStore from './useGenerationStore';
import useChatModeStore from './chatModeStore';

const useAuthStore = create(
  persist(
    (set) => ({

      user: null,            
      permissions: [],       
      isAuthenticated: false,
      mustChangePassword: false,

      
      setLoginData: (userData, userPermissions, mustChangePassword = false) => {
        set({
          user: userData,
          permissions: userPermissions,
          isAuthenticated: true,
          mustChangePassword: mustChangePassword,
        });
      },

      setMustChangePassword: (val) => set({ mustChangePassword: val }),

      updateUser: (updatedData) => {
        set((state) => ({
          user: { ...state.user, ...updatedData }
        }));
      },

      logout: () => {
        useGenerationStore.getState().stopAllGenerations();
        messageCache.clear();
        pageCache.clear();
        backgroundStreams.clear();
        useChatModeStore.getState().setPersonalMode();
        useChatModeStore.getState().setMyGroups([]);
        set({
          user: null,
          permissions: [],
          isAuthenticated: false,
          mustChangePassword: false,
        });
      }
    }),
    {
      name: 'auth-storage', 
    }
  )
);

export default useAuthStore;