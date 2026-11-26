/**
 * JSON-safe conversion for API responses: BigInt GitHub ids become strings
 * (JavaScript numbers can't hold every int8) and Dates stay ISO strings.
 */
export function bigintToString(
  value: bigint | null | undefined,
): string | null {
  return value === null || value === undefined ? null : value.toString();
}
