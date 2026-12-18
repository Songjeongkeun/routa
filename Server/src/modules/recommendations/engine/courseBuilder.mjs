/**
 * 코스 하나를 만듭니다. 순서를 정해 주지 않으면 Branch-and-Bound로 순서를 탐색하고,
 * orderedStops를 주면 그 순서를 그대로 검증합니다. (지금은 orderedStops를 넘기는 곳이 없습니다)
 */
import { addMinutes } from "../../../utils/mealSchedule.mjs"
import { evaluatePlaceVisit } from "../../../utils/placeSchedule.mjs"
import { MAX_UNPLANNED_WAIT_MINUTES } from "./constants.mjs"
import { assertPlaceFeasible, createConstraintError, formatTime } from "./common.mjs"
import { createMealConstraint, evaluateMealArrival, getMealLabel } from "./mealTime.mjs"
import { createRoutePairKey, enrichSelectedRouteGeometry, getRouteLeg, getTravelBufferMinutes } from "./routeLeg.mjs"
import { buildCourseByBranchAndBound } from "./branchAndBound.mjs"

export async function buildCourse({
  courseType,
  startPlace,
  endPlace,
  visits,
  meals,
  plan,
  routeAlternativesByPlacePair,
  orderedStops = null,
}) {
  // 변경: 새 추천과 편집 재계산 모두 그리디 순서 선택 대신 Branch-and-Bound 전체 탐색을 사용합니다.
  // orderedStops는 향후 예약 순서를 고정해야 하는 별도 기능을 위한 경로이며, 현재 결과 화면 편집에서는 사용하지 않습니다.
  if (!orderedStops) {
    return buildCourseByBranchAndBound({
      courseType,
      startPlace,
      endPlace,
      visits,
      meals,
      plan,
      routeAlternativesByPlacePair,
    })
  }

  let currentTime = new Date(plan.startTime)
  // 변경: 출발 위치가 선택된 경우에만 START 노드를 만들고,
  // 선택하지 않으면 첫 실제 방문 장소 또는 식사에서 일정이 시작됩니다.
  let currentPlace = startPlace ? { ...startPlace, nodeType: "START", stayMinutes: 0 } : null
  let totalMinutes = 0
  let walkingDistanceMeters = 0
  let transferCount = 0
  let estimatedFare = 0
  let usedWalkingFallback = false
  const nodes = []
  // 변경: 순서 편집 후 재계산도 최종 확정된 경로이므로, 이 구간들에만 지도 좌표를 추가로 요청합니다.
  const routeLegs = []
  const warnings = []

  function addWarning(message) {
    if (!warnings.includes(message)) warnings.push(message)
  }

  async function appendStop(stop, { precomputedLeg = null, mealConstraint = null } = {}) {
    let travelArrivalTime = new Date(currentTime)

    // 변경: START 노드가 없을 때 첫 실제 일정에는 이동 구간이 없습니다.
    // 이후에는 현재 장소가 생기므로 기존과 동일하게 모든 구간의 이동 경로를 계산합니다.
    if (currentPlace && stop.nodeType !== "START") {
      const from = currentPlace
      const leg = precomputedLeg ?? await getRouteLeg({
        from,
        to: stop,
        courseType,
        routeAlternativesByPlacePair,
      })
      const bufferMinutes = getTravelBufferMinutes({ route: leg, withPet: plan.withPet })
      travelArrivalTime = addMinutes(currentTime, leg.durationMinutes + bufferMinutes)
      totalMinutes += leg.durationMinutes
      walkingDistanceMeters += leg.walkingDistanceMeters
      transferCount += leg.transferCount
      estimatedFare += leg.estimatedFare
      usedWalkingFallback ||= leg.source === "WALK_FALLBACK"
      routeLegs.push({
        pairKey: createRoutePairKey(from, stop),
        from,
        to: stop,
        route: leg,
      })
    }

    // 출발·종료 경계 노드는 PLACE FK를 위한 좌표 대체 노드라 영업·반려동물 검증 대상이 아닙니다.
    let visitStart = travelArrivalTime
    let departureTime = travelArrivalTime
    if (stop.nodeType !== "START" && stop.nodeType !== "END") {
      let requestedStart = null
      if (stop.nodeType === "MEAL" && mealConstraint) {
        const mealTiming = evaluateMealArrival({
          travelArrivalTime,
          constraint: mealConstraint,
          meal: stop,
        })
        if (!mealTiming.isFeasible) {
          throw createConstraintError([{
            code: stop.isFixedReservation ? "RESERVATION_TIME" : "MEAL_TIME_WINDOW",
            placeId: stop.placeId,
            placeName: stop.placeName,
            message: stop.isFixedReservation
              ? `${getMealLabel(stop.mealSlot)} 예약 식당에 ${formatTime(mealConstraint.preferredStart)}까지 20분 여유를 두고 도착할 수 없습니다.`
              : `${getMealLabel(stop.mealSlot)} 식사를 ${mealConstraint.mealWindow.start}~${mealConstraint.mealWindow.end} 안에 시작할 수 없습니다.`,
          }])
        }
        requestedStart = mealTiming.visitStart
        if (mealTiming.waitMinutes > 0) {
          addWarning(`${getMealLabel(stop.mealSlot)} 식사 전 ${mealTiming.waitMinutes}분의 대기 시간이 포함됩니다.`)
        }
      }

      // 모든 실제 방문 노드는 도착 시각으로 운영시간·휴무일·반려동물 조건을 통과해야 저장됩니다.
      const placeTiming = assertPlaceFeasible(evaluatePlaceVisit({
        plan,
        place: stop,
        travelArrivalTime,
        stayMinutes: stop.stayMinutes,
        requestedStart,
        enforceLastOrder: stop.nodeType === "MEAL",
      }))
      // 사용자가 순서를 직접 편집한 경우에도 신규 추천과 같은 최대 대기시간을 적용합니다.
      // 실패하면 COURSE_NODE를 교체하지 않으므로 기존 저장 일정은 그대로 보존됩니다.
      if (!stop.isFixedReservation && placeTiming.waitMinutes > MAX_UNPLANNED_WAIT_MINUTES) {
        throw createConstraintError([{
          code: "EXCESSIVE_WAIT",
          placeId: stop.placeId,
          placeName: stop.placeName,
          message: `${stop.placeName}까지 ${placeTiming.waitMinutes}분을 기다려야 합니다. 방문 순서나 식사 시간을 조정해 대기시간을 ${MAX_UNPLANNED_WAIT_MINUTES}분 이하로 줄여 주세요.`,
        }])
      }
      visitStart = placeTiming.visitStart
      departureTime = placeTiming.departureTime
    }

    nodes.push({
      placeId: stop.placeId,
      visitOrder: nodes.length + 1,
      nodeType: stop.nodeType,
      arrivalTime: visitStart.toISOString(),
      departureTime: departureTime.toISOString(),
      stayMinutes: stop.stayMinutes,
    })
    currentPlace = stop
    currentTime = departureTime
  }

  // 변경: 출발 위치를 입력한 계획에서만 일정 첫 항목으로 START 경계 노드를 저장합니다.
  if (currentPlace) await appendStop(currentPlace)

  // 변경: 예약처럼 순서를 고정해야 하는 별도 호출에서만 이 입력 순서를 그대로 재검증합니다.
  for (const stop of orderedStops) {
    const mealConstraint = stop.nodeType === "MEAL" ? createMealConstraint({ plan, meal: stop }) : null
    await appendStop(stop, { mealConstraint })
  }

  // 변경: 종료 위치가 선택된 경우에만 마지막 실제 일정 뒤에 END 경계 노드와 이동 구간을 추가합니다.
  if (endPlace) await appendStop({ ...endPlace, nodeType: "END", stayMinutes: 0 })

  if (currentTime > new Date(plan.endTime)) {
    throw createConstraintError([{
      code: "END_TIME",
      message: `종료 시간 ${formatTime(plan.endTime)}까지 일정을 마칠 수 없습니다. 장소를 줄이거나 체류 시간을 조정해 주세요.`,
    }])
  }
  if (usedWalkingFallback) {
    addWarning("일부 구간은 대중교통 경로가 없어 장소 좌표 기준 도보 추정으로 계산했습니다.")
  }

  // 변경: 사용자가 편집해 확정한 순서의 이동 구간만 지도 그래픽을 보강합니다.
  await enrichSelectedRouteGeometry({ routeLegs, routeAlternativesByPlacePair })

  return {
    courseType,
    summary: { totalMinutes, walkingDistanceMeters, transferCount, estimatedFare },
    warnings,
    nodes,
  }
}
