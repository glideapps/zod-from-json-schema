import { z } from "zod/v4";
import type { JSONSchema } from "zod/v4/core";

export interface TypeSchemas {
    string?: z.ZodTypeAny | false;
    number?: z.ZodTypeAny | false;
    boolean?: z.ZodTypeAny | false;
    null?: z.ZodNull | false;
    array?: z.ZodArray<any> | false;
    tuple?: z.ZodTuple | false;
    object?: z.ZodTypeAny | false;
    file?: z.ZodFile | false;
}

/**
 * Options that change how a JSON Schema is converted.
 */
export interface ConversionOptions {
    /**
     * Reject strings that don't match their schema's `format`. Off by
     * default, because JSON Schema draft 2020-12 treats `format` as an
     * annotation. Formats this library doesn't know are always ignored.
     */
    validateFormats?: boolean;
}

export interface PrimitiveHandler {
    apply(types: TypeSchemas, schema: JSONSchema.BaseSchema): void;
}

export interface RefinementHandler {
    apply(zodSchema: z.ZodTypeAny, schema: JSONSchema.BaseSchema): z.ZodTypeAny;
}
