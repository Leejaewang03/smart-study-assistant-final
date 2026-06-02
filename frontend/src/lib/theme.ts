// 다크모드 테마 관리. <html> 에 'dark' 클래스를 토글하고 localStorage 에 저장한다.
export type Theme = 'light' | 'dark';

const STORAGE_KEY = 'theme';

export function getStoredTheme(): Theme {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved === 'dark' || saved === 'light') return saved;
  // 저장값이 없으면 OS 설정을 따른다.
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

export function applyTheme(theme: Theme): void {
  const root = document.documentElement;
  root.classList.toggle('dark', theme === 'dark');
}

export function setTheme(theme: Theme): void {
  localStorage.setItem(STORAGE_KEY, theme);
  applyTheme(theme);
}

// 앱 시작 시 호출 (렌더 전에 적용해 깜빡임 방지)
export function initTheme(): void {
  applyTheme(getStoredTheme());
}
