# ROUTA 실행 및 API 가이드

[프로젝트 소개](../README.md) · [프로젝트 구조](../PROJECT_STRUCTURE.md) · [환경 변수 예시](../.env.example)

모든 명령은 저장소 루트에서 실행합니다.

## 실행 방법

### 1. 사전 준비

- Node.js LTS와 npm이 필요하다. 서버 테스트는 `mock.module`을 쓰므로 Node.js 22.3 이상이 필요하다.
- PostgreSQL 호환 데이터베이스와 외부 API 키가 필요하다.
- `Client`, `Server` 폴더명은 대소문자를 구분한다.

### 2. 환경 변수 설정

루트의 `.env.example`을 복사해 루트에 `.env` 파일을 만들고 실제 값을 입력한다. `.env`는 Git에 커밋하지 않는다.

```bash
cp .env.example .env
```

현재 서버 설정에서 필요한 주요 변수는 다음과 같다.

| 변수 | 용도 |
| --- | --- |
| `DATABASE_URL` | PostgreSQL 연결 문자열 |
| `JWT_SECRET` | 32자 이상인 JWT 서명용 랜덤 문자열 |
| `FRONTEND_URL` | OAuth 완료 후 돌아올 프런트엔드 주소 |
| `HOST_PORT` | Express 서버 포트, 기본값 `18765` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL` | Google OAuth 설정 |
| `KAKAO_REST_API_KEY`, `KAKAO_CALLBACK_URL` | Kakao OAuth 및 지역 검색 설정 |
| `VITE_KAKAO_APP_KEY` | 브라우저에서 사용하는 Kakao Map JavaScript 키 |
| `ODSAY_SERVER_API_KEY` | 서버에서 사용하는 ODsay 대중교통 API 키 |
| `GOOGLE_PLACES_API_KEY` | 관리자 장소 수집에서 사용하는 Google Places API 키. 수집을 실행하지 않으면 없어도 된다 |

`KAKAO_CLIENT_SECRET`, `CORS_ALLOWED_ORIGINS`, `COOKIE_SECURE`는 배포 또는 OAuth 테스트 환경에 따라 추가 설정한다. OAuth 제공자 콘솔에 등록하는 콜백 주소는 `.env`의 콜백 주소와 정확히 일치해야 한다.

### 3. 의존성 설치

```bash
npm --prefix Server install
npm --prefix Client install
```

### 4. 개발 서버 실행

첫 번째 터미널에서 API 서버를 실행한다.

```bash
npm --prefix Server run dev
```

두 번째 터미널에서 프런트엔드 개발 서버를 실행한다.

```bash
npm --prefix Client run dev
```

기본 접속 주소는 프런트엔드 `http://localhost:5173`, API 서버 `http://localhost:18765`이다. 프런트엔드는 `/api` 요청을 API 서버로 전달하므로, 개발 중에는 별도 `VITE_API_URL` 설정 없이 동작한다.

배포 환경처럼 프런트엔드와 API 서버의 주소가 분리된 경우에는 `VITE_API_URL`에 API 서버의 전체 주소를 설정한다.

## 주요 API 영역

| 경로 | 역할 |
| --- | --- |
| `/auth` | 회원가입, 로그인, 토큰 갱신, 로그아웃, Google·Kakao OAuth |
| `/users` | 내 프로필 수정, 비밀번호 변경, 회원 탈퇴 |
| `/places` | 출발·도착 위치 검색, 관광지·음식점 조회와 추천 |
| `/trip-plans` | 여행 조건과 선택 장소 저장·조회·수정 |
| `/recommendations` | 여행 계획에 대한 세 가지 코스 생성 |
| `/itineraries` | 추천 코스 조회, 노드 편집·재계산, 저장 일정 관리 |
| `/inquiries` | 사용자 문의 등록과 조회 |
| `/admin` | 사용자 상태와 문의 답변 관리 |
| `/health` | API 서버와 데이터베이스 연결 상태 점검 |

개발 환경의 프런트엔드 요청에는 `/api` 접두어를 사용한다. 예를 들어 `GET /api/health`는 Vite 프록시를 거쳐 API 서버의 `GET /health`로 전달된다.

## 검증 명령

```bash
# 백엔드 문법 검사와 테스트 (DB·외부 API 없이 실행)
npm --prefix Server run check
npm --prefix Server test

# 프런트엔드 정적 검사와 프로덕션 빌드
npm --prefix Client run lint
npm --prefix Client run build
```

`npm --prefix Server test`의 추천 기준값 테스트는 미리 기록해 둔 DB 조회 결과와 경로 응답으로 추천을 다시 계산해, 기록된 코스와 똑같은지 비교한다. 추천 결과를 일부러 바꾸는 수정을 했다면 기준값을 다시 기록해야 한다. 방법은 [기준 기록 문서](./refactoring/00_baseline.md)에 있다.

## 보안 유의사항

- `.env`, API 키, 데이터베이스 비밀번호, JWT 비밀값은 저장소에 올리지 않는다.
- ODsay 키는 서버에서만 사용하며 `VITE_` 접두어를 붙이지 않는다.
- 브라우저에 노출되는 Kakao Map JavaScript 키는 도메인 제한을 설정한다.
- 쿠키 인증을 사용하는 배포 환경에서는 `FRONTEND_URL`, `CORS_ALLOWED_ORIGINS`, `COOKIE_SECURE`를 실제 HTTPS 주소에 맞게 설정한다.
