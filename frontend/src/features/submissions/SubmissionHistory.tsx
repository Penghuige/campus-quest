"use client";
/**
 * Claim submission history: every version the student uploaded, its
 * validation/review outcome, the teacher's note (when returned/changed),
 * and a download action. Used on the claim detail page for both active
 * (waiting/under-review/revision) and completed claims.
 */
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { formatFileSize, type FileTypeKey, FILE_TYPE_LABELS } from "@/lib/api/submissions";
import { formatDeadlineDateTime, parseServerInstant } from "@/lib/time";

export interface SubmissionHistoryItem {
  id: string;
  version: number;
  original_filename: string;
  declared_type: string;
  file_size: number;
  submitted_at: string;
  validation_status: string;
  review_status: string;
  review_note?: string | null;
  reviewed_at?: string | null;
}

interface SubmissionHistoryProps {
  items: SubmissionHistoryItem[];
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  onDownload: (submissionId: string) => Promise<void>;
}

const VALIDATION_LABELS: Record<string, { label: string; tone: string }> = {
  UPLOADED: { label: "已上传", tone: "muted" },
  VALIDATING: { label: "校验中", tone: "info" },
  VALIDATED: { label: "校验通过", tone: "success" },
  VALIDATION_FAILED: { label: "校验未通过", tone: "danger" },
};

const REVIEW_LABELS: Record<string, { label: string; tone: string }> = {
  PENDING_REVIEW: { label: "待老师审核", tone: "info" },
  UNDER_REVIEW: { label: "审核中", tone: "info" },
  APPROVED: { label: "审核通过", tone: "success" },
  REVISION_REQUIRED: { label: "已退回修改", tone: "warning" },
};

function typeLabel(type: string): string {
  return FILE_TYPE_LABELS[type as FileTypeKey] ?? type;
}

export function SubmissionHistory({
  items,
  loading = false,
  error = null,
  onRetry,
  onDownload,
}: SubmissionHistoryProps) {
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  if (loading) {
    return (
      <section className="section" aria-label="提交记录">
        <h2 className="section-title">提交记录</h2>
        <span className="skeleton skeleton-line" />
        <span className="skeleton skeleton-line" data-width="narrow" />
      </section>
    );
  }

  if (error !== null) {
    return (
      <section className="section" aria-label="提交记录">
        <h2 className="section-title">提交记录</h2>
        <div className="alert alert-error" role="alert">
          <p>{error}</p>
          {onRetry !== undefined ? (
            <Button variant="secondary" onClick={onRetry}>
              重新加载提交记录
            </Button>
          ) : null}
        </div>
      </section>
    );
  }

  if (items.length === 0) {
    return (
      <section className="section" aria-label="提交记录">
        <h2 className="section-title">提交记录</h2>
        <p className="field-hint">还没有提交版本。上传文件并校验通过后会在这里留下记录。</p>
      </section>
    );
  }

  async function download(id: string) {
    if (downloadingId !== null) {
      return;
    }
    setDownloadingId(id);
    setDownloadError(null);
    try {
      await onDownload(id);
    } catch {
      setDownloadError("文件下载失败，请稍后重试。");
    } finally {
      setDownloadingId(null);
    }
  }

  const newestVersion = Math.max(...items.map((item) => item.version));

  return (
    <section className="section" aria-label="提交记录">
      <h2 className="section-title">提交记录</h2>
      <p className="field-hint">
        每次重新提交都会生成新版本，老师审核的是标记为「最新」的版本；旧版本保留作记录。
      </p>
      <ol className="submission-history-list">
        {items.map((item) => {
          const validation = VALIDATION_LABELS[item.validation_status] ?? {
            label: item.validation_status,
            tone: "muted",
          };
          const review = REVIEW_LABELS[item.review_status] ?? {
            label: item.review_status,
            tone: "muted",
          };
          const isLatest = item.version === newestVersion;
          return (
            <li key={item.id} className="submission-history-item">
              <div className="submission-history-head">
                <span className="submission-version">v{item.version}</span>
                {isLatest ? <span className="badge badge-info">最新</span> : null}
                <span className="submission-filename" title={item.original_filename}>
                  {item.original_filename}
                </span>
                <span className={`badge badge-${validation.tone}`}>{validation.label}</span>
                <span className={`badge badge-${review.tone}`}>{review.label}</span>
              </div>
              <p className="submission-meta">
                {typeLabel(item.declared_type)} · {formatFileSize(item.file_size)} · 提交于{" "}
                {formatDeadlineDateTime(parseServerInstant(item.submitted_at))}
              </p>
              {item.review_note !== null && item.review_note !== undefined && item.review_note !== "" ? (
                <div className="submission-review-note">
                  <span className="field-label">老师批注</span>
                  <p>{item.review_note}</p>
                  {item.reviewed_at !== null && item.reviewed_at !== undefined ? (
                    <span className="field-hint">
                      审核于 {formatDeadlineDateTime(parseServerInstant(item.reviewed_at))}
                    </span>
                  ) : null}
                </div>
              ) : null}
              <div className="submission-history-actions">
                <Button
                  variant="secondary"
                  onClick={() => void download(item.id)}
                  disabled={downloadingId !== null}
                  aria-busy={downloadingId === item.id}
                >
                  {downloadingId === item.id ? (
                    <span className="spinner" aria-hidden="true" />
                  ) : null}
                  <span>下载文件</span>
                </Button>
              </div>
            </li>
          );
        })}
      </ol>
      {downloadError !== null ? (
        <p className="field-error" role="alert">
          {downloadError}
        </p>
      ) : null}
    </section>
  );
}