import { apiClient } from './client';

export async function checkHealth(signal: AbortSignal): Promise<void> {
  const { data } = await apiClient.get<unknown>('/health', { signal });

  if (
    typeof data !== 'object' || data === null ||
    !('application' in data) || data.application !== 'AgriPak' ||
    !('status' in data) || data.status !== 'operational'
  ) {
    throw new Error('Unexpected AgriPak health response.');
  }
}
