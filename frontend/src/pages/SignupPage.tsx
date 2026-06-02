import { ChangeEvent, FormEvent, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import Input from '../components/ui/Input';
import Button from '../components/ui/Button';
import type { FormErrors, SignupFormData } from '../types/auth';
import { signup } from '../lib/api';
import { saveAuth } from '../lib/auth';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validate(data: SignupFormData): FormErrors {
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

  if (!data.passwordConfirm) {
    errors.passwordConfirm = '비밀번호 확인을 입력해주세요.';
  } else if (data.password !== data.passwordConfirm) {
    errors.passwordConfirm = '비밀번호가 일치하지 않습니다.';
  }

  return errors;
}

type TouchedMap = Record<keyof SignupFormData, boolean>;

export default function SignupPage() {
  const navigate = useNavigate();
  const [form, setForm] = useState<SignupFormData>({
    email: '',
    password: '',
    passwordConfirm: '',
  });
  const [touched, setTouched] = useState<TouchedMap>({
    email: false,
    password: false,
    passwordConfirm: false,
  });
  const [submitting, setSubmitting] = useState(false);

  const errors = useMemo(() => validate(form), [form]);
  const isValid = Object.keys(errors).length === 0;

  const handleChange =
    (field: keyof SignupFormData) => (e: ChangeEvent<HTMLInputElement>) => {
      setForm((prev) => ({ ...prev, [field]: e.target.value }));
    };

  const handleBlur = (field: keyof SignupFormData) => () => {
    setTouched((prev) => ({ ...prev, [field]: true }));
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setTouched({ email: true, password: true, passwordConfirm: true });
    if (!isValid || submitting) return;

    setSubmitting(true);
    try {
      const result = await signup(form.email, form.password);
      saveAuth(result.access_token, result.user);
      toast.success('회원가입이 완료되었습니다');
      navigate('/documents');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '회원가입에 실패했습니다');
    } finally {
      setSubmitting(false);
    }
  };

  // 비밀번호 확인은 "값이 한 글자라도 들어오면" 즉시 에러를 보여줌 (실시간 검증)
  const passwordConfirmError =
    touched.passwordConfirm || form.passwordConfirm.length > 0
      ? errors.passwordConfirm
      : undefined;

  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50 px-4 dark:bg-gray-900">
      <div className="w-full max-w-[400px] rounded-2xl bg-white p-8 shadow-lg dark:bg-gray-800">
        <div className="mb-8 text-center">
          <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">
            PDF Chat
          </h1>
          <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
            계정을 만들어 시작해보세요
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
            placeholder="6자 이상 입력하세요"
            autoComplete="new-password"
            showPasswordToggle
            error={touched.password ? errors.password : undefined}
          />

          <Input
            label="비밀번호 확인"
            type="password"
            value={form.passwordConfirm}
            onChange={handleChange('passwordConfirm')}
            onBlur={handleBlur('passwordConfirm')}
            placeholder="비밀번호를 다시 입력하세요"
            autoComplete="new-password"
            showPasswordToggle
            error={passwordConfirmError}
          />

          <Button type="submit" disabled={!isValid || submitting}>
            {submitting ? '가입 중...' : '회원가입'}
          </Button>
        </form>

        <p className="mt-6 text-center text-sm text-gray-600 dark:text-gray-400">
          이미 계정이 있으신가요?{' '}
          <Link
            to="/login"
            className="font-medium text-violet-600 hover:text-violet-700"
          >
            로그인
          </Link>
        </p>
      </div>
    </div>
  );
}
