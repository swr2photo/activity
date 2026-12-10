import { adminAuth } from '@/lib/firebaseAdminClient';

export async function getAdminIdToken(forceRefresh = false): Promise<string> {
  const user = adminAuth.currentUser;
  if (!user) throw new Error('กรุณาเข้าสู่ระบบผู้ดูแลก่อน');
  return user.getIdToken(forceRefresh);
}

export async function adminFetchJson<T = unknown>(
  url: string,
  init: RequestInit = {}
): Promise<T> {
  const doFetch = async (forceRefresh: boolean) => {
    const token = await getAdminIdToken(forceRefresh);
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${token}`);
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    return fetch(url, {
      ...init,
      headers,
      cache: 'no-store',
    });
  };

  let res = await doFetch(false);
  if (res.status === 401) {
    // รีเฟรช ID token ที่อาจหมดอายุแล้วลองซ้ำ 1 ครั้ง
    res = await doFetch(true);
  }

  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) {
    throw new Error(data?.error || `Request failed (${res.status})`);
  }
  return data as T;
}
