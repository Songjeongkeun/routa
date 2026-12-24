<h1 align="center">ROUTA</h1>

<p align="center">
  <strong>서울 하루 여행 코스 추천 서비스</strong>
</p>

<p align="center">
  가고 싶은 장소와 여행 시간을 입력하면 영업시간과 식사 시간에 맞춰 방문 순서를 추천합니다.<br>
  걷는 거리와 이동 시간, 환승 횟수를 비교해 코스를 고르고 지도에서 일정을 수정할 수 있습니다.
</p>

<p align="center">
  <img alt="React" src="https://img.shields.io/badge/React-20232A?style=flat-square&logo=react&logoColor=61DAFB">
  <img alt="JavaScript" src="https://img.shields.io/badge/JavaScript-F7DF1E?style=flat-square&logo=javascript&logoColor=222222">
  <img alt="Node.js" src="https://img.shields.io/badge/Node.js-39783D?style=flat-square&logo=nodedotjs&logoColor=white">
  <img alt="Express" src="https://img.shields.io/badge/Express-222222?style=flat-square&logo=express&logoColor=white">
  <img alt="PostgreSQL" src="https://img.shields.io/badge/PostgreSQL-4169A1?style=flat-square&logo=postgresql&logoColor=white">
  <img alt="Kakao Maps" src="https://img.shields.io/badge/Kakao_Maps-FEE500?style=flat-square&logo=kakao&logoColor=222222">
  <img alt="ODsay" src="https://img.shields.io/badge/ODsay-176B64?style=flat-square">
</p>

<p align="center">
  <a href="#추천-코스-비교">추천 코스 비교</a> · <a href="#경로-추천-알고리즘">경로 추천 알고리즘</a> · <a href="#설계-과정에서-고민한-점">설계 과정에서 고민한 점</a> · <a href="./docs/setup.md">실행 및 API 가이드</a>
</p>

## 주요 기능

| 기능 | 설명 |
| --- | --- |
| 여행 계획 | 여행 날짜와 시간, 출발지와 도착지, 방문할 장소, 식사 일정과 반려동물 동반 여부를 설정합니다. |
| 코스 비교 | 같은 방문지에 대해 걷는 거리가 짧은 코스, 이동 시간이 짧은 코스, 여러 조건을 균형 있게 고려한 코스를 비교합니다. |
| 일정 편집 | 지도와 타임라인에서 방문 순서나 체류 시간을 바꾸면 구간별 이동 시간을 다시 계산하고 영업시간과 식사 조건을 확인합니다. |
| 일정 관리 | 선택한 코스를 저장하고, 나중에 검색해 일정을 다시 확인하거나 수정할 수 있습니다. |

## 추천 코스 비교

평일 오전 9시부터 오후 9시까지 **같은 장소 5곳**을 방문하고 점심은 주변 음식점에서 먹는 조건으로 계산한 결과입니다.

| 항목 | 최소 도보 | 최소 시간 | 추천 코스(균형형) |
| --- | ---: | ---: | ---: |
| 이동 시간 | 169분 | **86분** | 89분 |
| 도보 거리 | **1,426m** | 2,154m | 1,887m |
| 환승 횟수 | 6회 | 4회 | **3회** |
| 예상 교통비 | 6,450원 | **4,550원** | 4,700원 |

이 일정에서는 균형형을 선택하면 최소 시간 코스보다 **3분 더 걸리지만 267m 덜 걷고 환승을 한 번 줄일 수 있습니다.**

[테스트 기록](./Server/test/fixtures/baseline/A_5곳_점심근처_평일.result.json)에 저장된 한 사례입니다. 이동 시간에는 장소별 체류 시간과 개점 대기 시간이 포함되지 않습니다. 균형형의 일부 구간은 대중교통 경로가 없어 장소 좌표로 도보 거리를 추정했습니다.

## 경로 추천 알고리즘

```mermaid
flowchart LR
    A[여행 조건과 장소 선택] --> B[구간별 이동 경로 조회]
    B --> C[방문 순서 탐색]
    C --> D[코스별 점수 비교]
    D --> E[지도와 타임라인에 표시]
```

관광지에 도착할 때 문이 열려 있어도, 머무는 동안 영업이 끝나면 계획대로 둘러볼 수 없습니다. ROUTA는 이동 시간에 체류 시간까지 더해 다음 장소에 도착할 시각을 계산합니다. 이때 휴무일과 영업시간, 식사·예약 시간, 반려동물 동반 조건, 여행 종료 시각을 함께 확인합니다.

| 코스 | 경로를 비교하는 기준 |
| --- | --- |
| 최소 도보 | 걷는 거리를 우선하되, 조금 덜 걷기 위해 오래 기다리는 경로에는 불리한 점수를 줍니다. |
| 최소 시간 | 이동 시간과 대기 시간의 합을 우선하고, 환승 횟수와 도보 거리도 반영합니다. |
| 추천 코스(균형형) | 이동 시간, 도보 거리, 환승 횟수, 예상 교통비, 대기 시간을 함께 평가합니다. |

## 설계 과정에서 고민한 점

### 방문 순서를 끝까지 계산하지 않고도 후보를 줄일 수 있을까?

방문지를 하나씩 추가하면서 조건에 맞지 않는 경로를 일찍 제외하도록 **분기 한정법(Branch and Bound)**을 적용했습니다. 예를 들어 남은 장소에서 머물 시간만 더해도 여행 종료 시각을 넘기면 그 순서는 더 탐색하지 않습니다. 지금까지의 비용이 이미 찾은 코스보다 큰 경우에도 탐색을 멈춥니다.

[방문 순서 탐색과 점수 계산](./Server/src/modules/recommendations/engine/branchAndBound.mjs)

### 조건을 모두 만족하는 일정이 없다면 무엇부터 조정할까?

사용자가 직접 고른 장소를 지키기 위해, 일반 여행에서는 먼저 허용 대기 시간을 60분에서 120분으로 늘려 다시 탐색합니다. 그래도 일정이 만들어지지 않으면 자동 추천 장소만 우선순위가 낮은 순서대로 하나씩 제외합니다. 직접 선택한 장소와 식사 조건은 그대로 유지합니다.

[조건을 조정하는 순서](./Server/src/modules/recommendations/engine/relaxation.mjs)

### 코드를 나눈 뒤에도 같은 일정이 추천되는지 어떻게 확인할까?

외부 길찾기 API의 응답이 달라지면 추천 결과가 바뀐 이유를 구별하기 어렵습니다. 리팩토링 전에 데이터베이스 조회 결과와 경로 응답을 기록해 두고, 같은 입력으로 계산한 방문 순서와 도착·출발 시각, 구간별 경로를 비교했습니다. 일정을 만들 수 없는 사례는 실패 사유까지 확인합니다.

| 항목 | 리팩토링 전 | 리팩토링 후 |
| --- | ---: | ---: |
| 추천 계산 테스트 | 0개 | 15개 |
| 서버 전체 테스트 | 4개 | 19개 |
| 추천 서비스 구성 | 단일 파일 1,481줄 | 서비스 파일 169줄과 기능별 모듈 9개 |

[추천 결과 비교 테스트](./Server/test/recommendation.baseline.test.mjs) · [영업시간·경로 선택 규칙 테스트](./Server/test/recommendationRules.test.mjs) · [리팩토링 기록](./docs/refactoring/README.md)

## 기술 스택

| 구분 | 기술 | 활용 |
| --- | --- | --- |
| 프런트엔드 | React, React Router, Vite | 여행 조건 입력, 추천 결과 비교, 일정 편집 |
| 백엔드 | Node.js, Express | 여행 계획 API, 방문 순서 탐색과 일정 재계산 |
| 데이터베이스 | PostgreSQL, pg | 장소, 여행 계획, 코스별 이동 구간과 일정 저장 |
| 인증 | JWT, bcrypt, Google·Kakao OAuth | 회원 인증과 소셜 로그인 |
| 지도·교통 | Kakao Maps, Kakao Local, ODsay | 장소 검색, 이동 경로 조회, 지도 표시 |
| 관광 정보 | 한국관광공사 TourAPI | 관광지 정보 제공 |

## 관련 문서

[실행 및 API 가이드](./docs/setup.md) · [프로젝트 구조](./PROJECT_STRUCTURE.md) · [여행 계획과 추천 경로 구현](./docs/ROUTA_여행계획_추천경로_구현_인수인계.md) · [경로 탐색 발표 자료](./docs/presentation/route-recommendation-presentation-guide.md)
