import { afterEach, describe, expect, it, vi } from 'vitest';
import { captureBoundedLocationWatch } from './boundedLocationWatch';

afterEach(() => vi.useRealTimers());
describe('bounded foreground precision subscription', () => {
  it('removes provider and lifecycle subscriptions after a valid fix', async () => {
    const remove = vi.fn(); const cancelRemove = vi.fn(); let deliver!: (value: number) => void;
    const capture = captureBoundedLocationWatch({ start: async (callback) => { deliver = callback; return { remove }; }, accept: (value: number) => value > 0, onCancel: () => ({ remove: cancelRemove }), timeoutMs: 12000 });
    await Promise.resolve(); await Promise.resolve(); deliver(-1); deliver(1);
    await expect(capture).resolves.toBe(1); expect(remove).toHaveBeenCalledOnce(); expect(cancelRemove).toHaveBeenCalledOnce();
  });
  it('cleans up a provider that becomes ready only after timeout', async () => {
    vi.useFakeTimers(); const remove = vi.fn(); let ready!: (handle: { remove: () => void }) => void;
    const capture = captureBoundedLocationWatch({ start: () => new Promise<{ remove: () => void }>((resolve) => { ready = resolve; }), accept: () => true, onCancel: () => ({ remove() {} }), timeoutMs: 12000 });
    const rejection = expect(capture).rejects.toThrow('timed out');
    await vi.advanceTimersByTimeAsync(12000); await rejection; ready({ remove }); await Promise.resolve(); await Promise.resolve();
    expect(remove).toHaveBeenCalledOnce();
  });
  it('cancels on backgrounding and ignores late fixes', async () => {
    const remove = vi.fn(); let cancel!: () => void; let deliver!: (value: string) => void;
    const capture = captureBoundedLocationWatch({ start: async (callback) => { deliver = callback; return { remove }; }, accept: () => true, onCancel: (callback) => { cancel = callback; return { remove() {} }; }, timeoutMs: 12000 });
    await Promise.resolve(); await Promise.resolve(); cancel(); deliver('too late');
    await expect(capture).rejects.toThrow('cancelled'); expect(remove).toHaveBeenCalledOnce();
  });
  it('does not start a provider if lifecycle cancellation is immediate', async () => {
    const start = vi.fn(); const remove = vi.fn();
    await expect(captureBoundedLocationWatch({ start, accept: () => true, onCancel: (callback) => { callback(); return { remove }; }, timeoutMs: 12000 })).rejects.toThrow('cancelled');
    expect(start).not.toHaveBeenCalled(); expect(remove).toHaveBeenCalledOnce();
  });
  it('cleans up even when the provider emits before setup resolves', async () => {
    const remove = vi.fn();
    const capture = captureBoundedLocationWatch({ start: async (callback) => { callback('fix'); return { remove }; }, accept: () => true, onCancel: () => ({ remove() {} }), timeoutMs: 12000 });
    await expect(capture).resolves.toBe('fix'); await Promise.resolve(); expect(remove).toHaveBeenCalledOnce();
  });
  it('turns synchronous provider errors into a settled rejection', async () => {
    await expect(captureBoundedLocationWatch({ start: () => { throw new Error('native detail'); }, accept: () => true, onCancel: () => ({ remove() {} }), timeoutMs: 12000 })).rejects.toThrow('could not start');
  });
});
