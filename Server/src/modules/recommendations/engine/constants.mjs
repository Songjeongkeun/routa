/**
 * 추천 탐색 규칙에 쓰이는 고정 값입니다.
 */
export const COURSE_TYPES = ["SHORTEST_WALK", "FASTEST_TRANSIT", "BALANCED"]
// 변경: Branch-and-Bound 완전 탐색의 입력 크기를 안전하게 제한하기 위해 방문 장소를 최대 5곳으로 유지합니다.
export const MAX_VISIT_STOPS = 5
// 변경: 영업 시작·식사 시간까지 아무 활동 없이 기다리는 구간은 최대 60분까지만 허용합니다.
// 더 긴 공백은 다른 관광지를 사이에 배치하는 Branch를 탐색하게 해 2시간 이상 비는 일정을 방지합니다.
export const MAX_UNPLANNED_WAIT_MINUTES = 60
// 변경: 일반 여행 추천은 먼저 60분 대기 제한으로 자연스러운 코스를 찾습니다.
// 해가 없을 때만 120분까지 한 번 더 탐색해, 실제로 가능한 일정까지 모두 실패로 처리하지 않습니다.
export const RECOMMENDATION_WAIT_LIMIT_STAGES = [MAX_UNPLANNED_WAIT_MINUTES, 120]
// 변경: 자동 식당은 한 곳만 고르면 실제 이동 뒤 영업시간에 걸렸을 때 대안이 없습니다.
// 반경별 DB 후보는 넉넉히 읽고, 그중 상위 3곳을 Branch-and-Bound의 실제 이동시간으로 비교합니다.
export const MAX_NEARBY_RESTAURANT_CANDIDATES = 20
export const MAX_NEARBY_MEAL_BRANCHES = 3
