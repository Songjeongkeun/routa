# 4단계: 서버 리팩토링

추천 계산의 **동작은 바꾸지 않고** 파일 구조와 로그 출력만 정리했습니다.

| 항목 | 전 | 후 |
| --- | --- | --- |
| `recommendation.service.mjs` | 1,481줄 | 169줄 |
| 추천 계산에서 가장 큰 파일 | 1,481줄 | 611줄 (`engine/branchAndBound.mjs`) |
| `Server/src`에서 `console.*` 직접 호출 (공용 로그 함수 제외) | 33곳 | 1곳 (서버 시작 실패 출력) |
| 이름이 잘못되었거나 빈 파일 | `kakakoAPI.mjs`, 빈 `odsayAPI.mjs` | 없음 |

## 1. 추천 서비스 나누기

`recommendation.service.mjs`의 함수를 하는 일별로 `recommendations/engine/` 아래 9개 파일로 옮겼습니다. 함수 내용은 한 줄도 바꾸지 않았고, 파일 사이에서 쓰도록 `export`와 `import`만 붙였습니다.

| 파일 | 줄 수 | 옮긴 내용 |
| --- | --- | --- |
| `recommendation.service.mjs` | 169 | 추천 실행(`createRecommendation`), 일정 편집 재계산(`rebuildCourseForEdit`) |
| `engine/planInput.mjs` | 94 | 저장된 계획 → 방문지·식사·출발/도착 장소 |
| `engine/relaxation.mjs` | 88 | 대기 60→120분, 자동 추천 장소 줄이기 순서로 다시 탐색 |
| `engine/branchAndBound.mjs` | 611 | 방문 순서 탐색(Branch-and-Bound), 탐색 점수 |
| `engine/courseBuilder.mjs` | 176 | 편집 재계산용 코스 생성, 지정 순서 검증 경로 |
| `engine/routeLeg.mjs` | 160 | 이동 구간 조회와 경로 캐시, 지도 좌표 보강 |
| `engine/nearbyMeal.mjs` | 96 | 주변 음식점 후보 찾기 |
| `engine/mealTime.mjs` | 67 | 식사 시간대·예약·영업시간 계산 |
| `engine/common.mjs` | 64 | 오류 생성, 저장된 JSON 읽기, 시각 표시, 거리 계산 |
| `engine/constants.mjs` | 16 | 최대 방문 5곳, 최대 대기 60분 같은 규칙 값 |

### 바뀌지 않았음을 확인한 방법

- **원래 코드와 줄 단위 비교**: 원래 파일의 모든 줄이 새 파일에 그대로 있습니다(`export`를 붙인 줄 제외).
- **정의되지 않은 이름·쓰지 않는 import 검사**: ESLint의 `no-undef`, `no-unused-vars`로 `Server/src` 전체를 검사해 문제가 없었습니다.
- **추천 기준값 테스트**(2단계): 19개 모두 통과. 시나리오 A의 코스 3개와 C의 실패 사유가 기준값과 같습니다.
- **일정 편집 재계산 비교**: 테스트가 거치지 않는 `rebuildCourseForEdit`는 리팩토링 전 코드와 새 코드를 같은 입력으로 나란히 실행해 비교했습니다. 코스 3종 × (그대로, 첫 방문지 빼기, 체류 30분 늘리기, 체류 크게 늘리기)와 잘못된 입력까지 13가지 결과가 모두 같았습니다. 이 비교는 일회성으로 돌리고 지웠습니다.
- **서버 실행**: 서버를 켜서 DB 연결, `/health` 200, 각 API 경로 연결(로그인 없이 401)을 확인했습니다.

## 2. 로그 정리

- 컨트롤러 10곳과 Google 장소 조회 1곳에서 예외 객체 전체를 `console.error`로 찍던 것을 공용 `logError`로 바꿨습니다. `logError`는 요청 ID·상태·오류 메시지만 남겨, 요청 본문이나 외부 API 응답이 로그에 섞이지 않습니다(`utils/logger.mjs`에 적힌 팀 규칙).
- 장소 수집 작업과 TourAPI의 진행 출력 21곳을 공용 `logger`로 바꿨습니다. 관리자 화면 안내("서버 콘솔에서 진행 상황을 확인하세요")대로 진행 상황은 계속 보이고, 다른 서버 로그와 같은 `[시각] [출처]` 형식이 됩니다.
- 서버 시작 실패 출력(`server.mjs`)은 원인 파악에 전체 오류가 필요해서 그대로 두었습니다.

## 3. providers 정리

- `kakakoAPI.mjs` → `placeCollector.mjs`: 오타였고, 실제로 하는 일(관리자 "장소 수집" 작업)이 드러나도록 이름을 바꿨습니다.
- 빈 파일 `odsayAPI.mjs`를 지웠습니다.
- `tourApi.mjs` 끝에 있던 "단독 테스트 실행" 코드를 지웠습니다. 이 파일을 불러오기만 해도 실제 TourAPI를 호출하는 코드였습니다. 지금은 이 파일을 불러오는 곳이 없습니다.

## 4. 문서 수정

- `PROJECT_STRUCTURE.md`: `engine/` 파일 역할 표와 providers 목록을 실제 파일에 맞췄습니다.
- `docs/ROUTA_여행계획_추천경로_구현_인수인계.md`: 옮긴 함수의 파일 링크를 고치고, 실제와 달랐던 환경 변수 이름(`ODSAY_API_KEY` → `ODSAY_SERVER_API_KEY`)을 바로잡고, ODsay 오류 확인 항목에 일일 한도를 추가했습니다.
