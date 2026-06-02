import { ChangeEvent, FormEvent, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import Input from '../components/ui/Input';
import Button from '../components/ui/Button';
import type { FormErrors, LoginFormData } from '../types/auth';
import { login } from '../lib/api';
import { saveAuth } from '../lib/auth';

// 이메일 형식 검증용 정규식 (간단한 RFC 5322 근사)
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validate(data: LoginFormData): FormErrors {
  const errors: FormErrors = {};

  if (!data.email) {
    errors.email = '이메일을 입력해주세요.';
  } else if (!EMAIL_REGEX.test(data.email)) {
    errors.email = '올바른 이메일 형식이 아닙니다.';
  }

  if (!data.password) {
    errors.password = '비밀번호를 입력해주세요.';
  } else if (data.password.length < 6) {
    errors.password = '비밀번호는 6자 이상이어야 합니다.';
  }

  return errors;
}

// 각 필드 단위의 "사용자가 한 번이라도 건드렸는가" 플래그
type TouchedMap = Record<keyof LoginFormData, boolean>;

export default function LoginPage() {
  const navigate = useNavigate();
  const [form, setForm] = useState<LoginFormData>({ email: '', password: '' });
  const [touched, setTouched] = useState<TouchedMap>({
    email: false,
    password: false,
  });
  const [submitting, setSubmitting] = useState(false);

  // 폼 값이 바뀔 때마다 에러를 다시 계산 (실시간 검증)
  const errors = useMemo(() => validate(form), [form]);
  const isValid = Object.keys(errors).length === 0;

  const handleChange =
    (field: keyof LoginFormData) => (e: ChangeEvent<HTMLInputElement>) => {
      setForm((prev) => ({ ...prev, [field]: e.target.value }));
    };

  // blur 시점에 touched 를 켜서 그제서야 에러 메시지를 노출 (초기 진입시 빨간 글씨 방지)
  const handleBlur = (field: keyof LoginFormData) => () => {
    setTouched((prev) => ({ ...prev, [field]: true }));
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    // 제출 시도 시에는 모든 필드를 touched 로 표시해 누락 에러도 보여줌
    setTouched({ email: true, password: true });
    if (!isValid || submitting) return;

    setSubmitting(true);
    try {
      const result = await login(form.email, form.password);
      saveAuth(result.access_token, result.user);
      toast.success('로그인되었습니다');
      navigate('/documents');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '로그인에 실패했습니다');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50 px-4 dark:bg-gray-900">
      <div className="w-full max-w-[400px] rounded-2xl bg-white p-8 shadow-lg dark:bg-gray-800">
        <div className="mb-8 text-center">
          <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">
            PDF Chat
          </h1>
          <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
            로그인하고 PDF를 업로드 해보세요
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5" noValidate>
          <Input
            label="이메일"
            type="email"
            value={form.email}
            onChange={handleChange('email')}
            onBlur={handleBlur('email')}
            placeholder="이메일을 입력하세요"
            autoComplete="email"
            error={touched.email ? errors.email : undefined}
          />

          <Input
            label="비밀번호"
            type="password"
            value={form.password}
            onChange={handleChange('password')}
            onBlur={handleBlur('password')}
            placeholder="비밀번호를 입력하세요"
            autoComplete="current-password"
            showPasswordToggle
            error={touched.password ? errors.password : undefined}
          />

          <Button type="submit" disabled={!isValid || submitting}>
            {submitting ? '로그인 중...' : '로그인'}
          </Button>
        </form>

        <p className="mt-6 text-center text-sm text-gray-600 dark:text-gray-400">
          계정이 없으신가요?{' '}
          <Link
            to="/signup"
            className="font-medium text-violet-600 hover:text-violet-700"
          >
            회원가입
          </Link>
        </p>
      </div>
    </div>
  );
}
