<h1 align="center">ROUTA</h1>

<p align="center">
  <strong>가고 싶은 장소와 여행 시간에 맞춰 서울 당일 여행 코스를 추천하는 웹 서비스</strong>
</p>

<p align="center">
  장소별 영업시간과 식사 일정을 고려한 세 가지 코스<br>
  최소 도보 · 최소 시간 · 균형형
</p>

<p align="center">
  <img alt="React" src="https://img.shields.io/badge/React-20232A?style=flat-square&logo=react&logoColor=61DAFB">
  <img alt="JavaScript" src="https://img.shields.io/badge/JavaScript-F7DF1E?style=flat-square&logo=javascript&logoColor=222222">
  <img alt="Node.js" src="https://img.shields.io/badge/Node.js-39783D?style=flat-square&logo=nodedotjs&logoColor=white">
  <img alt="Express" src="https://img.shields.io/badge/Express-222222?style=flat-square&logo=express&logoColor=white">
  <img alt="PostgreSQL" src="https://img.shields.io/badge/PostgreSQL-4169A1?style=flat-square&logo=postgresql&logoColor=white">
  <img alt="Kakao Maps" src="https://img.shields.io/badge/Kakao_Maps-FEE500?style=flat-square&logo=kakao&logoColor=222222">
  <img alt="Google Places" src="https://img.shields.io/badge/Google_Places-4285F4?style=flat-square&logo=googlemaps&logoColor=white">
  <img alt="ODsay" src="https://img.shields.io/badge/ODsay-176B64?style=flat-square">
</p>

<p align="center">
  <a href="#추천-코스-비교">추천 코스 비교</a> · <a href="#경로-추천-알고리즘">경로 추천 알고리즘</a> · <a href="#설계와-검증">설계와 검증</a> · <a href="./docs/setup.md">실행 및 API 가이드</a>
</p>

## 주요 기능

| 기능 | 설명 |
| --- | --- |
| 여행 계획 | 여행 날짜와 시간, 출발지와 도착지, 방문 장소, 식사 일정 및 반려동물 동반 여부 설정 |
| 코스 비교 | 같은 방문지를 잇는 세 코스의 이동 시간, 도보 거리, 환승 횟수, 예상 교통비 비교 |
| 일정 편집 | 지도와 타임라인에서 방문 순서와 체류 시간 조정, 변경된 일정에 맞춰 이동 시간 재계산 |
| 일정 관리 | 여행 일정 저장, 검색, 수정 및 삭제 |

## 추천 코스 비교

평일 오전 9시부터 오후 9시까지 **같은 장소 5곳**을 방문하고, 점심을 먹을 곳은 주변 음식점 중에서 추천받는 조건으로 세 코스를 비교했다.

| 항목 | 최소 도보 | 최소 시간 | 추천 코스(균형형) |
| --- | ---: | ---: | ---: |
| 이동 시간 | 169분 | **86분** | 89분 |
| 도보 거리 | **1,426m** | 2,154m | 1,887m |
| 환승 횟수 | 6회 | 4회 | **3회** |
| 예상 교통비 | 6,450원 | **4,550원** | 4,700원 |

균형형 코스는 최소 시간 코스보다 **3분 더 걸렸지만, 걷는 거리는 267m 짧았고 환승도 한 번 적었다.**

## 경로 추천 알고리즘

```mermaid
flowchart LR
    A[여행 조건과 장소 선택] --> B[구간별 이동 경로 조회]
    B --> C[방문 순서 탐색]
    C --> D[코스별 점수 비교]
    D --> E[지도와 타임라인에 표시]
```

ROUTA는 장소마다 도착 시각과 출발 시각을 계산해 계획한 시간만큼 머물 수 있는지 확인한다. 예를 들어 오후 6시에 문을 닫는 전시관에서 한 시간을 보낼 예정이라면, 오후 5시 30분에 도착하는 경로는 제외한다. 휴무일, 식사·예약 시간, 반려동물 동반 여부와 여행 종료 시각도 함께 고려한다.

| 코스 | 경로를 비교하는 기준 |
| --- | --- |
| 최소 도보 | 도보 거리를 우선하되 이동 시간과 대기 시간도 반영 |
| 최소 시간 | 이동 시간과 대기 시간의 합을 우선하고 환승 횟수와 도보 거리도 반영 |
| 추천 코스(균형형) | 이동 시간, 도보 거리, 환승 횟수, 예상 교통비, 대기 시간을 종합 평가 |

## 설계와 검증

### 방문 순서 탐색 범위 줄이기

방문지가 5곳이면 식사 일정을 넣기 전에도 가능한 방문 순서가 120가지다. 모든 경로를 끝까지 계산하지 않도록 **분기 한정법(Branch and Bound)**을 적용했다. 남은 장소의 체류 시간만 더해도 여행 종료 시각을 넘기거나, 지금까지의 비용이 이미 찾은 최선의 경로보다 크면 해당 순서는 더 탐색하지 않는다.

[방문 순서 탐색과 점수 계산](./Server/src/modules/recommendations/engine/branchAndBound.mjs)

### 직접 고른 장소를 우선하는 일정 조정

일정이 맞지 않더라도 사용자가 직접 고른 장소와 식사 조건은 유지하기로 했다. 일반 여행에서는 먼저 허용 대기 시간을 60분에서 120분으로 늘려 다시 탐색한다. 그래도 가능한 일정이 없을 때만 자동 추천 장소를 우선순위가 낮은 곳부터 하나씩 제외한다.

[조건을 조정하는 순서](./Server/src/modules/recommendations/engine/relaxation.mjs)

### 리팩토링 전후의 추천 결과 검증

같은 여행 조건을 입력해도 길찾기 API의 응답이 달라지면 다른 코스가 나올 수 있다. 코드 변경의 영향만 확인하기 위해 리팩토링 전에 데이터베이스 조회 결과와 API 응답을 기록했다. 이 데이터를 다시 사용해 방문 순서, 도착·출발 시각, 구간별 경로를 비교했고, 코스를 만들 수 없는 경우에는 실패 사유도 대조했다.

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
| 장소 정보 | Google Places | 장소별 영업시간, 휴무일, 평점, 사진 수집 |

## 관련 문서

[실행 및 API 가이드](./docs/setup.md) · [프로젝트 구조](./PROJECT_STRUCTURE.md) · [여행 계획과 추천 경로 구현](./docs/ROUTA_여행계획_추천경로_구현_인수인계.md) · [경로 탐색 발표 자료](./docs/presentation/route-recommendation-presentation-guide.md)
