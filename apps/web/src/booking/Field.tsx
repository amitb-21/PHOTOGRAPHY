import { useId, type ReactNode } from 'react';

/** After a failed check, the first wrong field takes focus, so it is read out with its message. */
export const focusInvalid = () =>
  requestAnimationFrame(() => document.querySelector<HTMLElement>('.bk-form [aria-invalid="true"]')?.focus());

/** A labelled control with an optional hint and an error that screen readers are told about. */
export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: (props: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean }) => ReactNode;
}) {
  const id = useId();
  const described = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;
  return (
    <div className="bk-field">
      <label htmlFor={id}>{label}</label>
      {children({ id, 'aria-describedby': described, 'aria-invalid': error ? true : undefined })}
      {hint && (
        <p id={`${id}-hint`} className="bk-hint">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="bk-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
