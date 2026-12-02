import time
from typing import Any

from fastapi import APIRouter, Request

from app.schemas.poi import (
    PoiCandidate,
    PoiSearchRequest,
    PoiSearchResponse,
    ReverseGeocodeRequest,
    ReverseGeocodeResponse,
)
from app.utils.errors import AppError
from app.utils.response import ok

router = APIRouter(tags=["poi"])


def _text(value: Any) -> str | None:
    if isinstance(value, list):
        joined = "".join(str(item) for item in value if item)
        return joined or None
    if isinstance(value, str):
        return value or None
    return None


def _location(value: Any) -> tuple[float | None, float | None]:
    if not isinstance(value, str):
        return None, None
    parts = value.split(",")
    if len(parts) < 2:
        return None, None
    try:
        return float(parts[0]), float(parts[1])
    except ValueError:
        return None, None


_CITY_CACHE: dict[str, Any] = {"at": 0.0, "cities": []}
_CITY_CACHE_SECONDS = 24 * 60 * 60
_MUNICIPALITIES = {"北京市", "上海市", "天津市", "重庆市", "香港特别行政区", "澳门特别行政区"}


def _city_option(
    name: str | None, adcode: Any, province: str | None
) -> dict[str, Any] | None:
    if not name:
        return None
    short = name
    if name in _MUNICIPALITIES:
        short = name.removesuffix("特别行政区").removesuffix("市")
    else:
        short = name.removesuffix("市")
    return {
        "name": short or name,
        "fullName": name,
        "adcode": str(adcode) if adcode else "",
        "province": province or "",
    }


@router.get("/poi/cities")
async def list_cities(request: Request) -> dict[str, Any]:
    """All prefecture-level cities from AMap, cached for a day."""
    now = time.time()
    if _CITY_CACHE["cities"] and now - _CITY_CACHE["at"] < _CITY_CACHE_SECONDS:
        return ok({"cities": _CITY_CACHE["cities"], "source": "amap"})

    client = request.app.state.amap
    data = await client.get(
        "/v3/config/district",
        {"keywords": "中国", "subdistrict": 2, "extensions": "base"},
    )
    roots = data.get("districts") or []
    cities: list[dict[str, Any]] = []
    seen: set[str] = set()

    def add(
        name: Any, adcode: Any, province: str | None, level: Any = None
    ) -> None:
        if level and level != "city":
            return
        option = _city_option(_text(name), adcode, province)
        if not option or option["name"] in seen:
            return
        seen.add(option["name"])
        cities.append(option)

    for root in roots:
        for province in root.get("districts") or []:
            province_name = _text(province.get("name"))
            if province_name in _MUNICIPALITIES:
                add(province_name, province.get("adcode"), province_name, "city")
                continue
            for city in province.get("districts") or []:
                add(
                    city.get("name"),
                    city.get("adcode"),
                    province_name,
                    city.get("level"),
                )

    if not cities:
        raise AppError("CITY_LIST_EMPTY", "暂时无法读取城市列表", status_code=502)
    cities.sort(key=lambda item: (item["province"], item["name"]))
    _CITY_CACHE["at"] = now
    _CITY_CACHE["cities"] = cities
    return ok({"cities": cities, "source": "amap"})


@router.post("/poi/search")
async def search_poi(payload: PoiSearchRequest, request: Request) -> dict[str, Any]:
    client = request.app.state.amap

    params: dict[str, Any] = {
        "keywords": payload.keyword,
        "offset": payload.limit,
        "page": 1,
        "extensions": "all",
    }
    if payload.city:
        params["city"] = payload.city
        params["citylimit"] = "true"

    data = await client.get("/v3/place/text", params)
    pois = data.get("pois") or []

    candidates: list[PoiCandidate] = []
    for poi in pois:
        poi_id = str(poi.get("id") or "")
        if not poi_id:
            continue
        longitude, latitude = _location(poi.get("location"))
        candidates.append(
            PoiCandidate(
                poi_id=poi_id,
                name=_text(poi.get("name")) or "未命名地点",
                address=_text(poi.get("address")),
                city=_text(poi.get("cityname")),
                longitude=longitude,
                latitude=latitude,
                category=_text(poi.get("type")),
            )
        )

    if not candidates:
        raise AppError("POI_NOT_FOUND", "未找到匹配地点", status_code=404)

    return ok(PoiSearchResponse(candidates=candidates).model_dump(by_alias=True, mode="json"))


@router.post("/poi/geocode")
async def reverse_geocode(
    payload: ReverseGeocodeRequest,
    request: Request,
) -> dict[str, Any]:
    """Resolve a GCJ-02 point to a human-readable place for private Moments."""
    client = request.app.state.amap
    data = await client.get(
        "/v3/geocode/regeo",
        {
            "location": f"{payload.longitude:.6f},{payload.latitude:.6f}",
            "extensions": "all",
            "radius": 500,
        },
    )
    regeocode = data.get("regeocode") or {}
    formatted = _text(regeocode.get("formatted_address"))
    component = regeocode.get("addressComponent") or {}
    pois = regeocode.get("pois") or []
    nearby = next(
        (
            _text(poi.get("name"))
            for poi in pois
            if isinstance(poi, dict) and _text(poi.get("name"))
        ),
        None,
    )
    place_name = nearby or formatted
    if not place_name:
        raise AppError("GEOCODE_NOT_FOUND", "暂时无法识别这个位置", status_code=404)
    return ok(
        ReverseGeocodeResponse(
            place_name=place_name,
            address=formatted,
            city=_text(component.get("city")) or _text(component.get("province")),
            district=_text(component.get("district")),
        ).model_dump(by_alias=True, mode="json")
    )


@router.get("/poi/city-center")
async def city_center(city: str, request: Request) -> dict[str, Any]:
    """Resolve a city selection to a GCJ-02 point for a 3 km leaderboard."""
    client = request.app.state.amap
    data = await client.get(
        "/v3/config/district",
        {"keywords": city, "subdistrict": 0, "extensions": "base"},
    )
    districts = data.get("districts") or []
    if not districts:
        raise AppError("CITY_NOT_FOUND", "没有找到这个城市", status_code=404)
    district = districts[0]
    longitude, latitude = _location(district.get("center"))
    if longitude is None or latitude is None:
        raise AppError("CITY_CENTER_MISSING", "这个地区没有可用中心点", status_code=422)
    return ok(
        {
            "city": city,
            "name": _text(district.get("name")) or city,
            "longitude": longitude,
            "latitude": latitude,
        }
    )
