/**
 * 추천 계산에 쓰이는 작은 규칙(식사 시간, 영업시간, 경로 선택)의 현재 동작을 고정하는 테스트입니다.
 * 리팩토링으로 파일을 옮기거나 나눌 때 어느 규칙이 바뀌었는지 바로 보이게 하려는 목적입니다.
 */
import assert from "node:assert/strict"
import test from "node:test"
import {
  createKoreanDateTime,
  isMealTimeWithinWindow,
  timeToMinutes,
} from "../src/utils/mealSchedule.mjs"
import { evaluatePlaceVisit } from "../src/utils/placeSchedule.mjs"
import {
  calculateDistanceKm,
  selectRouteAlternative,
  sortByDistanceFrom,
} from "../src/modules/recommendations/recommendation.scorer.mjs"

const kst = (dateTime) => new Date(`${dateTime}:00+09:00`)

// 2027-01-13은 수요일입니다.
const plan = { startTime: kst("2027-01-13T09:00"), withPet: false }
const place = {
  placeId: "1",
  placeName: "테스트 장소",
  startTime: "10:00",
  endTime: "18:00",
  lastOrder: null,
  closedDays: "",
  petIsAllowed: false,
}

test("시각 문자열을 분으로 바꾸고, 형식이 틀리면 null을 돌려준다", () => {
  assert.equal(timeToMinutes("12:30"), 750)
  assert.equal(timeToMinutes("09:05:00"), 545)
  assert.equal(timeToMinutes("abc"), null)
  assert.equal(timeToMinutes(null), null)
})

test("식사 시간은 권장 시간대의 양 끝을 포함한다", () => {
  assert.equal(isMealTimeWithinWindow("LUNCH", "11:00"), true)
  assert.equal(isMealTimeWithinWindow("LUNCH", "14:00"), true)
  assert.equal(isMealTimeWithinWindow("LUNCH", "14:01"), false)
  assert.equal(isMealTimeWithinWindow("DINNER", "16:59"), false)
  assert.equal(isMealTimeWithinWindow("BRUNCH", "11:00"), false)
})

test("여행 날짜는 서버 시간대와 상관없이 한국 날짜로 계산한다", () => {
  // UTC로는 1월 12일 16시지만 한국 시간으로는 1월 13일 새벽 1시입니다.
  const dateTime = createKoreanDateTime(new Date("2027-01-12T16:00:00Z"), "12:30")
  assert.equal(dateTime.toISOString(), "2027-01-13T03:30:00.000Z")
})

test("영업 시작 전에 도착하면 문을 열 때까지 기다린다", () => {
  const visit = evaluatePlaceVisit({ plan, place, travelArrivalTime: kst("2027-01-13T09:30"), stayMinutes: 60 })
  assert.equal(visit.isFeasible, true)
  assert.equal(visit.waitMinutes, 30)
  assert.deepEqual(visit.visitStart, kst("2027-01-13T10:00"))
  assert.deepEqual(visit.departureTime, kst("2027-01-13T11:00"))
})

test("영업 종료 전에 체류 시간을 채우지 못하면 CLOSING_TIME", () => {
  const visit = evaluatePlaceVisit({ plan, place, travelArrivalTime: kst("2027-01-13T17:30"), stayMinutes: 60 })
  assert.equal(visit.isFeasible, false)
  assert.deepEqual(visit.conflicts.map(({ code }) => code), ["CLOSING_TIME"])
})

test("자정을 넘겨 영업하는 곳은 종료 시각을 다음 날로 본다", () => {
  const latePlace = { ...place, startTime: "18:00", endTime: "00:30" }
  const visit = evaluatePlaceVisit({ plan, place: latePlace, travelArrivalTime: kst("2027-01-13T23:00"), stayMinutes: 60 })
  assert.equal(visit.isFeasible, true)
})

test("휴무 요일이면 CLOSED_DAY", () => {
  const visit = evaluatePlaceVisit({
    plan,
    place: { ...place, closedDays: "월요일, 수요일" },
    travelArrivalTime: kst("2027-01-13T10:00"),
    stayMinutes: 60,
  })
  assert.deepEqual(visit.conflicts.map(({ code }) => code), ["CLOSED_DAY"])
})

test("반려동물 여행이면 동반 가능한 곳만 허용한다", () => {
  const petPlan = { ...plan, withPet: true }
  const denied = evaluatePlaceVisit({ plan: petPlan, place, travelArrivalTime: kst("2027-01-13T10:00"), stayMinutes: 60 })
  assert.deepEqual(denied.conflicts.map(({ code }) => code), ["PET_NOT_ALLOWED"])

  const allowed = evaluatePlaceVisit({
    plan: petPlan,
    place: { ...place, petIsAllowed: true },
    travelArrivalTime: kst("2027-01-13T10:00"),
    stayMinutes: 60,
  })
  assert.equal(allowed.isFeasible, true)
})

test("라스트오더는 식사 시작 시각에만, 요청한 경우에만 확인한다", () => {
  const restaurant = { ...place, endTime: "22:00", lastOrder: "20:30" }
  const arrival = kst("2027-01-13T20:45")
  assert.equal(evaluatePlaceVisit({ plan, place: restaurant, travelArrivalTime: arrival, stayMinutes: 60 }).isFeasible, true)

  const enforced = evaluatePlaceVisit({ plan, place: restaurant, travelArrivalTime: arrival, stayMinutes: 60, enforceLastOrder: true })
  assert.deepEqual(enforced.conflicts.map(({ code }) => code), ["LAST_ORDER"])
})

test("영업시간 정보가 없으면 시간 제한을 두지 않는다", () => {
  const unknownHours = { ...place, startTime: null, endTime: null }
  const visit = evaluatePlaceVisit({ plan, place: unknownHours, travelArrivalTime: kst("2027-01-13T23:30"), stayMinutes: 120 })
  assert.equal(visit.isFeasible, true)
  assert.equal(visit.waitMinutes, 0)
})

test("코스 종류마다 대중교통 후보를 고르는 기준이 다르다", () => {
  const routes = [
    { id: "short-walk", durationMinutes: 50, walkingDistanceMeters: 200, transferCount: 2, estimatedFare: 1550 },
    { id: "fast", durationMinutes: 25, walkingDistanceMeters: 1200, transferCount: 1, estimatedFare: 1550 },
    { id: "balanced", durationMinutes: 30, walkingDistanceMeters: 500, transferCount: 0, estimatedFare: 1550 },
  ]
  assert.equal(selectRouteAlternative(routes, "SHORTEST_WALK").id, "short-walk")
  assert.equal(selectRouteAlternative(routes, "FASTEST_TRANSIT").id, "fast")
  assert.equal(selectRouteAlternative(routes, "BALANCED").id, "balanced")
  assert.equal(selectRouteAlternative([], "BALANCED"), null)
})

test("거리 계산과 거리순 정렬 (원본 배열은 바꾸지 않는다)", () => {
  const seoulStation = { latitude: 37.5547, longitude: 126.9707 }
  const cityHall = { id: "cityHall", latitude: 37.5663, longitude: 126.9779 }
  const gangnam = { id: "gangnam", latitude: 37.4979, longitude: 127.0276 }

  assert.ok(Math.abs(calculateDistanceKm(seoulStation, cityHall) - 1.44) < 0.05)

  const places = [gangnam, cityHall]
  assert.deepEqual(sortByDistanceFrom(seoulStation, places).map(({ id }) => id), ["cityHall", "gangnam"])
  assert.deepEqual(places.map(({ id }) => id), ["gangnam", "cityHall"])
})
