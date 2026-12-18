export default function ConfirmModal({ title, description, confirmLabel, danger = false, onClose, onConfirm }) {
  return (
    <div className="modal-backdrop">
      <section className="confirm-modal">
        <h2>{title}</h2><p>{description}</p>
        <div className="confirm-modal__actions">
          <button className="button button--secondary" onClick={onClose}>취소</button>
          <button className={`button ${danger ? "button--danger" : "button--primary"}`} onClick={onConfirm}>{confirmLabel}</button>
        </div>
      </section>
    </div>
  )
}
