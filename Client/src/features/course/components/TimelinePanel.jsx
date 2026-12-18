import { getTimelineOrderInfo } from "../courseResult.utils.js"
import TimelineItem from "./TimelineItem.jsx"

/** 결과 화면 오른쪽의 시간별 일정 목록입니다. 장소 편집은 부모가 넘긴 함수로 처리합니다. */
export default function TimelinePanel({
  eyebrow,
  items,
  legs,
  expandedItemId,
  focusedItemId,
  isRecalculating,
  onFocusItem,
  onToggleItem,
  onDeleteItem,
  onChangeStay,
  onAddPlace,
}) {
  return (
    <section className="timeline-panel">
      <div className="timeline-panel__header">
        {/* 변경: 저장 제목은 상단에서 이미 보여 주므로 타임라인에는 영역의 역할만 표시합니다. */}
        <p className="timeline-panel__eyebrow">{eyebrow}</p>
      </div>
      <div className="timeline-list">
        {items.map((item, index) => {
          const inboundLeg = index === 0 ? null : legs.find((leg) => leg.toItemId === item.itemId)
          const orderInfo = getTimelineOrderInfo(item, index, items)
          return (
            <TimelineItem
              key={item.itemId}
              item={item}
              index={index}
              orderInfo={orderInfo}
              inboundLeg={inboundLeg}
              isExpanded={expandedItemId === item.itemId}
              isMapFocused={String(focusedItemId) === String(item.itemId)}
              onFocus={() => onFocusItem(item.itemId)}
              onToggle={() => onToggleItem(item.itemId)}
              onDelete={() => onDeleteItem(item)}
              onDecreaseStay={() => onChangeStay(item.itemId, -30)}
              onIncreaseStay={() => onChangeStay(item.itemId, 30)}
              isRecalculating={isRecalculating}
            />
          )
        })}
      </div>
      <button className="timeline-add-button" onClick={onAddPlace} disabled={isRecalculating}>＋ 장소 추가</button>
    </section>
  )
}
