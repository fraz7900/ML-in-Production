from math import isqrt


def is_prime(n: int) -> bool:
    """Return whether n is prime."""
    if n <= 1:
        return False
    if n <= 3:
        return True
    if n % 2 == 0 or n % 3 == 0:
        return False

    # All remaining possible prime factors are 1 or 5 modulo 6.
    limit = isqrt(n)
    for divisor in range(5, limit + 1, 6):
        if n % divisor == 0 or (divisor + 2 <= limit and n % (divisor + 2) == 0):
            return False
    return True
