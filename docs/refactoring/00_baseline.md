# 리팩토링 전 기준 기록

리팩토링 전 상태를 남긴 문서입니다. 이후 단계에서 결과가 바뀌지 않았는지, 무엇이 얼마나 나아졌는지 비교하는 기준으로 씁니다.

- 기준 커밋: `0c83bc9` (main, 2026-12-14 `Merge pull request #28 from Songjeongkeun/fix/kakao-call-count`)
- 기록일: 2026-12-18
- 환경: macOS, Node.js v24.18.0, npm 11.17.0, DB는 팀 Supabase(PostgreSQL)

## 1. 검사 명령

| 명령 | 결과 | 비고 |
| --- | --- | --- |
| `npm --prefix Server run check` | 통과 | 서버 파일 문법 검사 |
| `npm --prefix Server test` | 통과 (4/4) | `inFlightJob` 2개, `tripValidation` 2개. 추천 계산 테스트는 없음 |
| `npm --prefix Client run lint` | 통과 | 경고 없음 |
| `npm --prefix Client run build` | 통과 | `index-*.js` 653.9 kB(gzip 196.2 kB), 500 kB 경고 1건 |

## 2. 코드 규모

| 항목 | 값 |
| --- | --- |
| 서버 `Server/src` | 파일 62개, 6,729줄 |
| 화면 `Client/src` (assets 제외) | 파일 126개, 12,475줄 |
| 테스트 파일 | 2개 |
| `console.log` | 19곳 |

줄 수가 많은 파일

| 파일 | 줄 수 |
| --- | --- |
| `Server/src/modules/recommendations/recommendation.service.mjs` | 1,481 |
| `Client/src/pages/course/CourseResultPage.css` | 1,170 |
| `Client/src/pages/course/CourseResultPage.jsx` | 924 |
| `Client/src/features/course/KakaoCourseMap.jsx` | 608 |
| `Server/src/modules/itineraries/itinerary.service.mjs` | 559 |
| `Client/src/pages/planner/PlanMealsPage.jsx` | 469 |
| `Server/src/providers/odsay.mjs` | 323 |

## 3. 추천 실행 기준값

`Server/scripts/record-baseline.mjs`로 기록합니다. 시나리오마다 여행 계획을 만들고 앱과 같은 서비스 함수로 추천을 실행한 뒤, 결과와 비용을 `Server/test/fixtures/baseline/`에 저장하고 만든 계획을 지웁니다.

기준값은 **재생 모드**로 기록했습니다. 처음 실제로 실행할 때 받은 ODsay 응답(`*.http.json`)과 DB 경로 캐시만 쓰고, 외부 API는 새로 부르지 않습니다. 그래서 ODsay 응답이 그날그날 바뀌어도 같은 입력에는 같은 결과가 나옵니다.

| 시나리오 | 조건 | 결과 | 걸린 시간 | DB 쿼리 | 외부 API |
| --- | --- | --- | --- | --- | --- |
| A | 필수 장소 5곳, 점심 주변 음식점, 저녁 생략, 평일 | 3개 코스 모두 성공 | 26~29초 | 165회 | 0회 (모두 DB 캐시) |
| B | 필수 장소 4곳, 점심·저녁 주변 음식점, 주말, 당산역 출발·도착 | **미완성**: 저장된 응답이 없는 구간 1개에서 중단 | – | – | – |
| C | 반려동물 여행, 필수 장소 3곳, 점심 주변 음식점 | 422, 배치 불가 | 3.2초 | 20회 | 0회 |

A의 코스 (재생 모드로 두 번 실행해 결과가 같음을 확인)

| 코스 | 총 이동 시간 | 도보 거리 | 환승 | 예상 요금 | 순서 |
| --- | --- | --- | --- | --- | --- |
| SHORTEST_WALK | 169분 | 1,426m | 6회 | 6,450원 | 캣툰 성수점 → 소문난성수감자탕 → 이대앞사주카페거리 → 서울공예박물관 → 노웨어 → 한옥찻집 |
| FASTEST_TRANSIT | 86분 | 2,154m | 4회 | 4,550원 | 노웨어 → 소문난성수감자탕 → 캣툰 성수점 → 한옥찻집 → 서울공예박물관 → 이대앞사주카페거리 |
| BALANCED | 89분 | 1,887m | 3회 | 4,700원 | 서울공예박물관 → 인사동수제비 → 한옥찻집 → 이대앞사주카페거리 → 캣툰 성수점 → 노웨어 |

- **A의 실제 실행 값**(경로 캐시가 비어 있던 첫 실행): 48.9초, DB 쿼리 197회, ODsay 27회. 리팩토링으로 외부 호출 수를 줄였는지는 이 값과 비교합니다.
- **B**는 첫 실행 때 ODsay 일일 한도(`429 Daily quota exceeded`)에 걸려, 4번째 구간(경복궁 쪽 → 성수 쪽)의 응답을 받지 못했습니다. ODsay를 한 번 더 부를 수 있을 때 그 구간만 실제로 받으면 재생 모드로 완성됩니다.
- **C**는 DB의 `PLACE` 8,474곳 중 반려동물 허용 장소가 0곳이라 항상 실패합니다. 실패 사유(`PET_NOT_ALLOWED`, `NEARBY_MEAL_NOT_FOUND` 등)를 기준값으로 씁니다.
- 비교에서 빼는 값: 실행할 때마다 DB가 새로 매기는 번호(`tripPlanId`, `itineraryId`, `itemId`, `stepId` 등)와 생성 시각.
- 경로 캐시(`ROUTE_SECTION`)는 실행 전 2,220행, 지금 2,257행입니다. 재생 모드는 이 캐시를 그대로 씁니다. 캐시가 지워지거나 바뀌면 기준값도 다시 기록해야 합니다.

다시 기록하는 방법(`Server` 폴더에서). 저장소 호출을 기록하려고 `--experimental-test-module-mocks`가 필요합니다.

```bash
BASELINE_REPLAY=1 node --experimental-test-module-mocks scripts/record-baseline.mjs <userId>      # 재생 모드, 전체
BASELINE_REPLAY=1 node --experimental-test-module-mocks scripts/record-baseline.mjs <userId> A    # 재생 모드, 일부만
node --experimental-test-module-mocks scripts/record-baseline.mjs <userId> B                      # 실제 API 호출 (ODsay 한도 사용)
```

재생 모드에서 저장된 응답이 없는 요청이 나오면, 실제로 보내지 않고 오류로 끝내며 `*.result.json`의 `missingReplays`에 그 요청을 적습니다.

기록되는 파일

| 파일 | 내용 | 쓰는 곳 |
| --- | --- | --- |
| `<시나리오>.repository.json` | 추천 계산이 DB에서 읽은 값과, 저장하려던 코스(기준값) | `npm test` (2단계 테스트) |
| `<시나리오>.result.json` | 실행 시간·쿼리 수·결과 화면에 보이는 코스 | 사람이 비교할 때 |
| `<시나리오>.http.json` | 실제로 받은 ODsay·Kakao 응답 (키는 가림) | 재생 모드 |
| `summary.json` | 시나리오별 요약 | 사람이 비교할 때 |

## 4. 기록하면서 찾은 문제

1. **ODsay 오류 메시지가 원인과 다릅니다.** 일일 한도 초과(`429 Daily quota exceeded`)도 "Server 키, 등록 IP, 좌표를 확인해 주세요"로 안내합니다(`Server/src/providers/odsay.mjs`). 같은 상황의 Kakao 도보 API는 한도 초과를 따로 안내합니다.
2. **추천 한 번에 DB 쿼리가 많습니다.** 시나리오 A는 캐시가 비어 있을 때 DB 197회·ODsay 27회, 캐시가 찬 뒤에도 DB 165회를 씁니다. 구간마다 캐시를 따로 읽기 때문으로 보이며, 계산 구조를 나눌 때 함께 볼 수치입니다.
3. **`.claude/launch.json`이 지금 폴더 구조와 맞지 않았습니다.** 루트에는 `package.json`이 없어 `npm run dev`가 실행되지 않습니다. 이 브랜치에서 `Server`·`Client`를 각각 실행하도록 고쳤습니다.
4. **저장소에 올라가 있는 불필요한 파일**: `.DS_Store` 3개, PowerPoint 잠금 파일(`docs/~$…pptx`), `docs/*.pptx.inspect.ndjson`, 사용자 프로필 사진 2개. 3단계에서 정리했습니다([02_cleanup.md](02_cleanup.md)).
5. **반려동물 허용 장소 데이터가 없습니다.** 반려동물 여행은 지금 데이터로는 추천이 불가능합니다.
