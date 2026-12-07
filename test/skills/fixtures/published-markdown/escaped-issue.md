# Checkout latency is bounded

Labels: product

## What to build

The checkout page answers within a bound, so a shopper is not left waiting.

## Current behaviour

* The checkout page answers in about 3 s at the 95th percentile.

## Key interfaces

* `GET /checkout` returns the page.

## Testing seams

* The checkout endpoint, through its HTTP interface.

## Acceptance criteria

- [ ] AC1. While the cart holds up to 50 items, the checkout page shall answer within \[add bound\] at the 95th percentile.
- [ ] AC2. If the cart service does not answer, then the checkout page shall show the cart as unavailable.
