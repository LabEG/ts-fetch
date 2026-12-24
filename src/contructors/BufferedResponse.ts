import { LogLevels, Serializable } from "ts-serializable";
import { ResponseParseError } from "../models/errors/response-parse.error.js";
import { ResponseTypeError } from "../models/errors/response-type.error.js";

/** Only the buffered bytes and metadata are shared, never a user's decoded value. */
export class BufferedResponse {

    private readonly bytes: ArrayBuffer;

    private readonly status: number;

    private readonly contentType: string;

    private readonly request: { address: string; method: string };

    public constructor (response: Response, bytes: ArrayBuffer, request: { address: string; method: string }) {
        this.bytes = bytes;
        this.status = response.status;
        this.contentType = response.headers.get("content-type") ?? "";
        this.request = { address: request.address, method: request.method };
    }

    private static responseTypeError (expected: string, index?: number): ResponseTypeError {
        const path = index === void 0 ? "response" : `response[${index.toString()}]`;
        return new ResponseTypeError(`Expected ${path} to be ${expected}.`);
    }

    private static deserializeValue (value: unknown, marker: unknown, index?: number): unknown {
        if (marker === Object || (typeof marker === "function" && marker.prototype instanceof Serializable)) {
            if (typeof value !== "object" || value === null || Array.isArray(value)) {
                throw BufferedResponse.responseTypeError("an object", index);
            }
            return marker === Object ? value : new (marker as new () => Serializable)().fromJSON(value, { logLevel: LogLevels.None });
        }
        const type = BufferedResponse.primitiveType(marker);
        if (type === void 0) {
            throw new ResponseTypeError("Unsupported return type.");
        }
        if (typeof value !== type || (type === "number" && !Number.isFinite(value))) {
            throw BufferedResponse.responseTypeError(type === "number" ? "a finite number" : `a ${type}`, index);
        }
        return value;
    }

    private static primitiveType (marker: unknown): string | undefined {
        if (marker === Number || typeof marker === "number") {
            return "number";
        }
        if (marker === Boolean || typeof marker === "boolean") {
            return "boolean";
        }
        if (marker === String || typeof marker === "string") {
            return "string";
        }
        return void 0;
    }

    public decode (returnType: unknown): unknown {
        if (returnType === void 0) {
            return void 0;
        }
        if (returnType === ArrayBuffer) {
            return this.bytes.slice(0);
        }
        if (returnType === Blob) {
            return new Blob([this.bytes], { type: this.contentType });
        }
        return this.decodeText(new TextDecoder().decode(this.bytes), returnType);
    }

    private decodeText (body: string, returnType: unknown): unknown {
        if (BufferedResponse.primitiveType(returnType) === "string") {
            return body;
        }
        try {
            return this.decodeJson(body, returnType);
        } catch (error: unknown) {
            if (error instanceof ResponseTypeError) {
                Object.assign(error, { method: this.request.method, url: this.request.address, status: this.status, body });
            }
            throw error;
        }
    }

    private parseJson (body: string): unknown {
        if (body.trim() === "") {
            throw new ResponseTypeError("Expected JSON but the response body is empty.");
        }
        try {
            return JSON.parse(body) as unknown;
        } catch (cause: unknown) {
            throw new ResponseParseError(cause, this.request, { status: this.status, body });
        }
    }

    private decodeJson (body: string, returnType: unknown): unknown {
        const data = this.parseJson(body);
        if (!Array.isArray(returnType)) {
            return BufferedResponse.deserializeValue(data, returnType);
        }
        if (!Array.isArray(data)) {
            throw BufferedResponse.responseTypeError("an array");
        }
        return data.map((item: unknown, index: number) => BufferedResponse.deserializeValue(item, returnType[0], index));
    }

}
