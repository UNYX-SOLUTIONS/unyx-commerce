import axios from "axios";
import { env } from "@/config/env";

export const TOKEN_STORAGE_KEY = "unyx_commerce_token";

export const api = axios.create({
  baseURL: env.apiUrl,
  timeout: 15000,
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_STORAGE_KEY);
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      const onLoginPage = window.location.pathname === "/login";
      if (!onLoginPage && localStorage.getItem(TOKEN_STORAGE_KEY)) {
        localStorage.removeItem(TOKEN_STORAGE_KEY);
        localStorage.removeItem("unyx_commerce_active_tenant");
        localStorage.removeItem("unyx_commerce_active_site");
        window.location.assign("/login");
      }
    }
    return Promise.reject(error);
  }
);
