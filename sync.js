// Zero-dependency Supabase PostgREST Cloud Sync for PC <-> Phone

const KEY_SB_URL = 'sat_prep_sb_url';
const KEY_SB_ANON = 'sat_prep_sb_anon';
const KEY_SB_CODE = 'sat_prep_sb_code';

export const SUPABASE_SETUP_SQL = `create table if not exists public.sat_questions (
  id text primary key,
  sync_code text not null default 'default',
  data jsonb not null,
  updated_at bigint not null
);
create index if not exists idx_sat_questions_sync on public.sat_questions (sync_code);
alter table public.sat_questions enable row level security;
drop policy if exists "sat_sync_all" on public.sat_questions;
create policy "sat_sync_all" on public.sat_questions for all using (true) with check (true);`;

export function getSyncConfig() {
  return {
    url: (localStorage.getItem(KEY_SB_URL) || '').trim().replace(/\/+$/, ''),
    anonKey: (localStorage.getItem(KEY_SB_ANON) || '').trim(),
    syncCode: (localStorage.getItem(KEY_SB_CODE) || 'my-sat').trim() || 'my-sat'
  };
}

export function saveSyncConfig({ url, anonKey, syncCode }) {
  localStorage.setItem(KEY_SB_URL, (url || '').trim().replace(/\/+$/, ''));
  localStorage.setItem(KEY_SB_ANON, (anonKey || '').trim());
  localStorage.setItem(KEY_SB_CODE, (syncCode || 'my-sat').trim() || 'my-sat');
}

export function isSyncConfigured() {
  const { url, anonKey } = getSyncConfig();
  return Boolean(url && anonKey);
}

function sbHeaders(anonKey, extra = {}) {
  return {
    apikey: anonKey,
    Authorization: `Bearer ${anonKey}`,
    'Content-Type': 'application/json',
    ...extra
  };
}

export function mergeCloudAndLocal(localList, remoteRows) {
  const map = new Map();
  for (const q of localList) {
    map.set(q.id, { ...q, updatedAt: q.updatedAt || q.createdAt || 0 });
  }
  const toPush = [];
  let pulledCount = 0;

  const remoteMap = new Map();
  for (const row of remoteRows) {
    if (!row?.data?.id) continue;
    const remoteQ = { ...row.data, updatedAt: Number(row.updated_at) || row.data.updatedAt || 0 };
    remoteMap.set(remoteQ.id, remoteQ);
    const localQ = map.get(remoteQ.id);
    if (!localQ || remoteQ.updatedAt > (localQ.updatedAt || 0)) {
      map.set(remoteQ.id, remoteQ);
      pulledCount++;
    }
  }

  for (const [id, q] of map.entries()) {
    const remoteQ = remoteMap.get(id);
    if (!remoteQ || (q.updatedAt || 0) > (remoteQ.updatedAt || 0)) {
      toPush.push(q);
    }
  }

  return { merged: Array.from(map.values()), toPush, pulledCount };
}

export async function pushQuestionsToCloud(questions) {
  if (!isSyncConfigured() || !questions.length) return;
  const { url, anonKey, syncCode } = getSyncConfig();
  const rows = questions.map((q) => {
    const ts = q.updatedAt || Date.now();
    return {
      id: q.id,
      sync_code: syncCode,
      data: { ...q, updatedAt: ts },
      updated_at: ts
    };
  });

  // Chunk upserts (15 at a time to stay well within payload limits even with figure images)
  const CHUNK = 15;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const res = await fetch(`${url}/rest/v1/sat_questions?on_conflict=id`, {
      method: 'POST',
      headers: sbHeaders(anonKey, { Prefer: 'resolution=merge-duplicates,return=minimal' }),
      body: JSON.stringify(rows.slice(i, i + CHUNK))
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Supabase đẩy dữ liệu lỗi (${res.status}): ${txt.slice(0, 160)}`);
    }
  }
}

export async function deleteQuestionFromCloud(id) {
  if (!isSyncConfigured() || !id) return;
  const { url, anonKey, syncCode } = getSyncConfig();
  const res = await fetch(
    `${url}/rest/v1/sat_questions?id=eq.${encodeURIComponent(id)}&sync_code=eq.${encodeURIComponent(syncCode)}`,
    { method: 'DELETE', headers: sbHeaders(anonKey) }
  );
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Supabase xóa lỗi (${res.status}): ${txt.slice(0, 140)}`);
  }
}

export async function pullQuestionsFromCloud() {
  if (!isSyncConfigured()) return [];
  const { url, anonKey, syncCode } = getSyncConfig();
  const res = await fetch(
    `${url}/rest/v1/sat_questions?sync_code=eq.${encodeURIComponent(syncCode)}&select=id,data,updated_at`,
    { method: 'GET', headers: sbHeaders(anonKey) }
  );
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Supabase tải dữ liệu lỗi (${res.status}): ${txt.slice(0, 160)}`);
  }
  return res.json();
}
