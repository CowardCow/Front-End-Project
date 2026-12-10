
import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';

// Load favourites belonging to the logged-in user
export const fetchFavorites = createAsyncThunk(
  'favorites/fetchFavorites',
  async (_, { rejectWithValue }) => {
    try {
      const response = await fetch('/api/favorites', {
        credentials: 'include'
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        return rejectWithValue(data.message || 'Failed to load favorites.');
      }

      return data.favorites.map(favorite => String(favorite.id));
    } catch (error) {
      return rejectWithValue('Unable to connect to the server.');
    }
  }
);

// Save a favourite
export const saveFavorite = createAsyncThunk(
  'favorites/saveFavorite',
  async (locationId, { rejectWithValue }) => {
    try {
      const response = await fetch('/api/favorites', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ locationId })
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        return rejectWithValue(data.message || 'Failed to save favorite.');
      }

      return String(locationId);
    } catch (error) {
      return rejectWithValue('Unable to connect to the server.');
    }
  }
);

// Remove a favourite
export const deleteFavorite = createAsyncThunk(
  'favorites/deleteFavorite',
  async (locationId, { rejectWithValue }) => {
    try {
      const response = await fetch(`/api/favorites/${locationId}`, {
        method: 'DELETE',
        credentials: 'include'
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        return rejectWithValue(data.message || 'Failed to remove favorite.');
      }

      return String(locationId);
    } catch (error) {
      return rejectWithValue('Unable to connect to the server.');
    }
  }
);

const initialState = {
  favoriteIds: [],
  lastUpdated: null,
  loading: false,
  error: null
};

const favoritesSlice = createSlice({
  name: 'favorites',
  initialState,

  reducers: {
    clearFavorites: state => {
      state.favoriteIds = [];
      state.lastUpdated = new Date().toISOString();
    },

    resetFavorites: () => initialState
  },

  extraReducers: builder => {
    builder
      .addCase(fetchFavorites.pending, state => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchFavorites.fulfilled, (state, action) => {
        state.loading = false;
        state.favoriteIds = action.payload;
        state.lastUpdated = new Date().toISOString();
      })
      .addCase(fetchFavorites.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload;
      })
      .addCase(saveFavorite.fulfilled, (state, action) => {
        if (!state.favoriteIds.includes(action.payload)) {
          state.favoriteIds.push(action.payload);
        }
        state.lastUpdated = new Date().toISOString();
      })
      .addCase(saveFavorite.rejected, (state, action) => {
        state.error = action.payload;
      })
      .addCase(deleteFavorite.fulfilled, (state, action) => {
        state.favoriteIds = state.favoriteIds.filter(
          id => id !== action.payload
        );
        state.lastUpdated = new Date().toISOString();
      })
      .addCase(deleteFavorite.rejected, (state, action) => {
        state.error = action.payload;
      });
  }
});

export const { clearFavorites, resetFavorites } = favoritesSlice.actions;

export const selectFavoriteIds = state => state.favorites.favoriteIds;

export const selectIsFavorite = (state, id) =>
  state.favorites.favoriteIds.includes(String(id));

export const selectFavoritesCount = state =>
  state.favorites.favoriteIds.length;

export default favoritesSlice.reducer;
