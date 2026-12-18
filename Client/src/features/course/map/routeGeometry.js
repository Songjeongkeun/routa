/**
 * 지도에 그릴 경로 좌표를 계산하는 순수 함수입니다. (Kakao SDK·DOM을 쓰지 않음)
 */

// 변경: API마다 역·정류장 좌표를 반올림하는 정도가 달라 생기는 30m 이하의 미세한 틈은
// 같은 지점으로 간주합니다. 더 먼 구간은 실제 노선으로 오해하지 않도록 연결 점선으로 남깁니다.
export const MAX_SNAP_DISTANCE_METERS = 30;

/**
 * 변경: 같은 좌표가 연속으로 들어오면 선 끝에 작은 점·두꺼운 모서리가 생길 수 있어 한 번만 남깁니다.
 * 원본 props는 수정하지 않고 숫자로 정규화한 새 좌표 배열을 반환합니다.
 */
export function normalizeSegmentPoints(points) {
  const normalizedPoints = [];

  for (const point of points ?? []) {
    const latitude = Number(point?.latitude);
    const longitude = Number(point?.longitude);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) continue;

    const normalizedPoint = { latitude, longitude };
    const previousPoint = normalizedPoints.at(-1);
    if (previousPoint && getDistanceMeters(previousPoint, normalizedPoint) < 0.5) continue;
    normalizedPoints.push(normalizedPoint);
  }

  return normalizedPoints;
}

export function toCoordinate(item) {
  if (!hasCoordinates(item)) return null;
  return {
    latitude: Number(item.latitude),
    longitude: Number(item.longitude),
  };
}

/** 두 WGS84 좌표 사이의 직선거리를 미터로 계산해 좌표 보정 범위를 판단합니다. */
export function getDistanceMeters(first, second) {
  const toRadians = (value) => (value * Math.PI) / 180;
  const latitudeDifference = toRadians(second.latitude - first.latitude);
  const longitudeDifference = toRadians(second.longitude - first.longitude);
  const firstLatitude = toRadians(first.latitude);
  const secondLatitude = toRadians(second.latitude);
  const haversine = Math.sin(latitudeDifference / 2) ** 2
    + Math.cos(firstLatitude) * Math.cos(secondLatitude)
    * Math.sin(longitudeDifference / 2) ** 2;
  // 부동소수점 오차로 값이 아주 조금 1을 넘으면 sqrt가 NaN이 될 수 있어 유효 범위로 고정합니다.
  const normalizedHaversine = Math.min(1, Math.max(0, haversine));

  return 6371000 * 2 * Math.atan2(
    Math.sqrt(normalizedHaversine),
    Math.sqrt(1 - normalizedHaversine),
  );
}

/**
 * 실제 노선 사이의 틈을 화면용 경로 구간으로 보완합니다.
 *
 * - 30m 이하: API 좌표 오차로 보고 두 선의 끝점을 정확히 맞춥니다.
 * - 30m 초과: 도로를 가로지르는 가짜 실선을 만들지 않고 WALK_CONNECTOR 점선을 추가합니다.
 * - 같은 이동수단이 30m 안에서 이어지면 하나로 합쳐 Polyline 경계가 보이지 않게 합니다.
 */
export function createDisplaySegments({ geometrySegments, fromItem, toItem }) {
  const normalizedSegments = geometrySegments
    .map((segment) => ({
      type: segment.type || "TRANSIT",
      points: normalizeSegmentPoints(segment.points),
    }))
    .filter((segment) => segment.points.length >= 2);

  if (normalizedSegments.length === 0) return [];

  const displaySegments = [];
  let previousPoint = toCoordinate(fromItem);

  for (const segment of normalizedSegments) {
    const points = [...segment.points];
    const gapMeters = previousPoint
      ? getDistanceMeters(previousPoint, points[0])
      : null;

    if (previousPoint && gapMeters <= MAX_SNAP_DISTANCE_METERS) {
      // 변경: 새로운 배열만 수정하므로 서버 응답과 React props는 그대로 보존됩니다.
      points[0] = previousPoint;
    } else if (previousPoint) {
      displaySegments.push({
        type: "WALK_CONNECTOR",
        points: [previousPoint, points[0]],
      });
    }

    const previousSegment = displaySegments.at(-1);
    if (
      previousSegment?.type === segment.type
      && gapMeters != null
      && gapMeters <= MAX_SNAP_DISTANCE_METERS
    ) {
      // 변경: 같은 이동수단 section의 공통 끝점은 한 번만 유지해 선이 겹쳐 두꺼워지는 현상을 막습니다.
      previousSegment.points.push(...points.slice(1));
    } else {
      displaySegments.push({ type: segment.type, points });
    }

    previousPoint = points.at(-1);
  }

  const destinationPoint = toCoordinate(toItem);
  if (!previousPoint || !destinationPoint) return displaySegments;

  const destinationGapMeters = getDistanceMeters(previousPoint, destinationPoint);
  if (destinationGapMeters <= MAX_SNAP_DISTANCE_METERS) {
    const lastSegment = displaySegments.at(-1);
    lastSegment.points[lastSegment.points.length - 1] = destinationPoint;
  } else {
    displaySegments.push({
      type: "WALK_CONNECTOR",
      points: [previousPoint, destinationPoint],
    });
  }

  return displaySegments;
}

export function getPathDistanceMeters(points) {
  return points.slice(1).reduce(
    (totalDistance, point, index) => totalDistance + getDistanceMeters(points[index], point),
    0,
  );
}

/**
 * 선의 길이 절반 지점과 그 지점에서의 진행 각도를 반환합니다.
 * 긴 노선에서도 첫 점이나 끝 점에 화살표가 겹치지 않아 방향을 알아보기 쉽습니다.
 */
export function getDirectionAtPathMiddle(points) {
  const totalDistance = getPathDistanceMeters(points);
  if (totalDistance <= 0) return null;

  const targetDistance = totalDistance / 2;
  let traveledDistance = 0;

  for (let index = 1; index < points.length; index += 1) {
    const from = points[index - 1];
    const to = points[index];
    const segmentDistance = getDistanceMeters(from, to);
    if (segmentDistance <= 0) continue;

    if (traveledDistance + segmentDistance >= targetDistance) {
      const ratio = (targetDistance - traveledDistance) / segmentDistance;
      return {
        latitude: from.latitude + (to.latitude - from.latitude) * ratio,
        longitude: from.longitude + (to.longitude - from.longitude) * ratio,
        bearingDegrees: getBearingDegrees(from, to),
      };
    }
    traveledDistance += segmentDistance;
  }

  return null;
}

/** 두 좌표를 잇는 선의 북쪽 기준 시계 방향 각도입니다. */
export function getBearingDegrees(from, to) {
  const toRadians = (value) => (value * Math.PI) / 180;
  const toDegrees = (value) => (value * 180) / Math.PI;
  const longitudeDifference = toRadians(to.longitude - from.longitude);
  const fromLatitude = toRadians(from.latitude);
  const toLatitude = toRadians(to.latitude);
  const y = Math.sin(longitudeDifference) * Math.cos(toLatitude);
  const x = Math.cos(fromLatitude) * Math.sin(toLatitude)
    - Math.sin(fromLatitude) * Math.cos(toLatitude) * Math.cos(longitudeDifference);

  return (toDegrees(Math.atan2(y, x)) + 360) % 360;
}

export function hasCoordinates(item) {
  // 변경: PostgreSQL 숫자가 문자열로 직렬화된 경우는 허용하되 null·빈 문자열을 0도로 오인하지 않습니다.
  if (item?.latitude == null || item?.longitude == null) return false;
  if (String(item.latitude).trim() === "" || String(item.longitude).trim() === "") return false;

  const latitude = Number(item.latitude);
  const longitude = Number(item.longitude);
  return Number.isFinite(latitude)
    && Number.isFinite(longitude)
    && latitude >= -90
    && latitude <= 90
    && longitude >= -180
    && longitude <= 180;
}
