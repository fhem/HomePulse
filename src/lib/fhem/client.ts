import type { FhemJsonList2Response } from '../../types/fhem';

export interface FetchFhemOptions {
  baseUrl: string;
  bearerToken?: string;
  signal?: AbortSignal;
}

export interface FetchFhemCommandOptions extends FetchFhemOptions {
  cmd: string;
  accept?: string;
}

function buildFhemCommandUrl(
  baseUrl: string,
  cmd: string,
  csrfToken?: string
): string {
  const cleanedBase = baseUrl.replace(/\/+$/, '') || '/fhem';
  const params = new URLSearchParams({
    cmd,
    XHR: '1',
  });
  if (csrfToken) {
    params.set('fwcsrf', csrfToken);
  }
  return `${cleanedBase}?${params.toString()}`;
}

async function fetchCsrfToken(
  baseUrl: string,
  bearerToken?: string,
  signal?: AbortSignal
): Promise<string | null> {
  const cleanedBase = baseUrl.replace(/\/+$/, '') || '/fhem';
  const headers: Record<string, string> = {};
  if (bearerToken) {
    headers.Authorization = `Bearer ${bearerToken}`;
  }
  const response = await fetch(`${cleanedBase}?XHR=1`, {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    headers,
    signal,
  });
  return response.headers.get('X-FHEM-csrfToken');
}

async function fetchFhemRaw({
  baseUrl,
  cmd,
  accept,
  bearerToken,
  signal,
}: FetchFhemCommandOptions): Promise<Response> {
  const headers: Record<string, string> = accept ? { Accept: accept } : {};
  if (bearerToken) {
    headers.Authorization = `Bearer ${bearerToken}`;
  }
  let response = await fetch(buildFhemCommandUrl(baseUrl, cmd), {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    headers,
    signal,
  });

  // Handle FHEMWEB CSRF protection transparently
  if (response.status === 400 || response.status === 403) {
    const tokenFromError = response.headers.get('X-FHEM-csrfToken');
    const csrfToken =
      tokenFromError || (await fetchCsrfToken(baseUrl, bearerToken, signal));
    if (csrfToken) {
      response = await fetch(buildFhemCommandUrl(baseUrl, cmd, csrfToken), {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
        headers,
        signal,
      });
    }
  }

  return response;
}

/**
 * Executes a read-only FHEMWEB command (?cmd=...&XHR=1) via the configured
 * reverse proxy and returns the raw text payload (e.g. for `93_DbLog` queries).
 */
export async function fetchFhemCommandText({
  baseUrl,
  cmd,
  accept = 'text/plain, */*',
  bearerToken,
  signal,
}: FetchFhemCommandOptions): Promise<string> {
  const response = await fetchFhemRaw({
    baseUrl,
    cmd,
    accept,
    bearerToken,
    signal,
  });
  if (!response.ok) {
    throw new Error(
      `FHEMWEB command failed (${response.status} ${response.statusText})`
    );
  }
  return response.text();
}

/**
 * Fetches FHEM device discovery metadata via FHEMWEB HTTP GET (?cmd=jsonlist2&XHR=1).
 * Automatically handles FHEMWEB X-FHEM-csrfToken challenge when enabled on the server.
 */
export async function fetchFhemJsonList2({
  baseUrl,
  bearerToken,
  signal,
}: FetchFhemOptions): Promise<FhemJsonList2Response> {
  const response = await fetchFhemRaw({
    baseUrl,
    cmd: 'jsonlist2',
    accept: 'application/json',
    bearerToken,
    signal,
  });

  if (!response.ok) {
    throw new Error(
      `FHEMWEB discovery failed (${response.status} ${response.statusText})`
    );
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new Error(
      'FHEMWEB returned non-JSON response. Verify reverse proxy /fhem upstream and credentials.'
    );
  }

  if (
    !data ||
    typeof data !== 'object' ||
    !Array.isArray((data as FhemJsonList2Response).Results)
  ) {
    throw new Error('Unexpected FHEM jsonlist2 payload: missing Results array.');
  }

  return data as FhemJsonList2Response;
}
