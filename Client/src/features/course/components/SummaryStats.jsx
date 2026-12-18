export default function SummaryStats({ summary, onRecalculate, hasPendingChanges, isRecalculating }) {
  const hour = Math.floor(summary.totalMinutes / 60)
  const minute = summary.totalMinutes % 60
  return (
    <section className="summary-stats">
      <Stat icon="⏱️" label="총 이동" value={`${hour}시간 ${minute}분`} />
      <Stat icon="🔀" label="환승" value={`${summary.transferCount}회`} />
      <Stat icon="🚌" label="예상 교통비" value={`${summary.estimatedFare.toLocaleString()}원`} />
      <Stat icon="🚶" label="총 도보" value={`${(summary.walkingDistanceMeters / 1000).toFixed(1)}km`} />
      {/* 변경: 실제 서버 호출은 이 버튼 하나에만 연결해, 편집 중 API 호출과 로딩을 줄입니다. */}
      <button className="summary-recalculate" onClick={onRecalculate} disabled={isRecalculating}>
        {hasPendingChanges ? "✨ 변경사항으로 최적 경로 계산" : "✨ 최적 경로 다시 계산"}
      </button>
    </section>
  )
}

function Stat({ icon, label, value }) {
  return <div className="summary-stat"><span>{icon} {label}</span><strong>{value}</strong></div>
}
