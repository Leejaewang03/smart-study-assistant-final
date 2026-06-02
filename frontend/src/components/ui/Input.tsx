import { ChangeEvent, InputHTMLAttributes, useId, useState } from 'react';

// onChange 시그니처를 우리가 직접 지정하므로 네이티브 onChange 만 제외하고 상속
type BaseInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange'>;

export interface InputProps extends BaseInputProps {
  label: string;
  value: string;
  onChange: (e: ChangeEvent<HTMLInputElement>) => void;
  error?: string;
  /** type="password" 일 때 우측에 보기/숨기기 토글 버튼을 표시 */
  showPasswordToggle?: boolean;
}

export default function Input({
  label,
  type = 'text',
  value,
  onChange,
  error,
  showPasswordToggle = false,
  id,
  className,
  ...rest
}: InputProps) {
  // label↔input 연결용 id. 사용자가 지정하지 않으면 자동 생성
  const autoId = useId();
  const inputId = id ?? autoId;

  // 비밀번호 표시 토글 상태 (showPasswordToggle 가 false 면 사용되지 않음)
  const [visible, setVisible] = useState(false);

  const isPassword = type === 'password';
  const withToggle = isPassword && showPasswordToggle;
  // 토글로 열려있으면 type 을 text 로 바꿔 실제 글자가 보이게 함
  const effectiveType = withToggle && visible ? 'text' : type;

  const borderStyle = error
    ? 'border-red-400 focus:border-red-500 focus:ring-red-200'
    : 'border-gray-300 focus:border-violet-500 focus:ring-violet-500 dark:border-gray-600';

  return (
    <div className="w-full">
      <label
        htmlFor={inputId}
        className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300"
      >
        {label}
      </label>

      <div className="relative">
        <input
          id={inputId}
          type={effectiveType}
          value={value}
          onChange={onChange}
          aria-invalid={!!error}
          aria-describedby={error ? `${inputId}-error` : undefined}
          className={[
            'w-full rounded-lg border bg-white px-4 py-3 text-gray-900 placeholder-gray-400 dark:bg-gray-700 dark:text-gray-100 dark:placeholder-gray-400',
            'outline-none transition focus:ring-2',
            withToggle ? 'pr-12' : '',
            borderStyle,
            className ?? '',
          ].join(' ')}
          {...rest}
        />

        {withToggle && (
          <button
            type="button"
            tabIndex={-1}
            onClick={() => setVisible((v) => !v)}
            aria-label={visible ? '비밀번호 숨기기' : '비밀번호 표시'}
            className="absolute inset-y-0 right-0 flex items-center px-3 text-gray-400 hover:text-gray-600"
          >
            {visible ? <EyeOffIcon /> : <EyeIcon />}
          </button>
        )}
      </div>

      {error && (
        <p id={`${inputId}-error`} className="mt-1 text-xs text-red-500">
          {error}
        </p>
      )}
    </div>
  );
}

// --- 아이콘 (별도 라이브러리 없이 인라인 SVG) ---
function EyeIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function EyeOffIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M9.88 9.88a3 3 0 0 0 4.24 4.24" />
      <path d="M10.73 5.08A11 11 0 0 1 12 5c6.5 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
      <path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3.5 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
      <line x1="2" y1="2" x2="22" y2="22" />
    </svg>
  );
}
