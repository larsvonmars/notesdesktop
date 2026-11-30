'use client'

import { forwardRef, type InputHTMLAttributes } from 'react'

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  error?: string
  label?: string
  /** Helper text shown between the label and the field. */
  hint?: string
}

const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ error, label, hint, className = '', id, ...props }, ref) => {
    const inputId = id || (label ? label.toLowerCase().replace(/\s+/g, '-') : undefined)
    const hintId = hint ? `${inputId}-hint` : undefined
    const errorId = error ? `${inputId}-error` : undefined
    const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined

    return (
      <div className="flex flex-col gap-1.5">
        {label && (
          <label htmlFor={inputId} className="text-[13px] font-medium text-foreground">
            {label}
          </label>
        )}
        {hint && (
          <p id={hintId} className="text-xs leading-5 text-muted">
            {hint}
          </p>
        )}
        <input
          ref={ref}
          id={inputId}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={[
            'glass-input h-10 w-full rounded-md px-3.5 text-sm text-foreground',
            'disabled:cursor-not-allowed disabled:opacity-50',
            error ? 'border-danger hover:border-danger' : '',
            className,
          ].join(' ')}
          {...props}
        />
        {error && (
          <p id={errorId} className="text-xs leading-5 text-danger" role="alert">
            {error}
          </p>
        )}
      </div>
    )
  },
)

Input.displayName = 'Input'

export { Input }
export type { InputProps }
