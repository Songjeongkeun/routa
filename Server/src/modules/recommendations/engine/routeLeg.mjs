/**
 * 두 장소 사이 이동 구간을 구합니다.
 * 탐색 중 메모리 캐시 → DB 경로 캐시(ROUTE_SECTION) → ODsay 순서로 찾고,
 * 최종 경로가 정해진 뒤에만 지도 좌표를 보강합니다.
 */
import * as recommendationRepository from "../recommendation.repository.mjs"
import { selectRouteAlternative } from "../recommendation.scorer.mjs"
import { loadPublicTransitRouteGeometry, searchPublicTransitRoutes } from "../../../providers/odsay.mjs"
import { createHttpError, parseStoredJson } from "./common.mjs"

// 변경: 출발 위치 없이 첫 실제 장소에서 일정을 시작할 때는 이동 시간·거리·요금이 없습니다.
export function createInitialLeg() {
  return {
    durationMinutes: 0,
    walkingDistanceMeters: 0,
    transferCount: 0,
    estimatedFare: 0,
    source: "NO_START_LOCATION",
  }
}

export function getTravelBufferMinutes({ route, withPet }) {
  // 변경: 기획서의 대중교통 여유 시간(일반 10분, 반려동물 동반 15분)을 실제 대중교통 구간에만 적용합니다.
  if (route.source !== "ODSAY") return 0
  return withPet ? 15 : 10
}

/**
 * 변경: 탐색 요청 안에서 같은 방향의 장소 쌍을 하나의 키로 관리합니다.
 * 대중교통은 A→B와 B→A의 시간·노선이 다를 수 있으므로 두 방향을 별도 캐시합니다.
 */
export function createRoutePairKey(from, to) {
  return `${from.placeId}:${to.placeId}`
}

/**
 * 변경: DB ROUTE_SECTION의 TEXT JSON을 탐색에 사용할 후보 배열로 복원합니다.
 * 이전 형식처럼 alternatives가 없는 행도 대표 수치로 변환해, 캐시 형식 변경 때문에
 * 추천 자체가 실패하지 않도록 호환성을 유지합니다.
 */
export function getStoredRouteAlternatives(routeSection) {
  const storedPath = parseStoredJson(routeSection?.pathDetails, null)
  const alternatives = Array.isArray(storedPath?.alternatives)
    ? storedPath.alternatives
    : []

  if (alternatives.length > 0) return alternatives

  // 변경: 후보 전체를 저장하기 전의 이전 ROUTE_SECTION 행도 재사용할 수 있도록,
  // 대표 수치만으로 최소 한 개의 호환 가능한 후보를 복원합니다.
  if (!routeSection) return []
  const source = routeSection.transportMode === "WALK_REAL"
    ? "KAKAO_WALK"
    : (routeSection.transportMode === "WALK_FALLBACK" ? "WALK_FALLBACK" : "ODSAY")

  return [{
    durationMinutes: Number(routeSection.durationMinutes) || 0,
    walkingDistanceMeters: Number(routeSection.walkingDistanceMeters) || 0,
    transferCount: Number(routeSection.transferCount) || 0,
    estimatedFare: Number(routeSection.estimatedFare) || 0,
    source,
    steps: [],
    geometrySegments: [],
    mapObject: null,
  }]
}

/**
 * 변경: 탐색 중 새로 외부 API에서 찾은 후보와, 최종 경로에 추가된 지도 좌표를
 * 같은 ROUTE_SECTION 행에 저장합니다. 다음 추천은 이 데이터를 먼저 읽습니다.
 */
export async function persistRouteAlternatives({ from, to, alternatives }) {
  const representativeRoute = selectRouteAlternative(alternatives, "BALANCED")
  if (!representativeRoute) return

  await recommendationRepository.upsertRouteSection({
    originPlaceId: from.placeId,
    destinationPlaceId: to.placeId,
    route: { ...representativeRoute, alternatives },
  })
}

/**
 * 변경: 지도 좌표(loadLane)는 B&B가 최종 순서를 고른 뒤에만 조회합니다.
 * 탐색 단계에서 탈락할 수백 개의 가지까지 노선 그래픽을 받지 않아 추천 응답 시간을 줄입니다.
 */
export async function enrichSelectedRouteGeometry({ routeLegs, routeAlternativesByPlacePair }) {
  const uniqueLegs = new Map()
  for (const routeLeg of routeLegs) {
    if (routeLeg.route.source !== "ODSAY" || !routeLeg.route.mapObject) continue
    uniqueLegs.set(routeLeg.pairKey, routeLeg)
  }

  // 변경: ODsay 그래픽 API를 한 번에 과도하게 호출하지 않으면서도, 선택된 구간은 병렬로 보완합니다.
  const selectedLegs = [...uniqueLegs.values()]
  const workerCount = Math.min(3, selectedLegs.length)
  let nextIndex = 0

  async function enrichNextLeg() {
    while (nextIndex < selectedLegs.length) {
      const routeLeg = selectedLegs[nextIndex]
      nextIndex += 1

      if (!Object.hasOwn(routeLeg.route, "geometrySegments")) {
        routeLeg.route.geometrySegments = await loadPublicTransitRouteGeometry(routeLeg.route.mapObject)
      }

      const alternatives = routeAlternativesByPlacePair.get(routeLeg.pairKey)
      if (alternatives) {
        // routeLeg.route는 alternatives 안의 동일 객체이므로, 좌표를 추가한 최신 후보 전체를 다시 보관합니다.
        await persistRouteAlternatives({ from: routeLeg.from, to: routeLeg.to, alternatives })
      }
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => enrichNextLeg()))
}

export async function getRouteLeg({
  from,
  to,
  courseType,
  routeAlternativesByPlacePair,
  // 변경: 같은 장소 쌍은 B&B의 여러 분기에서 반복 방문됩니다.
  // ODsay 후보 목록은 이미 캐시하지만, 코스 기준별 최종 후보 선택도 한 번만 수행하도록 별도 캐시를 받습니다.
  selectedRouteByPair = null,
}) {
  const pairKey = createRoutePairKey(from, to)
  const selectedRouteKey = `${courseType}:${pairKey}`
  const selectedRoute = selectedRouteByPair?.get(selectedRouteKey)
  if (selectedRoute) return selectedRoute

  let alternatives = routeAlternativesByPlacePair.get(pairKey)

  if (!alternatives) {
    // 변경: 메모리 캐시가 비어도 DB의 ROUTE_SECTION 후보를 먼저 사용합니다.
    // 이로써 서버 재시작이나 다른 사용자의 동일 경로 추천 후에도 외부 길찾기 호출을 줄입니다.
    const storedRouteSection = await recommendationRepository.findRouteSection({
      originPlaceId: from.placeId,
      destinationPlaceId: to.placeId,
    })
    alternatives = getStoredRouteAlternatives(storedRouteSection)

    if (alternatives.length === 0) {
      alternatives = await searchPublicTransitRoutes({ from, to })
      // 변경: 실제 길찾기로 새로 찾은 후보만 DB 캐시에 기록합니다.
      // 지도 그래픽은 최종 경로 보강 단계에서 추가된 뒤 한 번 더 갱신됩니다.
      await persistRouteAlternatives({ from, to, alternatives })
    }
    routeAlternativesByPlacePair.set(pairKey, alternatives)
  }

  const route = selectRouteAlternative(alternatives, courseType)
  if (!route) throw createHttpError("대중교통 경로 후보를 선택하지 못했습니다.", 422)

  // 변경: alternatives 내부 객체를 그대로 보관합니다.
  // 이후 최종 경로에서 geometrySegments가 추가돼도 B&B가 사용한 동일한 경로 객체를 공유합니다.
  selectedRouteByPair?.set(selectedRouteKey, route)
  return route
}
