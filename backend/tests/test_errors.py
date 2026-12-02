from app.utils.errors import map_amap_error


def test_qps_info_becomes_friendly_rate_limit() -> None:
    error = map_amap_error(
        {"infocode": "10020", "info": "CUQPS_HAS_EXCEEDED_THE_LIMIT"}
    )

    assert error.code == "AMAP_RATE_LIMITED"
    assert error.retryable is True
    assert error.status_code == 429
    assert "CUQPS" not in error.message
    assert "10020" not in error.message


def test_unknown_error_does_not_echo_raw_vendor_info() -> None:
    error = map_amap_error({"infocode": "10020", "info": "SOME_RAW_VENDOR_TEXT"})

    assert error.code == "ROUTE_NOT_FOUND"
    assert "SOME_RAW_VENDOR_TEXT" not in error.message


def test_quota_exhaustion_is_friendly_and_not_retried_automatically() -> None:
    error = map_amap_error({"infocode": "10003", "info": "DAILY_QUERY_OVER_LIMIT"})

    assert error.code == "AMAP_QUOTA_EXCEEDED"
    assert error.retryable is False
    assert error.status_code == 429
    assert "DAILY_QUERY" not in error.message
