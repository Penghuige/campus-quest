"use client";
/**
 * Pre-claim submission requirements: students should know the file formats,
 * size cap, required columns and template BEFORE spending a claim slot.
 * Pure presentation over the task detail's safe requirement fields.
 */
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  FILE_TYPE_LABELS,
  formatFileSize,
  type FileTypeKey,
} from "@/lib/api/submissions";
import { downloadSubmissionTemplate } from "@/features/submissions/templateDownload";

export interface ColumnRequirement {
  name: string;
  type: string;
  unique?: boolean;
  nullable?: boolean;
  max_null_ratio?: number | null;
}

export interface SubmissionRequirementsProps {
  taskId: string;
  allowedFileTypes: string[];
  maxFileSizeBytes: number | null;
  requiredColumns: ColumnRequirement[];
  optionalColumns: ColumnRequirement[];
  allowExtraColumns?: boolean;
  minRows?: number | null;
  maxRows?: number | null;
}

const COLUMN_TYPE_LABELS: Record<string, string> = {
  string: "文本",
  integer: "整数",
  number: "数字",
  boolean: "是/否",
  datetime: "日期时间",
};

function columnTypeLabel(type: string): string {
  return COLUMN_TYPE_LABELS[type] ?? type;
}

function formatList(labels: string[]): string {
  return labels.length > 0 ? labels.join(" / ") : "—";
}

export function SubmissionRequirements({
  taskId,
  allowedFileTypes,
  maxFileSizeBytes,
  requiredColumns,
  optionalColumns,
  allowExtraColumns = false,
  minRows = null,
  maxRows = null,
}: SubmissionRequirementsProps) {
  const [templateBusy, setTemplateBusy] = useState(false);
  const [templateError, setTemplateError] = useState<string | null>(null);
  const formats = allowedFileTypes.map(
    (type) => FILE_TYPE_LABELS[type as FileTypeKey] ?? type,
  );
  const hasCsv = allowedFileTypes.includes("CSV");
  const hasSchema = requiredColumns.length > 0 || optionalColumns.length > 0;
  const structured = allowedFileTypes.some((type) =>
    ["CSV", "XLSX", "SQLITE"].includes(type),
  );

  async function onDownloadTemplate() {
    if (templateBusy) {
      return;
    }
    setTemplateBusy(true);
    setTemplateError(null);
    try {
      const download = await downloadSubmissionTemplate(taskId);
      const url = URL.createObjectURL(download.blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = download.filename;
      anchor.rel = "noopener";
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch {
      setTemplateError("模板下载失败，请稍后重试。");
    } finally {
      setTemplateBusy(false);
    }
  }

  return (
    <section className="section submission-requirements" aria-label="提交要求">
      <h2 className="section-title">提交要求</h2>
      <dl className="fact-rows requirements-facts">
        <div className="fact-row">
          <dt className="fact-label">支持格式</dt>
          <dd className="fact-value">{formatList(formats)}</dd>
        </div>
        {maxFileSizeBytes !== null ? (
          <div className="fact-row">
            <dt className="fact-label">单个文件最大</dt>
            <dd className="fact-value">{formatFileSize(maxFileSizeBytes)}</dd>
          </div>
        ) : null}
        {minRows !== null || maxRows !== null ? (
          <div className="fact-row">
            <dt className="fact-label">数据行数</dt>
            <dd className="fact-value">
              {minRows !== null && maxRows !== null
                ? `${minRows} – ${maxRows} 行`
                : minRows !== null
                  ? `至少 ${minRows} 行`
                  : `最多 ${maxRows} 行`}
            </dd>
          </div>
        ) : null}
      </dl>

      {hasSchema ? (
        <div className="requirements-columns">
          {requiredColumns.length > 0 ? (
            <div>
              <h3 className="requirements-subtitle">必需列</h3>
              <ul className="requirements-column-list">
                {requiredColumns.map((column) => (
                  <ColumnChip key={column.name} column={column} required />
                ))}
              </ul>
            </div>
          ) : null}
          {optionalColumns.length > 0 ? (
            <div>
              <h3 className="requirements-subtitle">选填列</h3>
              <ul className="requirements-column-list">
                {optionalColumns.map((column) => (
                  <ColumnChip key={column.name} column={column} />
                ))}
              </ul>
            </div>
          ) : null}
          <p className="field-hint">
            {allowExtraColumns
              ? "除以上列外，也可以包含额外列；校验会检查列类型与重复值。"
              : "表头列名需与任务要求一致；多余列、类型或重复值会按任务校验规则检查。"}
          </p>
        </div>
      ) : (
        <p className="field-hint">
          {structured
            ? "该任务未提供列结构要求，按任务说明提交即可；系统会检查文件格式与完整性。"
            : "这是文档类提交任务，系统会检查文件完整性，再由老师人工审阅内容。"}
        </p>
      )}

      {hasCsv ? (
        <div className="requirements-template">
          <Button
            variant="secondary"
            disabled={templateBusy}
            aria-busy={templateBusy}
            onClick={() => void onDownloadTemplate()}
          >
            {templateBusy ? <span className="spinner" aria-hidden="true" /> : null}
            <span>下载 CSV 提交模板</span>
          </Button>
          <span className="field-hint">
            模板已按列顺序写好表头，可以直接填写后上传。
          </span>
          {templateError !== null ? (
            <p className="field-error" role="alert">
              {templateError}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function ColumnChip({
  column,
  required = false,
}: {
  column: ColumnRequirement;
  required?: boolean;
}) {
  const flags: string[] = [columnTypeLabel(column.type)];
  if (column.unique) {
    flags.push("唯一");
  }
  if (column.nullable) {
    flags.push("可空");
  }
  return (
    <li className="requirement-column" data-required={required ? "true" : undefined}>
      <span className="requirement-column-name mono">{column.name}</span>
      <span className="requirement-column-meta">{flags.join(" · ")}</span>
    </li>
  );
}