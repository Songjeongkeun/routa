/**
 * 리팩토링 전 추천 결과 기준값을 기록합니다.
 *
 * 하는 일
 * 1. 정해 둔 여행 조건(시나리오)으로 여행 계획을 만들고 추천을 실행합니다. (앱과 같은 서비스 함수 사용)
 * 2. 추천 결과, 걸린 시간, DB 쿼리 수, 외부 API 호출 수와 응답을 test/fixtures/baseline/에 저장합니다.
 * 3. 끝나면 이 스크립트가 만든 여행 계획만 지웁니다. (COURSE·COURSE_NODE는 ON DELETE CASCADE로 함께 삭제)
 *
 * 4. 추천 저장소(recommendation.repository)에 오간 값을 <시나리오>.repository.json에 남깁니다.
 *    test/recommendation.baseline.test.mjs가 이 파일로 DB 없이 같은 계산을 다시 돌려 결과를 비교합니다.
 *
 * 주의: .env의 DATABASE_URL이 가리키는 DB에 쓰기를 합니다. 경로 캐시(ROUTE_SECTION)는 남습니다.
 * 실행: node --experimental-test-module-mocks scripts/record-baseline.mjs <userId> [A B C]
 *       (BASELINE_REPLAY=1을 붙이면 외부 API 대신 저장된 응답을 씁니다)
 */
import fs from "node:fs/promises"
import path from "node:path"
import { mock } from "node:test"
import pg from "pg"
import { repositoryCallKey, toFixtureValue } from "../test/helpers/fixtureJson.mjs"

const OUT_DIR = new URL("../test/fixtures/baseline/", import.meta.url)
const userId = Number(process.argv[2])
if (!Number.isSafeInteger(userId) || userId <= 0) {
  console.error("사용법: node scripts/record-baseline.mjs <userId>")
  process.exit(1)
}

// DB 쿼리 수: 앱의 DB 모듈을 불러오기 전에 pg Client를 감싸 둡니다. (Pool.query도 내부적으로 Client.query를 씁니다)
const dbCounter = { count: 0 }
const originalClientQuery = pg.Client.prototype.query
pg.Client.prototype.query = function countedQuery(...args) {
  dbCounter.count += 1
  return originalClientQuery.apply(this, args)
}

// 외부 API 호출: URL의 키 값은 가리고, 응답 본문은 2단계 테스트의 고정 응답으로 쓰기 위해 저장합니다.
const SECRET_PARAMS = /([?&](?:apiKey|serviceKey|key)=)[^&]*/gi
const redactUrl = (url) => url.replace(SECRET_PARAMS, "$1<redacted>")

// 재생 모드(BASELINE_REPLAY=1): 외부 API를 실제로 부르지 않고, 이전에 저장한 *.http.json의 응답을 돌려줍니다.
// 저장된 응답이 없는 요청은 실제로 보내지 않고 오류로 끝내서, 어떤 요청이 빠졌는지 드러나게 합니다.
const REPLAY = process.env.BASELINE_REPLAY === "1"
const replayResponses = new Map()
if (REPLAY) {
  const files = (await fs.readdir(OUT_DIR)).filter((file) => file.endsWith(".http.json"))
  for (const file of files) {
    const entries = JSON.parse(await fs.readFile(new URL(file, OUT_DIR), "utf8"))
    entries
      .filter((entry) => entry.status >= 200 && entry.status < 300 && !/"error"\s*:/.test(entry.responseBody.slice(0, 200)))
      .forEach((entry) => {
        const key = `${entry.method} ${entry.url} ${entry.requestBody ?? ""}`
        if (!replayResponses.has(key)) replayResponses.set(key, entry)
      })
  }
}

let httpLog = []
const missingReplays = []
const originalFetch = globalThis.fetch
globalThis.fetch = async (input, init = {}) => {
  const url = typeof input === "string" ? input : (input.url ?? String(input))
  const method = init.method ?? "GET"
  const requestBody = typeof init.body === "string" ? init.body : undefined
  const startedAt = performance.now()

  let response
  let replayed = false
  if (REPLAY) {
    const saved = replayResponses.get(`${method} ${redactUrl(url)} ${requestBody ?? ""}`)
    if (!saved) {
      missingReplays.push({ method, url: redactUrl(url) })
      throw new Error(`재생할 저장 응답이 없습니다: ${method} ${redactUrl(url).slice(0, 160)}`)
    }
    response = new Response(saved.responseBody, { status: saved.status, headers: { "content-type": "application/json" } })
    replayed = true
  } else {
    response = await originalFetch(input, init)
  }

  httpLog.push({
    host: new URL(url).host,
    method,
    url: redactUrl(url),
    requestBody,
    status: response.status,
    durationMs: Math.round(performance.now() - startedAt),
    replayed,
    responseBody: await response.clone().text(),
  })
  return response
}

// 추천 저장소 호출 기록: 실제 저장소 함수를 그대로 실행하면서 인자와 결과를 남깁니다.
// 추천 서비스를 불러오기 전에 바꿔 끼워야 서비스가 기록용 함수를 쓰게 됩니다.
if (typeof mock.module !== "function") {
  console.error("저장소 호출을 기록하려면 node --experimental-test-module-mocks 로 실행해 주세요.")
  process.exit(1)
}
const REPOSITORY_URL = new URL("../src/modules/recommendations/recommendation.repository.mjs", import.meta.url).href
const realRepository = await import(REPOSITORY_URL)
let repositoryCalls = []
mock.module(REPOSITORY_URL, {
  exports: Object.fromEntries(Object.entries(realRepository).map(([functionName, realFunction]) => [
    functionName,
    async (...args) => {
      const result = await realFunction(...args)
      repositoryCalls.push({
        key: repositoryCallKey(functionName, args),
        functionName,
        args: toFixtureValue(args),
        result: toFixtureValue(result),
      })
      return result
    },
  ])),
})

const { query } = await import("../src/db/database.mjs")
const tripService = await import("../src/modules/trips/trip.service.mjs")
const recommendationService = await import("../src/modules/recommendations/recommendation.service.mjs")
const itineraryService = await import("../src/modules/itineraries/itinerary.service.mjs")

// 시나리오 이름 앞글자(A, B, C)를 넘기면 그 시나리오만 실행합니다. 예: node scripts/record-baseline.mjs 3 B
const onlyScenarios = new Set(process.argv.slice(3).map((name) => name.toUpperCase()))

const SCENARIOS = [
  {
    name: "A_5곳_점심근처_평일",
    description: "필수 장소 5곳, 점심은 주변 음식점 자동 추천, 저녁 생략, 평일, 출발·도착 위치 없음",
    payload: {
      tripType: "GENERAL",
      date: "2027-01-13",
      startTime: "09:00",
      endTime: "21:00",
      themes: [],
      selectedPlaces: [
        { placeId: 1038056172, stayMinutes: 120 },
        { placeId: 1154343797, stayMinutes: 60 },
        { placeId: 65203, stayMinutes: 60 },
        { placeId: 1221738, stayMinutes: 60 },
        { placeId: 8046576, stayMinutes: 90 },
      ],
      mealModes: { lunch: "NEARBY", dinner: "SKIP" },
      mealTimes: { lunch: "12:00" },
    },
  },
  {
    name: "B_4곳_점심저녁_주말_당산역",
    description: "필수 장소 4곳, 점심·저녁 모두 주변 음식점, 주말, 당산역 출발·도착",
    payload: {
      tripType: "GENERAL",
      date: "2027-01-16",
      startTime: "10:00",
      endTime: "22:00",
      startLocation: "당산역 2호선",
      startLatitude: 37.5347843171332,
      startLongitude: 126.902611795523,
      endLocation: "당산역 2호선",
      endLatitude: 37.5347843171332,
      endLongitude: 126.902611795523,
      themes: [],
      selectedPlaces: [
        { placeId: 18619553, stayMinutes: 90 },
        { placeId: 702509231, stayMinutes: 120 },
        { placeId: 18164946, stayMinutes: 90 },
        { placeId: 1574978029, stayMinutes: 90 },
      ],
      mealModes: { lunch: "NEARBY", dinner: "NEARBY" },
      mealTimes: { lunch: "12:00", dinner: "19:00" },
    },
  },
  {
    name: "C_반려동물_3곳",
    description: "반려동물 여행, 필수 장소 3곳, 점심 주변 음식점 (DB에 반려동물 허용 장소가 0곳이라 실패 경로 확인용)",
    payload: {
      tripType: "PET",
      date: "2027-01-14",
      startTime: "10:00",
      endTime: "18:00",
      themes: [],
      selectedPlaces: [
        { placeId: 1491188550, stayMinutes: 90 },
        { placeId: 1328491849, stayMinutes: 60 },
        { placeId: 17567737, stayMinutes: 60 },
      ],
      mealModes: { lunch: "NEARBY", dinner: "SKIP" },
      mealTimes: { lunch: "12:30" },
    },
  },
]

/** 실행마다 바뀌는 값(ID·저장 시각)을 빼서, 리팩토링 전후 결과를 그대로 비교할 수 있게 합니다. */
function normalizeForComparison(value) {
  const VOLATILE_KEYS = new Set([
    "tripPlanId", "itineraryId", "itineraryIds", "courseId", "nodeId", "createdAt", "savedAt",
    // COURSE_NODE 행 번호에서 만들어지는 값이라 실행할 때마다 바뀝니다.
    "itemId", "fromItemId", "toItemId", "stepId",
  ])
  if (Array.isArray(value)) return value.map(normalizeForComparison)
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value)
      .filter(([key]) => !VOLATILE_KEYS.has(key))
      .map(([key, item]) => [key, normalizeForComparison(item)]))
  }
  return value
}

function summarizeHttp(log) {
  const byHost = {}
  log.forEach(({ host }) => { byHost[host] = (byHost[host] ?? 0) + 1 })
  return { total: log.length, byHost }
}

async function countRouteSections() {
  const { rows } = await query(`SELECT count(*)::int AS count FROM public."ROUTE_SECTION"`)
  return rows[0].count
}

await fs.mkdir(OUT_DIR, { recursive: true })
const createdPlanIds = []
const summary = {
  recordedAt: new Date().toISOString(),
  gitCommit: process.env.BASELINE_GIT_COMMIT ?? null,
  routeSectionRowsBefore: await countRouteSections(),
  scenarios: [],
}

try {
  for (const scenario of SCENARIOS) {
    if (onlyScenarios.size > 0 && !onlyScenarios.has(scenario.name[0])) continue
    const plan = await tripService.createTripPlan(userId, scenario.payload)
    const tripPlanId = plan.tripPlanId ?? plan.planId ?? plan.plan_id ?? plan.id
    if (!tripPlanId) throw new Error(`여행 계획 ID를 찾지 못했습니다: ${JSON.stringify(Object.keys(plan))}`)
    createdPlanIds.push(Number(tripPlanId))

    httpLog = []
    repositoryCalls = []
    dbCounter.count = 0
    const startedAt = performance.now()
    let result
    let error = null
    try {
      result = await recommendationService.createRecommendation({ userId, tripPlanId })
    } catch (caught) {
      error = { status: caught.status ?? 500, message: caught.message, conflicts: caught.conflicts ?? null }
    }
    const durationMs = Math.round(performance.now() - startedAt)
    const recommendationDbQueries = dbCounter.count
    const recommendationRepositoryCalls = repositoryCalls.splice(0)

    // 추천 함수는 코스 ID만 돌려주고 경로는 DB에 저장합니다. 계획을 지우기 전에 결과 화면과 같은 함수로 읽어 둡니다.
    // (읽기 전용이며 외부 API를 부르지 않습니다)
    const itineraries = []
    for (const course of result?.courses ?? []) {
      itineraries.push(normalizeForComparison(
        await itineraryService.getItineraryById({ userId, itineraryId: course.itineraryId }),
      ))
    }

    const record = {
      name: scenario.name,
      description: scenario.description,
      mode: REPLAY ? "replay" : "live",
      payload: scenario.payload,
      durationMs,
      dbQueries: recommendationDbQueries,
      http: summarizeHttp(httpLog),
      missingReplays: REPLAY ? missingReplays.splice(0) : undefined,
      error,
      result: result ? normalizeForComparison(result) : null,
      itineraries,
    }
    await fs.writeFile(new URL(`${scenario.name}.result.json`, OUT_DIR), `${JSON.stringify(record, null, 2)}\n`)

    // DB 없이 도는 테스트용 고정 데이터. 결과가 성공이거나 사용자 조건 오류(422)일 때만 기준값으로 남깁니다.
    // 외부 API 오류(502 등)나 재생할 응답이 빠진 실행은 기준값이 아니므로 이전 파일을 그대로 둡니다.
    const repositoryFixtureUrl = new URL(`${scenario.name}.repository.json`, OUT_DIR)
    if ((result || error?.status === 422) && !(record.missingReplays?.length > 0) && httpLog.every(({ status }) => status < 400)) {
      const uniqueCalls = new Map()
      recommendationRepositoryCalls
        .filter(({ functionName }) => !["upsertRouteSection", "replaceCourses"].includes(functionName))
        .forEach((call) => { if (!uniqueCalls.has(call.key)) uniqueCalls.set(call.key, call) })
      const replaceCall = recommendationRepositoryCalls.find(({ functionName }) => functionName === "replaceCourses")
      await fs.writeFile(repositoryFixtureUrl, `${JSON.stringify({
        name: scenario.name,
        description: scenario.description,
        recordedAt: new Date().toISOString(),
        gitCommit: summary.gitCommit,
        note: "추천 저장소가 돌려준 값과, 추천 계산이 저장하려던 코스입니다. 테스트가 DB 없이 같은 계산을 다시 돌릴 때 씁니다.",
        calls: [...uniqueCalls.values()],
        expected: result
          ? { status: result.status, failedCourses: toFixtureValue(result.failedCourses), courses: replaceCall.args[0].courses }
          : { error: { status: error.status, message: error.message, conflicts: toFixtureValue(error.conflicts) } },
      }, null, 2)}\n`)
    } else {
      console.log(`[${scenario.name}] 기준값으로 쓸 수 없는 실행이라 ${scenario.name}.repository.json을 바꾸지 않았습니다.`)
    }

    // 재생 모드에서는 실제로 받은 응답 기록(*.http.json)을 덮어쓰지 않습니다.
    if (!REPLAY) {
      await fs.writeFile(new URL(`${scenario.name}.http.json`, OUT_DIR), `${JSON.stringify(httpLog, null, 2)}\n`)
    }

    const courseLine = result
      ? `${result.status}, 코스 ${result.courses.length}개, 실패 ${result.failedCourses.length}개`
      : `오류 ${error.status}: ${error.message}`
    console.log(`[${scenario.name}] ${courseLine} | ${durationMs}ms | DB ${recommendationDbQueries}회 | API ${JSON.stringify(record.http.byHost)}`)
    summary.scenarios.push({
      name: scenario.name,
      recordedAt: new Date().toISOString(),
      gitCommit: summary.gitCommit,
      routeSectionRowsBefore: summary.routeSectionRowsBefore,
      mode: REPLAY ? "replay" : "live",
      outcome: result ? result.status : `ERROR_${error.status}`,
      courses: result?.courses.length ?? 0,
      failedCourses: result?.failedCourses.length ?? 0,
      durationMs,
      dbQueries: recommendationDbQueries,
      http: record.http,
    })
  }
} finally {
  if (createdPlanIds.length > 0) {
    const { rowCount } = await query(
      `DELETE FROM public."TRIP_PLAN" WHERE user_id = $1 AND plan_id = ANY($2::int[])`,
      [userId, createdPlanIds],
    )
    console.log(`테스트 여행 계획 ${rowCount}개 삭제 (plan_id ${createdPlanIds.join(", ")})`)
  }
}

// 일부 시나리오만 다시 실행한 경우, 이전에 기록한 다른 시나리오 요약은 그대로 둡니다.
const summaryUrl = new URL("summary.json", OUT_DIR)
const previous = await fs.readFile(summaryUrl, "utf8").then(JSON.parse).catch(() => ({ scenarios: [] }))
const rerunNames = new Set(summary.scenarios.map(({ name }) => name))
const mergedScenarios = [
  ...(previous.scenarios ?? []).filter(({ name }) => !rerunNames.has(name)),
  ...summary.scenarios,
].sort((first, second) => first.name.localeCompare(second.name))
await fs.writeFile(summaryUrl, `${JSON.stringify({
  note: "시나리오마다 recordedAt·gitCommit·routeSectionRowsBefore가 실행 시점의 값입니다.",
  lastRunAt: summary.recordedAt,
  lastRunDeletedPlanIds: createdPlanIds,
  routeSectionRowsAfterLastRun: await countRouteSections(),
  scenarios: mergedScenarios,
}, null, 2)}\n`)
console.log(`저장 위치: ${path.relative(process.cwd(), OUT_DIR.pathname)}`)
process.exit(0)
