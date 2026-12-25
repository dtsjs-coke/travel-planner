import { useId, type InputHTMLAttributes, type ReactNode, type Ref, type TextareaHTMLAttributes } from 'react'
import { cx } from './cx'
import { inputClass } from './inputClass'

export function Label({ htmlFor, children, className }: { htmlFor?: string; children: ReactNode; className?: string }) {
  const Tag = htmlFor ? 'label' : 'p'
  return (
    <Tag htmlFor={htmlFor} className={cx('mt-5 mb-2 block text-14 font-bold first:mt-0', className)}>
      {children}
    </Tag>
  )
}

interface FieldExtra {
  /** 칸마다 반드시 붙인다. 예시 글은 이름표를 대신하지 못한다. */
  label: ReactNode
  /** 틀렸을 때의 글. 있으면 `aria-invalid`가 된다. 초점은 `ref`로 옮긴다. */
  error?: string | null
  hint?: ReactNode
}

function Wrap({ id, label, error, hint, children }: FieldExtra & { id: string; children: ReactNode }) {
  return (
    <div className="mt-5 first:mt-0">
      <Label htmlFor={id} className="mt-0">{label}</Label>
      {children}
      {hint && <p className="mt-1.5 text-13 text-ink-2">{hint}</p>}
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-2 text-14 font-bold text-red">
          {error}
        </p>
      )}
    </div>
  )
}

export function TextField({ label, error, hint, className, id, ref, ...rest }: InputHTMLAttributes<HTMLInputElement> & FieldExtra & { ref?: Ref<HTMLInputElement> }) {
  const auto = useId()
  const fieldId = id ?? auto
  return (
    <Wrap id={fieldId} label={label} error={error} hint={hint}>
      <input
        {...rest}
        ref={ref}
        id={fieldId}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${fieldId}-error` : undefined}
        className={cx(inputClass, className)}
      />
    </Wrap>
  )
}

/** 76px에서 240px까지 저절로 늘어난다. */
export function TextAreaField({ label, error, hint, className, id, ref, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & FieldExtra & { ref?: Ref<HTMLTextAreaElement> }) {
  const auto = useId()
  const fieldId = id ?? auto
  return (
    <Wrap id={fieldId} label={label} error={error} hint={hint}>
      <textarea
        {...rest}
        ref={ref}
        id={fieldId}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${fieldId}-error` : undefined}
        className={cx(inputClass, 'max-h-60 min-h-19 resize-none [field-sizing:content]', className)}
      />
    </Wrap>
  )
}
