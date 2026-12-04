interface TelegramWebApp {
  initData: string;
  initDataUnsafe: {
    user?: {
      id: number;
      first_name: string;
      last_name?: string;
      username?: string;
    };
    start_param?: string;
  };
  colorScheme: 'light' | 'dark';
  ready: () => void;
  expand: () => void;
  openInvoice: (url: string, cb?: (status: string) => void) => void;
  openTelegramLink: (url: string) => void;
}

declare global {
  interface Window {
    Telegram?: {
      WebApp?: TelegramWebApp;
    };
  }
}

export function getTelegramWebApp(): TelegramWebApp | null {
  return window.Telegram?.WebApp ?? null;
}

export function initTelegramSdk(): {
  initData: string;
  colorScheme: 'light' | 'dark';
} {
  const tg = getTelegramWebApp();
  if (tg) {
    tg.ready();
    tg.expand();
    return {
      initData: tg.initData || '',
      colorScheme: tg.colorScheme || 'light',
    };
  }
  return { initData: '', colorScheme: 'light' };
}
