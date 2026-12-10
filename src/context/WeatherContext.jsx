// src/context/WeatherContext.jsx
import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from './AuthContext';

const WeatherContext = createContext();

const API_KEY = 'eb54a61865a9338c289d39b7cc5e19f0';

// Database ids are numeric strings; map picks / quick-search results use ids like "custom-123"
const isDbId = (id) => /^\d+$/.test(String(id ?? ''));

const defaultSeedLocations = [
  { id: '1', name: "Mumbai", state: "Maharashtra", lat: 19.0760, lon: 72.8777, category: "Financial Hub", notes: "Maharashtra Capital" },
  { id: '2', name: "New Delhi", state: "Delhi", lat: 28.6139, lon: 77.2090, category: "Capital", notes: "National Capital" },
  { id: '3', name: "Bengaluru", state: "Karnataka", lat: 12.9716, lon: 77.5946, category: "IT Hub", notes: "Silicon Valley of India" },
  { id: '4', name: "Chennai", state: "Tamil Nadu", lat: 13.0827, lon: 80.2707, category: "Coastal", notes: "Tamil Nadu Capital" },
  { id: '5', name: "Kolkata", state: "West Bengal", lat: 22.5726, lon: 88.3639, category: "Cultural Hub", notes: "City of Joy" },
  { id: '6', name: "Jaipur", state: "Rajasthan", lat: 26.9124, lon: 75.7873, category: "Heritage", notes: "Pink City" },
  { id: '7', name: "Panaji", state: "Goa", lat: 15.4989, lon: 73.8278, category: "Coastal", notes: "Beach Resort" },
  { id: '8', name: "Shimla", state: "Himachal Pradesh", lat: 31.1048, lon: 77.1734, category: "Hill Station", notes: "Popular Hill Station" }
];

export function WeatherProvider({ children }) {
  const [locations, setLocations] = useState([]);
  const [currentLocation, setCurrentLocation] = useState(null);
  const [weatherData, setWeatherData] = useState(null);
  const [forecastData, setForecastData] = useState(null);
  const [aqiData, setAqiData] = useState(null);
  const [loadingWeather, setLoadingWeather] = useState(false);
  const [isFahrenheit, setIsFahrenheit] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isDbmsModalOpen, setIsDbmsModalOpen] = useState(false);
  const [isMapPickerActive, setIsMapPickerActive] = useState(false);
  const [pickedCoords, setPickedCoords] = useState(null);
  const [toasts, setToasts] = useState([]);
  const [serverOnline, setServerOnline] = useState(true);

  const { isLoggedIn } = useAuth();
  const isLoggedInRef = useRef(false);
  isLoggedInRef.current = isLoggedIn;

  // Toast Helper
  const showToast = useCallback((message, type = 'success') => {
    const id = Date.now() + Math.random();
    setToasts(prev => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, 3500);
  }, []);

  // Temperature Formatter
  const formatTemp = useCallback((celsius) => {
    if (celsius === undefined || celsius === null || isNaN(celsius)) return '--';
    if (isFahrenheit) {
      return `${Math.round((celsius * 9) / 5 + 32)}°F`;
    }
    return `${Math.round(celsius)}°C`;
  }, [isFahrenheit]);

  // ---------------------------------------------------------------------
  // Backend helper: always sends the session cookie and never throws on HTTP
  // errors, so callers can show the server's own message.
  // ---------------------------------------------------------------------
  const api = useCallback(async (url, options = {}) => {
    const response = await fetch(url, {
      credentials: 'include',
      ...options,
      headers: {
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {})
      }
    });

    let data = null;
    try {
      data = await response.json();
    } catch (e) {
      data = null;
    }

    return { ok: response.ok, status: response.status, data };
  }, []);

  // Load locations from MySQL. The local cache is used ONLY for read-only
  // display when the server cannot be reached; it is never written back.
  const loadLocations = useCallback(async () => {
    try {
      const res = await fetch('/api/locations', { credentials: 'include' });
      if (!res.ok) throw new Error(`Server responded with ${res.status}`);

      const data = await res.json();
      if (!Array.isArray(data)) throw new Error('Unexpected response format');

      setLocations(data);
      setServerOnline(true);
      localStorage.setItem('weather_dbms_locations', JSON.stringify(data));
      setCurrentLocation(prev => {
        if (!prev) return data[0] || null;
        // keep the user's current selection, but refresh it from the database if it still exists
        return data.find(l => String(l.id) === String(prev.id)) || prev;
      });
    } catch (err) {
      setServerOnline(false);

      let fallback = defaultSeedLocations;
      try {
        const cached = JSON.parse(localStorage.getItem('weather_dbms_locations') || 'null');
        if (Array.isArray(cached) && cached.length > 0) fallback = cached;
      } catch (e) {
        fallback = defaultSeedLocations;
      }

      setLocations(fallback);
      setCurrentLocation(prev => prev || fallback[0]);
    }
  }, []);

  useEffect(() => {
    loadLocations();
  }, [loadLocations]);

  // Search history (MySQL) – silently ignored when logged out
  const recordSearch = useCallback(async (query, locationId = null) => {
    if (!isLoggedInRef.current || !query || !String(query).trim()) return;
    try {
      await api('/api/search-history', {
        method: 'POST',
        body: JSON.stringify({
          query: String(query).trim().slice(0, 150),
          locationId: isDbId(locationId) ? Number(locationId) : null
        })
      });
    } catch (err) {
      console.warn('Could not save search history:', err);
    }
  }, [api]);

  // Weather snapshot (MySQL) – silently ignored when logged out
  const saveWeatherRecord = useCallback(async (locationId, weather, aqiItem) => {
    if (!isLoggedInRef.current || !isDbId(locationId) || !weather?.main) return;
    try {
      await api('/api/weather-records', {
        method: 'POST',
        body: JSON.stringify({
          locationId: Number(locationId),
          temperature: weather.main.temp,
          feelsLike: weather.main.feels_like,
          humidity: weather.main.humidity,
          pressure: weather.main.pressure,
          windSpeed: weather.wind?.speed,
          aqiValue: aqiItem?.main?.aqi,
          description: weather.weather?.[0]?.description
        })
      });
    } catch (err) {
      console.warn('Could not save weather record:', err);
    }
  }, [api]);

  // Fetch OpenWeather Telemetry
  const fetchTelemetry = useCallback(async (lat, lon, locationId = null) => {
    if (lat === undefined || lon === undefined || lat === null || lon === null) return;
    setLoadingWeather(true);
    setAqiData(null);
    try {
      const weatherUrl = `https://api.openweathermap.org/data/2.5/weather?lat=${lat}&lon=${lon}&appid=${API_KEY}&units=metric`;
      const forecastUrl = `https://api.openweathermap.org/data/2.5/forecast?lat=${lat}&lon=${lon}&appid=${API_KEY}&units=metric`;
      const aqiUrl = `https://api.openweathermap.org/data/2.5/air_pollution?lat=${lat}&lon=${lon}&appid=${API_KEY}`;

      const [wRes, fRes, aqiRes] = await Promise.all([
        fetch(weatherUrl),
        fetch(forecastUrl),
        fetch(aqiUrl)
      ]);

      let wData = null;
      let aqiItem = null;

      if (wRes.ok) {
        wData = await wRes.json();
        setWeatherData(wData);
      }
      if (fRes.ok) {
        const fData = await fRes.json();
        const daily = fData.list.filter(item => item.dt_txt && item.dt_txt.includes('12:00:00'));
        setForecastData(daily.length > 0 ? daily : fData.list.slice(0, 5));
      }
      if (aqiRes.ok) {
        const aqi = await aqiRes.json();
        // OpenWeather returns { list: [ { main: { aqi }, components: { co, no2, pm2_5, ... } } ] }
        aqiItem = aqi.list && aqi.list.length > 0 ? aqi.list[0] : null;
        setAqiData(aqiItem);
      }

      // Store a snapshot for saved (database) locations
      if (wData) {
        saveWeatherRecord(locationId, wData, aqiItem);
      }
    } catch (err) {
      showToast(`Error fetching weather: ${err.message}`, 'error');
    } finally {
      setLoadingWeather(false);
    }
  }, [showToast, saveWeatherRecord]);

  // Auto-fetch whenever active location changes
  useEffect(() => {
    if (currentLocation && currentLocation.lat !== undefined && currentLocation.lon !== undefined) {
      fetchTelemetry(currentLocation.lat, currentLocation.lon, currentLocation.id);
    }
  }, [currentLocation, fetchTelemetry]);

  // Select Location Handler
  const selectLocation = useCallback((loc) => {
    if (!loc) return;
    const formattedLoc = {
      id: loc.id || `custom-${Date.now()}`,
      name: loc.name || loc.state || 'Selected Location',
      state: loc.state || loc.name || '',
      lat: Number(loc.lat),
      lon: Number(loc.lon),
      category: loc.category || 'Map Selection',
      notes: loc.notes || 'Selected from Map'
    };
    setCurrentLocation(formattedLoc);
  }, []);

  // ---------------------------------------------------------------------
  // CRUD – every change goes to MySQL through the REST API. There is no
  // silent local fallback any more: if the server refuses (not logged in,
  // not an admin, validation error) the user sees the server's message and
  // the list stays exactly as the database has it.
  // ---------------------------------------------------------------------
  const failureMessage = (result, fallback) => {
    if (!result) return 'Cannot reach the server. Is it running?';
    if (result.status === 401) return 'Please log in first.';
    if (result.status === 403) return 'Admin access required.';
    return result.data?.message || fallback;
  };

  const addLocation = async (newLoc) => {
    try {
      const result = await api('/api/locations', {
        method: 'POST',
        body: JSON.stringify(newLoc)
      });

      if (!result.ok) {
        showToast(failureMessage(result, 'Could not save the location.'), 'error');
        return false;
      }

      const savedLoc = result.data;
      await loadLocations();
      setCurrentLocation(savedLoc);
      showToast(`Saved location "${savedLoc.name}" to database!`);
      return true;
    } catch (err) {
      showToast(failureMessage(null), 'error');
      return false;
    }
  };

  const updateLocation = async (id, updatedFields) => {
    try {
      const result = await api(`/api/locations/${id}`, {
        method: 'PUT',
        body: JSON.stringify(updatedFields)
      });

      if (!result.ok) {
        showToast(failureMessage(result, 'Could not update the location.'), 'error');
        return false;
      }

      const updated = result.data;
      await loadLocations();
      if (currentLocation && String(currentLocation.id) === String(id)) {
        setCurrentLocation(updated);
      }
      showToast(`Updated record for "${updated.name}"!`);
      return true;
    } catch (err) {
      showToast(failureMessage(null), 'error');
      return false;
    }
  };

  const deleteLocation = async (id) => {
    const target = locations.find(l => String(l.id) === String(id));

    if (!window.confirm(`Delete "${target?.name || 'this location'}" from the database?`)) {
      return false;
    }

    try {
      const result = await api(`/api/locations/${id}`, { method: 'DELETE' });

      if (!result.ok) {
        showToast(failureMessage(result, 'Could not delete the location.'), 'error');
        return false;
      }

      const remaining = locations.filter(l => String(l.id) !== String(id));
      setLocations(remaining);
      localStorage.setItem('weather_dbms_locations', JSON.stringify(remaining));
      if (currentLocation && String(currentLocation.id) === String(id) && remaining.length > 0) {
        setCurrentLocation(remaining[0]);
      }
      showToast(`Deleted record "${target?.name || id}"!`);
      return true;
    } catch (err) {
      showToast(failureMessage(null), 'error');
      return false;
    }
  };

  // Export JSON Database
  const exportToJson = () => {
    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(locations, null, 2));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute("href", dataStr);
    downloadAnchor.setAttribute("download", `weather_locations_db_${Date.now()}.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
    showToast("Exported database to JSON file!");
  };

  // Import JSON Database: every valid record is inserted into MySQL (admin only)
  const importLocations = async (importedArray) => {
    if (!Array.isArray(importedArray)) {
      showToast("Invalid JSON file format. Expected an array of locations.", "error");
      return;
    }

    const existing = new Set(
      locations.map(l => `${String(l.name).toLowerCase()}|${String(l.state || '').toLowerCase()}`)
    );

    let added = 0;
    let skipped = 0;

    for (const item of importedArray) {
      const name = item?.name || item?.city_name;
      const state = item?.state || item?.state_name;
      const lat = Number(item?.lat ?? item?.latitude);
      const lon = Number(item?.lon ?? item?.longitude);
      const key = `${String(name).toLowerCase()}|${String(state || '').toLowerCase()}`;

      if (!name || !state || !Number.isFinite(lat) || !Number.isFinite(lon) || existing.has(key)) {
        skipped += 1;
        continue;
      }

      const result = await api('/api/locations', {
        method: 'POST',
        body: JSON.stringify({
          name,
          state,
          lat,
          lon,
          country: item.country,
          category: item.category,
          notes: item.notes
        })
      });

      if (!result.ok) {
        showToast(failureMessage(result, 'Import stopped because the server rejected a record.'), 'error');
        break;
      }

      existing.add(key);
      added += 1;
    }

    await loadLocations();
    showToast(`Import finished: ${added} added, ${skipped} skipped (invalid or already in database).`);
  };

  // Auto-Geocode lookup helper using OpenWeather Geocoding API
  const geocodeCity = async (cityQuery) => {
    if (!cityQuery) return null;
    try {
      const res = await fetch(`https://api.openweathermap.org/geo/1.0/direct?q=${encodeURIComponent(cityQuery)}&limit=1&appid=${API_KEY}`);
      if (res.ok) {
        const data = await res.json();
        if (data && data.length > 0) {
          return {
            name: data[0].name,
            state: data[0].state || data[0].country || '',
            lat: data[0].lat,
            lon: data[0].lon
          };
        }
      }
    } catch (err) {
      console.error('Error geocoding city:', err);
    }
    return null;
  };

  return (
    <WeatherContext.Provider
      value={{
        locations,
        currentLocation,
        weatherData,
        forecastData,
        aqiData,
        loadingWeather,
        isFahrenheit,
        setIsFahrenheit,
        searchQuery,
        setSearchQuery,
        isDbmsModalOpen,
        setIsDbmsModalOpen,
        isMapPickerActive,
        setIsMapPickerActive,
        pickedCoords,
        setPickedCoords,
        toasts,
        showToast,
        formatTemp,
        selectLocation,
        addLocation,
        updateLocation,
        deleteLocation,
        exportToJson,
        importLocations,
        geocodeCity,
        fetchTelemetry,
        recordSearch,
        serverOnline,
        isDbId,
        api
      }}
    >
      {children}
    </WeatherContext.Provider>
  );
}

export function useWeather() {
  const context = useContext(WeatherContext);
  if (!context) {
    throw new Error('useWeather must be used within a WeatherProvider');
  }
  return context;
}
