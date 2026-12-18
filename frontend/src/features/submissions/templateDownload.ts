/**
 * The submission CSV template download (owner request 2026-10-16;
 * contract from the reviewer's task brief): GET
 * /api/v1/tasks/{id}/submission-template answers a text/csv ATTACHMENT
 * (BOM-prefixed UTF-8 so Excel opens the Chinese headers correctly) —
 * the student-side button that hands over exactly the columns this
 * task's submission schema expects.
 *
 * Access shape: the endpoint rides the shared authenticated API transport
 * (`lib/api.ts`), so the download gets the memory bearer, the one-shot
 * 401 refresh retry, and typed error envelopes like every other request,
 * then hands the browser an object URL with the response's filename. The
 * object URL revokes after the click (no leak).
 */
import { apiDownload } from "@/lib/api";

/** Response metadata the caller surfaces (the filename hint). */
export interface TemplateDownload {
  blob: Blob;
  filename: string;
}

/** Pull the filename out of Content-Disposition (attachment; ...). */
export function templateFilenameFromDisposition(
  disposition: string | null,
  fallback: string,
): string {
  if (disposition === null) {
    return fallback;
  }
  const match = /filename\*?=(?:UTF-8''|")?([^";]+)/i.exec(disposition);
  return match === null ? fallback : decodeURIComponent(match[1].replace(/"$/, ""));
}

/** Fetch this task's submission template as a downloadable blob. */
export async function downloadSubmissionTemplate(
  taskId: string,
): Promise<TemplateDownload> {
  const { blob, headers } = await apiDownload(
    `/api/v1/tasks/${encodeURIComponent(taskId)}/submission-template`,
    { headers: { Accept: "text/csv" } },
  );
  return {
    blob,
    filename: templateFilenameFromDisposition(
      headers.get("Content-Disposition"),
      "submission-template.csv",
    ),
  };
}
