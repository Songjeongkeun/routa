import * as recommendationRepository from "./recommendation.repository.mjs"
import { COURSE_TYPES, MAX_VISIT_STOPS } from "./engine/constants.mjs"
import { createConstraintError, createHttpError, parseStoredJson } from "./engine/common.mjs"
import { normalizeTripPlanId, createPlanStops, resolveCourseBoundaries } from "./engine/planInput.mjs"
import { buildCourse } from "./engine/courseBuilder.mjs"
import { buildCourseWithRelaxations } from "./engine/relaxation.mjs"

/**
 * 변경: 일정 편집 요청의 장소 집합을 Branch-and-Bound가 다시 탐색할 수 있는 내부 모델로 변환합니다.
 * 관광지·카페의 순서는 자동 최적화하고, 이미 고른 식당과 식사 시간 창은 그대로 유지합니다.
 */
export async function rebuildCourseForEdit({ plan, courseType, editableNodes }) {
  if (!Array.isArray(editableNodes)) throw createHttpError("수정할 일정 목록을 보내 주세요.")

  const normalizedNodes = editableNodes.map((node) => {
    const placeId = Number(node?.placeId)
    const nodeType = node?.nodeType
    const stayMinutes = Number(node?.stayMinutes)
    if (!Number.isSafeInteger(placeId) || placeId <= 0 || !["VISIT", "MEAL"].includes(nodeType)) {
      throw createHttpError("일정 항목 형식이 올바르지 않습니다.")
    }
    if (!Number.isFinite(stayMinutes) || stayMinutes < 30) {
      throw createHttpError("체류 시간은 30분 이상으로 설정해 주세요.")
    }
    return { placeId, nodeType, stayMinutes: Math.round(stayMinutes) }
  })

  // 변경: 결과 화면 API를 직접 호출해 VISIT 노드를 추가하는 경우에도 관광지·카페 최대 5곳 규칙을 지킵니다.
  const visitNodeCount = normalizedNodes.filter((node) => node.nodeType === "VISIT").length
  if (visitNodeCount > MAX_VISIT_STOPS) {
    throw createHttpError(`방문 장소는 최대 ${MAX_VISIT_STOPS}곳까지 수정할 수 있습니다.`)
  }
  const mealNodeCount = normalizedNodes.filter((node) => node.nodeType === "MEAL").length
  if (mealNodeCount > 2) {
    throw createHttpError("식사 장소는 최대 2곳까지 수정할 수 있습니다.")
  }

  const places = await recommendationRepository.findPlacesByIds(normalizedNodes.map((node) => node.placeId))
  const placesById = new Map(places.map((place) => [Number(place.placeId), place]))
  if (placesById.size !== new Set(normalizedNodes.map((node) => node.placeId)).size) {
    throw createHttpError("일정에 포함된 장소 정보를 찾을 수 없습니다.", 404)
  }

  const mealPreference = parseStoredJson(plan.mealPreference, { meals: [] })
  const storedMeals = Array.isArray(mealPreference.meals) ? mealPreference.meals : []
  const designatedByPlaceId = new Map(
    storedMeals
      .filter((meal) => (meal.mode ?? "DESIGNATED") === "DESIGNATED")
      .map((meal) => [Number(meal.placeId), meal]),
  )
  const nearbyMeals = storedMeals.filter((meal) => meal.mode === "NEARBY")
  let nearbyIndex = 0

  // 변경: 관광지·카페는 입력된 화면 순서를 사용하지 않고 B&B의 VISIT 후보로 전달합니다.
  // selectionSource를 USER로 두어 편집 중 사용자가 남긴 장소는 자동 완화 단계에서 제외되지 않게 합니다.
  const visits = normalizedNodes
    .filter((node) => node.nodeType === "VISIT")
    .map((node) => ({
      ...placesById.get(node.placeId),
      ...node,
      selectionSource: "USER",
    }))

  const meals = normalizedNodes
    .filter((node) => node.nodeType === "MEAL")
    .map((node) => {
    const place = placesById.get(node.placeId)
    if (place.placeCategory !== "음식점") {
      throw createHttpError("식사 항목은 음식점만 선택할 수 있습니다.")
    }
    const meal = designatedByPlaceId.get(node.placeId) ?? nearbyMeals[nearbyIndex++]
    if (!meal) {
      throw createHttpError("식사 항목의 시간 설정을 찾을 수 없습니다. 식사 선택 화면에서 다시 설정해 주세요.", 422)
    }
    return {
      ...place,
      ...node,
      mealSlot: meal.mealSlot,
      scheduledTime: meal.scheduledTime,
      // 변경: 자동 추천으로 골랐던 식당도 편집 재계산에서는 현재 선택된 식당을 고정합니다.
      // 관광지 순서를 최적화할 때 식당이 다른 곳으로 바뀌지 않도록 DESIGNATED로 처리합니다.
      mode: "DESIGNATED",
      isFixedReservation: meal.isFixedReservation === true,
    }
  })

  const { startPlace, endPlace } = await resolveCourseBoundaries(plan)
  // 변경: orderedStops를 넘기지 않아 Branch-and-Bound가 VISIT 순서를 새로 탐색합니다.
  // 식사는 시간 창을 지키기 위해 점심·저녁 순서를 유지하되, 관광지 사이 어느 위치에 둘지는 함께 비교합니다.
  return buildCourse({
    courseType,
    startPlace,
    endPlace,
    visits,
    meals,
    plan,
    routeAlternativesByPlacePair: new Map(),
  })
}

export async function createRecommendation({ userId, tripPlanId }) {
  const normalizedTripPlanId = normalizeTripPlanId(tripPlanId)
  const plan = await recommendationRepository.findOwnedPlan({ userId, tripPlanId: normalizedTripPlanId })
  if (!plan) throw createHttpError("여행 계획을 찾을 수 없거나 추천 권한이 없습니다.", 404)

  const { visits, meals } = await createPlanStops({ plan })
  if (visits.length === 0 && meals.filter((meal) => meal.mode !== "SKIP").length === 0) {
    throw createHttpError("추천 경로에 포함할 장소 또는 식사 방식을 한 가지 이상 선택해 주세요.")
  }

  const { startPlace, endPlace } = await resolveCourseBoundaries(plan)
  const routeAlternativesByPlacePair = new Map()
  const courses = []
  const failedCourses = []
  for (const courseType of COURSE_TYPES) {
    try {
      // 변경: 세 추천 기준은 서로 독립된 결과입니다. 한 기준이 식사·영업시간 조건에서
      // 실패해도 성공한 다른 코스를 사용자에게 보여 주도록 코스별 실패를 분리합니다.
      courses.push(await buildCourseWithRelaxations({
        courseType,
        startPlace,
        endPlace,
        visits,
        meals,
        plan,
        routeAlternativesByPlacePair,
      }))
    } catch (error) {
      // 변경: 422는 사용자 입력 조건의 충돌이므로 부분 성공 응답에 실패 코스 정보로 남깁니다.
      // ODsay·DB 같은 시스템 오류는 부분 성공으로 숨기면 원인을 알 수 없으므로 즉시 기존 오류 처리기로 전달합니다.
      if (error.status !== 422) throw error
      failedCourses.push({
        courseType,
        message: error.message,
        conflicts: Array.isArray(error.conflicts) ? error.conflicts : [],
      })
    }
  }

  if (courses.length === 0) {
    // 변경: 모든 코스가 실패할 때는 각 탐색에서 모은 장소별 제약 사유를 하나로 합쳐
    // 프론트가 단순 422 대신 사용자가 고칠 수 있는 원인을 보여 줄 수 있게 합니다.
    const conflictsByKey = new Map()
    failedCourses.flatMap((course) => course.conflicts).forEach((conflict) => {
      if (!conflict?.message) return
      const key = `${conflict.code ?? "CONSTRAINT"}:${conflict.placeId ?? ""}`
      if (!conflictsByKey.has(key) && conflictsByKey.size < 5) conflictsByKey.set(key, conflict)
    })
    throw createConstraintError([{
      code: "NO_FEASIBLE_ROUTE",
      message: "선택한 장소·식사 시간·영업시간 조건으로는 추천 경로를 만들지 못했습니다.",
    }, ...conflictsByKey.values()])
  }

  const savedCourses = await recommendationRepository.replaceCourses({
    tripPlanId: normalizedTripPlanId,
    courses,
  })

  return {
    tripPlanId: normalizedTripPlanId,
    itineraryIds: savedCourses.map((course) => course.itineraryId),
    // 변경: 세 기준이 모두 성공했는지와 일부만 성공했는지를 응답에서 구분합니다.
    // 현재 UI는 성공한 카드만 표시하고, 이후 실패 코스 안내 UI를 추가할 때도 같은 값을 재사용합니다.
    status: failedCourses.length === 0 ? "SUCCEEDED" : "PARTIAL",
    courses: savedCourses,
    failedCourses,
  }
}
