import { createSlice, nanoid } from '@reduxjs/toolkit'

/** Ephemeral UI state: sidebar, toasts, global modals. */
const uiSlice = createSlice({
  name: 'ui',
  initialState: {
    sidebarOpen: true,
    toasts: [],
  },
  reducers: {
    toggleSidebar(state) {
      state.sidebarOpen = !state.sidebarOpen
    },
    setSidebar(state, action) {
      state.sidebarOpen = Boolean(action.payload)
    },
    pushToast: {
      reducer(state, action) {
        state.toasts.push(action.payload)
        if (state.toasts.length > 4) state.toasts.shift()
      },
      prepare({ message, type = 'info', timeoutMs = 4000 }) {
        return { payload: { id: nanoid(), message, type, timeoutMs } }
      },
    },
    dismissToast(state, action) {
      state.toasts = state.toasts.filter((t) => t.id !== action.payload)
    },
  },
})

export const { toggleSidebar, setSidebar, pushToast, dismissToast } = uiSlice.actions
export default uiSlice.reducer
