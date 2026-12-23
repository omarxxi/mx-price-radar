/**
 * Minimal ambient typings for the Chrome Extensions MV3 APIs used by
 * mx-price-radar/extension so strict TypeScript checks pass even when
 * @types/chrome has not yet been installed.
 */

export interface ChromeAlarm {
  name: string;
  scheduledTime: number;
  periodInMinutes?: number;
}

export interface ChromeNotificationOptions {
  type: "basic" | "image" | "list" | "progress";
  iconUrl: string;
  title: string;
  message: string;
  priority?: number;
  contextMessage?: string;
}

export interface ChromeMessageSender {
  id?: string;
  url?: string;
  tab?: { id?: number; url?: string };
}

export interface ChromeApi {
  runtime: {
    lastError?: { message?: string };
    getURL(path: string): string;
    onInstalled: { addListener(cb: () => void): void };
    onStartup: { addListener(cb: () => void): void };
    onMessage: {
      addListener(
        cb: (
          message: unknown,
          sender: ChromeMessageSender,
          sendResponse: (response?: unknown) => void,
        ) => boolean | void,
      ): void;
    };
    sendMessage<TResponse = unknown>(
      message: unknown,
      callback?: (response: TResponse) => void,
    ): Promise<TResponse> | void;
  };
  storage: {
    local: {
      get(keys: string | string[]): Promise<Record<string, unknown>>;
      set(items: Record<string, unknown>): Promise<void>;
    };
  };
  alarms: {
    create(name: string, alarmInfo: { delayInMinutes?: number; periodInMinutes?: number }): void;
    onAlarm: { addListener(cb: (alarm: ChromeAlarm) => void): void };
  };
  notifications: {
    create(
      notificationId: string,
      options: ChromeNotificationOptions,
      callback?: (id: string) => void,
    ): void;
    clear(notificationId: string, callback?: (wasCleared: boolean) => void): void;
    onClicked: { addListener(cb: (notificationId: string) => void): void };
  };
  tabs: {
    create(createProperties: { url: string }): Promise<unknown> | void;
  };
}

export function getChromeApi(): ChromeApi | null {
  const g = globalThis as unknown as { chrome?: ChromeApi };
  return g.chrome ?? null;
}
