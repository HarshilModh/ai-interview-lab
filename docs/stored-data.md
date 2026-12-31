# What is stored about people

The privacy policy (`site/privacy.html`) is written from this list. It names every column of the database in hosted mode. `server/test/storedData.test.ts` fails when a column is missing here, or when the policy has no row for it.

"Row in the policy" is the `id` of a table row in the policy. `not personal` means that the column says nothing about a person.

When you add a column: decide its row, change the policy if the row does not cover it yet, change the date at the top of the policy, and add the column here.

The two texts were drafted with care, but they were not checked by a lawyer.

| Table | Columns | Row in the policy |
|---|---|---|
| user | id, name, email, emailVerified, createdAt, updatedAt | kept-person |
| user | image | always empty |
| account | id, accountId, providerId, userId, scope, createdAt, updatedAt | kept-person |
| account | accessToken, refreshToken, idToken, accessTokenExpiresAt, refreshTokenExpiresAt, password | always empty |
| session | id, token, userId, expiresAt, createdAt, updatedAt | kept-sign-in |
| session | ipAddress, userAgent | always empty |
| verification | id, identifier, value, expiresAt, createdAt, updatedAt | kept-attempt |
| rounds | id, record, owner, status, created_at, deadline | kept-rounds |
| round_events | round, seq, ts, type, data | kept-rounds |
| round_contents | round, hash, content | kept-rounds |
| round_start | round, archive | kept-rounds |
| round_runs | round, run, output, result | kept-rounds |
| round_documents | round, kind, content, markdown | kept-rounds |
| ai_keys | owner, provider, sealed | kept-keys |
| promo_uses | owner, code, used_at | kept-promo |
| daily_use | day, person, rounds, seconds | kept-use |
| server_state | name, value | not personal |
| schema_version | number, name, applied_at | not personal |
