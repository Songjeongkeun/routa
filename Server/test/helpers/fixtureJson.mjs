/**
 * 추천 기준값 고정 데이터(fixture)를 JSON으로 저장하고 다시 읽을 때 쓰는 도구입니다.
 * 기록 스크립트(scripts/record-baseline.mjs)와 테스트가 같은 규칙을 쓰도록 한 곳에 둡니다.
 *
 * - DB가 돌려주는 Date(예: TRIP_PLAN.start_time)는 JSON에서 문자열이 되면 계산이 달라질 수 있으므로
 *   {"$date": "..."}로 표시해 두었다가 읽을 때 Date로 되돌립니다.
 * - 저장소(repository) 호출 인자는 객체 키 순서와 상관없이 같은 키가 나오도록 정렬해서 문자열로 만듭니다.
 */

export function toFixtureValue(value) {
  if (value instanceof Date) return { $date: value.toISOString() }
  if (Array.isArray(value)) return value.map(toFixtureValue)
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, item]) => item !== undefined)
        .map(([key, item]) => [key, toFixtureValue(item)]),
    )
  }
  return value
}

export function fromFixtureValue(value) {
  if (Array.isArray(value)) return value.map(fromFixtureValue)
  if (value && typeof value === "object") {
    const keys = Object.keys(value)
    if (keys.length === 1 && keys[0] === "$date") return new Date(value.$date)
    return Object.fromEntries(keys.map((key) => [key, fromFixtureValue(value[key])]))
  }
  return value
}

function sortKeys(value) {
  if (Array.isArray(value)) return value.map(sortKeys)
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sortKeys(value[key])]))
  }
  return value
}

/** 저장소 함수 이름과 인자로 호출을 구분하는 키를 만듭니다. */
export function repositoryCallKey(functionName, args) {
  return `${functionName}:${JSON.stringify(sortKeys(toFixtureValue(args)))}`
}
