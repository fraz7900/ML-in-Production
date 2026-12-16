from unittest import TestCase

from primes import is_prime


class TestIsPrime(TestCase):
    def test_primes(self) -> None:
        for n in (2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 97, 2_147_483_647):
            with self.subTest(n=n):
                self.assertIs(is_prime(n), True)

    def test_nonprimes(self) -> None:
        cases = (
            -1,
            -2,
            -7,
            -97,
            0,
            1,
            4,
            6,
            8,
            9,
            10,
            12,
            15,
            21,
            25,
            27,
            49,
            91,
            100,
            121,
            169,
            961,
            2_147_483_649,
        )
        for n in cases:
            with self.subTest(n=n):
                self.assertIs(is_prime(n), False)

    def test_matches_brute_force(self) -> None:
        for n in range(-10, 500):
            expected = n > 1 and all(n % divisor != 0 for divisor in range(2, n))
            with self.subTest(n=n):
                self.assertIs(is_prime(n), expected)
