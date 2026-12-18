/** 결과 화면에서 관광지·카페를 검색해 일정에 추가하는 서랍입니다. */
export default function AddPlaceDrawer({
  keyword,
  onKeywordChange,
  onSearch,
  isSearching,
  error,
  places,
  isRecalculating,
  onAdd,
  onClose,
}) {
  return (
    <aside className="place-drawer">
      <div className="place-drawer__header">
        <div><p className="breadcrumb">일정 편집</p><h2>관광지·카페 추가</h2></div>
        <button className="drawer-close" onClick={onClose}>닫기</button>
      </div>
      <form onSubmit={(event) => { event.preventDefault(); onSearch(keyword.trim()) }}>
        <input
          className="place-search-input"
          value={keyword}
          onChange={(event) => onKeywordChange(event.target.value)}
          placeholder="관광지·카페 이름 또는 지역으로 검색"
        />
      </form>
      {isSearching && <p className="course-subtitle">장소를 불러오는 중입니다.</p>}
      {error && <p className="course-edit-error" role="alert">{error}</p>}
      <div className="place-candidate-list">
        {places.map((place) => (
          <article className="place-candidate-card" key={place.placeId}>
            <div>
              <span className="place-kind">{place.placeCategory}</span>
              <h3>{place.placeName}</h3>
              <p>{place.address || "주소 정보 없음"}</p>
              <small>기본 체류시간 {place.defaultStayMins || 90}분</small>
            </div>
            <button className="button button--primary button--small" onClick={() => onAdd(place)} disabled={isRecalculating}>추가</button>
          </article>
        ))}
        {!isSearching && !error && places.length === 0 && <p className="course-subtitle">추가할 관광지나 카페가 없습니다.</p>}
      </div>
    </aside>
  )
}
