async function request(path, options = {}, timeoutMs = 90000) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(path, {
      ...options,
      headers: options.body
        ? { 'Content-Type': 'application/json', ...options.headers }
        : options.headers,
      signal: controller.signal,
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(payload?.error?.message || `Yêu cầu thất bại (${response.status}).`);
    }
    return payload;
  } catch (error) {
    if (error.name === 'AbortError') {
      throw new Error('Yêu cầu hết thời gian chờ. Hãy kiểm tra Ollama rồi thử lại.');
    }
    if (error instanceof TypeError) {
      throw new Error('Không kết nối được backend cục bộ. Hãy khởi động backend rồi thử lại.');
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

export async function checkHealth() {
  return request('/api/health', {}, 5000);
}

export async function extractBehavior(text) {
  const result = await request('/api/tod', {
    method: 'POST',
    body: JSON.stringify({ text }),
  });
  return result.data;
}

export async function sendParentMessage(sessionId, text) {
  return request('/api/chat', {
    method: 'POST',
    body: JSON.stringify({ sessionId, text }),
  });
}

export function getChatHistory(sessionId) {
  return request(`/api/chat/history?sessionId=${encodeURIComponent(sessionId)}`);
}

export function clearChatHistory(sessionId) {
  return request(`/api/chat/history?sessionId=${encodeURIComponent(sessionId)}`, {
    method: 'DELETE',
  });
}
