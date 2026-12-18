/**
 * 추천 계산 기준값 테스트
 *
 * 리팩토링 전에 기록한 시나리오(test/fixtures/baseline/*.repository.json)로 추천을 다시 계산해
 * 같은 코스가 나오는지 확인합니다. DB와 외부 API는 쓰지 않습니다.
 * - 추천 저장소(recommendation.repository)는 기록해 둔 값을 돌려주는 가짜로 바꿉니다.
 * - fetch는 막아 둡니다. 기록에 없는 경로가 필요해지면 ODsay·카카오를 부르려다 테스트가 실패합니다.
 *
 * 기준값을 다시 기록하는 방법은 docs/refactoring/00_baseline.md를 보세요.
 */
import assert from "node:assert/strict"
import fs from "node:fs/promises"
import { mock, test } from "node:test"
import { fromFixtureValue, repositoryCallKey, toFixtureValue } from "./helpers/fixtureJson.mjs"

const FIXTURE_DIR = new URL("./fixtures/baseline/", import.meta.url)

// 설정 파일(config.mjs)이 요구하는 값을 테스트용 값으로 채웁니다. 실제 키는 쓰지 않습니다.
Object.assign(process.env, {
  JWT_SECRET: "test-only-jwt-secret-0123456789abcdef",
  GOOGLE_CLIENT_ID: "test",
  GOOGLE_CLIENT_SECRET: "test",
  GOOGLE_CALLBACK_URL: "http://localhost/test",
  KAKAO_REST_API_KEY: "test",
  KAKAO_CALLBACK_URL: "http://localhost/test",
  ODSAY_SERVER_API_KEY: "test",
  DATABASE_URL: "postgres://test:test@127.0.0.1:1/test",
})

globalThis.fetch = async (input) => {
  const url = String(typeof input === "string" ? input : input.url).replace(/([?&](?:apiKey|key)=)[^&]*/gi, "$1<redacted>")
  throw new Error(`테스트 중 외부 API 호출이 일어났습니다. 기록에 없는 경로가 필요합니다: ${url.slice(0, 200)}`)
}

/** 지금 실행 중인 시나리오의 기록. 가짜 저장소가 이 값을 읽습니다. */
const current = {
  callsByKey: new Map(),
  plan: null,
  savedRouteSections: new Map(),
  savedCourses: null,
}

function recorded(functionName, args) {
  const key = repositoryCallKey(functionName, args)
  if (!current.callsByKey.has(key)) {
    throw new Error(`기록에 없는 저장소 호출입니다: ${key.slice(0, 300)}`)
  }
  return fromFixtureValue(current.callsByKey.get(key))
}

const routeSectionKey = ({ originPlaceId, destinationPlaceId }) => `${originPlaceId}->${destinationPlaceId}`

mock.module(new URL("../src/modules/recommendations/recommendation.repository.mjs", import.meta.url).href, {
  exports: {
    findOwnedPlan: async () => structuredClone(current.plan),
    findPlacesByIds: async (...args) => recorded("findPlacesByIds", args),
    findClosestPlace: async (...args) => recorded("findClosestPlace", args),
    findNearbyRestaurants: async (...args) => recorded("findNearbyRestaurants", args),
    // 실제 DB처럼, 이번 계산 중에 저장한 경로가 있으면 그것을 먼저 돌려줍니다.
    findRouteSection: async (...args) => {
      const saved = current.savedRouteSections.get(routeSectionKey(args[0]))
      if (saved) return structuredClone(saved)
      const key = repositoryCallKey("findRouteSection", args)
      return current.callsByKey.has(key) ? fromFixtureValue(current.callsByKey.get(key)) : null
    },
    upsertRouteSection: async ({ originPlaceId, destinationPlaceId, route }) => {
      current.savedRouteSections.set(routeSectionKey({ originPlaceId, destinationPlaceId }), route)
    },
    replaceCourses: async ({ courses }) => {
      current.savedCourses = courses
      return courses.map((course, index) => ({ itineraryId: index + 1, courseType: course.courseType }))
    },
    replaceCourseContents: async () => {
      throw new Error("이 테스트에서는 코스 편집 저장을 쓰지 않습니다.")
    },
  },
})

const { createRecommendation } = await import("../src/modules/recommendations/recommendation.service.mjs")

const fixtureFiles = (await fs.readdir(FIXTURE_DIR))
  .filter((file) => file.endsWith(".repository.json"))
  .sort()

test("기준값 시나리오 파일이 있다", () => {
  assert.ok(fixtureFiles.length > 0, "test/fixtures/baseline/*.repository.json이 없습니다.")
})

for (const file of fixtureFiles) {
  const fixture = JSON.parse(await fs.readFile(new URL(file, FIXTURE_DIR), "utf8"))

  test(`추천 결과가 기준값과 같다: ${fixture.name}`, async () => {
    current.callsByKey = new Map(fixture.calls.map((call) => [call.key, call.result]))
    current.plan = fromFixtureValue(fixture.calls.find((call) => call.functionName === "findOwnedPlan").result)
    current.savedRouteSections = new Map()
    current.savedCourses = null

    let result = null
    let error = null
    try {
      result = await createRecommendation({ userId: 1, tripPlanId: current.plan.tripPlanId })
    } catch (caught) {
      error = caught
    }

    if (fixture.expected.error) {
      assert.ok(error, `기준값은 ${fixture.expected.error.status} 오류인데 추천이 성공했습니다.`)
      assert.deepEqual(
        { status: error.status, message: error.message, conflicts: toFixtureValue(error.conflicts ?? null) },
        fixture.expected.error,
      )
      return
    }

    if (error) throw error
    assert.equal(result.status, fixture.expected.status)
    assert.deepEqual(toFixtureValue(result.failedCourses), fixture.expected.failedCourses)
    assert.deepEqual(toFixtureValue(current.savedCourses), fixture.expected.courses)
  })
}
