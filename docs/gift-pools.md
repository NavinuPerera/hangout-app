# Gift pools (Phase 8)

Gift pools let accepted friends organize a surprise and track money contributed outside Hangout. Hangout does not receive, store, or transfer funds. The target is a goal, not a hard cap; actual confirmed contributions can exceed it.

## Permissions and behavior

- The organizer chooses an accepted friend as recipient and one or more other accepted friends as contributors. The organizer is automatically included.
- The recipient is excluded from membership and sees no pool through the API; other outsiders cannot discover or modify it by guessing its ID.
- All members can view the pool, goal, contributor names and contribution history. Members are explicitly selected by the organizer; there is no separate RSVP step.
- Members record amounts they have already contributed or set aside (in the organizer's own case). New records are pending. Only the organizer can confirm or reject them. The contributor can cancel a pending record.
- A confirmed record increases the collected total; other statuses do not. Retrying the same contribution request does not add a second record.
- The organizer can close or reopen the pool. Closing requires all pending contributions to be resolved. It does not imply that the gift has been purchased or that money was transferred.
- Confirmed entries are retained. Corrections/refunds and payment processing are deferred.

## API (existing session authentication)

All amounts are positive integer cents encoded as strings; ID and amount validation is done on the server.

| Method | Path | Action |
|---|---|---|
| GET | /gift-pools | List accessible pools |
| POST | /gift-pools | Create pool |
| POST | /gift-pools/{poolId}/contributions | Record contribution |
| POST | /gift-pools/{poolId}/contributions/{contributionId}/{action} | confirm, reject, cancel |
| POST | /gift-pools/{poolId}/{action} | close, reopen |

Create body: `{ "title": "Birthday surprise", "recipientId": "...", "targetCents": "15000", "contributorIds": ["..."] }`

Contribution body: `{ "requestId": "<client-generated UUID>", "amountCents": "5000" }`

New database relations: gift_pools, gift_pool_members, gift_contributions. Membership checks reuse the existing friend_requests relation and ACCEPTED status. The Hibernate development schema update should create the new relations; use versioned migrations before deployment.

## Manual acceptance test

1. Organize a gift pool for B with C and D as contributors; all must be accepted friends of A.
2. Check that A/C/D can view the pool, and B and an unrelated account cannot.
3. C records $30. Verify confirmed total remains $0 and pending is $30.
4. A confirms receipt. Verify confirmed total becomes $30 and pending becomes $0.
5. D records $20, then cancels it or A rejects it. Verify confirmed total stays $30.
6. Add another contribution. Check closing is blocked while it is pending.
7. Resolve the pending record; close the pool. Verify it remains in the closed list, and no contributions can be added until reopened.
8. Reopen, refresh, and verify contribution history persists after restarting the backend.

## Development checkpoint

The feature was checked using Java service tests with in-memory repository doubles and JSX syntax/render checks, plus previous expense and settlement regressions. The actual local Spring Boot/PostgreSQL integration and multiple-browser workflow still require manual verification.
