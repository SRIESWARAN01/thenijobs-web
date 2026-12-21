import { getAdminApp } from './firebaseAdmin';

const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'thenijobs-9f01d';
const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
const emulator = projectId.startsWith('demo-') ? process.env.FIRESTORE_EMULATOR_HOST : undefined;
const origin = emulator ? `http://${emulator}` : 'https://firestore.googleapis.com';
const base = `${origin}/v1/projects/${projectId}/databases/(default)/documents`;

let cachedToken: { token: string; expiresAt: number } | undefined;
async function accessToken() {
  if (emulator) return 'owner';
  const now = Date.now();
  if (cachedToken && cachedToken.expiresAt > now + 60_000) return cachedToken.token;
  try {
    const { options } = getAdminApp();
    if (options.projectId === projectId && options.credential) {
      const { access_token, expires_in } = await options.credential.getAccessToken();
      cachedToken = { token: access_token, expiresAt: now + expires_in * 1000 };
      return access_token;
    }
  } catch {
    // Without server credentials public queries must still satisfy Firestore rules.
  }
  return '';
}

interface Value {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  timestampValue?: string;
  arrayValue?: { values?: Value[] };
  mapValue?: { fields?: Fields };
}
type Fields = Record<string, Value>;
type FirestoreDocument = { name: string; fields?: Fields };
type Filter = { field: string; op: 'EQUAL' | 'ARRAY_CONTAINS' | 'IN'; value: Value };
interface QueryOptions {
  select?: readonly string[];
  limit?: number;
  operator?: 'AND' | 'OR';
  fresh?: boolean;
}

function parseValue(value: Value): unknown {
  if (value.integerValue !== undefined) return Number(value.integerValue);
  if (value.arrayValue) return (value.arrayValue.values || []).map(parseValue);
  if (value.mapValue) return parseFields(value.mapValue.fields || {});
  return value.stringValue ?? value.doubleValue ?? value.booleanValue ?? value.timestampValue ?? null;
}

function parseFields(fields: Fields): Record<string, unknown> {
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, parseValue(value)]));
}

function parseDocument<T>(document: FirestoreDocument): T {
  // A user-editable field named "id" cannot override the actual document ID.
  return { ...parseFields(document.fields || {}), id: document.name.split('/').pop() } as T;
}

async function request(path: string, collection: string, body?: string, fresh = false) {
  const token = await accessToken();
  const key = !token && apiKey ? `?key=${encodeURIComponent(apiKey)}` : '';
  const response = await fetch(`${base}${path}${key}`, {
    method: body ? 'POST' : 'GET', body,
    headers: {
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(body && { 'Content-Type': 'application/json' }),
    },
    signal: AbortSignal.timeout(12_000),
    ...(emulator || fresh ? { cache: 'no-store' } : {
      next: { revalidate: 60, tags: [`public-${collection}`] },
    }),
  });
  if (!body && response.status === 404) return null;
  if (!response.ok) throw new Error(`Firestore read failed for ${collection} (HTTP ${response.status})`);
  return response.json();
}

export async function fetchDocumentREST<T>(collection: string, id: string, fresh = false): Promise<T | null> {
  if (!id || /[\\/]/.test(id) || id === '.' || id === '..') return null;
  const document = await request(`/${collection}/${encodeURIComponent(id)}`, collection, undefined, fresh);
  return document?.name ? parseDocument<T>(document) : null;
}

export async function runQueryREST<T>(
  collectionId: string, filters: Filter[], options: QueryOptions = {},
): Promise<T[]> {
  const clauses = filters.map(({ field, op, value }) => ({
    fieldFilter: { field: { fieldPath: field }, op, value },
  }));
  const structuredQuery = {
    from: [{ collectionId }],
    ...(options.select && { select: { fields: options.select.map(fieldPath => ({ fieldPath })) } }),
    where: clauses.length === 1 ? clauses[0] : { compositeFilter: { op: options.operator || 'AND', filters: clauses } },
    ...(options.limit && { limit: options.limit }),
  };
  const rows = await request(':runQuery', collectionId, JSON.stringify({ structuredQuery }), options.fresh);
  if (!Array.isArray(rows) || rows.some(row => row.error)) throw new Error(`Invalid Firestore result for ${collectionId}`);
  return rows.flatMap(row => row.document ? [parseDocument<T>(row.document)] : []);
}
