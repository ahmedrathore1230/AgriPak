import axios from 'axios';

export const apiBaseUrl = (
  import.meta.env.VITE_API_BASE_URL?.trim() || 'http://127.0.0.1:3000/api'
).replace(/\/+$/, '');

export const apiClient = axios.create({
  baseURL: apiBaseUrl,
  timeout: 5000,
  headers: { Accept: 'application/json' },
});
