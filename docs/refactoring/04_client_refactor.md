# 5단계: 화면(Client) 정리

동작과 화면은 그대로 두고, 한 파일에 몰려 있던 추천 결과 화면 코드를 역할별로 나눴습니다.
쓰이지 않는 파일도 정리했습니다.

## 숫자로 본 변화

| 항목 | 전 | 후 |
| --- | --- | --- |
| `Client/src` 파일 수 | 161 | 135 (41개 삭제, 15개 추가) |
| `CourseResultPage.jsx` | 924줄 (화면 + 하위 컴포넌트 8개 + 도우미 함수) | 517줄 (화면 상태와 동작만) |
| `KakaoCourseMap.jsx` | 608줄 (지도 + 좌표 계산 + 그리기) | 262줄 (지도 생성과 갱신만) |
| `CourseResultPage.css` | 1,170줄 한 파일 | 영역별 8개 파일 + 순서를 정하는 목록 파일 |
| 빌드된 CSS | — | 전과 바이트 단위로 같음 (모든 화면) |
| `npm run lint` | 통과 | 통과 |

## 추천 결과 화면 나누기

`pages/course/CourseResultPage.jsx`에 함께 있던 것들을 아래처럼 옮겼습니다. 옮긴 코드는 고치지 않았고
(`export`만 추가), 화면을 나누면서 새로 쓴 부분도 class 이름과 HTML 구조를 원래와 똑같이 맞췄습니다.

| 새 파일 | 내용 |
| --- | --- |
| `features/course/courseResult.utils.js` | 이모지·이동수단 표시값, 거리 표시, 편집용 노드 변환, 제약 실패 메시지, 시간표 순번 계산 |
| `features/course/components/CourseOptionList.jsx` | 상단 추천 코스 선택 카드 |
| `features/course/components/TimelinePanel.jsx` | 오른쪽 시간별 일정 목록 |
| `features/course/components/TimelineItem.jsx` | 일정 한 줄과 대기 시간 안내 |
| `features/course/components/TransitDetail.jsx` | 이동 구간 상세와 단계별 경로 |
| `features/course/components/SummaryStats.jsx` | 하단 요약과 재계산 버튼 |
| `features/course/components/SaveItineraryModal.jsx` | 일정 저장 모달 |
| `features/course/components/ConfirmModal.jsx` | 삭제 확인 모달 |
| `features/course/components/AddPlaceDrawer.jsx` | 장소 추가 서랍 |

화면 파일에는 상태(`useState`), 서버 호출, 편집 흐름(임시 적용 → 재계산 → 저장)만 남았습니다.
`TimelineItem`, `TimelinePanel`, `TransitDetail`, `AddPlaceDrawer`는 원래 빈 파일로만 있던 이름이라 그 자리에 내용을 채웠습니다.

## 지도 컴포넌트 나누기

| 파일 | 내용 |
| --- | --- |
| `features/course/KakaoCourseMap.jsx` | 지도 생성, 일정이 바뀔 때 다시 그리기, 선택한 마커 강조 |
| `features/course/map/routeGeometry.js` | 좌표 정리, 30m 이하 틈 보정, 거리·방향 계산 (Kakao SDK·DOM을 쓰지 않는 순수 함수) |
| `features/course/map/mapDrawing.js` | 경로선, 방향 화살표, 순번 마커를 그리고 지우는 함수 |

좌표 계산을 따로 떼어 냈기 때문에 나중에 지도 없이도 테스트를 붙일 수 있습니다.

## CSS 나누기

`CourseResultPage.css`는 이제 `styles/` 아래 8개 파일을 순서대로 불러오는 목록입니다.
뒤의 규칙이 앞의 규칙을 덮어쓰므로 순서를 바꾸면 안 되고, 화면 폭별 조정(`responsive.css`)은 항상 마지막입니다.
class 이름은 바꾸지 않았으며, 빌드한 CSS가 전과 똑같은지 `cmp`로 확인했습니다.

## 지운 파일

다른 파일이 불러오지 않는 41개를 지웠습니다. git 기록에는 남아 있습니다.

- 내용이 없는 빈 파일 33개: `shared/components`의 Button·Chip·Drawer·Input·Modal·Pagination·Select·Spinner·Toast,
  `shared/layouts/AdminLayout`, `pages/admin/AdminLoginPage`, admin·course·inquiry·place·planner·restaurant·schedule 기능 폴더의 빈 컴포넌트와 빈 API 파일
- 내용은 있지만 어디서도 쓰지 않는 8개:
  - `features/admin/components/InquiryAdminList.jsx`, `InquiryDetail.jsx`, `InquiryReplyForm.jsx`, `admin-inquiry.css`
    (관리자 문의 화면은 `pages/admin/InquiryManagementPage.jsx`가 따로 구현하고 있음. `InquiryDetail`은 없는 CSS 파일을 불러오고 있었음)
  - `features/inquiry/components/InquiryStatusBadge.jsx`, `features/planner/components/ThemeSelector.jsx`
  - `features/course/course.mock.js`, `features/restaurant/restaurant.mock.js` (실제 API로 바뀐 뒤 남은 예시 데이터)

찾는 방법: `src/main.jsx`에서 시작해 JS의 `import`·`import()`와 CSS의 `@import`를 따라가 닿지 않는 파일을 모은 뒤,
파일 이름으로 한 번 더 검색해 class 이름이나 주석에만 나오는 것을 확인했습니다.

## 확인한 것

- `npm --prefix Client run lint` 통과
- `npm --prefix Client run build` 통과. 모든 화면의 CSS 결과물이 전과 같음
- 옮긴 원본 코드의 모든 줄이 새 파일에 들어 있는지 대조 (새로 감싼 props 연결 부분만 다름)
- 화면 전후 비교: 아래 참고

## 화면 전후 비교

마지막 커밋(`0c83bc9`)을 임시 폴더에 따로 꺼내 5174 포트에서 띄우고, 바뀐 코드는 5173 포트에서 띄웠습니다.
같은 추천 결과(기준 상황 A로 새로 만든 여행 계획)를 두 화면에서 열고, 같은 순서로 버튼을 눌러
단계마다 화면 HTML 전체(`<main>`)와 지도 마커 HTML의 해시를 비교했습니다.

| 단계 | 결과 |
| --- | --- |
| 처음 화면 | 같음 |
| 이동 상세 열기, 다른 구간 상세 열기 | 같음 |
| 지도 마커 클릭, 시간표 장소 눌러 지도 강조 | 같음 (마커 HTML 포함) |
| 체류시간 +30분, 삭제 확인창, 삭제 취소, 임시 삭제, 변경 취소 | 같음 |
| 일정 저장 창 열기·닫기 | 같음 |
| 장소 추가 서랍 열기·닫기 | 구조와 고정 문구는 같음. 후보 장소 목록은 서버가 매번 무작위로 주기 때문에 같은 버전끼리도 다름 |
| 두 번째·세 번째 코스로 바꾸기 | 같음 |

- 지도 위 경로 화살표 5개의 색과 각도, 마커 6개도 같습니다.
- 빌드한 CSS가 바이트 단위로 같으므로, HTML이 같으면 보이는 모습도 같습니다.
- 서버를 바꾸는 동작(경로 다시 계산, 일정 저장)은 누르지 않았습니다. 임시 편집은 화면 상태만 바꾸고 서버를 부르지 않습니다.
- 비교용으로 만든 여행 계획(plan 71)은 비교가 끝난 뒤 지웠고, 그 코스도 함께 지워졌습니다. 추천을 만들 때 외부 API 호출은 0번이었습니다 (모든 구간이 DB 경로 캐시에 있음).
- 5174 포트에서는 Kakao 지도 SDK가 처음 화면에서 불러와지지 않는 경우가 있었습니다. SDK를 불러오는 파일은 전후가 같고 5173에서는 정상이라, 등록되지 않은 포트 문제로 보고 비교에는 지도가 정상으로 뜬 실행만 사용했습니다.

## 같이 고친 버그: 이메일 로그인 500 오류

화면 비교를 위해 로그인하다가 발견했습니다. 리팩터링이 아니라 동작을 고친 것이라 따로 적습니다.

- 증상: 이메일 로그인이 항상 "로그인 처리 중 오류"로 끝남 (서버 로그: `relation "refresh_tokens" does not exist`)
- 원인: 2026-08-14에 DB 테이블 이름을 따옴표 붙은 대문자(`"REFRESH_TOKENS"`)로 바꿨는데,
  `Server/src/modules/auth/auth.repository.mjs`의 리프레시 토큰 쿼리 3곳은 소문자 `refresh_tokens`를 그대로 쓰고 있었음. `main`에도 같은 상태
- 수정: 세 쿼리를 `public."REFRESH_TOKENS"`로 바꿈. 열 구성은 `database/routa_db.sql`과 같음
- 확인: 수정 뒤 이메일 로그인 성공. 다른 쿼리에서 따옴표 없는 테이블 이름은 더 없음. 서버 테스트 19/19 통과
- Google 로그인은 `.env`의 주소가 ngrok HTTPS로 되어 있어 localhost에서는 쓸 수 없음 (`VITE_GOOGLE_OAUTH_LOCAL_ENABLED=false`). 이건 설정 문제라 그대로 둠
