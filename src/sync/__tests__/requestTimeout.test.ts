import { afterEach, expect, it, vi } from 'vitest';
import { fetchWithTimeout } from '../requestTimeout';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

function stalledFetch() {
  const fetch = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_, reject) => {
    if (init?.signal?.aborted) reject(init.signal.reason);
    else init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true });
  }));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

it('aborts the underlying stalled request at its deadline', async () => {
  vi.useFakeTimers();
  const fetch = stalledFetch();
  const result = expect(fetchWithTimeout('https://example.test', undefined, 250)).rejects.toMatchObject({ name: 'TimeoutError' });
  await vi.advanceTimersByTimeAsync(250);
  await result;
  expect(fetch.mock.calls[0][1]?.signal?.aborted).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
});

it('preserves caller cancellation rather than replacing its signal', async () => {
  const fetch = stalledFetch();
  const controller = new AbortController();
  const result = expect(fetchWithTimeout('https://example.test', { signal: controller.signal })).rejects.toBe('account changed');
  controller.abort('account changed');
  await result;
  expect(fetch.mock.calls[0][1]?.signal?.reason).toBe('account changed');
});

it('honors an already aborted Request signal', async () => {
  stalledFetch();
  const controller = new AbortController(); controller.abort('cancelled');
  const request = new Request('https://example.test', { signal: controller.signal });
  await expect(fetchWithTimeout(request)).rejects.toBe('cancelled');
});

it('clears its timeout after a successful response', async () => {
  vi.useFakeTimers();
  const response = new Response('ok');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response));
  expect(await fetchWithTimeout('https://example.test')).toBe(response);
  expect(vi.getTimerCount()).toBe(0);
});
