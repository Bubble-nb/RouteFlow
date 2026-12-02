"""Nearest-neighbour + 2-opt path optimization with fixed anchors.

The optimizer works on an index cost matrix. Pinned indices (fixed start/end,
order-locked or appointment-locked stops) keep their positions. Free blocks
between anchors can be reordered. It never moves a stop across a day.
"""

from __future__ import annotations

import math


def _path_cost(order: list[int], cost: list[list[float]]) -> float:
    return sum(cost[a][b] for a, b in zip(order, order[1:]))


def _reconstruct(
    parent: list[list[int]],
    mask: int,
    last: int,
    free: list[int],
) -> list[int]:
    result: list[int] = []
    while last >= 0:
        result.append(free[last])
        previous = parent[mask][last]
        mask ^= 1 << last
        last = previous
    result.reverse()
    return result


def _exact_between(
    free: list[int],
    cost: list[list[float]],
    left: int,
    right: int,
) -> list[int]:
    """Held-Karp shortest path left -> all free -> right (directed costs)."""
    k = len(free)
    if k == 0:
        return []
    size = 1 << k
    dp = [[math.inf] * k for _ in range(size)]
    parent = [[-1] * k for _ in range(size)]
    for index, node in enumerate(free):
        dp[1 << index][index] = cost[left][node]
    for mask in range(size):
        for last in range(k):
            if not mask & (1 << last):
                continue
            base = dp[mask][last]
            if not math.isfinite(base):
                continue
            for nxt in range(k):
                if mask & (1 << nxt):
                    continue
                next_mask = mask | (1 << nxt)
                value = base + cost[free[last]][free[nxt]]
                if value < dp[next_mask][nxt]:
                    dp[next_mask][nxt] = value
                    parent[next_mask][nxt] = last
    full = size - 1
    best_cost = math.inf
    best_last = -1
    for last in range(k):
        value = dp[full][last] + cost[free[last]][right]
        if value < best_cost:
            best_cost = value
            best_last = last
    if best_last < 0:
        return free
    return _reconstruct(parent, full, best_last, free)


def _exact_prefix(
    free: list[int],
    cost: list[list[float]],
    right: int,
) -> list[int]:
    """Shortest path starting at any free stop, visiting all, ending at right."""
    k = len(free)
    if k == 0:
        return []
    size = 1 << k
    dp = [[math.inf] * k for _ in range(size)]
    parent = [[-1] * k for _ in range(size)]
    for index in range(k):
        dp[1 << index][index] = 0.0
    for mask in range(size):
        for last in range(k):
            if not mask & (1 << last):
                continue
            base = dp[mask][last]
            if not math.isfinite(base):
                continue
            for nxt in range(k):
                if mask & (1 << nxt):
                    continue
                next_mask = mask | (1 << nxt)
                value = base + cost[free[last]][free[nxt]]
                if value < dp[next_mask][nxt]:
                    dp[next_mask][nxt] = value
                    parent[next_mask][nxt] = last
    full = size - 1
    best_cost = math.inf
    best_last = -1
    for last in range(k):
        value = dp[full][last] + cost[free[last]][right]
        if value < best_cost:
            best_cost = value
            best_last = last
    if best_last < 0:
        return free
    return _reconstruct(parent, full, best_last, free)


def _exact_suffix(
    free: list[int],
    cost: list[list[float]],
    left: int,
) -> list[int]:
    """Shortest path left -> all free, ending at the best free stop."""
    k = len(free)
    if k == 0:
        return []
    size = 1 << k
    dp = [[math.inf] * k for _ in range(size)]
    parent = [[-1] * k for _ in range(size)]
    for index, node in enumerate(free):
        dp[1 << index][index] = cost[left][node]
    for mask in range(size):
        for last in range(k):
            if not mask & (1 << last):
                continue
            base = dp[mask][last]
            if not math.isfinite(base):
                continue
            for nxt in range(k):
                if mask & (1 << nxt):
                    continue
                next_mask = mask | (1 << nxt)
                value = base + cost[free[last]][free[nxt]]
                if value < dp[next_mask][nxt]:
                    dp[next_mask][nxt] = value
                    parent[next_mask][nxt] = last
    full = size - 1
    best_last = min(range(k), key=lambda index: dp[full][index])
    if not math.isfinite(dp[full][best_last]):
        return free
    return _reconstruct(parent, full, best_last, free)


def _exact_free_all(cost: list[list[float]]) -> list[int]:
    """Shortest Hamiltonian path when neither start nor end is fixed."""
    n = len(cost)
    if n <= 1:
        return list(range(n))
    size = 1 << n
    dp = [[math.inf] * n for _ in range(size)]
    parent = [[-1] * n for _ in range(size)]
    for index in range(n):
        dp[1 << index][index] = 0.0
    for mask in range(size):
        for last in range(n):
            if not mask & (1 << last):
                continue
            base = dp[mask][last]
            if not math.isfinite(base):
                continue
            for nxt in range(n):
                if mask & (1 << nxt):
                    continue
                next_mask = mask | (1 << nxt)
                value = base + cost[last][nxt]
                if value < dp[next_mask][nxt]:
                    dp[next_mask][nxt] = value
                    parent[next_mask][nxt] = last
    full = size - 1
    best_last = min(range(n), key=lambda index: dp[full][index])
    if not math.isfinite(dp[full][best_last]):
        return list(range(n))
    return _reconstruct(parent, full, best_last, list(range(n)))


def _nearest_neighbour(
    free: list[int],
    cost: list[list[float]],
    start: int,
) -> list[int]:
    remaining = set(free)
    order: list[int] = []
    current = start
    while remaining:
        nxt = min(remaining, key=lambda index: cost[current][index])
        remaining.remove(nxt)
        order.append(nxt)
        current = nxt
    return order


def _two_opt_segment(
    sequence: list[int],
    cost: list[list[float]],
    free_start: int,
    free_end: int,
) -> list[int]:
    """Reverse free subsegments while keeping anchor positions fixed."""

    if free_end <= free_start:
        return sequence
    result = list(sequence)
    improved = True
    while improved:
        improved = False
        for i in range(free_start, free_end + 1):
            for j in range(i + 1, free_end + 1):
                candidate = result[:i] + list(reversed(result[i : j + 1])) + result[j + 1 :]
                if _path_cost(candidate, cost) + 1e-9 < _path_cost(result, cost):
                    result = candidate
                    improved = True
    return result


def _optimize_between(
    free: list[int],
    cost: list[list[float]],
    left: int,
    right: int,
) -> list[int]:
    if len(free) <= 12:
        return _exact_between(free, cost, left, right)
    order = _nearest_neighbour(free, cost, left)
    sequence = [left, *order, right]
    optimized = _two_opt_segment(sequence, cost, 1, len(order))
    return optimized[1:-1]


def _optimize_prefix(
    free: list[int],
    cost: list[list[float]],
    right: int,
) -> list[int]:
    if len(free) <= 12:
        return _exact_prefix(free, cost, right)
    best: list[int] | None = None
    best_cost = math.inf
    for start in free:
        remaining = [index for index in free if index != start]
        order = [start, *_nearest_neighbour(remaining, cost, start)]
        sequence = [*order, right]
        optimized = _two_opt_segment(sequence, cost, 0, len(order) - 1)
        value = _path_cost(optimized, cost)
        if value < best_cost:
            best_cost = value
            best = optimized[:-1]
    return best or free


def _optimize_suffix(
    free: list[int],
    cost: list[list[float]],
    left: int,
) -> list[int]:
    if len(free) <= 12:
        return _exact_suffix(free, cost, left)
    order = _nearest_neighbour(free, cost, left)
    sequence = [left, *order]
    optimized = _two_opt_segment(sequence, cost, 1, len(order))
    return optimized[1:]


def _optimize_free_all(
    cost: list[list[float]],
) -> list[int]:
    if len(cost) <= 12:
        return _exact_free_all(cost)
    indices = list(range(len(cost)))
    best: list[int] | None = None
    best_cost = math.inf
    for start in indices:
        remaining = [index for index in indices if index != start]
        order = [start, *_nearest_neighbour(remaining, cost, start)]
        optimized = _two_opt_segment(order, cost, 0, len(order) - 1)
        value = _path_cost(optimized, cost)
        if value < best_cost:
            best_cost = value
            best = optimized
    return best or indices


def optimize_order(
    cost: list[list[float]],
    pinned: list[bool],
) -> list[int]:
    """Return a permutation of indices respecting pinned positions.

    `pinned[i]` means the stop currently at index i must stay at index i.
    """

    n = len(cost)
    original = list(range(n))
    if n <= 2:
        return original

    anchors = [index for index, lock in enumerate(pinned) if lock]
    if not anchors:
        return _optimize_free_all(cost)

    result = original.copy()

    first_anchor = anchors[0]
    if first_anchor > 0:
        free_prefix = list(range(first_anchor))
        result[:first_anchor] = _optimize_prefix(free_prefix, cost, first_anchor)

    for left, right in zip(anchors, anchors[1:]):
        if right - left <= 1:
            continue
        free = list(range(left + 1, right))
        result[left + 1 : right] = _optimize_between(free, cost, left, right)

    last_anchor = anchors[-1]
    if last_anchor < n - 1:
        free_suffix = list(range(last_anchor + 1, n))
        result[last_anchor + 1 :] = _optimize_suffix(free_suffix, cost, last_anchor)

    return result
