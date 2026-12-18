import { useEffect, useRef, useState } from "react";
import { loadKakaoMapsSdk } from "./kakaoMap.sdk";
import {
  clearDisplayedElements,
  createStopMarker,
  drawLegDirectionArrow,
  drawRouteSegment,
  getStopMarkerInfo,
} from "./map/mapDrawing.js";
import { createDisplaySegments, hasCoordinates } from "./map/routeGeometry.js";

const DEFAULT_CENTER = { latitude: 37.5665, longitude: 126.978 };

/**
 * 일정 장소 목록을 Kakao Maps Web JavaScript SDK 지도에 표시합니다.
 *
 * `items`에는 latitude, longitude가 있어야 마커를 표시하고, `legs`에는 서버가
 * 반환한 대중교통·실제 도보 geometrySegments를 넣어 실제 이동 경로 모양을 표시합니다.
 */
export default function KakaoCourseMap({
  items,
  legs = [],
  activeItemId = null,
  focusRequestId = 0,
  onItemSelect,
}) {
  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const displayedElementsRef = useRef([]);
  // 변경: 일정 목록에서 선택한 장소를 지도에서 강조·확대하기 위한 마커 정보입니다.
  // 지도 객체를 새로 만들지 않고 DOM class와 중심 좌표만 바꾸므로 목록 클릭 반응이 즉시 보입니다.
  const markerEntriesRef = useRef(new Map());
  const [isMapReady, setIsMapReady] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  /**
   * 지도 객체는 처음 마운트할 때 한 번만 생성합니다.
   * 코스가 바뀌어도 지도 자체를 새로 만들지 않고, 아래 Effect에서 마커와 선만 갱신합니다.
   */
  useEffect(() => {
    let isDisposed = false;

    loadKakaoMapsSdk()
      .then((maps) => {
        if (isDisposed || !mapContainerRef.current) return;

        const center = new maps.LatLng(
          DEFAULT_CENTER.latitude,
          DEFAULT_CENTER.longitude,
        );

        mapRef.current = new maps.Map(mapContainerRef.current, {
          center,
          level: 8,
        });
        setIsMapReady(true);
      })
      .catch((error) => {
        if (!isDisposed) setErrorMessage(error.message);
      });

    return () => {
      isDisposed = true;
      clearDisplayedElements(displayedElementsRef);
      mapRef.current = null;
    };
  }, []);

  /**
   * 선택 코스·장소 추가·삭제로 items가 바뀔 때마다 마커, 장소명, 경로선을 다시 그립니다.
   * 기존 객체를 먼저 setMap(null)로 제거해 중복 마커가 쌓이지 않도록 합니다.
   */
  useEffect(() => {
    if (!isMapReady || !mapRef.current || !window.kakao?.maps) return;

    const maps = window.kakao.maps;
    const map = mapRef.current;
    const placesWithCoordinates = items.filter(hasCoordinates);

    clearDisplayedElements(displayedElementsRef);
    markerEntriesRef.current = new Map();

    if (placesWithCoordinates.length === 0) {
      map.setCenter(
        new maps.LatLng(DEFAULT_CENTER.latitude, DEFAULT_CENTER.longitude),
      );
      map.setLevel(8);
      return undefined;
    }

    const bounds = new maps.LatLngBounds();
    // 변경: DB numeric 좌표가 문자열로 직렬화돼도 Kakao SDK에는 항상 숫자로 전달합니다.
    const positions = placesWithCoordinates.map(
      (item) => new maps.LatLng(Number(item.latitude), Number(item.longitude)),
    );
    const itemsById = new Map(placesWithCoordinates.map((item) => [String(item.itemId), item]));
    // 변경: 좌표가 없는 항목이 있더라도 지도 번호와 우측 시간표 번호가 달라지지 않도록,
    // 좌표로 필터링하기 전의 전체 일정 배열을 기준으로 순번을 계산합니다.
    const itemIndexById = new Map(items.map((item, index) => [String(item.itemId), index]));

    /**
     * 변경: 각 일정 구간의 실제 ODsay 노선·카카오 보행 경로를 그립니다.
     * 좌표 정리 함수가 중복점 제거·같은 이동수단 병합·미세 틈 보정·연결 점선 추가를 먼저 처리하므로
     * API가 여러 section으로 나눠 준 경로도 지도에서는 한 흐름처럼 자연스럽게 이어집니다.
     */
    legs.forEach((leg) => {
      const geometrySegments = Array.isArray(leg.geometrySegments) ? leg.geometrySegments : [];
      const hasActualGeometry = geometrySegments.some((segment) => segment.points?.length >= 2);
      const fromItem = itemsById.get(String(leg.fromItemId));
      const toItem = itemsById.get(String(leg.toItemId));

      if (hasActualGeometry) {
        const displaySegments = createDisplaySegments({ geometrySegments, fromItem, toItem });

        displaySegments.forEach((segment) => {
          const path = segment.points.map(
            (point) => new maps.LatLng(point.latitude, point.longitude),
          );

          // 변경: 흰색 외곽선을 먼저 그리고 그 위에 이동수단 색 선을 겹쳐
          // 도로·건물·하천처럼 색이 복잡한 지도 위에서도 경로가 또렷하게 보이게 합니다.
          drawRouteSegment({ map, maps, path, type: segment.type, displayedElementsRef });
          path.forEach((position) => bounds.extend(position));
        });
        // 변경: 선의 색만으로는 진행 방향을 알기 어려워 각 장소 사이의 대표 구간에 화살표를 한 개 표시합니다.
        // 실제 geometry가 여러 이동수단 section으로 나뉜 경우에는 가장 긴 section을 선택해 화살표가 과도하게 늘어나지 않습니다.
        drawLegDirectionArrow({ map, maps, displaySegments, displayedElementsRef });
        return;
      }

      // 변경: 도보 대체·과거 캐시처럼 좌표 그래픽이 없는 구간은 실제 경로처럼 보이지 않도록 점선으로 구분합니다.
      if (!fromItem || !toItem) return;

      const estimatedPath = [
        new maps.LatLng(Number(fromItem.latitude), Number(fromItem.longitude)),
        new maps.LatLng(Number(toItem.latitude), Number(toItem.longitude)),
      ];
      drawRouteSegment({
        map,
        maps,
        path: estimatedPath,
        type: "ROUTE_ESTIMATE",
        displayedElementsRef,
      });
      // 변경: 실제 geometry가 없는 추정 구간도 출발지→도착지 방향은 확실하므로 동일한 방향 화살표를 표시합니다.
      drawLegDirectionArrow({
        map,
        maps,
        displaySegments: [{ type: "ROUTE_ESTIMATE", points: estimatedPath.map((position) => ({
          latitude: position.getLat(),
          longitude: position.getLng(),
        })) }],
        displayedElementsRef,
      });
    });

    placesWithCoordinates.forEach((item, coordinateIndex) => {
      const position = positions[coordinateIndex];
      const itemIndex = itemIndexById.get(String(item.itemId)) ?? coordinateIndex;
      const markerInfo = getStopMarkerInfo(item, itemIndex, items);
      // 변경: 기본 핀과 항상 노출된 긴 장소명 라벨 대신, S·순번·E만 보이는 작은 마커를 사용합니다.
      // 클릭하거나 우측 일정에서 선택한 경우에만 장소명·도착 시각을 펼쳐 지도 핀이 겹쳐도 읽기 쉽게 합니다.
      const markerElement = createStopMarker({
        item,
        markerInfo,
        // 변경: 선택 강조는 아래 전용 Effect가 처리합니다.
        // 마커·경로 재생성 Effect가 선택 상태까지 의존하면 목록을 클릭할 때마다 모든 선을 다시 그리게 됩니다.
        isActive: false,
        onSelect: onItemSelect,
      });
      const markerOverlay = new maps.CustomOverlay({
        map,
        position,
        content: markerElement,
        xAnchor: 0.5,
        yAnchor: 0.5,
        zIndex: 5,
      });

      markerEntriesRef.current.set(String(item.itemId), {
        element: markerElement,
        overlay: markerOverlay,
        position,
      });
      displayedElementsRef.current.push(markerOverlay);
      bounds.extend(position);
    });

    // 지도 컨테이너가 보이는 크기를 다시 계산한 후, 모든 마커가 한 화면에 들어오게 합니다.
    map.relayout();

    if (positions.length === 1) {
      map.setCenter(positions[0]);
      map.setLevel(3);
    } else {
      map.setBounds(bounds);
    }

    return () => clearDisplayedElements(displayedElementsRef);
  }, [isMapReady, items, legs, onItemSelect]);

  /**
   * 변경: 시간표의 장소를 누르면 같은 itemId의 지도 마커만 강조하고 해당 위치로 확실하게 이동합니다.
   * focusRequestId를 별도로 받아 같은 장소를 연속 클릭해도 Effect가 다시 실행되게 합니다.
   * 이 Effect는 경로선·마커를 다시 생성하지 않아, 목록을 훑어보는 동안 지도 화면이 깜빡이지 않습니다.
   */
  useEffect(() => {
    if (!isMapReady || !mapRef.current) return;

    const markerEntries = markerEntriesRef.current;
    markerEntries.forEach((entry, itemId) => {
      const isActive = activeItemId != null && String(itemId) === String(activeItemId);
      entry.element.classList.toggle("kakao-map-stop-marker--active", isActive);
      entry.overlay.setZIndex(isActive ? 8 : 5);
    });

    const activeMarker = activeItemId == null
      ? null
      : markerEntries.get(String(activeItemId));
    if (!activeMarker) return;

    // 변경: panTo 직후 setLevel을 호출하면 카카오 지도의 이동 애니메이션이 취소되어
    // 중심이 움직이지 않는 것처럼 보일 수 있습니다. 확대 수준을 먼저 정한 뒤,
    // setCenter로 선택한 마커 좌표를 즉시 중심에 적용해 클릭마다 확실히 이동시킵니다.
    const currentLevel = mapRef.current.getLevel();
    mapRef.current.setLevel(Math.min(currentLevel, 4));
    mapRef.current.setCenter(activeMarker.position);
  }, [activeItemId, focusRequestId, isMapReady, items, legs]);

  return (
    <section className="kakao-course-map" aria-label="추천 일정 지도">
      <div className="kakao-course-map__canvas" ref={mapContainerRef} />

      {!isMapReady && !errorMessage && (
        <div className="kakao-course-map__status">지도를 불러오는 중입니다…</div>
      )}

      {errorMessage && (
        <div className="kakao-course-map__error">
          <strong>지도를 표시할 수 없습니다.</strong>
          <p>{errorMessage}</p>
        </div>
      )}

      {/* 변경: 지도 선의 색이 의미하는 이동수단과 실제 경로가 없는 추정 구간을 함께 설명합니다. */}
      <div className="kakao-course-map__order-guide" aria-label="일정 순서 읽는 방법">
        <strong className="map-order-guide__start">S</strong><span>출발</span>
        <b aria-hidden="true">→</b>
        <strong className="map-order-guide__visit">1</strong><span>방문 순서</span>
        <b aria-hidden="true">→</b>
        <strong className="map-order-guide__end">E</strong><span>종료</span>
      </div>
      <div className="kakao-course-map__legend" aria-label="지도 이동 경로 범례">
        <span><i />지하철</span>
        <span><i className="legend-bus" />버스</span>
        <span><i className="legend-walk" />도보</span>
        <span><i className="legend-connector" />환승·연결</span>
        <span><i className="legend-estimate" />경로 추정</span>
      </div>
    </section>
  );
}
