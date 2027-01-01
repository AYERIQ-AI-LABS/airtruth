# Data licence

AirTruth's **code** is released under the GNU Affero General Public License,
version 3 (AGPL-3.0, see [LICENSE](LICENSE)).
That licence covers the source code in this repository only. It does **not**
cover the air quality data the app displays.

## Where the data comes from

All air quality readings shown in AirTruth come from
[OAQ](https://oaq.notf.in/), an open air quality data platform run by the
Rainmatter Foundation with Aurassure. OAQ aggregates readings from public and
community monitoring networks and publishes them under an open licence.

## The data licence

OAQ publishes its data under
**Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International
(CC BY-NC-SA 4.0)**:
<https://creativecommons.org/licenses/by-nc-sa/4.0/>

In short, anyone who uses the data must:

- **Attribute** OAQ, the Rainmatter Foundation and Aurassure, and the
  underlying monitoring networks named in the app;
- **Not use the data commercially**, which includes advertising, paid
  features, or selling access to the readings;
- **Share alike**: if you share a dataset derived from the data, it must be
  under the same licence.

## What this means for AirTruth

- AirTruth is free, has no ads, no purchases and no analytics, and stays
  that way. This is a condition of the data, not only a preference.
- The attribution shown on the Welcome screen, the About screen and the
  share image must stay in place.

## What this means for forks

You may fork, modify and redistribute the code under the AGPL-3.0. Your fork's
code must stay under the same licence, and if you run a modified copy as a
service (a worker, for example), you must offer its source to the people who
use it. If your fork displays OAQ data, you must also:

1. keep the attribution to OAQ, the Rainmatter Foundation, Aurassure and the
   monitoring networks visible to users;
2. not use the data for any commercial purpose;
3. obtain your own OAQ API key for your own worker deployment and follow OAQ's
   terms of use.

If you replace OAQ with another data source, the terms of that source apply
instead, and you must remove the OAQ attribution so it is not misleading.

## Questions

Open an issue in this repository or email the maintainers at
airtruth@ayeriq.com.
