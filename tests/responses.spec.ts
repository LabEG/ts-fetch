import { ResponseParseError, ResponseTypeError, tfetch } from "../src/index.js";
import { type TestContext, describe, it } from "node:test";
import { TestClass } from "./fixtures/TestClass.js";

const jsonUrl = (body: string): string => `data:application/json,${encodeURIComponent(body)}`;

describe("TsFetch response decoding", () => {
    it("reads JSON booleans and numbers without coercion", async (context: TestContext) => {
        context.assert.strictEqual(await tfetch({ url: jsonUrl("false"), returnType: Boolean }), false);
        context.assert.strictEqual(await tfetch({ url: jsonUrl(" -1.5e2 "), returnType: Number }), -150);
        await context.assert.rejects(tfetch({ url: jsonUrl("abc"), returnType: Number }), ResponseParseError);
        await context.assert.rejects(tfetch({ url: jsonUrl(" \n\t"), returnType: Number }), ResponseTypeError);
        await context.assert.rejects(tfetch({ url: jsonUrl("1e400"), returnType: Number }), ResponseTypeError);
        await context.assert.rejects(tfetch({ url: jsonUrl("\"42\""), returnType: Number }), ResponseTypeError);
        await context.assert.rejects(tfetch({ url: jsonUrl("\"false\""), returnType: Boolean }), ResponseTypeError);
        await context.assert.rejects(tfetch({ url: jsonUrl("0"), returnType: Boolean }), ResponseTypeError);
    });

    it("does not parse or trim raw text and ignores unrequested results", async (context: TestContext) => {
        const text = "  {not JSON}\n";
        const url = jsonUrl(text);
        context.assert.strictEqual(await tfetch({ url, returnType: String }), text);
        context.assert.strictEqual(await tfetch({ url }), void 0);
    });

    it("only accepts JSON records for Object", async (context: TestContext) => {
        const record = { active: false, items: [1, null] };
        const result = await tfetch({ url: jsonUrl(JSON.stringify(record)), returnType: Object });
        context.assert.deepStrictEqual(result, record);
        const records = await tfetch({ url: jsonUrl(JSON.stringify([record])), returnType: [Object] });
        context.assert.deepStrictEqual(records, [record]);
        await context.assert.rejects(tfetch({ url: jsonUrl("[null]"), returnType: [Object] }), ResponseTypeError);
        const invalid = ["null", "[]", "42", "false", "\"text\""];
        await Promise.all(invalid.map(async (body) => context.assert.rejects(
            tfetch({ url: jsonUrl(body), returnType: Object }),
            ResponseTypeError
        )));
    });

    it("accepts leading whitespace and rejects invalid model shapes", async (context: TestContext) => {
        const body = JSON.stringify(new TestClass());
        const model = await tfetch({ url: jsonUrl(`\n ${body}`), returnType: TestClass });
        const models = await tfetch({ url: jsonUrl(`\t [${body}]`), returnType: [TestClass] });
        context.assert.ok(model instanceof TestClass);
        context.assert.ok(models[0] instanceof TestClass);
        await context.assert.rejects(tfetch({ url: jsonUrl("[]"), returnType: TestClass }), ResponseTypeError);
        await context.assert.rejects(tfetch({ url: jsonUrl("null"), returnType: TestClass }), ResponseTypeError);
        await context.assert.rejects(tfetch({ url: jsonUrl("[null]"), returnType: [TestClass] }), ResponseTypeError);
    });
});

describe("TsFetch primitive arrays", () => {
    it("accepts homogeneous and empty arrays but not objects", async (context: TestContext) => {
        context.assert.deepStrictEqual(await tfetch({ url: jsonUrl("\n [false,true]"), returnType: [Boolean] }), [false, true]);
        context.assert.deepStrictEqual(await tfetch({ url: jsonUrl("[\"a\",\"\"]"), returnType: [String] }), ["a", ""]);
        context.assert.deepStrictEqual(await tfetch({ url: jsonUrl("[]"), returnType: [Number] }), []);
        await context.assert.rejects(tfetch({ url: jsonUrl("{}"), returnType: [Number] }), ResponseTypeError);
    });

    for (const [marker, values] of [[Number, [1, "x"]], [Boolean, [true, 0]], [String, ["a", null]]] as const) {
        const body = JSON.stringify(values);
        it(`rejects the second element of ${body}`, async (context: TestContext) => {
            await context.assert.rejects(tfetch({ url: jsonUrl(body), returnType: [marker] }), {
                name: "ResponseTypeError",
                message: /\[1\]/u
            });
        });
    }
});

describe("TsFetch responses without a body", () => {
    for (const [method, status] of [["GET", 200], ["HEAD", 200], ["DELETE", 204]] as const) {
        it(`handles empty ${method} ${status.toString()} according to returnType`, async (context: TestContext) => {
            context.mock.method(globalThis, "fetch", async () => Promise.resolve(new Response(null, { status })));
            const request = { url: "https://example.test/items", method };
            context.assert.strictEqual(await tfetch(request), void 0);
            context.assert.strictEqual(await tfetch({ ...request, returnType: String }), "");
            await context.assert.rejects(tfetch({ ...request, returnType: Number }), ResponseTypeError);
            await context.assert.rejects(tfetch({ ...request, returnType: Boolean }), ResponseTypeError);
            await context.assert.rejects(tfetch({ ...request, returnType: [Number] }), ResponseTypeError);
            await context.assert.rejects(tfetch({ ...request, returnType: Object }), ResponseTypeError);
            await context.assert.rejects(tfetch({ ...request, returnType: TestClass }), ResponseTypeError);
        });
    }
});

describe("Legacy return types", () => {
    for (const [value, legacy, marker] of [[42, 0, Number], [false, true, Boolean], ["text", "", String]] as const) {
        it(`matches ${marker.name} and [${marker.name}]`, async (context: TestContext) => {
            const url = jsonUrl(String(value));
            const arrayUrl = jsonUrl(JSON.stringify([value]));
            // eslint-disable-next-line @typescript-eslint/no-deprecated -- Verify the pre-0.9 API.
            const scalar = await tfetch({ url, returnType: legacy });
            // eslint-disable-next-line @typescript-eslint/no-deprecated -- Verify the pre-0.9 API.
            const array = await tfetch({ url: arrayUrl, returnType: [legacy] });
            context.assert.strictEqual(scalar, await tfetch({ url, returnType: marker }));
            context.assert.deepStrictEqual(array, await tfetch({ url: arrayUrl, returnType: [marker] }));
        });
    }
});
