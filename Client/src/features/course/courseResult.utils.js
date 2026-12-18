/**
 * 추천 결과 화면에서 쓰는 표시용 값과 계산 함수입니다. (화면 상태와 무관한 순수 함수)
 */
export const COURSE_EMOJI = {
  SHORTEST_WALK: "🚶",
  FASTEST_TRANSIT: "🕒",
  BALANCED: "🌿",
}

export const PLACE_EMOJI = {
  서울역: "🚆",
  경복궁: "🏛️",
  "북촌 한옥마을": "🏘️",
  북촌담: "🍽️",
  "성수 카페거리": "☕",
  한강공원: "🌳",
}

// 변경: 서버가 반환하는 이동 출처를 사용자에게 이해하기 쉬운 이름과 색상용 class로 변환합니다.
// 실제 API 경로와 최후의 추정 경로를 구분해, 사용자가 경로 정보의 정확도를 판단할 수 있게 합니다.
export const ROUTE_SOURCE_META = {
  ODSAY: { label: "대중교통", className: "transit" },
  KAKAO_WALK: { label: "실제 도보 경로", className: "walk" },
  WALK_FALLBACK: { label: "도보 추정 경로", className: "estimate" },
  ESTIMATE: { label: "예상 경로", className: "estimate" },
}

// 변경: 구간 안의 각 단계를 도보·버스·지하철로 빠르게 구별할 수 있도록 공통 표시 정보를 둡니다.
export const ROUTE_STEP_META = {
  WALK: { icon: "🚶", label: "도보" },
  BUS: { icon: "🚌", label: "버스" },
  SUBWAY: { icon: "🚇", label: "지하철" },
  TRANSIT: { icon: "🚌", label: "대중교통" },
}

export const getPlaceEmoji = (item) =>
  PLACE_EMOJI[item.placeName] || (item.kind === "MEAL" ? "🍽️" : "📍")

export function formatDistance(distanceMeters = 0) {
  const normalizedDistance = Math.max(0, Number(distanceMeters) || 0)
  if (normalizedDistance < 1000) return `${Math.round(normalizedDistance).toLocaleString()}m`
  return `${(normalizedDistance / 1000).toFixed(1)}km`
}

export function toEditableNodes(items) {
  // 변경: START·END는 사용자가 입력한 좌표를 대신하는 경계 노드라 편집 요청에서 제외합니다.
  return items
    .filter((item) => item.kind === "VISIT" || item.kind === "MEAL")
    .map((item) => ({
      placeId: item.placeId,
      nodeType: item.kind,
      stayMinutes: item.stayMinutes,
    }))
}

/**
 * 변경: 자동 최적화는 관광지 순서를 바꿀 수 있으므로, 최신 상세가 요청한 장소 집합과 실제 시간을 모두 포함하는지 확인합니다.
 * 이전 캐시·불완전 응답을 화면에 적용하면 새 장소가 계속 "재계산 후"로 남을 수 있으므로 이를 먼저 차단합니다.
 */
export function hasRecalculatedSchedule(itinerary, requestedNodes) {
  const calculatedItems = Array.isArray(itinerary?.items)
    ? itinerary.items.filter((item) => item.kind === "VISIT" || item.kind === "MEAL")
    : []
  const createNodeKey = ({ placeId, nodeType, kind, stayMinutes }) => (
    `${kind ?? nodeType}:${Number(placeId)}:${Math.round(Number(stayMinutes) || 0)}`
  )
  const requestedNodeKeys = requestedNodes.map(createNodeKey).sort()
  const calculatedNodeKeys = calculatedItems.map(createNodeKey).sort()

  return calculatedItems.length === requestedNodes.length
    && calculatedItems.every((item) => (
      /^\d{2}:\d{2}$/.test(String(item.arrivalTime ?? ""))
      && /^\d{2}:\d{2}$/.test(String(item.departureTime ?? ""))
    ))
    && calculatedNodeKeys.every((nodeKey, index) => nodeKey === requestedNodeKeys[index])
}

export function getConstraintMessage(error) {
  const details = Array.isArray(error.conflicts) ? error.conflicts : []
  if (details.length === 0) return error.message || "일정을 다시 계산하지 못했습니다."
  return details.map((conflict) => `• ${conflict.message}`).join("\n")
}

/** 지도 마커와 동일하게 START·END를 제외한 실제 방문 순번을 시간표에 표시합니다. */
export function getTimelineOrderInfo(item, itemIndex, items) {
  if (item.kind === "START") return { label: "S", type: "start" }
  if (item.kind === "END") return { label: "E", type: "end" }

  const order = items
    .slice(0, itemIndex + 1)
    .filter((scheduledItem) => scheduledItem.kind !== "START" && scheduledItem.kind !== "END")
    .length
  return { label: String(order), type: item.kind === "MEAL" ? "meal" : "visit" }
}
