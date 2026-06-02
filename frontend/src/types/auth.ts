// 로그인 폼 상태
export interface LoginFormData {
  email: string;
  password: string;
}

// 회원가입 폼 상태 (비밀번호 확인 포함)
export interface SignupFormData {
  email: string;
  password: string;
  passwordConfirm: string;
}

// 폼 필드별 에러 메시지. 없으면 해당 키 자체를 생략한다.
export interface FormErrors {
  email?: string;
  password?: string;
  passwordConfirm?: string;
}
