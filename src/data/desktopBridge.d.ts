interface AtiraDesktopBridge {
  deviceSync?: {
    status(): Promise<{ localDeviceId: string; peers: { id: string; remoteDeviceId: string; label: string }[]; pendingOffers: number }>;
    createOffer(): Promise<{ code: string; expiresAt: string }>;
    acceptCode(code: string): Promise<{ id: string; remoteDeviceId: string; label: string }>;
    exportFile(pairId: string): Promise<{ observations: number } | null>;
    importFile(): Promise<import('./deviceSync').PairedDeviceImport | null>;
    revoke(pairId: string): Promise<{ remoteDeviceId: string | null }>;
  };
  repository: {
    read(): Promise<unknown | null>;
    write(state: unknown): Promise<void>;
  };
  collector: {
    request?(path: string): Promise<unknown>;
    status(): Promise<{ paused: boolean; running: boolean; launchAtLogin: boolean }>;
    setPaused(paused: boolean): Promise<{ paused: boolean; running: boolean; launchAtLogin: boolean }>;
    setLaunchAtLogin(enabled: boolean): Promise<{ paused: boolean; running: boolean; launchAtLogin: boolean }>;
    delete(range: '7d' | '30d' | 'all'): Promise<{ deleted: number }>;
    createBrowserPairingCode(): Promise<{ code: string; expiresAt: string }>;
    unpairBrowser(): Promise<BrowserIntegrationStatus>;
    disconnectHuaweiHealth(): Promise<unknown>;
  };
}

interface BrowserIntegrationStatus {
  paired: boolean;
  pairedAt: string | null;
  lastObservedAt: string | null;
}

declare global {
  var atiraDesktop: AtiraDesktopBridge | undefined;
}

export {};
