import { authHeaders } from './client';

export async function* sseStream(
  url: string,
  init: RequestInit = {},
): AsyncGenerator<Record<string, unknown>> {
  const res = await fetch(url, {
    ...init,
    headers: {
      ...(authHeaders({ Accept: 'text/event-stream' }) as Record<string, string>),
      ...(init.headers as Record<string, string> ?? {}),
    },
  });

  if (!res.body) throw new Error('No response body');

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split('\n\n');
    buffer = parts.pop() ?? '';
    for (const part of parts) {
      const line = part.trim();
      if (!line.startsWith('data:')) continue;
      const jsonStr = line.slice(5).trim();
      try {
        yield JSON.parse(jsonStr) as Record<string, unknown>;
      } catch {
        // skip malformed
      }
    }
  }
}
