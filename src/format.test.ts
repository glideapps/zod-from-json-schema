import * as fs from "fs";
import * as path from "path";
import { describe, expect, it } from "vitest";
import { z } from "zod/v4";
import { convertJsonSchemaToZod, jsonSchemaObjectToZodRawShape } from "./index";

const validateFormats = { validateFormats: true };

function accepts(schema: any, value: unknown): boolean {
    return convertJsonSchemaToZod(schema, validateFormats).safeParse(value)
        .success;
}

describe("format", () => {
    it("is only an annotation by default", () => {
        const schema = { type: "string", format: "date" } as const;
        for (const options of [undefined, {}, { validateFormats: false }]) {
            const zodSchema = convertJsonSchemaToZod(schema, options);
            expect(zodSchema.safeParse("nope").success).toBe(true);
        }
    });

    describe("with validateFormats", () => {
        // Where Zod's checks disagree with the official test suite. Listed so
        // that a Zod release that changes them is noticed; see "Known
        // Limitations" in the README.
        const knownMismatches = new Set([
            "date-time|a valid date-time with a leap second, UTC",
            "date-time|a valid date-time with a leap second, with minus offset",
            "date-time|case-insensitive T and Z",
            "email|an IPv6-address-literal after the @ is valid",
            "email|an invalid IPv4-address-literal",
        ]);

        const suiteDir = path.join(
            __dirname,
            "../test-suite/tests/draft2020-12/optional/format",
        );

        describe.each([
            "date",
            "date-time",
            "duration",
            "email",
            "hostname",
            "ipv4",
            "ipv6",
            "uri",
            "uuid",
            "unknown",
        ])("passes the official tests for %s", (format) => {
            const groups = JSON.parse(
                fs.readFileSync(path.join(suiteDir, `${format}.json`), "utf8"),
            );
            for (const { schema, tests } of groups) {
                for (const { description, data, valid } of tests) {
                    const mismatch = knownMismatches.has(
                        `${format}|${description}`,
                    );
                    it(`${description}${mismatch ? " (known mismatch)" : ""}`, () => {
                        expect(accepts(schema, data)).toBe(valid !== mismatch);
                    });
                }
            }
        });

        it("ignores formats it does not enforce", () => {
            expect(accepts({ type: "string", format: "time" }, "nope")).toBe(
                true,
            );
        });

        it("applies together with other string constraints", () => {
            const schema = {
                type: "string",
                format: "date",
                pattern: "^2026",
                minLength: 10,
            };
            expect(accepts(schema, "2026-01-31")).toBe(true);
            expect(accepts(schema, "2025-01-31")).toBe(false);
            expect(accepts(schema, "2026-02-31")).toBe(false);
        });

        it("applies to enum and const values", () => {
            const enumSchema = {
                enum: ["nope", "2026-01-31"],
                format: "date",
            };
            expect(accepts(enumSchema, "2026-01-31")).toBe(true);
            expect(accepts(enumSchema, "nope")).toBe(false);
            expect(accepts({ const: "nope", format: "date" }, "nope")).toBe(
                false,
            );
        });

        it("rejects URIs containing whitespace", () => {
            const schema = { type: "string", format: "uri" };
            expect(accepts(schema, " https://example.com ")).toBe(false);
            expect(accepts(schema, "https://example.com/a b")).toBe(false);
        });

        it("leaves accepted values unchanged", () => {
            const schema = { type: "string", format: "uri" } as const;
            const uri = "HTTPS://Example.com/../a";
            expect(
                convertJsonSchemaToZod(schema, validateFormats).parse(uri),
            ).toBe(uri);
        });

        const date = { type: "string", format: "date" };
        it.each([
            ["properties", { type: "object", properties: { a: date } }, (v: string) => ({ a: v })],
            ["additionalProperties", { type: "object", additionalProperties: date }, (v: string) => ({ a: v })],
            ["patternProperties", { patternProperties: { "^a": date } }, (v: string) => ({ a: v })],
            ["propertyNames", { type: "object", propertyNames: date }, (v: string) => ({ [v]: 1 })],
            ["items", { type: "array", items: date }, (v: string) => [v]],
            ["prefixItems", { prefixItems: [date] }, (v: string) => [v]],
            ["items after prefixItems", { prefixItems: [true], items: date }, (v: string) => [1, v]],
            ["contains", { type: "array", contains: date }, (v: string) => [v]],
            ["allOf", { allOf: [date] }, (v: string) => v],
            ["anyOf", { anyOf: [date, { type: "null" }] }, (v: string) => v],
            ["oneOf", { oneOf: [date, { type: "null" }] }, (v: string) => v],
            ["then", { if: { type: "string" }, then: date }, (v: string) => v],
            ["$ref", { $ref: "#/$defs/d", $defs: { d: date } }, (v: string) => v],
            [
                "recursive $ref",
                { type: "object", properties: { d: date, next: { $ref: "#" } } },
                (v: string) => ({ next: { next: { d: v } } }),
            ],
        ])("reaches schemas nested in %s", (_, schema, wrap) => {
            expect(accepts(schema, wrap("2026-01-31"))).toBe(true);
            expect(accepts(schema, wrap("2026-02-31"))).toBe(false);
        });

        it("does not leak into later conversions", () => {
            convertJsonSchemaToZod({ type: "string" }, validateFormats);
            const zodSchema = convertJsonSchemaToZod(date as any);
            expect(zodSchema.safeParse("nope").success).toBe(true);
        });

        it("keeps the format in z.toJSONSchema output", () => {
            const zodSchema = convertJsonSchemaToZod(
                date as any,
                validateFormats,
            );
            expect(z.toJSONSchema(zodSchema)).toMatchObject(date);
        });

        it("applies to jsonSchemaObjectToZodRawShape", () => {
            const schema = { properties: { a: date }, required: ["a"] };
            expect(
                jsonSchemaObjectToZodRawShape(schema as any).a.safeParse("nope")
                    .success,
            ).toBe(true);
            expect(
                jsonSchemaObjectToZodRawShape(
                    schema as any,
                    validateFormats,
                ).a.safeParse("nope").success,
            ).toBe(false);
        });
    });
});
