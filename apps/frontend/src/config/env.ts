export const env = {
  appName: import.meta.env.VITE_APP_NAME || "UNYX Commerce",
  apiUrl: import.meta.env.VITE_API_URL || "/api",
  paoPreviewUrl:
    import.meta.env.VITE_PAO_PREVIEW_URL ||
    "http://localhost:5174/demo?cmsPreview=1",
} as const;

export type FrontendEnv = typeof env;
