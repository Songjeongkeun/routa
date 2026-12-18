import { getPlaceEmoji } from "../courseResult.utils.js"
import TransitDetail from "./TransitDetail.jsx"

export default function TimelineItem({
  item,
  index,
  orderInfo,
  inboundLeg,
  isExpanded,
  isMapFocused,
  onFocus,
  onToggle,
  onDelete,
  onDecreaseStay,
  onIncreaseStay,
  isRecalculating,
}) {
  const canEdit = item.kind !== "START" && item.kind !== "END"

  return (
    <article className="timeline-item">
      {/* 변경: 이동 완료 후 다음 일정까지 비는 시간을 타임라인 안에 표시해 긴 공백을 놓치지 않게 합니다. */}
      {Number(inboundLeg?.waitMinutes) > 0 && <WaitTimeNotice leg={inboundLeg} />}
      <div className="timeline-item__top">
        {/* 변경: 새로 추가한 관광지는 아직 서버 시간표가 없으므로 빈 시간 대신 재계산 시점을 안내합니다. */}
        <time>{item.arrivalTime || "재계산 후"}</time>
        <div className="timeline-item__body">
          {/* 변경: 장소명 영역을 누르면 지도에서 같은 순번 마커를 강조하고 해당 위치로 이동합니다. */}
          <button
            className={`timeline-item__map-focus ${isMapFocused ? "timeline-item__map-focus--active" : ""}`}
            type="button"
            aria-pressed={isMapFocused}
            onClick={onFocus}
          >
            <span className={`timeline-order-badge timeline-order-badge--${orderInfo.type}`} aria-hidden="true">{orderInfo.label}</span>
            <span className="timeline-icon" aria-hidden="true">{getPlaceEmoji(item)}</span>
            <div>
              <strong>{item.placeName}{inboundLeg && <span className="place-chevron">⌄</span>}</strong>
              {item.kind === "MEAL" && (
                <span className="meal-label">
                  🍴 {item.mealSlot === "DINNER" ? "저녁" : "점심"}
                  {item.mealWindow && ` · 권장 ${item.mealWindow}`}
                  {item.mealScheduledTime && ` · 선택 ${item.mealScheduledTime}`}
                  {item.mealTimingStatus && ` · ${item.mealTimingStatus}`}
                  {` · 시작 ${item.arrivalTime} · 체류 ${item.stayMinutes}분`}
                </span>
              )}
            </div>
          </button>
          {canEdit && (
            <div className="timeline-item__actions">
              <span>체류 {item.stayMinutes}분</span>
              <span className="stay-controls">
                <button className="stay-button" disabled={isRecalculating} onClick={onDecreaseStay} aria-label="체류시간 30분 줄이기">−</button>
                <button className="stay-button" disabled={isRecalculating} onClick={onIncreaseStay} aria-label="체류시간 30분 늘리기">+</button>
              </span>
              {/* 변경: 방문 순서는 자동 최적화하므로 사용자가 드래그·화살표로 직접 바꾸는 기능을 제거했습니다. */}
              <button className="delete-button" disabled={isRecalculating} onClick={onDelete} aria-label={`${item.placeName} 삭제`}>🗑️</button>
            </div>
          )}
        </div>
        {inboundLeg && (
          <button
            className="transit-toggle"
            type="button"
            aria-expanded={isExpanded}
            onClick={onToggle}
          >
            {isExpanded ? "이동 상세 닫기 ▲" : "이동 상세 보기 ▼"}
          </button>
        )}
      </div>
      {/* 변경: 한 줄 설명 대신 이동 시간·도보·환승·요금과 단계별 경로를 구조화해서 보여 줍니다. */}
      {isExpanded && inboundLeg && <TransitDetail leg={inboundLeg} />}
      {index > 0 && <div className="timeline-divider" />}
    </article>
  )
}

function WaitTimeNotice({ leg }) {
  const waitMinutes = Math.max(0, Number(leg.waitMinutes) || 0)
  const isLongWait = waitMinutes > 60

  return (
    <aside className={`timeline-wait-notice ${isLongWait ? "timeline-wait-notice--long" : ""}`}>
      <span className="timeline-wait-notice__icon" aria-hidden="true">⏳</span>
      <div>
        <strong>
          {leg.routeArrivalTime && leg.nextScheduleTime
            ? `${leg.routeArrivalTime}~${leg.nextScheduleTime} · 대기 ${waitMinutes}분`
            : `대기 ${waitMinutes}분`}
        </strong>
        <p>
          {isLongWait
            ? "긴 공백입니다. 장소를 추가하거나 식사시간·방문 순서를 조정해 주세요."
            : "다음 장소의 영업시간 또는 식사시간에 맞추기 위한 대기입니다."}
        </p>
      </div>
    </aside>
  )
}
