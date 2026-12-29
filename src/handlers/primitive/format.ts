import { z } from "zod/v4";
import type { JSONSchema } from "zod/v4/core";
import { shouldValidateFormats } from "../../core/refs";
import { PrimitiveHandler, TypeSchemas } from "../../core/types";

type StringCheck = z.core.$ZodCheck<string>;

/**
 * The formats that are enforced, and the Zod checks that enforce them.
 * Formats not listed here are ignored, as the JSON Schema spec allows. "time"
 * is deliberately absent: z.iso.time() rejects the timezone offset that
 * JSON Schema (RFC 3339) requires.
 */
const FORMAT_CHECKS: ReadonlyMap<string, readonly StringCheck[]> = new Map<
    string,
    readonly StringCheck[]
>([
    ["date", [z.iso.date()]],
    ["date-time", [z.iso.datetime({ offset: true })]],
    ["duration", [z.iso.duration()]],
    ["email", [z.email({ pattern: z.regexes.rfc5322Email })]],
    ["hostname", [z.hostname()]],
    ["ipv4", [z.ipv4()]],
    ["ipv6", [z.ipv6()]],
    // z.url() trims its input and tolerates inner spaces; URIs have neither.
    ["uri", [z.regex(/^\S*$/), z.url()]],
    // z.uuid() only accepts the versions and variants known to RFC 9562.
    ["uuid", [z.guid()]],
]);

/**
 * Enforces the `format` keyword on strings when the `validateFormats`
 * conversion option is set. Without it, `format` is only an annotation, which
 * is the default behavior in JSON Schema draft 2020-12.
 */
export class FormatHandler implements PrimitiveHandler {
    apply(types: TypeSchemas, schema: JSONSchema.BaseSchema): void {
        if (types.string === false || !shouldValidateFormats()) return;

        const { format } = schema as JSONSchema.StringSchema;
        if (format === undefined) return;

        const checks = FORMAT_CHECKS.get(format);
        if (checks === undefined) return;

        const currentString = (types.string || z.string()) as z.ZodType<string>;
        types.string = currentString.check(...checks);
    }
}
