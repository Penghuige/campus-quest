import { apiRequest } from "@/lib/api";
import { getAuthEpoch } from "@/lib/accessToken";
import type { components } from "@/lib/api/schema";

export type MentorProfileStateDto = components["schemas"]["MentorProfileState"];
export type MentorProfileFieldsDto = components["schemas"]["MentorFields"];
export type MentorProfileSaveDto = components["schemas"]["MentorProfileSave"];
export type MentorApplicationStateDto = components["schemas"]["MentorApplicationState"];
export type MentorApplicationSubmitDto = components["schemas"]["MentorApplicationSubmit"];
export type MentorApplicationQueueDto = components["schemas"]["MentorApplicationQueue"];
export type MentorApplicationDetailDto = components["schemas"]["MentorApplicationDetail"];
export type MentorDecisionDto = components["schemas"]["MentorDecision"];
export type MentorRejectionDto = components["schemas"]["MentorRejection"];

const SELF_PATH = "/api/v1/ie/me/mentor-profile";
const APPLY_PATH = "/api/v1/ie/me/mentor-applications";
const ADMIN_PATH = "/api/v1/admin/ie/mentor-applications";

async function inMentorSession<T>(request: () => Promise<T>): Promise<T> {
  const epoch = getAuthEpoch();
  const result = await request();
  if (epoch !== getAuthEpoch()) throw new DOMException("账号会话已改变", "AbortError");
  return result;
}

export function getMentorProfile(): Promise<MentorProfileStateDto> {
  return inMentorSession(() =>
    apiRequest<MentorProfileStateDto>(SELF_PATH, { cache: "no-store" }),
  );
}

export function saveMentorProfile(body: MentorProfileSaveDto): Promise<MentorProfileStateDto> {
  return inMentorSession(() =>
    apiRequest<MentorProfileStateDto>(SELF_PATH, { method: "PUT", body }),
  );
}

export function submitMentorApplication(
  profileVersion: number,
): Promise<MentorApplicationStateDto> {
  const body: MentorApplicationSubmitDto = { profile_version: profileVersion };
  return inMentorSession(() =>
    apiRequest<MentorApplicationStateDto>(APPLY_PATH, { method: "POST", body }),
  );
}

export function listMentorApplications(
  query: { limit?: number; offset?: number } = {},
): Promise<MentorApplicationQueueDto> {
  const params = new URLSearchParams({
    limit: String(query.limit ?? 20),
    offset: String(query.offset ?? 0),
  });
  return inMentorSession(() =>
    apiRequest<MentorApplicationQueueDto>(`${ADMIN_PATH}?${params}`, {
      cache: "no-store",
    }),
  );
}

export function getMentorApplication(userId: string): Promise<MentorApplicationDetailDto> {
  return inMentorSession(() =>
    apiRequest<MentorApplicationDetailDto>(
      `${ADMIN_PATH}/${encodeURIComponent(userId)}`,
      { cache: "no-store" },
    ),
  );
}

export function approveMentorApplication(
  userId: string,
  version: number,
): Promise<MentorApplicationStateDto> {
  const body: MentorDecisionDto = { version };
  return inMentorSession(() =>
    apiRequest<MentorApplicationStateDto>(
      `${ADMIN_PATH}/${encodeURIComponent(userId)}/approve`,
      { method: "POST", body },
    ),
  );
}

export function rejectMentorApplication(
  userId: string,
  version: number,
  comment: string,
): Promise<MentorApplicationStateDto> {
  const body: MentorRejectionDto = { version, comment };
  return inMentorSession(() =>
    apiRequest<MentorApplicationStateDto>(
      `${ADMIN_PATH}/${encodeURIComponent(userId)}/reject`,
      { method: "POST", body },
    ),
  );
}
