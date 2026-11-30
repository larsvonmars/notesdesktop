'use client'

import { useState, forwardRef } from 'react'
import { Eye, EyeOff, Lock } from 'lucide-react'

interface PasswordFieldProps {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  autoComplete: 'current-password' | 'new-password'
  hint?: string
  error?: string
  minLength?: number
  placeholder?: string
}

/**
 * Password input with a visible label, an optional hint, inline error and a
 * toggle to reveal what was typed.
 */
const PasswordField = forwardRef<HTMLInputElement, PasswordFieldProps>(
  ({ id, label, value, onChange, autoComplete, hint, error, minLength, placeholder = '••••••••' }, ref) => {
    const [visible, setVisible] = useState(false)
    const hintId = hint ? `${id}-hint` : undefined
    const errorId = error ? `${id}-error` : undefined
    const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined

    return (
      <div>
        <label htmlFor={id} className="mb-1.5 block text-[13px] font-medium text-foreground">
          {label}
        </label>
        <div className="relative">
          <Lock
            aria-hidden
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
          />
          <input
            ref={ref}
            id={id}
            type={visible ? 'text' : 'password'}
            autoComplete={autoComplete}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            required
            minLength={minLength}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy}
            className={`glass-input h-11 pl-10 pr-12 text-sm ${error ? 'border-danger' : ''}`}
            placeholder={placeholder}
          />
          <button
            type="button"
            onClick={() => setVisible((current) => !current)}
            aria-label={visible ? 'Hide password' : 'Show password'}
            aria-pressed={visible}
            className="absolute right-1 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-sm text-muted transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
          >
            {visible ? (
              <EyeOff className="h-4 w-4" aria-hidden />
            ) : (
              <Eye className="h-4 w-4" aria-hidden />
            )}
          </button>
        </div>
        {hint && !error && (
          <p id={hintId} className="mt-1.5 text-xs leading-5 text-muted">
            {hint}
          </p>
        )}
        {error && (
          <p id={errorId} className="mt-1.5 text-xs leading-5 text-danger" role="alert">
            {error}
          </p>
        )}
      </div>
    )
  },
)

PasswordField.displayName = 'PasswordField'

export default PasswordField
