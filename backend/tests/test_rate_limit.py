from app.utils.rate_limit import SlidingWindowLimiter


def test_sliding_window_blocks_and_recovers() -> None:
    now = [100.0]
    limiter = SlidingWindowLimiter(limit=2, window_seconds=60, clock=lambda: now[0])

    assert limiter.allow("ip") == (True, 0)
    assert limiter.allow("ip") == (True, 0)
    allowed, retry_after = limiter.allow("ip")
    assert allowed is False
    assert retry_after > 0

    now[0] += 61
    assert limiter.allow("ip") == (True, 0)


def test_limiter_isolated_by_key() -> None:
    limiter = SlidingWindowLimiter(limit=1, window_seconds=60, clock=lambda: 0.0)

    assert limiter.allow("a") == (True, 0)
    assert limiter.allow("a")[0] is False
    assert limiter.allow("b") == (True, 0)
