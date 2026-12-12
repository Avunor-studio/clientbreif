import { z } from "zod";

export const sectionCommentSchema = z.object({
  section: z.string().trim().min(1).max(60),
  sectionLabel: z.string().trim().min(1).max(120),
  itemIndex: z.number().int().min(0).max(200).nullable(),
  itemExcerpt: z.string().trim().max(240).default(""),
  comment: z.string().trim().min(1).max(1500),
});

export const sectionCommentsSchema = z
  .array(sectionCommentSchema)
  .max(30)
  .default([])
  .refine(
    (items) => new TextEncoder().encode(JSON.stringify(items)).byteLength <= 20_000,
    "Section comments exceed the maximum allowed size.",
  );

export type SectionComment = z.infer<typeof sectionCommentSchema>;
