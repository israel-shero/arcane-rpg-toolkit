import { z } from "zod";

/** D103 structural schema; semantic authority must also be verified. */
export const provenanceSchema = z.object({
  status: z.enum(["accepted", "provisional", "implementation", "unresolved"]),
  references: z.array(z.string().min(1)).min(1),
  note: z.string().min(1),
}).strict();

export const xpCalibrationSchema = z.object({
  id: z.string().min(1),
  schemaVersion: z.literal(1),
  revision: z.number().int().positive(),
  provenance: provenanceSchema,
  pricing: z.object({
    base: z.number().finite().positive(),
    scale: z.number().finite().positive(),
    exponent: z.number().finite().positive(),
    increment: z.number().finite().positive(),
  }).strict(),
}).strict();
