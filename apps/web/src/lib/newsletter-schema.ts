import { z } from "zod";

export const newsletterSubscribeSchema = z.object({
  client_ip: z.string().trim().min(1).max(64).optional(),
  consented_at: z.string().datetime({ offset: true }).optional(),
  email: z.string().trim().max(320),
  first_name: z.string().trim().max(100).optional(),
  form_id: z.string().trim().max(100).optional(),
  /** Popup goal label or collection handle (e.g. Energy & Longevity / longevity-wellness). */
  goal: z.string().trim().max(120).optional(),
  /** Optional shop domain so public subscribe stays store-scoped (NZ/AU isolation). */
  shop: z.string().trim().max(200).optional(),
  source: z.string().trim().max(100).optional(),
});

export type NewsletterSubscribeInput = z.infer<
  typeof newsletterSubscribeSchema
>;
