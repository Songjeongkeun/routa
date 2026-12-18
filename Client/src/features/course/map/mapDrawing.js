/**
 * Kakao 지도 위에 경로선, 방향 화살표, 순번 마커를 그리고 지우는 함수입니다.
 */
import { getDirectionAtPathMiddle, getPathDistanceMeters } from "./routeGeometry.js";

/**
 * 변경: 한 지도에서 이동수단을 빠르게 구분할 수 있게 노선 종류마다 색을 고정합니다.
 * WALK는 카카오가 반환한 실제 보행로이고, geometrySegments가 없는 WALK_FALLBACK만 회색 점선으로 표시합니다.
 */
export function getTransitLineStyle(type) {
  // 변경: 노선 좌표 사이의 빈 공간은 실제 도보 경로라고 단정할 수 없으므로
  // 도보와 같은 주황색 계열을 사용하되 점선으로 구분합니다.
  if (type === "WALK_CONNECTOR") {
    return {
      strokeWeight: 4,
      strokeColor: "#f97316",
      strokeOpacity: 0.85,
      strokeStyle: "shortdash",
      zIndex: 3,
    };
  }

  if (type === "ROUTE_ESTIMATE") {
    return {
      strokeWeight: 4,
      strokeColor: "#94a3b8",
      strokeOpacity: 0.8,
      strokeStyle: "shortdash",
      zIndex: 2,
    };
  }

  if (type === "SUBWAY") {
    return {
      strokeWeight: 5,
      strokeColor: "#4f46e5",
      strokeOpacity: 0.9,
      strokeStyle: "solid",
      zIndex: 2,
    };
  }

  if (type === "BUS") {
    return {
      strokeWeight: 5,
      strokeColor: "#16a34a",
      strokeOpacity: 0.9,
      strokeStyle: "solid",
      zIndex: 2,
    };
  }

  if (type === "WALK") {
    return {
      strokeWeight: 5,
      strokeColor: "#f97316",
      strokeOpacity: 0.9,
      strokeStyle: "solid",
      zIndex: 2,
    };
  }

  return {
    strokeWeight: 5,
    strokeColor: "#0ea5e9",
    strokeOpacity: 0.9,
    strokeStyle: "solid",
    zIndex: 2,
  };
}

/** 흰색 외곽선과 실제 색 선을 같은 경로에 겹쳐 지도 배경과 경로를 시각적으로 분리합니다. */
export function drawRouteSegment({ map, maps, path, type, displayedElementsRef }) {
  const style = getTransitLineStyle(type);
  const outline = new maps.Polyline({
    map,
    path,
    strokeWeight: style.strokeWeight + 4,
    strokeColor: "#ffffff",
    strokeOpacity: 0.88,
    strokeStyle: style.strokeStyle,
    zIndex: Math.max(1, style.zIndex - 1),
  });
  const routeLine = new maps.Polyline({ map, path, ...style });

  displayedElementsRef.current.push(outline, routeLine);
}

/** 화면에서 가장 긴 실제 이동 구간 하나를 골라 진행 방향 화살표를 놓습니다. */
export function drawLegDirectionArrow({ map, maps, displaySegments, displayedElementsRef }) {
  const directionSegment = displaySegments
    .filter((segment) => Array.isArray(segment.points) && segment.points.length >= 2)
    .map((segment) => ({ ...segment, distanceMeters: getPathDistanceMeters(segment.points) }))
    .sort((first, second) => second.distanceMeters - first.distanceMeters)[0];

  if (!directionSegment) return;

  const direction = getDirectionAtPathMiddle(directionSegment.points);
  if (!direction) return;

  const style = getTransitLineStyle(directionSegment.type);
  const arrow = document.createElement("div");
  arrow.className = "kakao-map-route-arrow";
  arrow.setAttribute("aria-hidden", "true");
  arrow.textContent = "▲";
  arrow.style.setProperty("--route-arrow-color", style.strokeColor);
  // ▲의 기본 방향은 지도 위쪽(북쪽)이므로 북쪽 기준 bearing을 그대로 CSS 회전에 사용합니다.
  arrow.style.transform = `rotate(${direction.bearingDegrees}deg)`;

  const overlay = new maps.CustomOverlay({
    map,
    position: new maps.LatLng(direction.latitude, direction.longitude),
    content: arrow,
    xAnchor: 0.5,
    yAnchor: 0.5,
    zIndex: 4,
  });
  displayedElementsRef.current.push(overlay);
}

/** START·END는 문자로, 중간 일정은 START·END를 제외한 실제 방문 순번으로 표시합니다. */
export function getStopMarkerInfo(item, itemIndex, items) {
  if (item.kind === "START") return { label: "S", type: "start", description: "출발" };
  if (item.kind === "END") return { label: "E", type: "end", description: "종료" };

  const order = items
    .slice(0, itemIndex + 1)
    .filter((scheduledItem) => scheduledItem.kind !== "START" && scheduledItem.kind !== "END")
    .length;

  return {
    label: String(order),
    type: item.kind === "MEAL" ? "meal" : "visit",
    description: `${order}번째 방문`,
  };
}

/**
 * 서버에서 받은 장소명을 HTML 문자열에 직접 합치지 않고 DOM의 textContent로 넣습니다.
 * 기본 화면은 순번만 보여 주고, 클릭·목록 선택 시에만 장소명과 도착 시간을 펼쳐 마커 겹침을 줄입니다.
 */
export function createStopMarker({ item, markerInfo, isActive, onSelect }) {
  const marker = document.createElement("button");
  marker.type = "button";
  marker.className = [
    "kakao-map-stop-marker",
    `kakao-map-stop-marker--${markerInfo.type}`,
    isActive ? "kakao-map-stop-marker--active" : "",
  ].filter(Boolean).join(" ");
  marker.setAttribute(
    "aria-label",
    `${markerInfo.description}: ${item.placeName}${item.arrivalTime ? `, ${item.arrivalTime} 도착` : ""}`,
  );
  marker.title = `${markerInfo.description} · ${item.placeName}`;

  const badge = document.createElement("span");
  badge.className = "kakao-map-stop-marker__badge";
  badge.textContent = markerInfo.label;

  const detail = document.createElement("span");
  detail.className = "kakao-map-stop-marker__detail";
  detail.textContent = item.arrivalTime ? `${item.placeName} · ${item.arrivalTime}` : item.placeName;

  marker.append(badge, detail);
  marker.addEventListener("click", () => onSelect?.(item.itemId));
  return marker;
}

export function clearDisplayedElements(displayedElementsRef) {
  displayedElementsRef.current.forEach((element) => element.setMap(null));
  displayedElementsRef.current = [];
}
