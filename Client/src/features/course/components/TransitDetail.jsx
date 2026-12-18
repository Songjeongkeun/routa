import { ROUTE_SOURCE_META, ROUTE_STEP_META, formatDistance } from "../courseResult.utils.js"

/**
 * 변경: 하나의 장소 사이 이동 구간을 요약 수치와 세부 단계로 나눠 표시합니다.
 * saved_snapshot_json에 문자열 step만 남아 있는 과거 저장 일정도 함께 열 수 있도록
 * TransitStep에서 문자열과 최신 객체 형식을 모두 지원합니다.
 */
export default function TransitDetail({ leg }) {
  const sourceMeta = ROUTE_SOURCE_META[leg.source] ?? ROUTE_SOURCE_META.ESTIMATE
  const steps = Array.isArray(leg.steps) ? leg.steps : []
  const hasScheduleTimes = leg.departureTime && leg.nextScheduleTime

  return (
    <section className="transit-detail" aria-label="이동 경로 상세">
      <div className="transit-detail__header">
        <div className="transit-detail__heading">
          <span className={`route-source route-source--${sourceMeta.className}`}>{sourceMeta.label}</span>
          <strong>
            {hasScheduleTimes
              ? `${leg.departureTime} 출발 · ${leg.nextScheduleTime} 다음 일정 시작`
              : "이동 구간 상세"}
          </strong>
        </div>
        <strong className="transit-detail__duration">이동 약 {Number(leg.durationMinutes) || 0}분</strong>
      </div>

      {/* 변경: 장소 시각의 차이가 이동시간보다 길 때 환승 여유와 실제 대기를 분리해 설명합니다. */}
      <div className="transit-time-breakdown" aria-label="구간 시간 구성">
        <span>이동 <strong>{Number(leg.durationMinutes) || 0}분</strong></span>
        {Number(leg.bufferMinutes) > 0 && <span>이동 여유 <strong>{Number(leg.bufferMinutes)}분</strong></span>}
        {Number(leg.waitMinutes) > 0 && <span>대기 <strong>{Number(leg.waitMinutes)}분</strong></span>}
      </div>

      <div className="transit-detail__metrics">
        <RouteMetric label="도보" value={formatDistance(leg.walkingDistanceMeters)} />
        <RouteMetric label="환승" value={`${Number(leg.transferCount) || 0}회`} />
        <RouteMetric label="예상 요금" value={`${(Number(leg.estimatedFare) || 0).toLocaleString()}원`} />
      </div>

      {/* 변경: 직선거리 기반 최후 대체 경로는 실제 보행로와 혼동하지 않도록 정확도 안내를 표시합니다. */}
      {leg.source === "WALK_FALLBACK" && (
        <p className="route-warning">실제 도보 경로를 불러오지 못해 직선거리를 기준으로 추정한 정보입니다.</p>
      )}

      {steps.length > 0 ? (
        <ol className="transit-step-list">
          {steps.map((step, index) => (
            <TransitStep
              // 변경: 설명 문구 대신 구간 ID와 순서를 사용해 같은 도보 문장이 반복될 때의 React key 경고를 막습니다.
              key={typeof step === "object" && step?.stepId
                ? step.stepId
                : `${leg.fromItemId}-${leg.toItemId}-${index}`}
              step={step}
            />
          ))}
        </ol>
      ) : (
        <p className="transit-detail__empty">단계별 이동 정보가 없는 이전 경로입니다.</p>
      )}
    </section>
  )
}

function RouteMetric({ label, value }) {
  return (
    <div className="route-metric">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  )
}

function TransitStep({ step }) {
  // 변경: 상세 필드가 저장되기 전에 생성된 일정은 문자열 설명만 있으므로 그대로 안전하게 표시합니다.
  if (typeof step === "string") {
    return (
      <li className="transit-step transit-step--legacy">
        <span className="transit-step__icon" aria-hidden="true">•</span>
        <p className="transit-step__legacy-description">{step}</p>
      </li>
    )
  }

  const stepType = String(step?.type ?? "TRANSIT").toUpperCase()
  const stepMeta = ROUTE_STEP_META[stepType] ?? ROUTE_STEP_META.TRANSIT
  const durationMinutes = Math.max(0, Number(step?.durationMinutes) || 0)
  const distanceMeters = Math.max(0, Number(step?.distanceMeters) || 0)
  const routeNames = Array.isArray(step?.routeNames)
    ? step.routeNames.map((name) => String(name).trim()).filter(Boolean)
    : []

  return (
    <li className={`transit-step transit-step--${stepType.toLowerCase()}`}>
      <span className="transit-step__icon" aria-hidden="true">{stepMeta.icon}</span>
      <div className="transit-step__content">
        <strong>{stepMeta.label}</strong>
        {/* 변경: ODsay 버스 번호·지하철 노선명을 설명 속 문장에 묻지 않고 별도 배지로 강조합니다. */}
        {routeNames.length > 0 && (
          <div className="transit-step__routes" aria-label={`${stepMeta.label} 노선`}>
            {routeNames.map((routeName, index) => (
              <span
                className={`route-name-badge route-name-badge--${stepType.toLowerCase()}`}
                key={`${routeName}-${index}`}
              >
                {routeName}
              </span>
            ))}
          </div>
        )}
        <p>{step?.description || "이동 정보 없음"}</p>
        {(durationMinutes > 0 || distanceMeters > 0) && (
          <div className="transit-step__meta">
            {durationMinutes > 0 && <span>{durationMinutes}분</span>}
            {distanceMeters > 0 && <span>{formatDistance(distanceMeters)}</span>}
          </div>
        )}
      </div>
    </li>
  )
}
