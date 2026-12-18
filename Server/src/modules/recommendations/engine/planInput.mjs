/**
 * 저장된 여행 계획을 추천 탐색이 쓰는 입력(방문지·식사·출발/도착 장소)으로 바꿉니다.
 */
import * as recommendationRepository from "../recommendation.repository.mjs"
import { MAX_VISIT_STOPS } from "./constants.mjs"
import { createHttpError, hasCoordinates, parseStoredJson } from "./common.mjs"
import { getMealStayMinutes } from "./mealTime.mjs"

export function normalizeTripPlanId(value) {
  const tripPlanId = Number(value)
  if (!Number.isSafeInteger(tripPlanId) || tripPlanId <= 0) {
    throw createHttpError("추천할 여행 계획을 선택해 주세요.")
  }
  return tripPlanId
}

export async function resolveCourseBoundaries(plan) {
  // 변경: 현재 스키마의 COURSE_NODE가 PLACE FK를 요구하므로, 입력된 출발·도착 좌표에만
  // 가장 가까운 PLACE를 경계 노드로 사용합니다. 위치를 선택하지 않은 쪽은 null로 유지합니다.
  const hasStartLocation = hasCoordinates({ latitude: plan.startLatitude, longitude: plan.startLongitude })
  const hasEndLocation = hasCoordinates({ latitude: plan.endLatitude, longitude: plan.endLongitude })
  const [startPlace, endPlace] = await Promise.all([
    hasStartLocation
      ? recommendationRepository.findClosestPlace(plan.startLatitude, plan.startLongitude)
      : Promise.resolve(null),
    hasEndLocation
      ? recommendationRepository.findClosestPlace(plan.endLatitude, plan.endLongitude)
      : Promise.resolve(null),
  ])
  if ((hasStartLocation && !startPlace) || (hasEndLocation && !endPlace)) {
    throw createHttpError("입력한 출발지 또는 도착지 주변 장소를 찾을 수 없습니다.", 422)
  }
  return { startPlace, endPlace }
}

export async function createPlanStops({ plan }) {
  const themePreference = parseStoredJson(plan.preferredThemes, { selectedPlaces: [] })
  const mealPreference = parseStoredJson(plan.mealPreference, { meals: [] })
  const selectedPlaces = Array.isArray(themePreference.selectedPlaces) ? themePreference.selectedPlaces : []
  if (selectedPlaces.length > MAX_VISIT_STOPS) {
    throw createHttpError(`필수 방문 장소는 최대 ${MAX_VISIT_STOPS}곳까지 선택할 수 있습니다.`)
  }
  const selectedMeals = Array.isArray(mealPreference.meals) ? mealPreference.meals : []
  const selectedPlaceIds = [...selectedPlaces, ...selectedMeals]
    .map((selection) => Number(selection.placeId))
    .filter(Number.isSafeInteger)
  const places = await recommendationRepository.findPlacesByIds(selectedPlaceIds)
  const placesById = new Map(places.map((place) => [Number(place.placeId), place]))

  const visits = selectedPlaces
    .map((selection) => {
      const place = placesById.get(Number(selection.placeId))
      return place && {
        ...place,
        nodeType: "VISIT",
        stayMinutes: Number(selection.stayMinutes) || place.defaultStayMins || 90,
        // 변경: 여행 계획 저장 시 보존한 장소 출처를 탐색 모델에도 복원합니다.
        // USER는 반드시 방문, RECOMMENDED는 모든 경로가 실패할 때만 단계적으로 줄이는 후보입니다.
        selectionSource: selection.selectionSource === "RECOMMENDED" ? "RECOMMENDED" : "USER",
      }
    })
    .filter(Boolean)

  const meals = selectedMeals
    .filter((selection) => selection.mode !== "SKIP")
    .map((selection) => {
      const mode = selection.mode ?? "DESIGNATED"
      if (mode === "NEARBY") {
        return {
          nodeType: "MEAL",
          mealSlot: selection.mealSlot,
          scheduledTime: selection.scheduledTime,
          mode,
          isFixedReservation: false,
          // 변경: 새 기본 식사 시간(60분)은 저장값이 없는 이전 계획에도 일관되게 적용합니다.
          stayMinutes: getMealStayMinutes(selection),
        }
      }
      const place = placesById.get(Number(selection.placeId))
      return place && {
        ...place,
        nodeType: "MEAL",
        mealSlot: selection.mealSlot,
        scheduledTime: selection.scheduledTime,
        isFixedReservation: selection.isFixedReservation === true,
        mode,
        // 변경: 지정 음식점도 주변 추천과 같은 60분 기본 체류 시간을 사용합니다.
        stayMinutes: getMealStayMinutes(selection),
      }
    })
    .filter(Boolean)

  return { visits, meals }
}
