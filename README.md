# ROUTA

ROUTA는 서울 여행 조건과 관심 장소를 바탕으로 하루 여행 동선을 추천하고, 사용자가 일정으로 저장·수정할 수 있게 하는 웹 서비스이다. 출발·도착 위치, 여행 날짜와 시간, 관광지, 식사 방식, 반려동물 동반 여부를 입력하면 실제 이동 경로와 운영 조건을 고려한 코스를 만든다.

## 핵심 기능

- 여행 날짜·시간, 출발·도착 위치, 테마, 방문 장소, 식사 조건을 단계별로 입력한다.
- 최소 도보 거리, 최단 대중교통 시간, 균형형의 세 가지 추천 코스를 생성한다.
- ODsay 대중교통 정보와 Kakao 지역·도보 길찾기를 사용해 구간별 이동 시간, 도보 거리, 환승 횟수, 예상 요금을 계산한다.
- 관광지·음식점의 운영 시간, 점심·저녁 시간대, 예약 시간, 여행 종료 시간, 반려동물 동반 조건을 반영한다.
- 지도와 타임라인에서 추천 코스를 확인하고, 장소 순서와 체류 시간을 수정하면 이동 시간과 제약 조건을 다시 계산한다.
- 추천 코스를 저장 일정으로 확정하고, 조회·검색·제목 변경·삭제를 지원한다.
- 일반 회원가입·로그인과 Google·Kakao OAuth 로그인을 제공하며, 프로필·문의·관리자 기능을 포함한다.

## 서비스 흐름

```text
여행 조건 입력
  → 방문 장소 선택
  → 식사 방식 및 음식점 선택
  → 여행 계획 저장
  → 추천 코스 3종 계산
  → 지도·타임라인에서 확인
  → 일정 수정 및 제약 조건 재계산
  → 저장 일정으로 확정
```

## 기술 구성

| 구분 | 사용 기술 |
| --- | --- |
| 프런트엔드 | React 19, React Router, Vite |
| 백엔드 | Node.js, Express |
| 데이터베이스 | PostgreSQL 호환 데이터베이스, `pg` |
| 인증 | JWT 쿠키, bcrypt, Google OAuth, Kakao OAuth |
| 외부 데이터·경로 | Kakao Local/Map, ODsay 대중교통, 한국관광공사 TourAPI |
| 품질 점검 | Node.js 내장 테스트, Node 문법 검사, ESLint, Vite 빌드 |

## 폴더 구조

```text
routa/
├── Client/                         # React·Vite 프런트엔드
│   ├── src/
│   │   ├── app/                    # 전역 Provider와 라우터, 접근 제어
│   │   ├── pages/                  # URL에 연결되는 화면
│   │   ├── features/               # 도메인별 UI와 API 요청
│   │   └── shared/                 # 공통 컴포넌트, 레이아웃, 스타일, HTTP 설정
│   ├── vite.config.js              # 개발 서버와 /api 프록시 설정
│   └── package.json
├── Server/                         # Express API 서버
│   ├── database/migrations/        # 데이터베이스 마이그레이션 SQL
│   ├── src/
│   │   ├── db/                     # PostgreSQL 연결과 트랜잭션
│   │   ├── middleware/             # 인증, 권한, 업로드, 오류 처리
│   │   ├── modules/                # 도메인별 Router·Controller·Service·Repository
│   │   ├── providers/              # Kakao, Google, ODsay, TourAPI 연동
│   │   ├── app.mjs                 # Express 미들웨어와 API 라우터 등록
│   │   ├── config.mjs              # 환경 변수 검증과 설정
│   │   └── server.mjs              # DB 연결 후 서버 실행
│   ├── scripts/                    # 추천 기준값 기록 스크립트 (record-baseline.mjs)
│   ├── test/                       # 추천 기준값·계산 규칙·입력 검증 테스트
│   └── package.json
├── database/                       # 초기 스키마 SQL
├── docs/                           # 기획·인수인계·발표 자료, 리팩토링 기록(docs/refactoring/)
├── .env.example                    # 환경 변수 예시
├── PROJECT_STRUCTURE.md            # 상세 구조 안내
└── README.md
```

### 프런트엔드 구조

`Client/src/pages/`는 인증, 여행 계획, 추천 코스, 저장 일정, 프로필, 문의, 관리자 화면을 URL 단위로 구성한다. `Client/src/features/`는 `auth`, `planner`, `place`, `restaurant`, `course`, `schedule`, `profile`, `inquiry`, `admin` 도메인별 UI와 요청 로직을 둔다. 공통 HTTP 요청은 `shared/api/httpClient.js`에서 처리하며, 개발 환경에서는 `/api` 요청을 Express 서버로 프록시한다.

### 백엔드 구조

`Server/src/modules/`는 `auth`, `users`, `places`, `trips`, `recommendations`, `itineraries`, `inquiries`, `admin`으로 나뉜다. 각 도메인은 다음 계층을 따른다.

```text
Router → Middleware → Controller → Service → Repository → PostgreSQL
```

`recommendations`는 여행 계획을 바탕으로 세 종류의 코스를 계산한다. 계산 본체는 `recommendations/engine/`에 입력 정리, 방문 순서 탐색(Branch-and-Bound), 이동 구간 조회, 식사 시간 계산 등 역할별 파일로 나뉘어 있다. `itineraries`는 생성된 코스의 조회·편집·저장을 담당한다. 일정 수정 요청은 서버에서 이동 시간과 운영·식사 제약을 다시 검증한다.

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

`npm --prefix Server test`의 추천 기준값 테스트는 미리 기록해 둔 DB 조회 결과와 경로 응답으로 추천을 다시 계산해, 기록된 코스와 똑같은지 비교한다. 추천 결과를 일부러 바꾸는 수정을 했다면 기준값을 다시 기록해야 한다. 방법은 [기준 기록 문서](./docs/refactoring/00_baseline.md)에 있다.

## 리팩토링 기록 (2026-12)

프로젝트가 끝난 뒤, 동작은 그대로 두고 코드 구조를 정리했다. 단계별 기록은 [docs/refactoring](./docs/refactoring/README.md)에 있다.

| 항목 | 전 | 후 |
| --- | --- | --- |
| 추천 계산 테스트 | 없음 (전체 테스트 4개) | 15개 (전체 19개, DB·외부 API 없이 약 1.5초) |
| 추천 서비스 파일 | `recommendation.service.mjs` 1,481줄 | 169줄 + `engine/` 9개 파일 (가장 큰 파일 611줄) |
| 추천 결과 화면 | `CourseResultPage.jsx` 924줄, CSS 1,170줄 한 파일 | 517줄 + 컴포넌트 8개, CSS 영역별 8개 파일 |
| 지도 컴포넌트 | `KakaoCourseMap.jsx` 608줄 | 262줄 + 좌표 계산·그리기 파일 2개 |
| 600줄이 넘는 소스 파일 | 4개 | 1개 (611줄) |
| 화면 소스 (`Client/src`, 이미지 제외) | 126개 파일, 12,475줄 | 100개 파일, 11,791줄 (빈 파일·안 쓰는 파일 41개 삭제) |
| 서버 `console` 직접 출력 | 33곳 | 1곳 (나머지는 공용 로그 함수) |
| 저장소에 올라간 임시 파일·개인 데이터 | 임시 파일 5개, 프로필 사진 2개 | 0개 |

- 추천 결과가 바뀌지 않았는지는 리팩토링 전에 기록한 기준값 테스트로, 화면이 바뀌지 않았는지는 전후 화면의 HTML과 빌드된 CSS를 비교해 확인했다.
- 정리하면서 찾은 기존 버그 1개(이메일 로그인 500 오류)를 고쳤다.

## 문서

- [프로젝트 구조 안내](./PROJECT_STRUCTURE.md)
- [리팩토링 기록](./docs/refactoring/README.md)
- [여행 계획·추천 경로 구현 인수인계](./docs/ROUTA_여행계획_추천경로_구현_인수인계.md)
- [경로 탐색 발표 가이드](./docs/presentation/route-recommendation-presentation-guide.md)

## 보안 유의사항

- `.env`, API 키, 데이터베이스 비밀번호, JWT 비밀값은 저장소에 올리지 않는다.
- ODsay 키는 서버에서만 사용하며 `VITE_` 접두어를 붙이지 않는다.
- 브라우저에 노출되는 Kakao Map JavaScript 키는 도메인 제한을 설정한다.
- 쿠키 인증을 사용하는 배포 환경에서는 `FRONTEND_URL`, `CORS_ALLOWED_ORIGINS`, `COOKIE_SECURE`를 실제 HTTPS 주소에 맞게 설정한다.
