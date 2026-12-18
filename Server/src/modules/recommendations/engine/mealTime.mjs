/**
 * 식사 일정 규칙입니다. 점심·저녁 시간대, 예약 시각, 식당 영업시간으로 식사를 시작할 수 있는 시각을 계산합니다.
 */
import { MEAL_TIME_WINDOWS, addMinutes, createKoreanDateTime, maxDate } from "../../../utils/mealSchedule.mjs"
import { createHttpError, minDate } from "./common.mjs"

export function getMealLabel(mealSlot) {
  return mealSlot === "DINNER" ? "저녁" : "점심"
}

// 변경: 과거 계획에 식사 체류 시간이 없을 때도 중앙 설정의 60분을 적용합니다.
// 이미 DB에 명시적으로 저장된 기존 일정의 체류 시간은 사용자의 이전 선택 기록이므로 그대로 존중합니다.
export function getMealStayMinutes(meal) {
  const storedStayMinutes = Number(meal?.stayMinutes)
  if (Number.isFinite(storedStayMinutes) && storedStayMinutes > 0) return storedStayMinutes
  return MEAL_TIME_WINDOWS[meal?.mealSlot]?.defaultStayMinutes ?? 60
}

export function getPlaceBusinessTime(planStartTime, time, openingTime = null) {
  if (!time) return null
  const businessTime = createKoreanDateTime(planStartTime, time)
  // 변경: 자정을 넘겨 닫는 음식점은 종료 시간을 다음 날로 해석합니다.
  if (openingTime && businessTime <= openingTime) return addMinutes(businessTime, 24 * 60)
  return businessTime
}

export function createMealConstraint({ plan, meal }) {
  const mealWindow = MEAL_TIME_WINDOWS[meal.mealSlot]
  if (!mealWindow) {
    throw createHttpError("식사 구분 정보가 올바르지 않습니다.")
  }

  const windowStart = createKoreanDateTime(plan.startTime, mealWindow.start)
  const windowEnd = createKoreanDateTime(plan.startTime, mealWindow.end)
  const preferredStart = createKoreanDateTime(plan.startTime, meal.scheduledTime)
  const openingTime = getPlaceBusinessTime(plan.startTime, meal.startTime)
  const closingTime = getPlaceBusinessTime(plan.startTime, meal.endTime, openingTime)
  const lastOrderTime = getPlaceBusinessTime(plan.startTime, meal.lastOrder, openingTime)
  const latestByClosing = closingTime ? addMinutes(closingTime, -meal.stayMinutes) : null

  return {
    mealWindow,
    preferredStart,
    earliestStart: maxDate(windowStart, openingTime),
    latestStart: minDate(windowEnd, lastOrderTime, latestByClosing),
    reservationArrivalDeadline: meal.isFixedReservation
      ? addMinutes(preferredStart, -20)
      : null,
  }
}

export function evaluateMealArrival({ travelArrivalTime, constraint, meal }) {
  const visitStart = meal.isFixedReservation
    ? maxDate(travelArrivalTime, constraint.preferredStart, constraint.earliestStart)
    : maxDate(travelArrivalTime, constraint.earliestStart)
  const reservationOnTime = !constraint.reservationArrivalDeadline
    || travelArrivalTime <= constraint.reservationArrivalDeadline
  const reservationStartsOnTime = !meal.isFixedReservation
    || visitStart.getTime() === constraint.preferredStart.getTime()
  const withinLatestStart = !constraint.latestStart || visitStart <= constraint.latestStart

  return {
    visitStart,
    isFeasible: reservationOnTime && reservationStartsOnTime && withinLatestStart,
    waitMinutes: Math.max(0, Math.round((visitStart.getTime() - travelArrivalTime.getTime()) / 60_000)),
  }
}
