import { createAsyncThunk, createSlice } from '@reduxjs/toolkit'
import { authApi } from '../../services/api/auth.api'
import { STORAGE_KEYS } from '../../constants'
import { closeSocket } from '../../services/socket'

/**
 * Authentication state.
 * `user` is `{ id, name, email, role, departmentId, semester, section }`.
 * Tokens are only kept as a cookie-backed fallback in localStorage.
 */
export const login = createAsyncThunk(
  'auth/login',
  async (credentials, { rejectWithValue }) => {
    try {
      const data = await authApi.login(credentials)
      if (data?.accessToken) localStorage.setItem(STORAGE_KEYS.ACCESS_TOKEN, data.accessToken)
      return data.user
    } catch (error) {
      return rejectWithValue({ message: error.message, code: error.code })
    }
  },
)

export const fetchCurrentUser = createAsyncThunk(
  'auth/fetchCurrentUser',
  async (_, { rejectWithValue }) => {
    try {
      return await authApi.me()
    } catch (error) {
      return rejectWithValue({ message: error.message, code: error.code })
    }
  },
)

export const logout = createAsyncThunk('auth/logout', async () => {
  try {
    await authApi.logout()
  } finally {
    localStorage.removeItem(STORAGE_KEYS.ACCESS_TOKEN)
    localStorage.removeItem(STORAGE_KEYS.REFRESH_TOKEN)
    // A socket is authenticated at handshake time only, so an idle connection
    // would outlive the session and keep receiving room events. Drop it.
    closeSocket()
  }
})

const initialState = {
  user: null,
  status: 'idle', // idle | loading | authenticated | unauthenticated
  error: null,
  initialized: false,
}

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    clearAuthError(state) {
      state.error = null
    },
    userUpdated(state, action) {
      state.user = { ...state.user, ...action.payload }
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(login.pending, (state) => {
        state.status = 'loading'
        state.error = null
      })
      .addCase(login.fulfilled, (state, action) => {
        state.status = 'authenticated'
        state.user = action.payload
        state.initialized = true
      })
      .addCase(login.rejected, (state, action) => {
        state.status = 'unauthenticated'
        state.error = action.payload?.message ?? 'Login failed'
      })

      .addCase(fetchCurrentUser.pending, (state) => {
        state.status = 'loading'
      })
      .addCase(fetchCurrentUser.fulfilled, (state, action) => {
        state.status = 'authenticated'
        state.user = action.payload
        state.initialized = true
        state.error = null
      })
      .addCase(fetchCurrentUser.rejected, (state) => {
        state.status = 'unauthenticated'
        state.user = null
        state.initialized = true
      })

      .addCase(logout.fulfilled, (state) => {
        state.status = 'unauthenticated'
        state.user = null
        state.error = null
      })
  },
})

export const { clearAuthError, userUpdated } = authSlice.actions
export const selectUser = (state) => state.auth.user
export const selectAuthStatus = (state) => state.auth.status
export const selectIsAuthenticated = (state) => state.auth.status === 'authenticated'
export default authSlice.reducer
