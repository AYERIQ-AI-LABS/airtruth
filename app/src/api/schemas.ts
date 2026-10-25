// Shapes of the OAQ files the app reads besides the station feeds (those go
// through @airtruth/aqi's FeedSchema). Probed live on 25 October, all five providers.
import { z } from 'zod';

/**
 * `provider={p}/live/sensors/{id}/last24h.json`: the station's last 96
 * readings (which can be weeks old). `columns[0]` is `timestamp_ist`; the
 * rest name each row's values and vary by provider.
 */
export const Last24hSchema = z.object({
  meta: z.looseObject({
    id: z.string(),
    name: z.string(),
    city: z.string(),
    columns: z
      .array(z.string())
      .min(1)
      .refine((c) => c[0] === 'timestamp_ist', 'columns[0] must be timestamp_ist'),
    parameters: z.record(z.string(), z.looseObject({ label: z.string(), unit: z.string() })),
  }),
  data: z.array(z.tuple([z.string()], z.number().nullable())),
});
export type Last24h = z.infer<typeof Last24hSchema>;

/** `meta/providers.json`. On 25 October it lists cpcb, airnet and aurassure only. */
export const ProvidersSchema = z.object({
  providers: z.array(z.looseObject({ id: z.string(), name: z.string(), attribution: z.string() })),
});
