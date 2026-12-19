"use client";
/**
 * Shared file picker: presents a Chinese-styled trigger and selected-file
 * summary while keeping a single native <input type="file"> underneath
 * (keyboard operable, accessible name via the associated label).
 *
 * Callers that need to re-arm the same file after a reset should pass a
 * changing `resetKey` (the input is remounted when it changes).
 */
import { useId } from "react";

export interface FilePickerProps {
  id?: string;
  accept?: string;
  disabled?: boolean;
  /** Text shown when no file has been chosen. */
  emptyText?: string;
  /** Text on the trigger button/label. */
  buttonText?: string;
  /** Selected file's display name, or null when nothing is selected. */
  filename?: string | null;
  /** Optional supplemental line (size, progress, limitation). */
  hint?: string;
  /** Accessible description ids. */
  describedBy?: string;
  /** Pass a changing value to clear the underlying input (same-file re-pick). */
  resetKey?: string | number;
  /** Optional extra class for layout context. */
  className?: string;
  onChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
}

export function FilePicker({
  id,
  accept,
  disabled = false,
  emptyText = "未选择文件",
  buttonText = "选择文件",
  filename = null,
  hint,
  describedBy,
  resetKey,
  className,
  onChange,
}: FilePickerProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const hintId = hint !== undefined ? `${inputId}-hint` : undefined;
  const describedByIds = [describedBy, hintId].filter(Boolean).join(" ") || undefined;

  return (
    <div
      className={className ? `file-picker ${className}` : "file-picker"}
      data-disabled={disabled ? "true" : undefined}
    >
      <div className="file-picker-control">
        <input
          key={resetKey}
          id={inputId}
          className="file-picker-input"
          type="file"
          accept={accept}
          disabled={disabled}
          aria-describedby={describedByIds}
          onChange={onChange}
        />
        <label
          htmlFor={inputId}
          className="file-picker-button"
          aria-disabled={disabled || undefined}
        >
          {buttonText}
        </label>
        <span
          className="file-picker-name"
          data-empty={filename === null || filename === "" ? "true" : undefined}
        >
          {filename !== null && filename !== "" ? filename : emptyText}
        </span>
      </div>
      {hint !== undefined ? (
        <p id={hintId} className="field-hint">
          {hint}
        </p>
      ) : null}
    </div>
  );
}