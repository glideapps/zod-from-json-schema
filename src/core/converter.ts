import { z } from "zod/v4";
import type { JSONSchema } from "zod/v4/core";
import { ConversionOptions, PrimitiveHandler, RefinementHandler, TypeSchemas } from "./types";
import { NON_CONSTRAINT_KEYS, runConversion } from "./refs";

// Import primitive handlers
import { TypeHandler } from "../handlers/primitive/type";
import { ConstHandler } from "../handlers/primitive/const";
import { EnumHandler } from "../handlers/primitive/enum";
import { FileHandler } from "../handlers/primitive/file";
import { FormatHandler } from "../handlers/primitive/format";
import {
    ImplicitStringHandler,
    MinLengthHandler,
    MaxLengthHandler,
    PatternHandler,
} from "../handlers/primitive/string";
import {
    MinimumHandler,
    MaximumHandler,
    ExclusiveMinimumHandler,
    ExclusiveMaximumHandler,
    MultipleOfHandler,
} from "../handlers/primitive/number";
import { ImplicitArrayHandler, MinItemsHandler, MaxItemsHandler, ItemsHandler } from "../handlers/primitive/array";
import { TupleHandler } from "../handlers/primitive/tuple";
import {
    PropertiesHandler,
    ImplicitObjectHandler,
    MaxPropertiesHandler,
    MinPropertiesHandler,
} from "../handlers/primitive/object";

// Import refinement handlers
import { NotHandler } from "../handlers/refinement/not";
import { IfThenElseHandler } from "../handlers/refinement/ifThenElse";
import { UniqueItemsHandler } from "../handlers/refinement/uniqueItems";
import { AllOfHandler } from "../handlers/refinement/allOf";
import { AnyOfHandler } from "../handlers/refinement/anyOf";
import { OneOfHandler } from "../handlers/refinement/oneOf";
import { PrefixItemsHandler } from "../handlers/refinement/arrayItems";
import { ObjectPropertiesHandler } from "../handlers/refinement/objectProperties";
import { PropertyNamesHandler } from "../handlers/refinement/propertyNames";
import { DependentSchemasHandler } from "../handlers/refinement/dependentSchemas";
import { EnumComplexHandler } from "../handlers/refinement/enumComplex";
import { ConstComplexHandler } from "../handlers/refinement/constComplex";
import { MetadataHandler } from "../handlers/refinement/metadata";
import { ProtoRequiredHandler } from "../handlers/refinement/protoRequired";
import { ContainsHandler } from "../handlers/refinement/contains";
import { DependentRequiredHandler } from "../handlers/refinement/dependentRequired";
import { DefaultHandler } from "../handlers/refinement/default";
import { RefHandler } from "../handlers/refinement/ref";

// Initialize handlers
const primitiveHandlers: PrimitiveHandler[] = [
    // Type constraints - should run first
    new ConstHandler(),
    new EnumHandler(),
    new TypeHandler(),

    // File schema detection - must run before string constraints
    new FileHandler(),

    // Implicit type detection - must run before other constraints
    new ImplicitStringHandler(),
    new ImplicitArrayHandler(),
    new ImplicitObjectHandler(),

    // String constraints
    new MinLengthHandler(),
    new MaxLengthHandler(),
    new PatternHandler(),
    new FormatHandler(),

    // Number constraints
    new MinimumHandler(),
    new MaximumHandler(),
    new ExclusiveMinimumHandler(),
    new ExclusiveMaximumHandler(),
    new MultipleOfHandler(),

    // Array constraints - TupleHandler must run before ItemsHandler
    new TupleHandler(),
    new MinItemsHandler(),
    new MaxItemsHandler(),
    new ItemsHandler(),

    // Object constraints
    // Build full object shape early so later refinements operate on the final structure.
    new PropertiesHandler(),
    new MaxPropertiesHandler(),
    new MinPropertiesHandler(),
];

const refinementHandlers: RefinementHandler[] = [
    // Reference resolution first, so later refinements wrap the result
    new RefHandler(),

    // Handle special cases first
    new ProtoRequiredHandler(),
    new EnumComplexHandler(),
    new ConstComplexHandler(),

    // Logical combinations
    // Run object refinement once the base shape exists, ahead of combinator refinements.
    new ObjectPropertiesHandler(),
    new PropertyNamesHandler(),
    new DependentSchemasHandler(),
    new AllOfHandler(),
    new AnyOfHandler(),
    new OneOfHandler(),

    // Type-specific refinements
    new PrefixItemsHandler(),

    // Array refinements
    new ContainsHandler(),

    // Other refinements
    new DependentRequiredHandler(),
    new NotHandler(),
    new IfThenElseHandler(),
    new UniqueItemsHandler(),
    new DefaultHandler(),

    // Metadata last
    new MetadataHandler(),
];

/**
 * Converts a JSON Schema object to a Zod schema using the two-phase architecture
 * @param schema The JSON Schema to convert
 * @param options Conversion options
 * @returns The converted Zod schema
 */
export function convertJsonSchemaToZod(
    schema: JSONSchema.BaseSchema | boolean,
    options?: ConversionOptions,
): z.ZodTypeAny {
    return runConversion(schema, convertSchemaNode, options);
}

/**
 * Converts a single schema node, without reference bookkeeping (that is
 * handled by runConversion, which wraps every call to this function).
 */
function convertSchemaNode(schema: JSONSchema.BaseSchema | boolean): z.ZodTypeAny {
    // Handle boolean schemas
    if (typeof schema === "boolean") {
        return schema ? z.any() : z.never();
    }

    // Phase 1: Initialize type schemas and apply primitive handlers
    const types: TypeSchemas = {};

    for (const handler of primitiveHandlers) {
        handler.apply(types, schema);
    }

    // Build array of allowed type schemas
    const allowedSchemas: z.ZodTypeAny[] = [];

    if (types.string !== false) {
        allowedSchemas.push(types.string || z.string());
    }
    if (types.number !== false) {
        allowedSchemas.push(types.number || z.number());
    }
    if (types.boolean !== false) {
        allowedSchemas.push(types.boolean || z.boolean());
    }
    if (types.null !== false) {
        allowedSchemas.push(types.null || z.null());
    }
    if (types.array !== false) {
        allowedSchemas.push(types.array || z.array(z.any()));
    }
    if (types.tuple !== false && types.tuple !== undefined) {
        allowedSchemas.push(types.tuple);
    }
    if (types.object !== false) {
        if (types.object) {
            // Use the explicit object schema from handlers
            allowedSchemas.push(types.object);
        } else {
            // Default object schema: any non-array object. z.looseObject
            // (rather than z.custom) keeps the schema representable in
            // z.toJSONSchema, which throws on custom types (#63).
            allowedSchemas.push(z.looseObject({}));
        }
    }
    if (types.file !== false && types.file !== undefined) {
        allowedSchemas.push(types.file);
    }

    // Create base schema
    let zodSchema: z.ZodTypeAny;
    if (allowedSchemas.length === 0) {
        zodSchema = z.never();
    } else if (allowedSchemas.length === 1) {
        zodSchema = allowedSchemas[0];
    } else {
        // Check if this is an unconstrained schema (all default types enabled)
        const hasConstraints = Object.keys(schema).some((key) => !NON_CONSTRAINT_KEYS.has(key));

        if (!hasConstraints) {
            // Empty schema with no constraints should be z.any()
            zodSchema = z.any();
        } else {
            zodSchema = z.union(allowedSchemas as [z.ZodTypeAny, z.ZodTypeAny, ...z.ZodTypeAny[]]);
        }
    }

    // Phase 2: Apply refinement handlers
    for (const handler of refinementHandlers) {
        zodSchema = handler.apply(zodSchema, schema);
    }

    return zodSchema;
}
