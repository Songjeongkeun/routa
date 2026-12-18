/** 일정 저장 모달입니다. 저장 전에는 제목 입력, 저장 후에는 완료 안내를 보여 줍니다. */
export default function SaveItineraryModal({
  isSaveSuccess,
  title,
  onTitleChange,
  error,
  isSaving,
  onClose,
  onConfirm,
  onOpenSchedules,
}) {
  return (
    <div className="modal-backdrop">
      <section className="confirm-modal" aria-modal="true" role="dialog" aria-labelledby="save-itinerary-title">
        {isSaveSuccess ? (
          <>
            <h2 id="save-itinerary-title">일정을 저장했어요</h2>
            <p>저장 일정 목록에서 다시 확인하거나 수정·삭제할 수 있습니다.</p>
            <div className="confirm-modal__actions">
              <button className="button button--secondary" onClick={onClose}>계속 보기</button>
              <button className="button button--primary" onClick={onOpenSchedules}>저장 일정 보기</button>
            </div>
          </>
        ) : (
          <>
            <h2 id="save-itinerary-title">이 일정을 저장할까요?</h2>
            <p>추천을 다시 계산해도 저장한 일정의 시간표와 이동 경로는 보존됩니다.</p>
            <label className="save-itinerary-label" htmlFor="save-itinerary-title-input">일정 제목</label>
            <input
              id="save-itinerary-title-input"
              className="save-itinerary-input"
              value={title}
              onChange={(event) => onTitleChange(event.target.value)}
              maxLength={50}
              disabled={isSaving}
            />
            {error && <p className="course-edit-error" role="alert">{error}</p>}
            <div className="confirm-modal__actions">
              <button className="button button--secondary" onClick={onClose} disabled={isSaving}>취소</button>
              <button className="button button--primary" onClick={onConfirm} disabled={isSaving}>
                {isSaving ? "저장 중…" : "저장하기"}
              </button>
            </div>
          </>
        )}
      </section>
    </div>
  )
}
