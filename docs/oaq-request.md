# OAQ request: API key and acceptable use

AirTruth asks OAQ for an API key and checks that its usage pattern is
acceptable. The owner (AYERIQ AI LABS) sends the request by email. The email
itself is private correspondence and is not kept in this repository. This
page records its status and outcome (#50).

## What the request asks

1. An API key for the AirTruth worker.
2. Any rate limits or fair-use expectations for a public client.
3. Whether OAQ would rather all client traffic came through the worker.
4. The attribution strings for AirView+ and OAQ Bengaluru, which
   `meta/providers.json` does not list. Until OAQ answers, the app shows the
   provisional strings in `BUNDLED_PROVIDERS` (`app/src/api/providers.ts`).

## Status

| Item        | Value                                                   |
| ----------- | ------------------------------------------------------- |
| Sent        | Not yet (checked 1 January 2027)                        |
| Route       | —                                                       |
| Reply       | —                                                       |
| Constraints | —                                                       |
| API key     | None. The worker and the app use the keyless handshake. |

When OAQ replies, copy any constraint into the issues it affects, and update
this table. If a key is issued, store it only as the worker secret
`OAQ_API_KEY`, never in the repository or the app.
