import { COURSE_EMOJI } from "../courseResult.utils.js"

/** 결과 화면 상단의 추천 코스 선택 카드 목록입니다. */
export default function CourseOptionList({ courses, selectedCourseId, onSelect }) {
  return (
    <section className="course-options">
      {courses.map((course) => (
        <button
          key={course.itineraryId}
          className={`course-option ${selectedCourseId === course.itineraryId ? "course-option--selected" : ""}`}
          onClick={() => onSelect(course)}
        >
          <span className="course-option__icon" aria-hidden="true">{COURSE_EMOJI[course.courseKind]}</span>
          <span className="course-option__content">
            <span className="course-option__title">{course.title}</span>
            <span className="course-option__description">{course.description}</span>
          </span>
          <span className="course-option__right" aria-hidden="true">
            {selectedCourseId === course.itineraryId && <span className="course-option__selected-label">✓</span>}
            <span className="course-option__arrow">›</span>
          </span>
        </button>
      ))}
    </section>
  )
}
