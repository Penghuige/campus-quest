import { apiRequest, type ApiRequestInit } from '@/lib/api';
import { getAuthEpoch } from '@/lib/accessToken';
import type { components } from '@/lib/api/schema';

type Schema = components['schemas'];
export type MentorSummaryDto = Schema['MentorSummary'];
export type MentorDetailDto = Schema['MentorDetail'];
export type MentorListDto = Schema['MentorListResponse'];
export type MentorGuidanceState = MentorSummaryDto['guidance_state'];
export type MentorWorkMode = MentorSummaryDto['work_mode'];

const encoded = encodeURIComponent;

async function request<T>(path: string, init?: ApiRequestInit): Promise<T> {
  const epoch = getAuthEpoch();
  const result = await apiRequest<T>(path, { signal: AbortSignal.timeout(15_000), ...init, cache: 'no-store' });
  if (epoch !== getAuthEpoch()) throw new DOMException('账号会话已改变', 'AbortError');
  return result;
}

export const getPublicMentors = (params: URLSearchParams) =>
  request<MentorListDto>(`/api/v1/ie/mentors${params.size ? `?${params}` : ''}`);

export const getPublicMentor = (id: string) =>
  request<MentorDetailDto>(`/api/v1/ie/mentors/${encoded(id)}`);
