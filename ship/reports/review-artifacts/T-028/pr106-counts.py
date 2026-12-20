"""Run with python3. Each branch takes exactly one choice, no joins or retries."""
from functools import cache


@cache
def count(script, gets=(), posts=()):
    total = 0
    # G sends a GET. E delivers a friend offer. 0 awaits service, 1 awaits response.
    if script:
        if script[0] == "G":
            total += count(script[1:], gets + (0,), posts)
        else:
            total += count(script[1:], gets, posts + (0,))
    for i, served in enumerate(gets):
        rest = gets[:i] + gets[i+1:]
        if served:
            total += count(script, rest, posts)  # lost GET response
            total += count(script, rest, posts + (0,))  # received, enqueue POST
        else:
            total += count(script, rest + (1,), posts)
    if posts:
        if posts[0]:
            total += 2 * count(script, gets, posts[1:])  # deliver or lose
        else:
            total += count(script, gets, posts[1:])  # drop before service
            total += count(script, gets, (1,) + posts[1:])
    return total or 1


assert count("GG") == 508
positions = [count(s) for s in ("EGG", "GEG", "GGE")]
assert positions == [24464, 24900, 29717] and sum(positions) == 79081
print(count("GG"), positions, sum(positions))

# 1906. Ignore optional echo(W1) and timeouts to get a conservative lower bound.
# The following choices each skip at least one earlier enabled request action.
skips = [
    ("resync", "deliver W1"),
    ("serve G1", "deliver W1"),
    ("deliver G1", "deliver W1"),
    ("serve P1", "deliver W1"),
    ("flip true", "deliver P1"),
    ("serve W2", "deliver P1"),
    ("echo W2", "deliver P1"),
    ("deliver W2", "deliver P1"),
]
assert len(skips) > 3
# 1907. Both reads finish their GET before any POST. P1 succeeds, P2
# conflicts at the same base. Three recovery reads can then
# each lose their POST response and retry on the timer (section 10.3).
prefix = "resync serveG1 deliverG1 load serveG2 deliverG2 serveP1 deliverP1 serveP2 deliverP2".split()
for i in range(3, 6):
    prefix.extend(f"serveG{i} deliverG{i} serveP{i} loseP{i} fire".split())
assert len(prefix) == 25
print("1821 minimum skipped choices >=", len(skips), "S1 prefix", prefix)
