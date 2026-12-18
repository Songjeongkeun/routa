/**
 * 추천 계산 여러 곳에서 함께 쓰는 작은 도구입니다. (오류 생성, 저장된 JSON 읽기, 시각 표시, 거리 계산)
 */
export function createHttpError(message, status = 400) {
  const error = new Error(message)
  error.status = status
  return error
}

/**
 * 변경: 제약 실패를 경고로만 저장하지 않고 HTTP 422와 구조화된 이유 목록으로 반환합니다.
 * 수정 API는 이 오류를 받은 경우 DB를 변경하지 않으므로 기존 일정이 안전하게 유지됩니다.
 */
export function createConstraintError(conflicts) {
  const error = createHttpError("선택한 일정은 운영 조건 또는 종료 시간 안에 배치할 수 없습니다.", 422)
  error.conflicts = conflicts
  return error
}

export function assertPlaceFeasible(timing) {
  if (!timing.isFeasible) throw createConstraintError(timing.conflicts)
  return timing
}

export function parseStoredJson(value, fallback) {
  if (!value) return fallback
  try {
    return JSON.parse(value)
  } catch {
    // 변경: JSON 전환 전의 과거 문자열 데이터도 추천 요청에서 서버 오류가 나지 않도록 처리합니다.
    return fallback
  }
}

export function minDate(...values) {
  const dates = values.filter(Boolean).map((value) => new Date(value))
  return dates.length > 0 ? new Date(Math.min(...dates.map((date) => date.getTime()))) : null
}

// 변경: 위치를 선택하지 않은 경우에는 START·END 경계 노드를 만들지 않습니다.
// 좌표가 문자열로 조회되는 환경도 있어 Number 변환 후 유효성을 확인합니다.
export function hasCoordinates(place) {
  if (place?.latitude == null || place?.longitude == null) return false
  return Number.isFinite(Number(place.latitude)) && Number.isFinite(Number(place.longitude))
}

export function formatTime(value) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Seoul",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(value))
}

export function distanceKm(first, second) {
  const toRadians = (value) => Number(value) * Math.PI / 180
  const latitudeDifference = toRadians(second.latitude - first.latitude)
  const longitudeDifference = toRadians(second.longitude - first.longitude)
  const formula = Math.sin(latitudeDifference / 2) ** 2
    + Math.cos(toRadians(first.latitude)) * Math.cos(toRadians(second.latitude))
    * Math.sin(longitudeDifference / 2) ** 2
  return 6371 * 2 * Math.asin(Math.sqrt(formula))
}
