/**
 * 한 코스 기준(도보 최소·대중교통 최단·균형)으로 방문 순서를 Branch-and-Bound로 탐색합니다.
 */
import { addMinutes } from "../../../utils/mealSchedule.mjs"
import { evaluatePlaceVisit } from "../../../utils/placeSchedule.mjs"
import { MAX_UNPLANNED_WAIT_MINUTES } from "./constants.mjs"
import { createConstraintError, distanceKm } from "./common.mjs"
import { createMealConstraint, evaluateMealArrival, getMealLabel } from "./mealTime.mjs"
import {
  createInitialLeg,
  createRoutePairKey,
  enrichSelectedRouteGeometry,
  getRouteLeg,
  getTravelBufferMinutes,
} from "./routeLeg.mjs"
import { findNearbyMealCandidates } from "./nearbyMeal.mjs"

// 세 코스의 이동 기준에 불필요한 대기 시간을 보정해 Branch-and-Bound의 현재 비용을 계산합니다.
// 이후에 추가될 이동·대기 비용은 모두 0 이상이므로, 이 값이 이미 최적 점수보다 크면 안전하게 가지를 버릴 수 있습니다.
export function getCourseScore({ summary, idleMinutes = 0 }, courseType) {
  if (courseType === "SHORTEST_WALK") {
    // 기존 1m당 1,000점은 몇 시간 대기하더라도 도보 몇 m를 줄인 경로가 이기는 과도한 가중치였습니다.
    // 도보를 가장 중요하게 유지하되 대기 1분도 도보 2m 수준의 비용으로 반영합니다.
    return summary.walkingDistanceMeters * 10 + summary.totalMinutes + idleMinutes * 20
  }
  if (courseType === "FASTEST_TRANSIT") {
    // 사용자가 느끼는 가장 빠른 경로는 순수 이동시간뿐 아니라 아무 활동 없는 대기시간도 포함합니다.
    return (summary.totalMinutes + idleMinutes) * 1_000
      + summary.transferCount * 10
      + summary.walkingDistanceMeters / 1_000
  }
  return summary.totalMinutes * 0.7
    + (summary.walkingDistanceMeters / 1_000) * 0.3
    + summary.transferCount * 8
    + summary.estimatedFare / 500
    // 균형 코스에서도 대기는 실제 이동보다 불편도가 높으므로 기존 0.5보다 강하게 반영합니다.
    + idleMinutes * 2
}

export function createInitialSearchState({ startPlace, plan, meals }) {
  const hasStartPlace = Boolean(startPlace)
  const startNode = hasStartPlace ? { ...startPlace, nodeType: "START", stayMinutes: 0 } : null

  return {
    currentPlace: startNode,
    currentTime: new Date(plan.startTime),
    nodes: startNode
      ? [{
        placeId: startNode.placeId,
        visitOrder: 1,
        nodeType: "START",
        arrivalTime: new Date(plan.startTime).toISOString(),
        departureTime: new Date(plan.startTime).toISOString(),
        stayMinutes: 0,
      }]
      : [],
    // 변경: 탐색 중에는 이동 수치만 보관하고, 최종 경로가 확정된 뒤 이 목록의 구간에만 지도 좌표를 요청합니다.
    routeLegs: [],
    summary: {
      totalMinutes: 0,
      walkingDistanceMeters: 0,
      transferCount: 0,
      estimatedFare: 0,
    },
    warnings: [],
    usedWalkingFallback: false,
    // 변경: UI의 이동시간 합계와 분리해, 식사·영업 시작 전 불필요한 대기 시간을 최적화 점수에 반영합니다.
    idleMinutes: 0,
    // 변경: 지정 음식점은 처음부터 사용 중으로 기록해 주변 추천 식당과 중복되지 않게 합니다.
    usedMealPlaceIds: new Set(
      meals
        .filter((meal) => meal.mode === "DESIGNATED" && Number.isSafeInteger(Number(meal.placeId)))
        .map((meal) => Number(meal.placeId)),
    ),
  }
}

export function appendSearchWarning(warnings, message) {
  return warnings.includes(message) ? warnings : [...warnings, message]
}

/**
 * 변경: 한 탐색 가지에서 다음 장소 하나를 방문했을 때의 시간·제약·이동 수치를 계산합니다.
 * 불가능한 장소는 예외를 전파하지 않고 null을 반환해 해당 Branch를 즉시 종료합니다.
 */
export async function createSearchTransition({
  state,
  stop,
  courseType,
  plan,
  routeAlternativesByPlacePair,
  selectedRouteByPair = null,
  // 변경: 식사 제약은 장소·시간 설정이 같으면 항상 같은 결과입니다.
  // B&B 호출자가 resolver를 전달하면 반복적인 Date 생성·영업시간 계산을 피할 수 있습니다.
  getMealConstraint = (meal) => createMealConstraint({ plan, meal }),
  planEndTime = new Date(plan.endTime),
  // 변경: 일반 추천은 60분 제한으로 먼저 탐색하고 실패할 때만 120분으로 완화합니다.
  // 편집 재계산처럼 단일 규칙을 써야 하는 호출은 기본값 60분을 그대로 사용합니다.
  maxUnplannedWaitMinutes = MAX_UNPLANNED_WAIT_MINUTES,
  // 변경: 전체 경로가 만들어지지 않았을 때도 사용자가 원인을 알 수 있도록,
  // 이 Branch가 잘린 제약 사유를 상위 탐색기에 전달합니다.
  onConstraint = null,
}) {
  let travelArrivalTime = new Date(state.currentTime)
  let leg = createInitialLeg()

  if (state.currentPlace) {
    leg = await getRouteLeg({
      from: state.currentPlace,
      to: stop,
      courseType,
      routeAlternativesByPlacePair,
      selectedRouteByPair,
    })
    const bufferMinutes = getTravelBufferMinutes({ route: leg, withPet: plan.withPet })
    travelArrivalTime = addMinutes(state.currentTime, leg.durationMinutes + bufferMinutes)
  }

  let visitStart = travelArrivalTime
  let departureTime = travelArrivalTime
  let idleMinutes = 0
  let warnings = state.warnings

  if (stop.nodeType === "MEAL") {
    const mealConstraint = getMealConstraint(stop)
    const mealTiming = evaluateMealArrival({
      travelArrivalTime,
      constraint: mealConstraint,
      meal: stop,
    })
    if (!mealTiming.isFeasible) {
      onConstraint?.({
        code: "MEAL_TIME_WINDOW",
        placeId: stop.placeId,
        placeName: stop.placeName,
        message: `${getMealLabel(stop.mealSlot)} 식사 시간 또는 예약 시각에 ${stop.placeName}을(를) 배치할 수 없습니다.`,
      })
      return null
    }

    visitStart = mealTiming.visitStart
    if (mealTiming.waitMinutes > 0) {
      warnings = appendSearchWarning(
        warnings,
        `${getMealLabel(stop.mealSlot)} 식사 전 ${mealTiming.waitMinutes}분의 대기 시간이 포함됩니다.`,
      )
    }
  }

  if (stop.nodeType !== "END") {
    const placeTiming = evaluatePlaceVisit({
      plan,
      place: stop,
      travelArrivalTime,
      stayMinutes: stop.stayMinutes,
      requestedStart: stop.nodeType === "MEAL" ? visitStart : null,
      enforceLastOrder: stop.nodeType === "MEAL",
    })
    if (!placeTiming.isFeasible) {
      placeTiming.conflicts.forEach((conflict) => onConstraint?.(conflict))
      return null
    }
    // 고정 예약이 아닌 일정에서 설정된 최대 대기시간을 넘게 기다려야 하는 Branch는 잘라내고,
    // 남아 있는 관광지·카페를 먼저 배치할 수 있는 다른 순서를 계속 탐색합니다.
    if (!stop.isFixedReservation && placeTiming.waitMinutes > maxUnplannedWaitMinutes) {
      onConstraint?.({
        code: "EXCESSIVE_WAIT",
        placeId: stop.placeId,
        placeName: stop.placeName,
        message: `${stop.placeName} 방문 전 ${placeTiming.waitMinutes}분을 기다려야 합니다.`,
      })
      return null
    }
    visitStart = placeTiming.visitStart
    departureTime = placeTiming.departureTime
    idleMinutes = placeTiming.waitMinutes

    if (stop.nodeType !== "MEAL" && placeTiming.waitMinutes > 0) {
      warnings = appendSearchWarning(
        warnings,
        `${stop.placeName} 운영 시작 전 ${placeTiming.waitMinutes}분의 대기 시간이 포함됩니다.`,
      )
    }
  }

  // 변경: 현재 시간이 이미 여행 종료 시각을 넘은 가지는 이후에 더 좋아질 수 없으므로 즉시 잘라냅니다.
  if (departureTime > planEndTime) {
    onConstraint?.({
      code: "PLAN_END_TIME",
      placeId: stop.placeId,
      placeName: stop.placeName,
      message: `${stop.placeName}까지 포함하면 여행 종료 시간을 넘깁니다.`,
    })
    return null
  }

  const nextSummary = {
    totalMinutes: state.summary.totalMinutes + leg.durationMinutes,
    walkingDistanceMeters: state.summary.walkingDistanceMeters + leg.walkingDistanceMeters,
    transferCount: state.summary.transferCount + leg.transferCount,
    estimatedFare: state.summary.estimatedFare + leg.estimatedFare,
  }

  return {
    ...state,
    currentPlace: stop,
    currentTime: departureTime,
    nodes: [...state.nodes, {
      placeId: stop.placeId,
      visitOrder: state.nodes.length + 1,
      nodeType: stop.nodeType,
      arrivalTime: visitStart.toISOString(),
      departureTime: departureTime.toISOString(),
      stayMinutes: stop.stayMinutes,
    }],
    // 변경: route는 alternatives 배열 안의 같은 객체를 참조합니다.
    // 최종 선택 후 geometrySegments를 추가하면 DB 캐시에도 그대로 저장할 수 있습니다.
    routeLegs: state.currentPlace
      ? [...state.routeLegs, {
        pairKey: createRoutePairKey(state.currentPlace, stop),
        from: state.currentPlace,
        to: stop,
        route: leg,
      }]
      : state.routeLegs,
    summary: nextSummary,
    warnings,
    usedWalkingFallback: state.usedWalkingFallback || leg.source === "WALK_FALLBACK",
    idleMinutes: state.idleMinutes + idleMinutes,
  }
}

/**
 * 변경: 최대 방문 5곳·식사 2곳(총 7곳) 범위에서 모든 유효한 순서를 Branch-and-Bound로 탐색합니다.
 * 방문지는 어느 순서로도 분기하고, 식사는 점심→저녁 시간 순서를 유지합니다.
 */
export async function buildCourseByBranchAndBound({
  courseType,
  startPlace,
  endPlace,
  visits,
  meals,
  plan,
  routeAlternativesByPlacePair,
  maxUnplannedWaitMinutes = MAX_UNPLANNED_WAIT_MINUTES,
}) {
  const orderedMeals = [...meals]
    .filter((meal) => meal.mode !== "SKIP")
    .sort((firstMeal, secondMeal) => firstMeal.scheduledTime.localeCompare(secondMeal.scheduledTime))
  const initialState = createInitialSearchState({ startPlace, plan, meals: orderedMeals })
  const nearbyMealByContext = new Map()
  // 변경: 자동 식당은 시간 검증 전 후보 목록만 공통으로 캐시해, B&B의 같은 반경 DB 조회를 반복하지 않습니다.
  const nearbyRestaurantCandidatesByQuery = new Map()
  // 변경: 같은 장소 쌍·코스 기준의 최종 교통 후보는 탐색 요청 한 번 안에서 불변입니다.
  // 여러 순서가 같은 A→B 구간을 만날 때 후보 선택과 정렬을 반복하지 않도록 메모이제이션합니다.
  const selectedRouteByPair = new Map()
  // 변경: 지정 식당의 식사 시간 창은 탐색 경로와 무관하므로 한 번 계산해 재사용합니다.
  const mealConstraintByKey = new Map()
  // 변경: 완전히 같은 탐색 상태가 다시 나타났을 때 더 비싼 누적 비용만 제거합니다.
  // 현재 장소·시각·남은 장소·이미 선택한 자동 식당이 모두 같아 이후 가능한 경로도 같을 때만 적용합니다.
  const bestScoreByExactState = new Map()
  const planEndTime = new Date(plan.endTime)
  const searchStats = {
    explored: 0,
    prunedByBound: 0,
    prunedByConstraint: 0,
    prunedByRemainingStay: 0,
    prunedByMemo: 0,
  }
  // 변경: 모든 Branch가 사라진 경우에도 단순히 "경로 없음"만 반환하지 않도록,
  // 영업 종료·식사 시간·종료 시간 등 실제로 많이 발생한 제약을 중복 없이 수집합니다.
  const constraintConflictsByKey = new Map()
  let bestState = null
  let bestScore = Number.POSITIVE_INFINITY

  function recordConstraint(conflict) {
    if (!conflict?.message) return
    const key = `${conflict.code ?? "CONSTRAINT"}:${conflict.placeId ?? ""}`
    if (!constraintConflictsByKey.has(key) && constraintConflictsByKey.size < 5) {
      constraintConflictsByKey.set(key, conflict)
    }
  }

  function getCachedMealConstraint(meal) {
    const key = [
      meal.placeId ?? "NEARBY",
      meal.mealSlot,
      meal.scheduledTime,
      meal.stayMinutes,
      meal.isFixedReservation === true,
      meal.startTime,
      meal.endTime,
      meal.lastOrder,
    ].join(":")
    if (!mealConstraintByKey.has(key)) {
      mealConstraintByKey.set(key, createMealConstraint({ plan, meal }))
    }
    return mealConstraintByKey.get(key)
  }

  function getExactStateKey(state, remainingVisits, remainingMeals) {
    const remainingVisitIds = remainingVisits
      .map((visit) => Number(visit.placeId))
      .sort((first, second) => first - second)
      .join(",")
    const remainingMealKeys = remainingMeals
      .map((meal) => `${meal.mealSlot}:${meal.placeId ?? "NEARBY"}`)
      .join(",")
    const usedMealIds = [...state.usedMealPlaceIds]
      .sort((first, second) => first - second)
      .join(",")
    return [
      state.currentPlace?.placeId ?? "NO_START",
      state.currentTime.getTime(),
      remainingVisitIds,
      remainingMealKeys,
      usedMealIds,
    ].join("|")
  }

  function exceedsEndTimeWithMinimumRemainingStay(state, remainingVisits, remainingMeals) {
    // 변경: 남은 체류시간의 합은 어떤 유효 경로에도 반드시 필요한 시간입니다.
    // 이동·환승·영업 시작 대기는 모두 0 이상이므로, 이 하한만으로 종료 시간을 넘으면 안전하게 가지를 제외할 수 있습니다.
    const minimumRemainingStayMinutes = [...remainingVisits, ...remainingMeals]
      .reduce((total, stop) => total + Math.max(0, Number(stop.stayMinutes) || 0), 0)
    return addMinutes(state.currentTime, minimumRemainingStayMinutes) > planEndTime
  }

  async function resolveNearbyMealCandidates(state, meal, remainingVisits) {
    const key = [
      meal.mealSlot,
      state.currentPlace?.placeId ?? "NO_START",
      state.currentTime.getTime(),
      remainingVisits.map((visit) => visit.placeId).sort((first, second) => Number(first) - Number(second)).join(","),
      [...state.usedMealPlaceIds].sort((first, second) => first - second).join(","),
    ].join(":")
    if (nearbyMealByContext.has(key)) return nearbyMealByContext.get(key)

    try {
      const resolvedMeals = await findNearbyMealCandidates({
        meal,
        currentPlace: state.currentPlace,
        currentTime: state.currentTime,
        remainingVisits,
        plan,
        usedMealPlaceIds: state.usedMealPlaceIds,
        nearbyRestaurantCandidatesByQuery,
      })
      nearbyMealByContext.set(key, resolvedMeals)
      return resolvedMeals
    } catch (error) {
      // 변경: 주변 음식점 후보가 없거나 영업 조건을 만족하지 않은 422만 현재 가지를 끝냅니다.
      // DB·ODsay 같은 시스템 오류는 숨기지 않고 기존 오류 처리기로 전달합니다.
      if (error.status !== 422) throw error
      ;(error.conflicts ?? []).forEach(recordConstraint)
      nearbyMealByContext.set(key, [])
      return []
    }
  }

  /**
   * 변경: 방문지는 각각 다음 후보로 분기하고, 식사는 시간 역전을 막기 위해
   * 점심·저녁 중 아직 남은 가장 이른 한 슬롯만 다음 후보로 만듭니다.
   */
  function createSearchCandidates(remainingVisits, remainingMeals) {
    const candidates = remainingVisits.map((visit) => ({
      stop: visit,
      remainingVisits: remainingVisits.filter((candidate) => candidate.placeId !== visit.placeId),
      remainingMeals,
      isNearbyMeal: false,
    }))

    // 변경: 식사는 정해진 시간 창을 지키기 위해 아직 배치하지 않은 가장 이른 식사만 다음 후보로 둡니다.
    if (remainingMeals[0]) {
      candidates.push({
        stop: remainingMeals[0],
        remainingVisits,
        remainingMeals: remainingMeals.slice(1),
        isNearbyMeal: remainingMeals[0].mode === "NEARBY",
      })
    }

    return candidates
  }

  /**
   * 변경: 탐색 순서만 정하는 가벼운 우선순위입니다.
   * 실제 최적성 판단은 createSearchTransition의 실제 이동 수치와 B&B 점수로 하므로,
   * 이 근사 거리 계산은 결과의 정확도를 바꾸지 않고 빠른 초기해 탐색만 돕습니다.
   */
  function getCandidatePriority(state, candidate) {
    // 변경: 주변 추천 식사 후보는 아직 실제 음식점 좌표가 없는 임시 객체입니다.
    // 그 객체로 거리를 계산하면 NaN이 되어 정렬 순서가 흔들리므로, 일반 방문지만 거리 우선으로 둡니다.
    if (candidate.stop.nodeType !== "MEAL") {
      return state.currentPlace ? distanceKm(state.currentPlace, candidate.stop) : 0
    }

    // 변경: 후보 정렬도 실제 전이 계산과 같은 식사 제약 캐시를 사용합니다.
    // 따라서 탐색 우선순위는 그대로 두고 Date·영업시간 객체 생성만 반복하지 않습니다.
    const constraint = getCachedMealConstraint(candidate.stop)
    const minutesUntilLatestStart = constraint.latestStart
      ? Math.round((constraint.latestStart.getTime() - state.currentTime.getTime()) / 60_000)
      : Number.POSITIVE_INFINITY

    // 변경: 식사 마감 시각이 한 시간 이내이면 방문지보다 먼저 시도해 시간 창 위반을 빠르게 제거합니다.
    // 그 외에는 가까운 방문지를 우선 탐색해 기다리는 시간이 긴 초반 경로를 초기해로 채택하지 않게 합니다.
    return minutesUntilLatestStart <= 60 ? -1_000_000 : 10_000
  }

  function sortSearchCandidates(state, candidates) {
    return [...candidates].sort((first, second) => {
      const priorityDifference = getCandidatePriority(state, first) - getCandidatePriority(state, second)
      if (priorityDifference !== 0) return priorityDifference
      return Number(first.stop.placeId) - Number(second.stop.placeId)
    })
  }

  /**
   * 변경: 일반 방문지와 자동 추천 식당의 다음 상태 생성 과정을 한 곳으로 모읍니다.
   * 그리디 초기해와 전체 B&B 탐색이 같은 시간 창·영업시간·중복 식당 검증을 사용하게 합니다.
   */
  async function createCandidateTransitions(state, candidate) {
    // 변경: NEARBY 식사는 가까운 한 곳을 확정하지 않고 최대 3개 후보로 분기합니다.
    // 따라서 첫 식당이 실제 이동 후 식사 마감에 걸려도 다른 식당으로 같은 일정을 계속 탐색합니다.
    const stops = candidate.isNearbyMeal
      ? await resolveNearbyMealCandidates(state, candidate.stop, candidate.remainingVisits)
      : [candidate.stop]
    const transitions = []

    for (const stop of stops) {
      const nextState = await createSearchTransition({
        state,
        stop,
        courseType,
        plan,
        routeAlternativesByPlacePair,
        selectedRouteByPair,
        getMealConstraint: getCachedMealConstraint,
        planEndTime,
        maxUnplannedWaitMinutes,
        onConstraint: recordConstraint,
      })
      if (!nextState) continue

      if (candidate.isNearbyMeal) {
        // 변경: 이번 가지에서 확정한 주변 추천 음식점은 다음 식사 후보에서 제외합니다.
        nextState.usedMealPlaceIds = new Set([...state.usedMealPlaceIds, Number(stop.placeId)])
      }
      transitions.push({ ...candidate, nextState })
    }

    return transitions
  }

  /**
   * 변경: 완전 탐색 전 가까운 후보를 따라 한 번 빠르게 완성해 초기 상한값을 만듭니다.
   * 기존에는 첫 완성 경로 전까지 bestScore가 Infinity라 bound 가지치기가 거의 동작하지 않았습니다.
   * 그리디 결과가 최적이라고 확정하지는 않고, 이후 B&B가 모든 유효한 순서를 계속 검토합니다.
   */
  async function createGreedyInitialSolution() {
    let state = initialState
    let remainingVisits = visits
    let remainingMeals = orderedMeals

    while (remainingVisits.length > 0 || remainingMeals.length > 0) {
      const candidates = sortSearchCandidates(
        state,
        createSearchCandidates(remainingVisits, remainingMeals),
      )
      let selectedTransition = null

      for (const candidate of candidates) {
        const transitions = await createCandidateTransitions(state, candidate)
        if (transitions[0]) {
          selectedTransition = transitions[0]
          break
        }
      }

      if (!selectedTransition) return null
      state = selectedTransition.nextState
      remainingVisits = selectedTransition.remainingVisits
      remainingMeals = selectedTransition.remainingMeals
    }

    if (!endPlace) return state
    return createSearchTransition({
      state,
      stop: { ...endPlace, nodeType: "END", stayMinutes: 0 },
      courseType,
      plan,
      routeAlternativesByPlacePair,
      selectedRouteByPair,
      getMealConstraint: getCachedMealConstraint,
      planEndTime,
      maxUnplannedWaitMinutes,
      onConstraint: recordConstraint,
    })
  }

  async function explore(state, remainingVisits, remainingMeals) {
    if (exceedsEndTimeWithMinimumRemainingStay(state, remainingVisits, remainingMeals)) {
      searchStats.prunedByRemainingStay += 1
      return
    }

    const currentScore = getCourseScore(state, courseType)
    // 모든 이동 수치는 음수가 아니므로 현재 점수만으로도 안전한 하한(bound)이 됩니다.
    if (currentScore >= bestScore) {
      searchStats.prunedByBound += 1
      return
    }

    const exactStateKey = getExactStateKey(state, remainingVisits, remainingMeals)
    const previousBestScore = bestScoreByExactState.get(exactStateKey)
    if (previousBestScore != null && previousBestScore <= currentScore) {
      searchStats.prunedByMemo += 1
      return
    }
    bestScoreByExactState.set(exactStateKey, currentScore)

    if (remainingVisits.length === 0 && remainingMeals.length === 0) {
      const completedState = endPlace
        ? await createSearchTransition({
          state,
          stop: { ...endPlace, nodeType: "END", stayMinutes: 0 },
          courseType,
          plan,
          routeAlternativesByPlacePair,
          selectedRouteByPair,
          getMealConstraint: getCachedMealConstraint,
          planEndTime,
          maxUnplannedWaitMinutes,
          onConstraint: recordConstraint,
        })
        : state
      if (!completedState) {
        searchStats.prunedByConstraint += 1
        return
      }

      const completedScore = getCourseScore(completedState, courseType)
      if (completedScore < bestScore) {
        bestState = completedState
        bestScore = completedScore
      }
      return
    }

    const candidates = sortSearchCandidates(
      state,
      createSearchCandidates(remainingVisits, remainingMeals),
    )

    for (const candidate of candidates) {
      searchStats.explored += 1
      const transitions = await createCandidateTransitions(state, candidate)
      if (transitions.length === 0) {
        searchStats.prunedByConstraint += 1
        continue
      }

      for (const transition of transitions) {
        await explore(transition.nextState, transition.remainingVisits, transition.remainingMeals)
      }
    }
  }

  const greedyInitialSolution = await createGreedyInitialSolution()
  if (greedyInitialSolution) {
    bestState = greedyInitialSolution
    bestScore = getCourseScore(greedyInitialSolution, courseType)
  }

  await explore(initialState, visits, orderedMeals)

  if (!bestState) {
    throw createConstraintError([{
      code: "NO_FEASIBLE_ROUTE",
      message: `방문 장소·식사 시간·영업시간·최대 대기 ${maxUnplannedWaitMinutes}분·종료 시간 조건을 모두 만족하는 경로를 찾지 못했습니다.`,
    }, ...constraintConflictsByKey.values()])
  }

  // 변경: 탐색에서 살아남은 최적 경로의 실제 이동 구간만 지도용 노선 좌표를 보강합니다.
  await enrichSelectedRouteGeometry({
    routeLegs: bestState.routeLegs,
    routeAlternativesByPlacePair,
  })

  const warnings = [...bestState.warnings]
  if (maxUnplannedWaitMinutes > MAX_UNPLANNED_WAIT_MINUTES) {
    // 변경: 완화 탐색 결과는 사용자가 긴 공백을 인지하고 필요하면 직접 조정할 수 있게 표시합니다.
    warnings.push(`일정을 만들기 위해 최대 대기 시간을 ${maxUnplannedWaitMinutes}분까지 허용했습니다.`)
  }
  if (bestState.usedWalkingFallback) {
    warnings.push("일부 구간은 대중교통 경로가 없어 장소 좌표 기준 도보 추정으로 계산했습니다.")
  }
  // 변경: 결과에 탐색 수를 남겨 Branch-and-Bound가 실제로 적용됐는지 팀에서 확인할 수 있게 합니다.
  const prunedCount = searchStats.prunedByBound
    + searchStats.prunedByConstraint
    + searchStats.prunedByRemainingStay
    + searchStats.prunedByMemo
  warnings.push(`최적 경로 탐색: ${searchStats.explored}개 가지 검토, ${prunedCount}개 가지 제외`)

  return {
    courseType,
    summary: bestState.summary,
    warnings,
    nodes: bestState.nodes,
  }
}
