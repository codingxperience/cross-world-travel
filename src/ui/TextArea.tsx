import { useId, type TextareaHTMLAttributes } from 'react'
import { cn } from '@/lib/cn'
import { useI18n } from '@/state/store'

type TextAreaProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange'> & {
  label: string
  value: string
  onChange: (value: string) => void
  hint?: string
  containerClassName?: string
}

/** Multi-line companion to TextField, with a live character count when a limit is set. */
export function TextArea({ label, value, onChange, hint, maxLength, containerClassName, id, className, ...input }: TextAreaProps) {
  const { num } = useI18n()
  const autoId = useId()
  const fieldId = id ?? autoId
  const hintId = `${fieldId}-hint`
  return (
    <div className={containerClassName}>
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <label htmlFor={fieldId} className="text-[13px] font-medium text-fg-muted">
          {label}
        </label>
        {maxLength && (
          <span className="text-[11.5px] tabular-nums text-fg-subtle" aria-hidden>
            {num(value.length)} / {num(maxLength)}
          </span>
        )}
      </div>
      <textarea
        id={fieldId}
        value={value}
        maxLength={maxLength}
        aria-describedby={hint ? hintId : undefined}
        dir="auto"
        onChange={(event) => onChange(event.target.value)}
        className={cn(
          'block min-h-[104px] w-full resize-none rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3.5 text-[15px] leading-relaxed text-fg outline-none transition-colors duration-200 placeholder:text-fg-subtle focus:border-brand-orange/70 focus:bg-white/[0.06] focus-visible:outline-none',
          className,
        )}
        {...input}
      />
      {hint && (
        <p id={hintId} className="mt-2 text-[12.5px] text-fg-subtle">
          {hint}
        </p>
      )}
    </div>
  )
}
