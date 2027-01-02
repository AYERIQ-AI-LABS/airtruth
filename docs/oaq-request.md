# OAQ: API key and acceptable use

This page was opened for an email from the owner (AYERIQ AI LABS) asking OAQ
for an API key and checking that AirTruth's usage pattern is acceptable. The
email was never sent. On 1 January 2027 the owner decided it was not needed,
because OAQ publishes the answer to every question it asked on
<https://oaq.notf.in>. This page records those answers (#50).

## Outcome

| Question                                   | Outcome                                                                                                                                    | Source                                 |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------- |
| An API key for the worker                  | Self-issued by the owner from the OAQ account page on 1 January 2027. It expires on 1 January 2028.                                        | Account page, "API & Developer Access" |
| Rate limits and fair use                   | 100 requests per minute per key. Nothing is stated for the keyless handshake.                                                              | Account page                           |
| Direct client traffic or a proxy           | Direct calls are the documented design: "Client applications must perform a one-time Handshake" for a 24-hour signature.                   | API documentation page                 |
| Whether an app like this is welcome        | OAQ describes itself as a data layer for developers to "build their own focused tools, dashboards, and impact-driven applications".        | FAQ page                               |
| Attribution for AirView+ and OAQ Bengaluru | The documentation gives wording for both. The app still shows the provisional strings in `BUNDLED_PROVIDERS` (`app/src/api/providers.ts`). | Tracked in #147                        |

These answers were read from the site's pages on 1 January 2027. Nobody at
OAQ has confirmed them.

## The key

- The key is stored only as the worker secret `OAQ_API_KEY`, on staging and
  on production. It is never in the repository or the app.
- Both workers completed a handshake with the key set on 1 January 2027. The
  handshake endpoint answers 200 to a made-up token as well, so a successful
  handshake does not prove that OAQ recognises the key.
- The app still uses the keyless handshake when the worker cannot give it a
  session. That handshake was verified on 23 October 2026.
- The key must be regenerated before 1 January 2028. Regenerating it
  invalidates the old key at once, so both worker secrets change in the same
  sitting (#148).
