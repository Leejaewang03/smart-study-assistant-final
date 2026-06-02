/// <reference types="vite/client" />

interface ImportMetaEnv {
  // 백엔드 API 베이스 URL (.env 의 VITE_API_BASE)
  readonly VITE_API_BASE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
