# Security policy

AirTruth is a free, open-source air quality app. It stores very little about
anyone, but it does run a public API (the alerts worker) and ships a binary to
phones, so we take reports seriously.

## Reporting a vulnerability

Please **do not open a public issue** for security problems.

Report privately by either:

1. **GitHub private vulnerability reporting** on
   `github.com/AYERIQ-AI-LABS/airtruth` (Security tab, "Report a vulnerability"), or
2. **Email** to airtruth@ayeriq.com with "Security" in the subject.

Include what you found, how to reproduce it, the version (app build number or
worker deployment) and what you think the impact is. Proof-of-concept code is
welcome; please do not test against other people's registrations or push
tokens.

We acknowledge reports within **72 hours** and aim to give an initial
assessment within **7 days**.

## Scope

In scope:

- The Android and iOS app in `app/`
- The Cloudflare Worker in `worker/` and its public endpoints under `/v1/`
- The shared package in `packages/aqi/`
- This repository's CI and release workflows

Out of scope:

- OAQ's own API and infrastructure (report to OAQ directly)
- Expo's push service, Cloudflare, Google Play or Google Maps
- Denial-of-service by volume against the free-tier worker
- Issues that require a rooted or jailbroken device, or physical access

## Coordinated disclosure

We follow a **90-day** coordinated disclosure window: we ask that you give us
up to 90 days from your report to ship a fix before publishing details. We
will tell you when a fix is released and credit you in the release notes if
you want that. If a fix is going to take longer, we will say so and agree a
new date with you.

## No bounty

This is a non-commercial project run by a small team. We do not pay bounties,
but we do say thank you publicly and promptly.

## What we protect

- Alert registrations: an unguessable install id, a push token, a time zone,
  digest time, threshold and places (the labels the user gave them, and
  station ids or coordinates rounded to three decimals). Secrets are stored hashed. Registrations idle for 90 days
  are deleted.
- The OAQ API key: lives only in the worker as a secret, never in the app.
- Nothing else. There are no accounts, no analytics, no crash reporter in 1.0
  (#40) and no third-party SDKs beyond Expo and the map engines.

The user-facing privacy policy is written in `docs/site/privacy-policy.md`,
published at <https://airtruth.ayeriq.com/privacy-policy> (plan Task 21) and
linked from the app's About screen.
