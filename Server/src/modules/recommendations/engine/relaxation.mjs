/**
 * 추천이 실패할 때 조건을 단계적으로 완화하며 다시 탐색합니다.
 */
import { RECOMMENDATION_WAIT_LIMIT_STAGES } from "./constants.mjs"
import { createConstraintError } from "./common.mjs"
import { buildCourseByBranchAndBound } from "./branchAndBound.mjs"

/**
 * 변경: 일반 여행의 추천 성공률을 높이기 위한 단계형 탐색 래퍼입니다.
 * 1) 모든 장소를 60분 대기 제한으로 탐색하고, 2) 실제 가능한 일정까지 버리지 않도록 120분으로
 * 한 번 완화합니다. 그래도 실패한 경우에만 자동 추천 장소를 마지막 항목부터 하나씩 제외합니다.
 * 사용자가 직접 선택한 USER 장소와 지정·주변 식사 조건은 어떤 단계에서도 제외하지 않습니다.
 */
export async function buildCourseWithRelaxations({
  courseType,
  startPlace,
  endPlace,
  visits,
  meals,
  plan,
  routeAlternativesByPlacePair,
}) {
  const userVisits = visits.filter((visit) => visit.selectionSource !== "RECOMMENDED")
  const recommendedVisits = visits.filter((visit) => visit.selectionSource === "RECOMMENDED")
  const visitVariants = [
    { visits, removedRecommendedCount: 0 },
    // 자동 추천 목록의 뒤쪽부터 하나씩 줄입니다. 장소 추천 API가 테마·거리·평점 순으로
    // 반환하므로 앞쪽의 높은 우선순위 추천은 최대한 보존하면서 시간 안에 들어가는 경로를 찾습니다.
    ...recommendedVisits.map((_, index) => ({
      visits: [...userVisits, ...recommendedVisits.slice(0, recommendedVisits.length - index - 1)],
      removedRecommendedCount: index + 1,
    })),
  ]
  const collectedConflicts = new Map()

  function collectConflicts(error) {
    ;(error?.conflicts ?? []).forEach((conflict) => {
      if (!conflict?.message) return
      const key = `${conflict.code ?? "CONSTRAINT"}:${conflict.placeId ?? ""}`
      if (!collectedConflicts.has(key) && collectedConflicts.size < 5) collectedConflicts.set(key, conflict)
    })
  }

  // 변경: 기획한 우선순위를 명확히 보장합니다. 모든 장소를 대기 60→120분으로 먼저 시도한 뒤,
  // 그 뒤에만 자동 추천 장소를 줄이므로 편의상 자동 추천 장소가 먼저 사라지지 않습니다.
  const attempts = [
    ...RECOMMENDATION_WAIT_LIMIT_STAGES.map((maxUnplannedWaitMinutes) => ({
      visits,
      removedRecommendedCount: 0,
      maxUnplannedWaitMinutes,
    })),
    ...visitVariants
      .filter((variant) => variant.removedRecommendedCount > 0)
      .flatMap((variant) => RECOMMENDATION_WAIT_LIMIT_STAGES.map((maxUnplannedWaitMinutes) => ({
        ...variant,
        maxUnplannedWaitMinutes,
      }))),
  ]

  for (const attempt of attempts) {
    try {
      const course = await buildCourseByBranchAndBound({
        courseType,
        startPlace,
        endPlace,
        visits: attempt.visits,
        meals,
        plan,
        routeAlternativesByPlacePair,
        maxUnplannedWaitMinutes: attempt.maxUnplannedWaitMinutes,
      })
      const warnings = [...course.warnings]
      if (attempt.removedRecommendedCount > 0) {
        warnings.push(`시간 제약을 맞추기 위해 자동 추천 장소 ${attempt.removedRecommendedCount}곳을 제외했습니다.`)
      }
      return { ...course, warnings }
    } catch (error) {
      // 변경: 운영 제약(422)은 다음 완화 단계로 계속 시도하고, DB·길찾기 API 오류는 숨기지 않습니다.
      if (error.status !== 422) throw error
      collectConflicts(error)
    }
  }

  throw createConstraintError([{
    code: "NO_FEASIBLE_ROUTE",
    message: "선택한 장소와 식사 조건을 만족하는 경로를 찾지 못했습니다.",
  }, ...collectedConflicts.values()])
}
