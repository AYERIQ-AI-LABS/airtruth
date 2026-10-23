# Health advice sources

Every entry in `en.json` traces to a quote on this page. Entries may shorten
these quotes or address the reader as "you", but they never add a claim the
source does not make (spec §10). Changes here and in `en.json` are reviewed by
the advice code owner (`.github/CODEOWNERS`).

## How entries cite

`source` is one or more of `CPCB National AQI`, `MoHFW air pollution advisory`
and `WHO AQG 2021`, joined by `+`. A group entry whose mask, outdoors and
indoors repeat the `general` entry for the same band ends its `source` with
` (general advice)`. `pnpm check:advice` enforces both rules.

- `CPCB National AQI`: CPCB's health advisory for each AQI band, as reproduced
  in the MoHFW advisory's page 7 table below. The advisory says "a general
  health advisory related to AQI is issued by CPCB with AQI bulletin as in
  table below".
- `MoHFW air pollution advisory`: Ministry of Health and Family Welfare,
  National Programme on Climate Change and Human Health (NPCCHH), "Health
  Advisory on Air Pollution", 2024.
  <https://ncdc.mohfw.gov.in/uploads/pdf/Air%20Pollution%20advisory%20and%20letter%20by%20Sec%20Health-2024.pdf>
  (retrieved 23 October 2026). The PDF is a scan; the quotes below were read
  from the rendered pages, not from extracted text.
- `WHO AQG 2021`: WHO global air quality guidelines, 2021. Not quoted by any
  entry yet.

Page numbers are the advisory's printed page numbers.

## p.7: Table: AQI levels, Health effects and Certain Protective Health Measures

| Band                  | Possible Health Consequences                                                                                                                            | Advice for General Population                                                       | Advice for Vulnerable Population\*                       |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Good (0-50)           | Low risk                                                                                                                                                | No special precautions                                                              | No special precautions                                   |
| Satisfactory (51-100) | Minor breathing discomfort in vulnerable population\*                                                                                                   | No special precautions                                                              | Do less prolonged or strenuous outdoor physical exertion |
| Moderate (101-200)    | Breathing or other health related discomfort in vulnerable population\*                                                                                 | Do less prolonged or strenuous outdoor physical exertion                            | Avoid prolonged or strenuous outdoor physical exertion   |
| Poor (201-300)        | Breathing discomfort in healthy people on prolonged exposure. Breathing or other health related discomfort in vulnerable population\* on short exposure | Avoid outdoor physical exertion                                                     | Avoid outdoor physical activities                        |
| Very Poor (301-400)   | Respiratory illness in healthy people on prolonged exposure. Pronounced respiratory or other illnesses in vulnerable population\* on short exposure     | Avoid outdoor physical activities, especially during morning and late evening hours | Remain indoors and keep activity levels low              |
| Severe (401-500)      | Respiratory illness in healthy people on prolonged exposure. Serious respiratory or other illnesses in vulnerable population\* on short exposure        | Avoid outdoor physical activities                                                   | Remain indoors and keep activity levels low              |

## p.8: §6 Vulnerable Population to health effects of air pollution

- i. "Age group: Children particularly under 5 years and old age groups"
- ii. "Pregnant women: Exposure during pregnancy may have consequences for child in womb."
- iii. "Predisposed health conditions: Those with pre-existing illnesses of respiratory cardiovascular and cerebrovascular systems are at higher risk"

All five non-general groups (`children`, `asthma_copd`, `elderly`, `heart`,
`pregnant`) are in this list, so they take the "Vulnerable Population" column.

## p.15: Annexure I, IEC messages. I. General Population

- 1. "Avoid outdoor morning and late evening walk, run, jog and physical exercise. Do not open external doors and windows during morning and late evening hours, may ventilate if necessary between 12 p.m. to 4 p.m. in afternoon (Days with poor to severe AQI)"
- 9. "Reschedule outdoor activities as per AQI, and remain indoors on days with poor to severe AQI."
- 12. "Consult the nearest doctor in case of breathlessness, giddiness, cough, chest discomfort or pain, irritation in eyes (red or watery)"

## p.16: II. Those with underlying medical conditions particularly chronic pulmonary or cardiovascular problems

- 1. "Be more careful to avoid exposure to air pollution"
- 2. "Avoid any strenuous activity and stay indoor during higher AQI levels"
- 3. "Keep a check on exacerbations of suggestive symptoms"
- 4. "Properly follow doctor's instructions on healthcare"
- 5. "Keep the prescribed medications readily available"
- 6. "Seek immediate medical advice if symptoms worsen."

## p.16: III. Optional choices (Face Mask, Air Purifiers, Air Conditioners)

- 1. "If you choose to use face mask, the disposable N95 or N99 is useful provided user instructions are followed. These masks may help provided the period of exposure is short. Masks should have proper fitting on users' mouth and nose. Ensure to replace the masks after usage as instructed. Paper masks, handkerchiefs, scarves and cloth are not effective."
- 2. "… Avoid using an air purifier that works by generating ozone, as it increases pollution inside rooms."

## p.17–18: Annexure II, Social Media Messages under NPCCHH

Item 4, "On days of poor to severe plus air pollution (AQI>200)":

- (c) "avoid opening external doors and windows during morning and late evening hours."
- (d) "ventilate rooms if necessary between 12 p.m. to 4 p.m. in afternoon"
- (f) "if person experiences breathlessness, cough, chest discomfort or pain, giddiness, irritation in eyes (red or watery) – consult the nearest doctor immediately."
- (g) "high risk people like pregnant women, young children and elderly should restrict outdoor movements as far as possible."

Further items:

- 11. "Patients with chronic pulmonary and cardio vascular disease should keep their prescribed medicines readily available while going outdoors on poor to severe plus air pollution days (AQI>200)."
- 13. "Patients with chronic pulmonary and cardio vascular disease could seek immediate medical advice if symptoms worsen during poor to severe plus air pollution days (AQI>200)."
- 14. "On days of poor to severe plus air pollution (AQI>200) consider use of close fitted N95 or N99 masks to reduce exposure to air pollution."
- 15. "On days of poor to severe plus air pollution (AQI>200) use of air purifiers may be beneficial to reduce the effects of air pollution."
- 21. "When the air pollution level is poor to severe plus (AQI>200), if someone experiences cough, wheezing, chest tightness – level of exertional activity should be decreased or stopped and immediately consult to nearest doctor."

## Owner decisions on wording (23 October 2026)

- Heart: "chest discomfort or pain, giddiness" (p.15 I.12, Annex II 4f). Palpitations are not in the source.
- Asthma/COPD: "prescribed medicines" (p.16 II.5). The source does not say "inhaler".
- Masks: "N95 or N99", for short trips outside at Moderate (p.16 III.1); cloth called out as not effective.
- Indoors: "No special precautions" below Poor; the source gives indoor measures only for poor to severe days.
