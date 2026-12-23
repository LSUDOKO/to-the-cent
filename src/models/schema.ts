import { z } from "zod";

const KEPT = new Set([
  "type",
  "properties",
  "required",
  "items",
  "enum",
  "description",
  "additionalProperties",
  "anyOf",
  "const",
]);

/**
 * Vendors accept different subsets of JSON Schema. Send only the shape they all understand; the
 * full rules (lengths, patterns, ranges) are still enforced by zod when the answer comes back.
 */
export function vendorSchema(schema: z.ZodType): object {
  const slim = (node: unknown, insideProperties = false): unknown => {
    if (Array.isArray(node)) return node.map((entry) => slim(entry));
    if (node === null || typeof node !== "object") return node;
    return Object.fromEntries(
      Object.entries(node)
        .filter(([key]) => insideProperties || KEPT.has(key))
        .map(([key, value]) => [key, slim(value, !insideProperties && key === "properties")]),
    );
  };
  return slim(z.toJSONSchema(schema, { target: "draft-7" })) as object;
}
