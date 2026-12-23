import { create } from 'zustand';

const useChatModeStore = create((set) => ({
  chatType: 'personal', // 'personal' | 'internal'
  activeGroup: null,    // { id, name, description, indexed_doc_count, total_doc_count }
  myGroups: [],

  setPersonalMode: () => set({ chatType: 'personal', activeGroup: null }),
  setInternalGroup: (group) => set({ chatType: 'internal', activeGroup: group }),
  setMyGroups: (myGroups) => set((state) => {
    let updatedActive = state.activeGroup;
    if (updatedActive) {
      const fresh = myGroups.find((g) => g.id === updatedActive.id);
      updatedActive = fresh || null;
    }
    return {
      myGroups,
      activeGroup: updatedActive,
      chatType: updatedActive ? state.chatType : (state.chatType === 'internal' && !updatedActive ? 'personal' : state.chatType)
    };
  }),
}));

export default useChatModeStore;
