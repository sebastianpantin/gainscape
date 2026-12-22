function leftOut(client: string): never {
  throw new Error(
    `Supabase ${client} is left out of the web bundle. Remove its alias in web/vite.config.ts to use it.`,
  );
}

export class RealtimeClient {
  setAuth(): Promise<void> {
    return Promise.resolve();
  }

  channel(): never {
    return leftOut('Realtime');
  }

  getChannels(): never[] {
    return [];
  }

  removeChannel(): never {
    return leftOut('Realtime');
  }

  removeAllChannels(): Promise<never[]> {
    return Promise.resolve([]);
  }
}

export class StorageClient {
  from(): never {
    return leftOut('Storage');
  }
}

export class StorageApiError extends Error {}
