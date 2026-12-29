# T-056 A6, repair pass 1: evidence

Heads: parts 55226b1c8eab9a0b0c9485d6195bdae81b442c46 (149 added), stage 615dd74bed5e626b77400559e57947710dbc1fdf (475),
ends 30fa07eedb6ae9ce9f07f4e55ec1f884d13ab245 (304), ends45 6b34fb6b4eef8ea4baea8aec03d39ae9ff83dd89 (145).

`s-red3.log`: the red proofs of 520 to 523 before the repair. `fault-*.log`: each fault planted by `faults.mjs` (in the
transform only, never in a file) at the head of the slice that holds its code.

| Finding / fault | Head | Result and message |
|---|---|---|
| 520 age not judged after the wait | stage | red: expected '408 bad_request' to be '503 files_full' |
| 521 helper does nothing | stage | red, both cases: expected [ 3, 1 ] to deeply equal [ 1, +0 ] |
| 522 word on the request's line | stage | red: expected [...(3)] to have a length of 1 but got 3 |
| 522 / 525 / 500 (2) no notice | stage | red: expected [] to deeply equal [ '{"error":"files_full"}\n' ] |
| 523 no catch | stage | red: expected 1 to be +0 |
| 524 / 501 (3) goes on collecting | parts | red, 3 tests: expected [ +0, 1 ] to deeply equal [ +0, +0 ] |
| 500 (1) no limit for the stage | ends | red (by the 521 case): Test timed out in 15000ms |
| 500 (3) type given twice | ends | red: expected '200' to be '415 bad_request' |
| 500 (4) failed sum kept | ends | red: expected '500 internal' to be '200' |
| 500 (5) no try for a known key | ends | red: expected [...] to have a length of 2 but got 1 |
| 501 stage refusal not closed | ends | red: expected [ 409, false ] to deeply equal [ 409, true ] |
| 501 every refusal closes | ends | red: expected [ 409, true ] to deeply equal [ 409, false ] |
| 526 no look at socket.destroyed | ends | NOT red (55 of 55 pass): no test written, see below |
| 527 end starts after the stage | ends45 | red: expected 3004.16 to be less than 1500 |
| 528 listener kept | ends | red: expected [ 2, 3, 4, 5, 6 ] to deeply equal [ 2, 2, 2, 2, 2 ] |

526: since the 521 repair, the stage refuses a departed phone right after its last wait, and only microtasks lie between
that look and `places.take`. The look before `take` can no longer be told apart from outside.
