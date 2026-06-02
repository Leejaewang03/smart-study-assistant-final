import { ButtonHTMLAttributes, ReactNode } from 'react';

export type ButtonVariant = 'primary' | 'secondary';

// children 은 명시적으로 받기 위해 네이티브 children 만 제외하고 상속
export interface ButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  children: ReactNode;
  variant?: ButtonVariant;
}

export default function Button({
  children,
  variant = 'primary',
  type = 'button',
  disabled = false,
  className,
  ...rest
}: ButtonProps) {
  const base =
    'w-full rounded-lg py-3 font-medium transition focus:outline-none focus:ring-2 focus:ring-offset-1';

  // variant × disabled 조합별 스타일 (disabled 면 회색 + cursor-not-allowed)
  const variantClass: Record<ButtonVariant, string> = {
    primary: disabled
      ? 'bg-gray-300 text-white cursor-not-allowed'
      : 'bg-violet-600 hover:bg-violet-700 text-white focus:ring-violet-500',
    secondary: disabled
      ? 'bg-gray-200 text-gray-400 cursor-not-allowed'
      : 'bg-gray-100 hover:bg-gray-200 text-gray-700 focus:ring-gray-400',
  };

  return (
    <button
      type={type}
      disabled={disabled}
      className={[base, variantClass[variant], className ?? ''].join(' ')}
      {...rest}
    >
      {children}
    </button>
  );
}
