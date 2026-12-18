/**
 * "주변 음식점 추천" 식사의 후보 식당을 찾습니다.
 */
import * as recommendationRepository from "../recommendation.repository.mjs"
import { sortByDistanceFrom } from "../recommendation.scorer.mjs"
import { evaluatePlaceVisit } from "../../../utils/placeSchedule.mjs"
import { MAX_NEARBY_MEAL_BRANCHES, MAX_NEARBY_RESTAURANT_CANDIDATES } from "./constants.mjs"
import { createConstraintError, distanceKm } from "./common.mjs"
import { getMealLabel } from "./mealTime.mjs"

/**
 * 변경: 주변 추천 식사는 현재 장소와 다음 방문 후보 양쪽에서 500m부터 찾고,
 * 1km·2km까지 순서대로 반경을 넓힙니다. 단일 식당을 바로 확정하지 않고 상위 후보를 반환해,
 * 실제 이동 후 한 식당이 영업·식사 시간에 맞지 않아도 다음 식당 Branch를 탐색할 수 있게 합니다.
 */
export async function findNearbyMealCandidates({
  meal,
  currentPlace,
  currentTime,
  remainingVisits,
  plan,
  usedMealPlaceIds,
  nearbyRestaurantCandidatesByQuery,
}) {
  // 변경: 출발 위치가 없을 때는 첫 방문 후보를 주변 음식점 추천의 기준점으로 사용합니다.
  // 방문 장소도 없으면 "주변"을 판단할 기준이 없으므로 아래에서 지정 음식점을 안내합니다.
  const nextPlace = currentPlace
    ? sortByDistanceFrom(currentPlace, remainingVisits)[0] ?? null
    : remainingVisits[0] ?? null
  const anchors = [currentPlace, nextPlace].filter(Boolean)

  if (anchors.length === 0) {
    throw createConstraintError([{
      code: "NEARBY_MEAL_ANCHOR_MISSING",
      message: "출발 위치와 방문 장소가 없어 주변 음식점을 추천할 기준이 없습니다. 지정 음식점을 선택하거나 방문 장소를 추가해 주세요.",
    }])
  }

  for (const radiusKm of [0.5, 1, 2]) {
    const candidatesById = new Map()
    for (const anchor of anchors) {
      const cacheKey = `${anchor.placeId}:${radiusKm}:${plan.withPet ? "PET" : "ALL"}`
      let candidates = nearbyRestaurantCandidatesByQuery.get(cacheKey)

      if (!candidates) {
        // 변경: 식사 도착 시각은 가지마다 달라져도, '이 장소 반경의 식당 목록' 자체는 같습니다.
        // 따라서 DB에서는 상위 후보를 한 번만 읽고, 가지마다의 영업·라스트오더 판정은 아래에서 계속 수행합니다.
        candidates = await recommendationRepository.findNearbyRestaurants({
          latitude: anchor.latitude,
          longitude: anchor.longitude,
          radiusKm,
          withPet: plan.withPet,
          excludePlaceIds: [],
          limit: MAX_NEARBY_RESTAURANT_CANDIDATES,
        })
        nearbyRestaurantCandidatesByQuery.set(cacheKey, candidates)
      }

      // 변경: 캐시 목록은 점심·저녁 탐색이 공유하므로, 이미 선택한 식당 제외 조건은 SQL이 아니라
      // 현재 가지에서만 적용합니다. 그래야 한 번 읽은 후보 목록을 다른 가지에서도 재사용할 수 있습니다.
      candidates = candidates.filter((candidate) => !usedMealPlaceIds.has(Number(candidate.placeId)))
      candidates.forEach((candidate) => candidatesById.set(Number(candidate.placeId), candidate))
    }

    const candidates = [...candidatesById.values()]
      .filter((candidate) => evaluatePlaceVisit({
        plan,
        place: candidate,
        travelArrivalTime: currentTime,
        stayMinutes: meal.stayMinutes,
        enforceLastOrder: true,
      }).isFeasible)
      .sort((first, second) => {
        const firstDistance = Math.min(...anchors.map((anchor) => distanceKm(anchor, first)))
        const secondDistance = Math.min(...anchors.map((anchor) => distanceKm(anchor, second)))
        return firstDistance - secondDistance || (second.averageRating ?? 0) - (first.averageRating ?? 0)
      })

    if (candidates.length > 0) {
      // 변경: 후보마다 실제 ODsay·카카오 이동시간을 계산한 뒤 최종 제약을 다시 확인합니다.
      // 여기서 가까운 한 곳만 고르면 그 식당이 늦은 도착으로 탈락할 때 전체 일정이 실패하므로,
      // 탐색 비용을 제한한 상위 3개만 Branch-and-Bound에 전달합니다.
      return candidates.slice(0, MAX_NEARBY_MEAL_BRANCHES).map((candidate) => ({
        ...candidate,
        ...meal,
        nodeType: "MEAL",
        mode: "NEARBY",
      }))
    }
  }

  throw createConstraintError([{
    code: "NEARBY_MEAL_NOT_FOUND",
    message: `${getMealLabel(meal.mealSlot)} 시간에 이용 가능한 주변 음식점을 2km 안에서 찾지 못했습니다. 지정 음식점을 선택하거나 식사를 제외해 주세요.`,
  }])
}
