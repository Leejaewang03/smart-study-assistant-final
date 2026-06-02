"""인증 유틸리티: 비밀번호 해시(bcrypt) + JWT 토큰 발급/검증."""
import os
from datetime import datetime, timedelta, timezone

import bcrypt
import jwt

# JWT 서명에 쓸 비밀키. 운영에서는 반드시 .env 의 JWT_SECRET 로 덮어쓴다.
JWT_SECRET = os.getenv("JWT_SECRET", "dev-secret-change-me")
JWT_ALGORITHM = "HS256"
# 토큰 유효기간(분). 기본 7일.
ACCESS_TOKEN_EXPIRE_MINUTES = int(os.getenv("JWT_EXPIRE_MINUTES", str(60 * 24 * 7)))


def hash_password(password: str) -> str:
    """평문 비밀번호를 bcrypt 해시로 변환해 문자열로 반환한다."""
    salt = bcrypt.gensalt()
    digest = bcrypt.hashpw(password.encode("utf-8"), salt)
    return digest.decode("utf-8")


def verify_password(password: str, password_hash: str) -> bool:
    """평문 비밀번호가 저장된 해시와 일치하는지 확인한다."""
    try:
        return bcrypt.checkpw(
            password.encode("utf-8"), password_hash.encode("utf-8")
        )
    except ValueError:
        return False


def create_access_token(user_id: int) -> str:
    """user_id 를 subject 로 담은 JWT 액세스 토큰을 발급한다."""
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(user_id),
        "iat": now,
        "exp": now + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


def decode_access_token(token: str) -> int | None:
    """토큰을 검증하고 user_id 를 돌려준다. 유효하지 않으면 None."""
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
    except jwt.PyJWTError:
        return None

    sub = payload.get("sub")
    if sub is None:
        return None
    try:
        return int(sub)
    except (TypeError, ValueError):
        return None
